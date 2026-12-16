/**
 * Progression rules: every number the level, attribute and exercise-mastery calculations use.
 * docs/13-PROGRESSION.md explains each rule; tests/progressionRules.test.ts keeps the two in step.
 *
 * Principles (from the Phase 10 brief):
 *  - Experience (XP) is a pure function of the user's saved data and today's date. Nothing is
 *    "banked": editing, deleting, re-importing or re-saving a workout just changes the inputs,
 *    so log/delete cycles, duplicate saves and repeated edits can't add XP.
 *  - Rewards stop growing past sensible amounts (per-day and per-week limits), so more training
 *    is never worth more than enough training. Nothing rewards eating less, drinking more water,
 *    weighing in, body weight changes, or training on planned rest days.
 *  - Planned rest days and recovery breaks (injury, illness, travel) never break a streak.
 *  - Levels describe personal practice and consistency in Forge. They are not a medical,
 *    fitness or athletic measurement.
 * Pure: no React, no database.
 */

// ───────────────────────── Level curves ─────────────────────────

/**
 * Cumulative XP needed to reach `level` (level 1 needs 0): `k × (level − 1)²`. Each level takes
 * a little longer than the last, so early levels come quickly and later ones mean years of
 * practice. Overall k = 50, attributes 25, exercise mastery 12.
 */
export const CURVE = { overall: 50, attribute: 25, mastery: 12 } as const;
export type CurveKind = keyof typeof CURVE;

export function xpForLevel(level: number, kind: CurveKind): number {
  const l = Math.max(1, Math.floor(level));
  return CURVE[kind] * (l - 1) * (l - 1);
}

/** Level reached with `xp` (1 or more). */
export function levelForXp(xp: number, kind: CurveKind): number {
  if (!(xp > 0)) return 1;
  let l = Math.floor(1 + Math.sqrt(xp / CURVE[kind]));
  // Guard floating-point edges so xpForLevel(levelForXp(x)) ≤ x < xpForLevel(level + 1).
  while (xpForLevel(l + 1, kind) <= xp) l++;
  while (l > 1 && xpForLevel(l, kind) > xp) l--;
  return l;
}

export interface LevelProgress {
  level: number;
  xp: number;
  /** XP at which the current level started. */
  levelXp: number;
  /** XP at which the next level starts. */
  nextXp: number;
  /** 0–1 through the current level. */
  toNext: number;
}

export function levelProgress(xp: number, kind: CurveKind): LevelProgress {
  const x = Math.max(0, Math.round(xp));
  const level = levelForXp(x, kind);
  const levelXp = xpForLevel(level, kind);
  const nextXp = xpForLevel(level + 1, kind);
  return { level, xp: x, levelXp, nextXp, toNext: nextXp > levelXp ? (x - levelXp) / (nextXp - levelXp) : 0 };
}

// ───────────────────────── Mastery ranks ─────────────────────────

export const RANKS = ['E', 'D', 'C', 'B', 'A', 'S'] as const;
export type Rank = (typeof RANKS)[number];

/** First mastery level of each rank. */
export const RANK_FROM_LEVEL: Record<Rank, number> = { E: 1, D: 5, C: 10, B: 15, A: 20, S: 25 };

export function rankForLevel(level: number): Rank {
  let r: Rank = 'E';
  for (const k of RANKS) if (level >= RANK_FROM_LEVEL[k]) r = k;
  return r;
}

/** The rank after `r`, or null at S. */
export const nextRank = (r: Rank): Rank | null => RANKS[RANKS.indexOf(r) + 1] ?? null;

// ───────────────────────── Attributes ─────────────────────────

export const ATTRIBUTES = ['strength', 'endurance', 'consistency', 'mobility', 'recovery'] as const;
export type Attribute = (typeof ATTRIBUTES)[number];

export const ATTRIBUTE_LABELS: Record<Attribute, string> = {
  strength: 'Strength',
  endurance: 'Endurance',
  consistency: 'Consistency',
  mobility: 'Mobility',
  recovery: 'Recovery habits',
};

/** What each attribute counts, in plain words (shown on its detail screen). */
export const ATTRIBUTE_BASIS: Record<Attribute, string> = {
  strength: 'Working sets of strength exercises, personal records and beating your last performance on them.',
  endurance: 'Cardio minutes, cardio and conditioning sets, endurance records and days you reach your step goal.',
  consistency: 'Training days, sticking to your plan, reaching your weekly training target, streaks and habits you complete.',
  mobility: 'Mobility, stretching and rehab work, and records on those exercises.',
  recovery: 'Behaviours that support recovery: nights that reach your sleep goal, recovery check-ins and planned rest days. It does not measure your body’s recovery.',
};

