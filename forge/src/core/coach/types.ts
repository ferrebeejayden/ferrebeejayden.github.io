/**
 * Deterministic coaching engine — shared types. Everything under core/coach is pure (no I/O):
 * the data layer (features/coach/data.ts) gathers the user's own logs into `CoachData`, and the
 * rules turn it into recommendations. No AI, works offline, costs nothing. Every recommendation
 * carries the inputs it used and the reasoning, and says "not enough data" instead of guessing.
 */
import type { DayKey } from '../dates';
import type { GoalProjection } from '../health/weight';
import type { ProgressionMethod } from '../training/progression';
import type { EquipmentType, Experience, FitnessGoal, LoadType, Mechanic, MuscleId, SetType, Side, TrackingMetric } from '../types';
import type { WeightUnit } from '../units';

export type CoachCategory = 'overload' | 'rep_range' | 'rest' | 'weekly' | 'volume' | 'substitution' | 'recovery' | 'plateau' | 'goal' | 'nutrition';
export type CoachPriority = 'high' | 'medium' | 'low' | 'info';

export const CATEGORY_LABELS: Record<CoachCategory, string> = {
  overload: 'Progressive overload',
  rep_range: 'Rep targets',
  rest: 'Rest periods',
  weekly: 'This week',
  volume: 'Weekly volume',
  substitution: 'Exercise swaps',
  recovery: 'Recovery',
  plateau: 'Plateaus',
  goal: 'Goals',
  nutrition: 'Nutrition',
};

export interface CoachInputValue {
  label: string;
  value: string;
}

export interface Recommendation {
  /** Stable id (category + subject), e.g. "overload:bench-press-barbell". */
  id: string;
  category: CoachCategory;
  priority: CoachPriority;
  title: string;
  /** What to do, in plain language. Always phrased as an option, never an order. */
  detail: string;
  /** Why — each entry one short sentence. */
  reasoning: string[];
  /** The data the rule looked at, so the user can check it. */
  inputs: CoachInputValue[];
  /** Choices when there is more than one reasonable path (plateaus, swaps). */
  options?: string[];
  confidence: 'low' | 'medium' | 'high';
  /** True when the rule could not run for lack of data (the detail says what is missing). */
  insufficient?: boolean;
  exerciseId?: string;
  muscle?: MuscleId;
}

export interface CoachSet {
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  rir: number | null;
  rpe: number | null;
  side?: Side;
  completed: boolean;
}

export interface CoachSession {
  at: number;
  date: DayKey;
  gymId: string | null;
  sets: CoachSet[];
}

export interface CoachAlternative {
  id: string;
  name: string;
  equipment: EquipmentType;
}

export interface CoachExercise {
  exerciseId: string;
  name: string;
  equipment: EquipmentType;
  mechanic: Mechanic;
  category: string;
  loadType: LoadType;
  metric: TrackingMetric;
  repMin: number;
  repMax: number;
  targetRir: number | null;
  method: ProgressionMethod;
  /** Smallest load step (kg, per side for per-side loads). */
  incrementKg: number;
  bodyweightKg: number | null;
  baseWeightKg: number | null;
  /** Most recent first (comparable sessions only: same gym for machine stacks). */
  history: CoachSession[];
  /** Best est. 1RM per session, oldest first (last ~4 months, comparable sessions only). */
  e1rmSeries: { at: number; value: number; lowConfidence: boolean }[];
  avgRestSec: number | null;
  restSamples: number;
  customRestSec: number | null;
  alternatives: CoachAlternative[];
}

export interface CoachWeek {
  weekStart: DayKey;
  workouts: number;
  sets: number;
  hardSets: number;
  volumeKg: number;
}

export interface CoachMuscle {
  muscle: MuscleId;
  label: string;
  /** Average hard sets per week over the look-back window. */
  directPerWeek: number;
  secondaryPerWeek: number;
}

export interface CoachRecovery {
  score: number | null;
  adviceText: string | null;
  reasons: string[];
  hasCheckin: boolean;
  sleepAvgMin: number | null;
  sleepNights: number;
  sleepGoalMin: number;
  recentHardSets: number;
  baselineHardSets: number;
  loadRatio: number | null;
}

export interface CoachBodyweight {
  goalType: FitnessGoal;
  startKg: number;
  targetKg: number;
  projection: GoalProjection;
  weighInsLast14: number;
}

export type CoachNutrition =
  | { ok: true; recommendedKcal: number; currentKcal: number; change: number; capped: boolean; explanation: string[]; warnings: string[]; due: boolean; pending: boolean; from: DayKey; to: DayKey }
  | { ok: false; reason: string };

export interface CoachPlan {
  planned: number;
  completed: number;
  missed: number;
  pct: number | null;
  /** Planned (not done) workouts left this week. */
  remaining: number;
}

export interface CoachGym {
  id: string;
  name: string;
  /** Equipment types known to be available (listed equipment + what you've logged there + bodyweight). Null = unknown. */
  available: EquipmentType[] | null;
}

export interface CoachData {
  today: DayKey;
  unit: WeightUnit;
  goal: FitnessGoal | null;
  experience: Experience;
  readinessScore: number | null;
  defaultRestSec: number;
  warmupRestSec: number;
  exercises: CoachExercise[];
  week: { current: CoachWeek; previous: CoachWeek; daysElapsed: number; weekDays: number };
  plan: CoachPlan | null;
  /** Look-back for muscle volume (weeks) and the per-muscle averages over it. */
  muscleWeeks: number;
  /** Weeks with at least one workout inside the look-back window. */
  trainedWeeks: number;
  muscles: CoachMuscle[];
  recovery: CoachRecovery;
  bodyweight: CoachBodyweight | null;
  nutrition: CoachNutrition | null;
  gym: CoachGym | null;
  /** Exercises of the next planned workout (for "not available at this gym" swaps). */
  nextWorkout: { title: string; date: DayKey; exercises: (CoachAlternative & { alternatives: CoachAlternative[] })[] } | null;
}
