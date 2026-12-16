/**
 * Numbers that describe a planned workout before it is done: exercises, working and warm-up
 * sets, sets per muscle and muscle group, and an estimated duration. Pure (no database), so the
 * Training tab, Home, the plan library, the plan builder and the workout builder all show the
 * same figures.
 *
 * The duration estimate (`estimateDuration`) is the one estimator for every screen and for the
 * plan generator, which builds each session against it. It counts, for each exercise: setting
 * it up (by equipment), warm-up sets, the time under load of each working set from its target
 * reps (both sides for one-arm or one-leg work), timed sets at their length, and the rest after
 * each working set (once per round in a superset). It returns a point estimate and a range,
 * because real sessions vary with how strictly rests are kept and how busy the gym is.
 */
import { MUSCLE_GROUPS, type EquipmentType, type MuscleGroup, type MuscleId, type SetType } from '../types';
import { CONTRIBUTION } from './contribution';

export interface StatsSet {
  setType: SetType;
  /** Planned duration of a timed set (planks, cardio), seconds. */
  targetDurationSec?: number | null;
  /** Target reps (a fixed number), when the set has one. */
  targetReps?: number | null;
  /** Target rep range of this set, when it has one. */
  repMin?: number | null;
  repMax?: number | null;
}

export interface StatsExercise {
  primary: readonly MuscleId[];
  secondary: readonly MuscleId[];
  /** Rest after each working set, seconds (null = the user's default). */
  restSec: number | null;
  supersetGroup: number | null;
  sets: readonly StatsSet[];
  /** Exercise-level rep range (used when a set has none). */
  repMin?: number | null;
  repMax?: number | null;
  /** One arm or leg at a time: each set is done once per side. */
  unilateral?: boolean | null;
  /** Equipment, for the set-up time (null = unknown). */
  equipment?: EquipmentType | null;
}

export interface TemplateStats {
  exercises: number;
  workingSets: number;
  warmupSets: number;
  /** Estimated minutes, rounded to 5 (at least 5 when there is anything to do). */
  minutes: number;
  /** Likely range in minutes, rounded to 5 (`minutesLow` ≤ `minutes` ≤ `minutesHigh`). */
  minutesLow: number;
  minutesHigh: number;
  /** The unrounded point estimate, seconds. */
  seconds: number;
  /** Working sets per muscle: 1 for a primary muscle, 0.5 for a secondary one (core/training/contribution.ts; warm-ups count 0). */
  muscleSets: Partial<Record<MuscleId, number>>;
  /** Muscle groups by working sets (direct sets only), largest first. */
  groups: { group: MuscleGroup; sets: number }[];
  /** Muscles trained directly (primary in at least one exercise), most sets first. */
  primaryMuscles: MuscleId[];
}

/** Seconds per rep of a working set: about a second up, two down and a short pause. */
export const SEC_PER_REP = 3.5;
/** Getting into position, unracking, bracing and noting the set down. */
export const SET_START_SEC = 15;
/** Switching sides on one-arm or one-leg work. */
export const SIDE_SWITCH_SEC = 10;
/** Reps assumed when a set has no target. */
export const DEFAULT_REPS = 10;
/** A light warm-up set and the rest and loading after it. */
export const WARMUP_SET_SEC = 30;
export const WARMUP_REST_SEC = 60;
/** Walking to the station, loading, adjusting the seat, by equipment (60 s when unknown). */
export const SETUP_SEC: Partial<Record<EquipmentType, number>> = {
  barbell: 120,
  trap_bar: 120,
  landmine: 90,
  smith_machine: 90,
  machine_plate: 75,
  hammer_strength: 75,
  sled: 90,
  machine_selectorized: 60,
  mts: 60,
  cable: 60,
  assisted_machine: 60,
  suspension: 60,
  cardio_machine: 60,
  ez_bar: 60,
  dumbbell: 45,
  kettlebell: 45,
  medicine_ball: 45,
  band: 30,
  bodyweight: 30,
};
export const EXERCISE_SETUP_SEC = 60;
/** The range around the point estimate: sessions run a little short or, more often, long. */
export const RANGE_LOW = 0.92;
export const RANGE_HIGH = 1.12;

const GROUP_OF = new Map<MuscleId, MuscleGroup>();
for (const [g, list] of Object.entries(MUSCLE_GROUPS) as [MuscleGroup, readonly MuscleId[]][]) for (const m of list) GROUP_OF.set(m, g);
export const muscleGroupOf = (m: MuscleId): MuscleGroup | null => GROUP_OF.get(m) ?? null;

/** Reps a working set is planned for: its own target, the middle of its range, or the exercise's. */
function repsOf(s: StatsSet, e: StatsExercise): number {
  if (s.targetReps && s.targetReps > 0) return s.targetReps;
  const lo = s.repMin ?? e.repMin ?? null;
  const hi = s.repMax ?? e.repMax ?? null;
  if (lo != null && hi != null) return (lo + hi) / 2;
  return lo ?? hi ?? DEFAULT_REPS;
}

