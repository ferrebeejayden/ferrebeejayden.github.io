/**
 * Premade and generated plans → the user's own saved workouts and training plans.
 *
 * Copies reference exercises by their library IDs, so saving never creates exercise records,
 * and every copy is an ordinary saved workout / training plan the user can edit freely. A
 * second copy gets a distinct name ("Push A (2)"); the screens offer to open an existing copy
 * first. Copies remember where they came from (`sourceId`) and keep each exercise's movement
 * slot so it can be swapped like-for-like later.
 */
import { uuid } from '@/core/ids';
import { availableFromAccess, cyclesFor, dayIndexForWeekday, timedSetSec, weeklyVolume, type EquipmentContext } from '@/core/training/planResolve';
import { usedSessions } from '@/core/training/planEdit';
import { EQUIPMENT_PLAN_LABELS, GOAL_LABELS, SPLIT_LABELS, type ExerciseInfo, type ExerciseLookup, type PlanDraft, type PlanSession } from '@/core/training/planTypes';
import { SLOT_FALLBACKS } from '@/core/training/planResolve';
import { SLOTS, SLOT_IDS } from '@/core/training/slots';

import { batch } from '../bus';
import { db } from '../driver';
import { ALIVE } from '../helpers';
import { getExercises } from './exercises';
import { saveProgram, type ProgramBlock, type ProgramDay, type ProgramMeta } from './programs';
import { getProfile } from './settings';
import { saveFolder, saveTemplate, type TemplateExercise, type TemplateSet } from './templates';

// ── Exercises ────────────────────────────────────────────────────────────────

/**
 * Exercise facts from the database (library and the user's own exercises), cached for the
 * lifetime of the returned function. Slot recommendations are loaded in one query up front.
 */
export function exerciseLookup(): ExerciseLookup {
  const cache = new Map<string, ExerciseInfo | null>();
  const load = (ids: string[]) => {
    const want = ids.filter((id) => !cache.has(id));
    if (!want.length) return;
    const found = getExercises(want);
    for (const id of want) {
      const e = found.get(id);
      cache.set(
        id,
        e ? { id: e.id, name: e.name, equipment: e.equipment, primary: e.primary, secondary: e.secondary, pattern: e.pattern, mechanic: e.mechanic, metric: e.metric, category: e.category, unilateral: e.unilateral } : null,
      );
    }
  };
  load([...new Set(SLOT_IDS.flatMap((s) => [...(SLOTS[s].recommended as readonly string[]), ...(SLOT_FALLBACKS[s] ?? [])]))]);
  return (id) => {
    if (!cache.has(id)) load([id]);
    return cache.get(id) ?? null;
  };
}

/** The user's equipment from their profile: what they have access to, and machine/free-weight preference. */
export function userEquipmentContext(): EquipmentContext {
  const p = getProfile();
  const pref = p.training_prefs?.equipmentPref;
  return { focus: pref && pref !== 'mixed' ? pref : null, available: availableFromAccess(p.equipment_access) };
}

// ── Workouts ─────────────────────────────────────────────────────────────────

/** A session's exercises as saved-workout exercises (working sets carry the rep range and RIR). */
export function toTemplateExercises(s: Pick<PlanSession, 'exercises'>, lookup: ExerciseLookup): TemplateExercise[] {
  const out: TemplateExercise[] = [];
  for (const e of s.exercises) {
    const info = lookup(e.exerciseId);
    if (!info) continue;
    const dur = timedSetSec(e, lookup, e.exerciseId);
    const set = (setType: TemplateSet['setType']): TemplateSet => ({
      id: uuid(),
      setType,
      targetReps: null,
      targetWeightKg: null,
      targetRir: setType === 'warmup' ? null : e.rir,
      targetDurationSec: setType === 'warmup' ? null : dur,
      targetDistanceM: null,
      repMin: setType === 'warmup' || dur ? null : e.repMin,
      repMax: setType === 'warmup' || dur ? null : e.repMax,
      targetRpe: null,
    });
    out.push({
      id: uuid(),
      exerciseId: e.exerciseId,
      name: info.name,
      supersetGroup: null,
      repMin: dur ? null : e.repMin,
      repMax: dur ? null : e.repMax,
      targetRir: e.rir,
      restSec: e.restSec,
      loadType: null,
      progression: info.metric === 'weight_reps' ? 'double' : null,
      notes: e.notes ?? null,
      alternatives: [],
      targetRpe: null,
      tempo: null,
      unilateral: info.unilateral,
      slot: e.slot,
      equipmentId: null,
      sets: [...Array.from({ length: e.warmups ?? 0 }, () => set('warmup')), ...Array.from({ length: e.sets }, () => set('normal'))],
    });
  }
  return out;
}

/** `base`, or "base (2)", "base (3)"… whichever is free. */
export function uniqueName(base: string, taken: ReadonlySet<string>): string {
  const name = base.trim();
  if (!taken.has(name)) return name;
  for (let n = 2; ; n++) if (!taken.has(`${name} (${n})`)) return `${name} (${n})`;
}

