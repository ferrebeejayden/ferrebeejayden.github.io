/**
 * Turning a finished workout into a saved workout, or into new targets for an existing one
 * (pure). Only the saved workout changes: workout history keeps its own copy of every
 * exercise and set, so nothing here can alter what was logged.
 */
import type { Template, TemplateExercise, TemplateSet } from '@/db/repos/templates';
import type { LoadType, SetType, TrackingMetric } from '@/core/types';

/** The parts of a logged exercise (SessionDetail log) this needs. */
export interface SessionLogLike {
  /** exercise_log id (matches the places recorded for a workout with a swap in it). */
  id?: string;
  exercise_id: string;
  exercise_name: string;
  superset_group: number | null;
  load_type: LoadType;
  metric?: TrackingMetric;
  equipment_id: string | null;
  rest_sec: number | null;
  rep_min: number | null;
  rep_max: number | null;
  target_rir: number | null;
  notes: string | null;
  sets: { set_type: SetType; weight_kg: number | null; reps: number | null; rir: number | null; duration_sec: number | null; distance_m: number | null; completed: number }[];
}

export type TemplateDraft = Omit<Template, 'id' | 'position' | 'lastUsedAt' | 'archived'> & { id?: string };

/**
 * Set targets from what was done. Per-set rep ranges and RPE targets of the saved workout are
 * kept for sets that line up (same position and type), since a session doesn't record them.
 */
export function setsFromLog(log: SessionLogLike, previous: readonly TemplateSet[] = []): TemplateSet[] {
  return log.sets
    .filter((s) => s.completed)
    .map((s, i) => {
      const old = previous[i]?.setType === s.set_type ? previous[i] : undefined;
      return {
        id: old?.id ?? '',
        setType: s.set_type,
        targetReps: s.reps,
        targetWeightKg: s.weight_kg,
        targetRir: s.rir ?? old?.targetRir ?? null,
        targetDurationSec: s.duration_sec,
        targetDistanceM: s.distance_m,
        repMin: old?.repMin ?? null,
        repMax: old?.repMax ?? null,
        targetRpe: old?.targetRpe ?? null,
      };
    });
}

function exerciseFromLog(log: SessionLogLike): TemplateExercise {
  return {
    id: '',
    exerciseId: log.exercise_id,
    name: log.exercise_name,
    supersetGroup: log.superset_group,
    repMin: log.rep_min,
    repMax: log.rep_max,
    targetRir: log.target_rir,
    restSec: log.rest_sec,
    loadType: log.load_type,
    progression: null,
    notes: null,
    alternatives: [],
    equipmentId: log.equipment_id,
    sets: setsFromLog(log),
  };
}

const done = (logs: readonly SessionLogLike[]) => logs.filter((l) => l.sets.some((s) => s.completed));

/** A new saved workout with this session's exercises, sets and targets. */
export function templateFromLogs(logs: readonly SessionLogLike[], meta: { name: string; folderId?: string | null; favorite?: boolean }): TemplateDraft {
  return {
    name: meta.name.trim() || 'Workout',
    folderId: meta.folderId ?? null,
    notes: null,
    warmupNotes: null,
    color: null,
    favorite: !!meta.favorite,
    exercises: done(logs).map(exerciseFromLog),
  };
}

export interface UpdateOptions {
  /** Keep saved exercises that weren't done today (default true); otherwise they are removed. */
  keepSkipped?: boolean;
  /**
   * Places recorded for a workout with a swap in it (exercise_log id → the saved workout's
   * exercise id, see features/workout/swap). A swap then goes into the place it was done in.
   */
  slots?: Readonly<Record<string, string>> | null;
}

type LogMatch =
  | { kind: 'updated' | 'swapped'; log: SessionLogLike; te: TemplateExercise }
  | { kind: 'added'; log: SessionLogLike }
  /** Done in a place another log of the session filled (the part before or after a swap). */
  | { kind: 'stand_in'; log: SessionLogLike; te: TemplateExercise };

const workingDone = (l: SessionLogLike) => l.sets.filter((s) => s.completed && s.set_type !== 'warmup').length;

/**
 * Pairs each completed log with the saved workout's exercises. Logs with a recorded place go
 * there first: of several logs in one place (sets kept on the original, the rest on the
 * substitute), the one with the most working sets takes the place, the later one on a tie.
 * Everything else matches the same exercise in order, as before; the rest is new.
 */