/** How to raise each attribute (shown on its detail screen). */
export const ATTRIBUTE_TIPS: Record<Attribute, string[]> = {
  strength: ['Log your strength workouts, and mark warm-up sets as warm-ups so only working sets count.', 'Add a little weight or a rep when last time felt manageable.', 'Repeat key lifts regularly so progress is easy to see.'],
  endurance: ['Log cardio of 10 minutes or more.', 'Connect a step source or log steps, and set a step goal you can reach.', 'Mix steady sessions with intervals across the week.'],
  consistency: ['Set your training days or a plan so Forge knows your weekly target.', 'Reach your weekly target; planned rest days never break a streak.', 'Add habits you want to keep and tick them off.'],
  mobility: ['Add mobility or stretching exercises to warm-ups or cool-downs.', 'Log short mobility sessions on rest days.'],
  recovery: ['Log your sleep and aim for your sleep goal.', 'Do a quick recovery check-in before training.', 'Take your planned rest days, or start a recovery break when injured or ill.'],
};

// ───────────────────────── XP sources ─────────────────────────

export const XP_SOURCES = [
  'training_day',
  'working_sets',
  'plan',
  'record',
  'improvement',
  'cardio',
  'weekly_target',
  'streak',
  'habit',
  'steps',
  'sleep',
  'checkin',
  'rest_day',
  'milestone',
] as const;
export type XpSource = (typeof XP_SOURCES)[number];

export const XP_SOURCE_LABELS: Record<XpSource, string> = {
  training_day: 'Training day',
  working_sets: 'Working sets',
  plan: 'Followed your plan',
  record: 'Personal records',
  improvement: 'Beat last time',
  cardio: 'Cardio',
  weekly_target: 'Weekly target reached',
  streak: 'Streak bonus',
  habit: 'Habits completed',
  steps: 'Step goal reached',
  sleep: 'Sleep goal reached',
  checkin: 'Recovery check-in',
  rest_day: 'Planned rest day',
  milestone: 'Milestone',
};

/**
 * Overall XP rules. Limits are per local calendar day unless they say week (the user's week
 * start). Every XP counts toward the overall level; most also count toward one attribute
 * (milestones count toward the overall level only).
 */
export const XP = {
  /** A day with ≥ `minSets` working sets, or ≥ `minCardioMin` minutes of cardio. */
  trainingDay: { xp: 40, minSets: 3, minCardioMin: 20 },
  /** Training days beyond this many in one week earn no training-day or working-set XP. */
  maxTrainingDaysPerWeek: 6,
  /** Per working set (completed, not a warm-up), in the order they were done that day. */
  workingSets: { tiers: [{ upTo: 20, xp: 3 }, { upTo: 30, xp: 1 }] as const },
  /** A session from your plan or a scheduled workout (once a day). */
  plan: { xp: 15 },
  /** Per exercise with at least one personal record that day (any kinds count once). */
  record: { xp: 10, maxExercisesPerDay: 5 },
  /** Per exercise that beat its previous session without a record. */
  improvement: { xp: 4, maxExercisesPerDay: 5 },
  /** Per minute of cardio from sessions of ≥ `minSessionMin` minutes. */
  cardio: { xpPerMin: 1, minSessionMin: 10, maxPerDay: 45 },
  /** A week with at least your target number of training days. */
  weeklyTarget: { xp: 50, defaultTarget: 3, minTarget: 1, maxTarget: 6 },
  /** Added to each target week: +perWeek for every earlier week in the streak, up to maxWeeks. */
  streak: { perWeek: 10, maxWeeks: 5 },
  /** Per habit done on a day it is scheduled. */
  habit: { xp: 5, maxPerDay: 15 },
  /**
   * A day at or above that day's step goal, and never fewer than `minSteps` (around the line
   * below which a day counts as sedentary), so a token goal can't pay out (audit HH-2).
   */
  steps: { xp: 5, minSteps: 5000 },
  /**
   * A night (not a nap) within `graceMin` of that night's sleep goal or longer. The goal counts
   * as at least `minGoalMin` (7 h, the adult minimum in sleep guidelines), so a short goal such
   * as 4 h never earns sleep XP: a night needs 6 h 30 min or more whatever the goal (HH-2).
   */
  sleep: { xp: 8, graceMin: 30, minGoalMin: 420 },
  checkin: { xp: 4 },
  /** A planned rest day with no workout, with a training day in the `afterDays` before it. */
  restDay: { xp: 10, maxPerWeek: 2, afterDays: 3 },
} as const;