const templateNames = () => new Set(db().all<{ name: string }>(`SELECT name FROM workout_templates WHERE ${ALIVE}`).map((r) => r.name));
const programNames = () => new Set(db().all<{ name: string }>(`SELECT name FROM programs WHERE ${ALIVE}`).map((r) => r.name));

/** Premade plan and session IDs the user has saved a copy of (library "Saved" badges). */
export function savedSources(): { plans: Set<string>; sessions: Set<string> } {
  const plans = db().all<{ id: string }>(`SELECT DISTINCT source_id AS id FROM programs WHERE source_id IS NOT NULL AND ${ALIVE}`);
  const sessions = db().all<{ id: string }>(`SELECT DISTINCT source_id AS id FROM workout_templates WHERE source_id IS NOT NULL AND archived = 0 AND ${ALIVE}`);
  return { plans: new Set(plans.map((r) => r.id)), sessions: new Set(sessions.map((r) => r.id)) };
}

/** Saved workouts copied from a premade session (most recent first). */
export function copiesOfSession(sourceId: string): { id: string; name: string }[] {
  return db().all(`SELECT id, name FROM workout_templates WHERE source_id = ? AND archived = 0 AND ${ALIVE} ORDER BY created_at DESC`, [sourceId]);
}

/** Saves a session as one of the user's workouts and returns its ID. */
export function saveSessionCopy(s: PlanSession, lookup: ExerciseLookup, opts: { folderId?: string | null; name?: string; taken?: Set<string> } = {}): string {
  const taken = opts.taken ?? templateNames();
  const name = uniqueName(opts.name ?? s.name, taken);
  taken.add(name);
  const exercises = toTemplateExercises(s, lookup);
  if (!exercises.length) throw new Error(`${s.name} has no exercises available`);
  return saveTemplate({
    name,
    folderId: opts.folderId ?? null,
    notes: s.notes,
    warmupNotes: s.warmupNotes,
    color: null,
    favorite: false,
    defaults: {},
    sourceId: s.sourceId,
    variantGroup: s.group,
    variantLabel: s.variant,
    exercises,
  });
}

// ── Training plans ───────────────────────────────────────────────────────────

export interface SavedPlan {
  programId: string;
  folderId: string | null;
  /** Saved workout ID per session key. */
  templateIds: Record<string, string>;
}

/**
 * Saves a draft: one saved workout per session the cycle uses (in a workout collection named
 * after the plan) and a draft training plan scheduling them. Weekly plans map Monday-first days
 * onto the user's week; rotations keep their order.
 */
export function savePlanCopy(d: PlanDraft, lookup: ExerciseLookup, opts: { weekStart: number; collection?: boolean }): SavedPlan {
  const sessions = usedSessions(d);
  if (!sessions.length) throw new Error('Add at least one workout day');
  return batch(() =>
    db().tx(() => {
      const name = uniqueName(d.name || 'Training plan', programNames());
      const folderId = opts.collection === false ? null : saveFolder(name);
      const taken = templateNames();
      const templateIds: Record<string, string> = {};
      for (const s of sessions) templateIds[s.key] = saveSessionCopy(s, lookup, { folderId, taken });

      const calendar = d.scheduleMode === 'calendar' && d.cycle.length === 7;
      const cycleDays = calendar ? 7 : d.cycle.length;
      const days: ProgramDay[] = d.cycle.map((key, i) => ({
        id: uuid(),
        dayIndex: calendar ? dayIndexForWeekday(i, opts.weekStart) : i,
        week: null,
        kind: key && templateIds[key] ? 'workout' : 'rest',
        templateId: key ? (templateIds[key] ?? null) : null,
        label: null,
        notes: null,
      }));
      days.sort((a, b) => a.dayIndex - b.dayIndex);

      const lengthWeeks = cyclesFor(d.lengthWeeks, cycleDays, calendar ? 'calendar' : 'rotation');
      const targets = Object.fromEntries(weeklyVolume(d, lookup).groups.map((g) => [g.group, Math.round(g.sets)]));
      const blocks: ProgramBlock[] =
        d.deload && lengthWeeks > 1
          ? [
              { id: uuid(), name: 'Build', kind: 'accumulation', startWeek: 1, endWeek: lengthWeeks - 1, volumeTargets: targets, intensityNote: 'Add reps, then weight, while keeping the target reps in reserve.' },
              { id: uuid(), name: 'Deload', kind: 'deload', startWeek: lengthWeeks, endWeek: lengthWeeks, volumeTargets: {}, intensityNote: d.deload.note },
            ]
          : [];
      const meta: ProgramMeta = { split: SPLIT_LABELS[d.split], daysPerWeek: d.daysPerWeek, level: d.level, equipment: EQUIPMENT_PLAN_LABELS[d.equipment], focus: GOAL_LABELS[d.goal] };
      const programId = saveProgram({
        name,
        description: d.description || null,
        goal: d.goal,
        lengthWeeks,
        cycleDays,
        notes: null,
        days,
        blocks,
        scheduleMode: calendar ? 'calendar' : 'rotation',
        sourceId: d.sourceId,
        meta,
      });
      return { programId, folderId, templateIds };
    }),
  );
}
