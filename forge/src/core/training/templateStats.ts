/**
 * Numbers that describe a planned workout before it is done: exercises, working and warm-up
 * sets, sets per muscle and muscle group, and an estimated duration. Pure (no database), so the
 * Training tab, Home, the plan library and the workout builder all show the same figures.
 */
import { MUSCLE_GROUPS, type MuscleGroup, type MuscleId, type SetType } from '../types';

export interface StatsSet {
  setType: SetType;
  /** Planned duration of a timed set (planks, cardio), seconds. */
  targetDurationSec?: number | null;
}

export interface StatsExercise {
  primary: readonly MuscleId[];
  secondary: readonly MuscleId[];
  /** Rest after each working set, seconds (null = the user's default). */
  restSec: number | null;
  supersetGroup: number | null;
  sets: readonly StatsSet[];
}

export interface TemplateStats {
  exercises: number;
  workingSets: number;
  warmupSets: number;
  /** Estimated minutes, rounded to 5 (at least 5 when there is anything to do). */
  minutes: number;
  /** Working sets per muscle: 1 for a primary muscle, 0.5 for a secondary one. */
  muscleSets: Partial<Record<MuscleId, number>>;
  /** Muscle groups by working sets (direct sets only), largest first. */
  groups: { group: MuscleGroup; sets: number }[];
  /** Muscles trained directly (primary in at least one exercise), most sets first. */
  primaryMuscles: MuscleId[];
}

/** Seconds per working set under load (average across rep ranges and set-up). */
export const WORK_SET_SEC = 40;
export const WARMUP_SET_SEC = 30;
export const WARMUP_REST_SEC = 60;
/** Walking to the station, loading, adjusting the seat. */
export const EXERCISE_SETUP_SEC = 75;

const GROUP_OF = new Map<MuscleId, MuscleGroup>();
for (const [g, list] of Object.entries(MUSCLE_GROUPS) as [MuscleGroup, readonly MuscleId[]][]) for (const m of list) GROUP_OF.set(m, g);
export const muscleGroupOf = (m: MuscleId): MuscleGroup | null => GROUP_OF.get(m) ?? null;

/**
 * Rest is skipped between exercises of a superset (it is taken once after the round), so a
 * superset of two 3-set exercises rests 3 times, not 6.
 */
export function estimateSeconds(exercises: readonly StatsExercise[], defaultRestSec: number): number {
  let sec = 0;
  exercises.forEach((e, i) => {
    sec += EXERCISE_SETUP_SEC;
    const nextInSameSuperset = e.supersetGroup != null && exercises[i + 1]?.supersetGroup === e.supersetGroup;
    for (const s of e.sets) {
      if (s.setType === 'warmup') {
        sec += WARMUP_SET_SEC + WARMUP_REST_SEC;
        continue;
      }
      sec += s.targetDurationSec && s.targetDurationSec > 0 ? s.targetDurationSec : WORK_SET_SEC;
      if (!nextInSameSuperset) sec += Math.max(0, e.restSec ?? defaultRestSec);
    }
  });
  return sec;
}

export function templateStats(exercises: readonly StatsExercise[], defaultRestSec = 120): TemplateStats {
  let workingSets = 0;
  let warmupSets = 0;
  const muscleSets: Partial<Record<MuscleId, number>> = {};
  const direct: Partial<Record<MuscleGroup, number>> = {};
  const primaryCount: Partial<Record<MuscleId, number>> = {};
  for (const e of exercises) {
    const work = e.sets.filter((s) => s.setType !== 'warmup').length;
    workingSets += work;
    warmupSets += e.sets.length - work;
    for (const m of e.primary) {
      muscleSets[m] = (muscleSets[m] ?? 0) + work;
      primaryCount[m] = (primaryCount[m] ?? 0) + work;
    }
    for (const m of e.secondary) if (!e.primary.includes(m)) muscleSets[m] = (muscleSets[m] ?? 0) + work * 0.5;
    // A group counts each set once, even when an exercise hits several of its muscles.
    const groups = new Set(e.primary.map(muscleGroupOf).filter((g): g is MuscleGroup => !!g));
    for (const g of groups) direct[g] = (direct[g] ?? 0) + work;
  }
  const seconds = estimateSeconds(exercises, defaultRestSec);
  const minutes = exercises.length ? Math.max(5, Math.round(seconds / 60 / 5) * 5) : 0;
  return {
    exercises: exercises.length,
    workingSets,
    warmupSets,
    minutes,
    muscleSets,
    groups: (Object.entries(direct) as [MuscleGroup, number][]).sort((a, b) => b[1] - a[1]).map(([group, sets]) => ({ group, sets })),
    primaryMuscles: (Object.entries(primaryCount) as [MuscleId, number][]).sort((a, b) => b[1] - a[1]).map(([m]) => m),
  };
}

/** "Chest, Shoulders & Arms" from the top groups (at most `max`). */
export function groupsLabel(groups: { group: MuscleGroup }[], max = 3): string {
  const names = groups.slice(0, max).map((g) => g.group);
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

/** "45 min" / "1 h 15 min". */
export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