/**
 * The first day the healthy step and sleep floors apply (1.6). XP is worked out from history, so
 * days before it keep the rule they were earned under: updating never takes XP or a level away.
 */
export const XP_FLOORS_FROM = '2026-12-17';

/**
 * Steps a day needs for step XP when `goal` was the step goal that day: the goal, but never
 * fewer than XP.steps.minSteps (from XP_FLOORS_FROM; `floored` false for earlier days).
 */
export const stepXpThreshold = (goal: number, floored = true): number => (floored ? Math.max(goal, XP.steps.minSteps) : goal);

/**
 * Minutes asleep a night needs for sleep XP when `goalMin` was the sleep goal that night: the
 * goal (at least XP.sleep.minGoalMin from XP_FLOORS_FROM) less the grace.
 */
export const sleepXpThreshold = (goalMin: number, floored = true): number => (floored ? Math.max(goalMin, XP.sleep.minGoalMin) : goalMin) - XP.sleep.graceMin;

/** Which attribute an exercise's sets, records and improvements count toward. */
export function attributeForCategory(category: string | null | undefined): Attribute {
  switch (category) {
    case 'cardio':
    case 'plyometric':
      return 'endurance';
    case 'mobility':
    case 'stretching':
    case 'rehab':
      return 'mobility';
    default:
      return 'strength';
  }
}

/** Record kinds that are endurance records even on a strength exercise. */
export const ENDURANCE_RECORD_KINDS: readonly string[] = ['duration', 'distance'];

// ───────────────────────── Exercise mastery ─────────────────────────

/** Mastery XP per exercise, per day it was trained. */
export const MASTERY = {
  /** Any day with at least one working set of the exercise. */
  session: 8,
  /** Per working set, up to `maxSets` a day. */
  perSet: 2,
  maxSets: 8,
  record: 12,
  /** Beat the previous session without a record. */
  improvement: 4,
} as const;

// ───────────────────────── Milestones ─────────────────────────

export type MilestoneMetric = 'workouts' | 'records' | 'streak_weeks';

export interface Milestone {
  id: string;
  metric: MilestoneMetric;
  /** Count reached. */
  at: number;
  xp: number;
  title: string;
}

const m = (metric: MilestoneMetric, at: number, xp: number, title: string): Milestone => ({ id: `${metric}_${at}`, metric, at, xp, title });

/** Milestones that add XP (once each, on the day they are reached). Achievements include these. */
export const MILESTONES: readonly Milestone[] = [
  m('workouts', 1, 50, 'First workout'),
  m('workouts', 10, 100, '10 workouts'),
  m('workouts', 25, 150, '25 workouts'),
  m('workouts', 50, 200, '50 workouts'),
  m('workouts', 100, 300, '100 workouts'),
  m('workouts', 250, 400, '250 workouts'),
  m('workouts', 500, 500, '500 workouts'),
  m('workouts', 1000, 750, '1,000 workouts'),
  m('records', 10, 100, '10 personal records'),
  m('records', 50, 200, '50 personal records'),
  m('records', 100, 300, '100 personal records'),
  m('records', 250, 400, '250 personal records'),
  m('streak_weeks', 4, 100, '4-week streak'),
  m('streak_weeks', 12, 200, '12-week streak'),
  m('streak_weeks', 26, 300, '26-week streak'),
  m('streak_weeks', 52, 500, '52-week streak'),
];

// ───────────────────────── Data hygiene ─────────────────────────

export const HYGIENE = {
  /** Two cardio entries of the same activity starting this close with this similar a length are one. */
  cardioDuplicate: { startMs: 2 * 60_000, durationSec: 60 },
  /** Sets outside these ranges are ignored for XP (typos such as 1,000 reps). */
  maxReps: 200,
  maxWeightKg: 700,
  maxSetDurationSec: 4 * 3600,
  /** Cardio longer than this is treated as this long. */
  maxCardioSec: 6 * 3600,
} as const;

/** Wording used wherever a level is shown. */
export const LEVEL_DISCLAIMER = 'Levels reflect your practice and consistency in Forge. They are not a medical, fitness or athletic assessment.';
