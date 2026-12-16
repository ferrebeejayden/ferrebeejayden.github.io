/**
 * Contracts for the progression engine (src/core/progression/engine.ts): the plain data it
 * reads (loaded by src/db/repos/progression.ts) and what it returns. Pure types.
 * Rules and numbers: ./rules.ts and docs/13-PROGRESSION.md.
 */
import type { DayKey } from '../dates';

import type { Attribute, LevelProgress, Rank, XpSource } from './rules';

// ───────────────────────── Input ─────────────────────────

/** One completed working set (warm-ups and unfinished sets are left out by the loader). */
export interface ProgressionSet {
  /** When it was completed (epoch ms); orders the day's sets for the working-set tiers. */
  at: number;
  weightKg: number | null;
  reps: number | null;
  durationSec: number | null;
  distanceM: number | null;
}

export interface ProgressionExercise {
  /** Exercise id; equipment variants are separate exercises. */
  exerciseId: string;
  name: string;
  /** Library category ('strength', 'cardio', 'mobility'…), null for unknown. */
  category: string | null;
  /** Comparison bucket (core/training/prs prBucket): improvements compare like with like. */
  bucket: string;
  sets: ProgressionSet[];
  /**
   * Comparable best performance this session (higher is better): best estimated 1RM for loaded
   * sets with their load context, total reps for bodyweight reps, longest duration or distance
   * for timed and distance sets. Null when nothing is comparable.
   */
  score: number | null;
  /**
   * Muscle groups the exercise trains as a prime mover (core/types MUSCLE_GROUPS names). Only
   * used for the "every muscle group in one week" achievement; optional.
   */
  muscleGroups?: readonly string[];
}

export interface ProgressionSession {
  id: string;
  /** Local day it started. */
  date: DayKey;
  startedAt: number;
  durationSec: number | null;
  /** Started from a plan or a scheduled workout. */
  planned: boolean;
  exercises: ProgressionExercise[];
}

export interface ProgressionRecord {
  sessionId: string;
  exerciseId: string;
  /** PrKind ('weight', 'e1rm', 'duration'…). */
  kind: string;
}

export interface ProgressionCardio {
  id: string;
  date: DayKey;
  startedAt: number;
  durationSec: number;
  activity: string;
}

export interface ProgressionBreak {
  from: DayKey;
  /** Inclusive; null = still on the break. */
  to: DayKey | null;
}

/**
 * One goal value and the first day it applied (goal_history). `from` is a 'YYYY-MM-DD' key;
 * '0000-01-01' stands for "since before any change was recorded". Null value = no goal then.
 */
export interface ProgressionGoalSpan {
  from: string;
  value: number | null;
}

export interface ProgressionData {
  /** The local day the calculation is for; anything dated later is ignored. */
  today: DayKey;
  /** Preferences.week_start (0 = Monday … 6 = Sunday). */
  weekStart: number;
  sessions: ProgressionSession[];
  records: ProgressionRecord[];
  cardio: ProgressionCardio[];
  /** One entry per habit per day it was done on a scheduled day. */
  habitsDone: { date: DayKey; habitId: string }[];
  /** Effective steps per day. */
  steps: { date: DayKey; steps: number }[];
  /** The step goal now (null = none). Days before any recorded change use it too. */
  stepGoal: number | null;
  /**
   * The step goal over time, oldest first (optional). Each day is judged against the goal in
   * force that day, so changing the goal never changes past days (audit HH-2).
   */
  stepGoals?: ProgressionGoalSpan[];
  /** Nights (naps excluded), minutes asleep, keyed by the day the night ended. */
  sleep: { date: DayKey; minutes: number }[];
  /** The sleep goal now, in minutes (null = none). Nights before any recorded change use it too. */
  sleepGoalMin: number | null;
  /** The sleep goal over time, oldest first (optional), as `stepGoals`. */
  sleepGoals?: ProgressionGoalSpan[];
  /** Days with a recovery check-in. */
  checkins: DayKey[];
  /** ISO weekdays (0 = Monday … 6 = Sunday) the user plans to rest. Empty = none planned. */
  restWeekdays: number[];
  /** Training days a week the user aims for (plan or settings); null = the default target. */
  weeklyTarget: number | null;
  /** Recovery breaks (injury, illness, travel): weeks inside one neither break nor extend a streak. */
  breaks: ProgressionBreak[];
}

// ───────────────────────── Output ─────────────────────────