/** Seconds of one working set: time under load from its reps (or its planned length), both sides when unilateral. */
export function workSetSeconds(s: StatsSet, e: StatsExercise): number {
  const sides = e.unilateral ? 2 : 1;
  const switchSec = e.unilateral ? SIDE_SWITCH_SEC : 0;
  if (s.targetDurationSec && s.targetDurationSec > 0) return s.targetDurationSec * sides + switchSec;
  return (SET_START_SEC + repsOf(s, e) * SEC_PER_REP) * sides + switchSec;
}

/**
 * Point estimate in seconds. Rest is skipped between exercises of a superset (it is taken once
 * after the round), so a superset of two 3-set exercises rests 3 times, not 6.
 */
export function estimateSeconds(exercises: readonly StatsExercise[], defaultRestSec: number): number {
  let sec = 0;
  exercises.forEach((e, i) => {
    sec += e.equipment ? (SETUP_SEC[e.equipment] ?? EXERCISE_SETUP_SEC) : EXERCISE_SETUP_SEC;
    const nextInSameSuperset = e.supersetGroup != null && exercises[i + 1]?.supersetGroup === e.supersetGroup;
    for (const s of e.sets) {
      if (s.setType === 'warmup') {
        sec += WARMUP_SET_SEC + WARMUP_REST_SEC;
        continue;
      }
      sec += workSetSeconds(s, e);
      if (!nextInSameSuperset) sec += Math.max(0, e.restSec ?? defaultRestSec);
    }
  });
  return sec;
}

export interface DurationEstimate {
  /** The point estimate, unrounded seconds. */
  seconds: number;
  /** The point estimate in minutes, rounded to 5 (at least 5 when there is anything to do). */
  minutes: number;
  /** Likely range in minutes, rounded to 5. */
  low: number;
  high: number;
}

const round5 = (min: number) => Math.round(min / 5) * 5;

/** A point estimate in seconds as rounded minutes and a likely range. */
export function durationFromSeconds(seconds: number, hasWork = seconds > 0): DurationEstimate {
  if (!hasWork) return { seconds: 0, minutes: 0, low: 0, high: 0 };
  const min = seconds / 60;
  const minutes = Math.max(5, round5(min));
  const low = Math.max(5, Math.min(minutes, round5(min * RANGE_LOW)));
  const high = Math.max(minutes, round5(min * RANGE_HIGH));
  return { seconds, minutes, low, high };
}

/** The estimator every screen uses: a point estimate and a likely range for a list of exercises. */
export function estimateDuration(exercises: readonly StatsExercise[], defaultRestSec = 120): DurationEstimate {
  return durationFromSeconds(estimateSeconds(exercises, defaultRestSec), exercises.length > 0);
}

/** "50–60 min" (or "~45 min" when the range is one value; "—" when there is nothing to estimate). */
export function estimateLabel(e: { minutes: number; minutesLow?: number; minutesHigh?: number; low?: number; high?: number }): string {
  if (!e.minutes) return '—';
  const lo = e.minutesLow ?? e.low ?? e.minutes;
  const hi = e.minutesHigh ?? e.high ?? e.minutes;
  return lo < hi ? `${lo}–${hi} min` : `~${durationLabel(e.minutes)}`;
}

/** "50 to 60 minutes", for screen readers. */
export function estimateSpoken(e: { minutes: number; minutesLow?: number; minutesHigh?: number; low?: number; high?: number }): string {
  if (!e.minutes) return 'no estimate';
  const lo = e.minutesLow ?? e.low ?? e.minutes;
  const hi = e.minutesHigh ?? e.high ?? e.minutes;
  return lo < hi ? `${lo} to ${hi} minutes` : `about ${e.minutes} minutes`;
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
      muscleSets[m] = (muscleSets[m] ?? 0) + work * CONTRIBUTION.direct;
      primaryCount[m] = (primaryCount[m] ?? 0) + work;
    }
    for (const m of e.secondary) if (!e.primary.includes(m)) muscleSets[m] = (muscleSets[m] ?? 0) + work * CONTRIBUTION.secondary;
    // A group counts each set once, even when an exercise hits several of its muscles.
    const groups = new Set(e.primary.map(muscleGroupOf).filter((g): g is MuscleGroup => !!g));
    for (const g of groups) direct[g] = (direct[g] ?? 0) + work;
  }
  const d = estimateDuration(exercises, defaultRestSec);
  return {
    exercises: exercises.length,
    workingSets,
    warmupSets,
    minutes: d.minutes,
    minutesLow: d.low,
    minutesHigh: d.high,
    seconds: d.seconds,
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
