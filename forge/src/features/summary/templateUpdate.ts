/**
 * Turning a finished workout into a saved workout, or into new targets for an existing one
 * (pure). Only the saved workout changes: workout history keeps its own copy of every
 * exercise and set, so nothing here can alter what was logged.
 */
import type { Template, TemplateExercise, TemplateSet } from '@/db/repos/templates';
import type { LoadType, SetType, TrackingMetric } from '@/core/types';

/** The parts of a logged exercise (SessionDetail log) this needs. */
export interface SessionLogLike {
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
}

/**
 * A saved workout with today's exercises and set targets. Matching exercises (same exercise, in
 * order) keep their own settings: rest, rep range, notes, movement slot, alternatives, tempo and
 * progression. Exercises added during the session are added; skipped ones are kept in place
 * unless `keepSkipped` is false. Name, collection, favourite and defaults never change.
 */
export function mergeSessionIntoTemplate(t: Template, logs: readonly SessionLogLike[], opts: UpdateOptions = {}): TemplateDraft {
  const keepSkipped = opts.keepSkipped ?? true;
  const queue = new Map<string, TemplateExercise[]>();
  for (const e of t.exercises) queue.set(e.exerciseId, [...(queue.get(e.exerciseId) ?? []), e]);
  const used = new Set<string>();
  const result: TemplateExercise[] = [];
  for (const log of done(logs)) {
    const match = queue.get(log.exercise_id)?.shift();
    if (match) {
      used.add(match.id);
      result.push({
        ...match,
        supersetGroup: log.superset_group,
        loadType: log.load_type ?? match.loadType,
        equipmentId: log.equipment_id ?? match.equipmentId ?? null,
        sets: setsFromLog(log, match.sets),
      });
    } else result.push(exerciseFromLog(log));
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
  /** Saved exercises not done today that would be kept / removed. */
  skipped: string[];
  removedSkipped: boolean;
  setsBefore: number;
  setsAfter: number;
}

export function previewTemplateUpdate(t: Template, logs: readonly SessionLogLike[], opts: UpdateOptions = {}): TemplateUpdatePreview {
  const merged = mergeSessionIntoTemplate(t, logs, opts);
  const before = new Set(t.exercises.map((e) => e.id));
  const doneIds = new Set<string>();
  const queue = new Map<string, TemplateExercise[]>();
  for (const e of t.exercises) queue.set(e.exerciseId, [...(queue.get(e.exerciseId) ?? []), e]);
  const updated: string[] = [];
  const added: string[] = [];
  for (const log of done(logs)) {
    const m = queue.get(log.exercise_id)?.shift();
    if (m) {
      doneIds.add(m.id);
      updated.push(m.name);
    } else added.push(log.exercise_name);
  }
  const skipped = t.exercises.filter((e) => before.has(e.id) && !doneIds.has(e.id)).map((e) => e.name);
  return {
    updated,
    added,
    skipped,
    removedSkipped: opts.keepSkipped === false,
    setsBefore: t.exercises.reduce((n, e) => n + e.sets.length, 0),
    setsAfter: merged.exercises.reduce((n, e) => n + e.sets.length, 0),
  };
}