function matchLogs(t: Template, logs: readonly SessionLogLike[], slots?: Readonly<Record<string, string>> | null): LogMatch[] {
  const doneLogs = done(logs);
  const byId = new Map(t.exercises.map((e) => [e.id, e]));
  const groups = new Map<string, SessionLogLike[]>();
  for (const l of doneLogs) {
    const teId = l.id ? slots?.[l.id] : undefined;
    if (teId && byId.has(teId)) groups.set(teId, [...(groups.get(teId) ?? []), l]);
  }
  const placed = new Map<SessionLogLike, LogMatch>();
  const used = new Set<string>();
  for (const [teId, ls] of groups) {
    const te = byId.get(teId)!;
    const winner = ls.reduce((a, b) => (workingDone(b) >= workingDone(a) ? b : a));
    used.add(teId);
    for (const l of ls) placed.set(l, l === winner ? { kind: l.exercise_id === te.exerciseId ? 'updated' : 'swapped', log: l, te } : { kind: 'stand_in', log: l, te });
  }
  const queue = new Map<string, TemplateExercise[]>();
  for (const e of t.exercises) if (!used.has(e.id)) queue.set(e.exerciseId, [...(queue.get(e.exerciseId) ?? []), e]);
  return doneLogs.map((log): LogMatch => {
    const p = placed.get(log);
    if (p) return p;
    const te = queue.get(log.exercise_id)?.shift();
    return te ? { kind: 'updated', log, te } : { kind: 'added', log };
  });
}

/**
 * A saved workout with today's exercises and set targets. Matching exercises (same exercise, in
 * order) keep their own settings: rest, rep range, notes, movement slot, alternatives, tempo and
 * progression. A swap recorded during the workout goes into the replaced exercise's place with
 * that place's settings (the replaced exercise becomes an alternative). Exercises added during
 * the session are added; skipped ones are kept in place unless `keepSkipped` is false. Name,
 * collection, favourite and defaults never change.
 */
export function mergeSessionIntoTemplate(t: Template, logs: readonly SessionLogLike[], opts: UpdateOptions = {}): TemplateDraft {
  const keepSkipped = opts.keepSkipped ?? true;
  const used = new Set<string>();
  const result: TemplateExercise[] = [];
  for (const m of matchLogs(t, logs, opts.slots)) {
    const log = m.log;
    if (m.kind === 'added') {
      result.push(exerciseFromLog(log));
      continue;
    }
    if (m.kind === 'stand_in') continue;
    const match = m.te;
    used.add(match.id);
    if (m.kind === 'swapped') {
      result.push({
        ...match,
        exerciseId: log.exercise_id,
        name: log.exercise_name,
        supersetGroup: log.superset_group,
        loadType: log.load_type,
        equipmentId: log.equipment_id,
        // "Logged one side at a time" belonged to the old exercise; the new one's own setting applies.
        unilateral: false,
        alternatives: [...new Set([...match.alternatives, match.exerciseId])].filter((a) => a !== log.exercise_id),
        sets: setsFromLog(log, match.sets),
      });
      continue;
    }
    result.push({
      ...match,
      supersetGroup: log.superset_group,
      loadType: log.load_type ?? match.loadType,
      equipmentId: log.equipment_id ?? match.equipmentId ?? null,
      sets: setsFromLog(log, match.sets),
    });
  }
  if (keepSkipped) {
    // Put each skipped exercise back after the nearest earlier saved exercise that is still there.
    t.exercises.forEach((e, i) => {
      if (used.has(e.id)) return;
      let at = 0;
      for (let j = i - 1; j >= 0; j--) {
        const k = result.findIndex((r) => r.id === t.exercises[j].id && r.id !== '');
        if (k >= 0) {
          at = k + 1;
          break;
        }
      }
      result.splice(at, 0, e);
      used.add(e.id);
    });
  }
  return {
    id: t.id,
    name: t.name,
    folderId: t.folderId,
    notes: t.notes,
    warmupNotes: t.warmupNotes,
    color: t.color,
    exercises: result,
  };
}

export interface TemplateUpdatePreview {
  /** Saved exercises whose targets change. */
  updated: string[];
  /** Exercises done today that the saved workout didn't have. */
  added: string[];
  /** Swaps that go into the replaced exercise's place ("Bench Press → Dumbbell Press"). */
  swapped: string[];
  /** Saved exercises not done today that would be kept / removed. */
  skipped: string[];
  removedSkipped: boolean;
  setsBefore: number;
  setsAfter: number;
}

export function previewTemplateUpdate(t: Template, logs: readonly SessionLogLike[], opts: UpdateOptions = {}): TemplateUpdatePreview {
  const merged = mergeSessionIntoTemplate(t, logs, opts);
  const doneIds = new Set<string>();
  const updated: string[] = [];
  const added: string[] = [];
  const swapped: string[] = [];
  for (const m of matchLogs(t, logs, opts.slots)) {
    if (m.kind === 'added') added.push(m.log.exercise_name);
    else if (m.kind === 'updated') {
      doneIds.add(m.te.id);
      updated.push(m.te.name);
    } else if (m.kind === 'swapped') {
      doneIds.add(m.te.id);
      swapped.push(`${m.te.name} → ${m.log.exercise_name}`);
    } else doneIds.add(m.te.id);
  }
  const skipped = t.exercises.filter((e) => !doneIds.has(e.id)).map((e) => e.name);
  return {
    updated,
    added,
    swapped,
    skipped,
    removedSkipped: opts.keepSkipped === false,
    setsBefore: t.exercises.reduce((n, e) => n + e.sets.length, 0),
    setsAfter: merged.exercises.reduce((n, e) => n + e.sets.length, 0),
  };
}