export interface XpEvent {
  day: DayKey;
  source: XpSource;
  xp: number;
  /** Attribute the XP also counts toward (null: overall level only). */
  attribute: Attribute | null;
  sessionId?: string;
  exerciseId?: string;
  /** Milestone id, for milestone events. */
  milestoneId?: string;
}

export interface WeeklyXp {
  /** First day of the week. */
  week: DayKey;
  xp: number;
}

export interface AttributeState extends LevelProgress {
  key: Attribute;
  label: string;
  /** XP in the 28 days up to today. */
  last28Xp: number;
  /** XP per week, oldest first, the last 26 weeks (including empty weeks). */
  weekly: WeeklyXp[];
  /** Day the current level was reached (null at level 1). */
  levelSince: DayKey | null;
}

export interface MasteryState extends LevelProgress {
  exerciseId: string;
  name: string;
  category: string | null;
  rank: Rank;
  /** Next rank and the mastery XP it starts at (null at S). */
  next: { rank: Rank; xp: number } | null;
  /** Days with at least one working set. */
  days: number;
  workingSets: number;
  /** Days with a personal record. */
  recordDays: number;
  firstDate: DayKey;
  lastDate: DayKey;
}

export interface StreakState {
  /** Consecutive weeks reaching the target, ending this week or last week. */
  weeks: number;
  best: number;
  /** Training days a week needed. */
  target: number;
  /** Training days so far this week. */
  thisWeek: number;
  /** Today is inside a recovery break. */
  onBreak: boolean;
}

export interface MilestoneReached {
  id: string;
  /** Day it was reached. */
  on: DayKey;
}

/** Totals used by achievements and summaries. */
export interface ProgressionCounts {
  workouts: number;
  trainingDays: number;
  workingSets: number;
  records: number;
  cardioMinutes: number;
  mobilityDays: number;
  restDays: number;
  checkins: number;
  sleepGoalNights: number;
  habitsDone: number;
}

export interface ProgressionState {
  asOf: DayKey;
  overall: LevelProgress & { levelSince: DayKey | null };
  attributes: AttributeState[];
  /** Exercises trained at least once, most mastery XP first. */
  mastery: MasteryState[];
  streak: StreakState;
  bySource: Record<XpSource, number>;
  /** Overall XP per week, oldest first, the last 26 weeks. */
  weekly: WeeklyXp[];
  last28Xp: number;
  milestones: MilestoneReached[];
  counts: ProgressionCounts;
  /** Sessions ignored as duplicates of another session (same day, same sets). */
  duplicateSessions: string[];
  /** Every XP event, oldest first (only when `computeProgression(…, { events: true })`). */
  events?: XpEvent[];
  /**
   * When running totals reached each value, so achievements get the day they were earned.
   * Always filled by the engine; optional so hand-built states (tests, previews) can omit it.
   */
  timeline?: ProgressionTimeline;
}

/** Running totals the timeline tracks (see ProgressionCounts; planWeeks: weeks reaching the target with planned sessions). */
export type TimelineTotal = 'workouts' | 'trainingDays' | 'records' | 'cardioMinutes' | 'mobilityDays' | 'restDays' | 'checkins' | 'sleepGoalNights' | 'habitsDone' | 'planWeeks';

export interface ProgressionTimeline {
  /** [day, running total] on every day a total changed, oldest first. */
  totals: Record<TimelineTotal, [DayKey, number][]>;
  /** Day each overall level was first reached (index = level; 0 and 1 are null). */
  levels: (DayKey | null)[];
  /** First day any exercise reached each mastery rank above E, and which exercise. */
  ranks: Partial<Record<Rank, { on: DayKey; exerciseId: string }>>;
  /** Streak length on each day a week reached the target: [day, weeks]. */
  streak: [DayKey, number][];
  /** For each week in which every muscle group was trained: the day the last one was. */
  allGroupWeeks: DayKey[];
  /** Muscle groups trained so far this week. */
  groupsThisWeek: number;
  /** Training days that came after 21 or more days without one. */
  comebacks: DayKey[];
}

/** What one saved workout added: the difference between history with and without it. */
export interface WorkoutXp {
  sessionId: string;
  xp: number;
  bySource: Partial<Record<XpSource, number>>;
  overall: { before: number; after: number; levelBefore: number; levelAfter: number };
  attributes: { key: Attribute; xp: number; levelBefore: number; levelAfter: number }[];
  mastery: { exerciseId: string; name: string; xp: number; levelBefore: number; levelAfter: number; rankBefore: Rank | null; rankAfter: Rank }[];
}
