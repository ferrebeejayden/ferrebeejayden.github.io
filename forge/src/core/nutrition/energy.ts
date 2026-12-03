import type { ActivityLevel, Sex } from '../types';

/**
 * Energy expenditure estimates. These are population equations — starting points only.
 * The adaptive engine (adaptive.ts) replaces them with the user's measured energy balance.
 */

/** Mifflin-St Jeor (1990) resting energy, kcal/day. */
export function mifflinStJeor(sex: Sex, weightKg: number, heightCm: number, age: number): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);
}

/** Katch-McArdle, kcal/day, from lean body mass. Used when body fat % is known. */
export function katchMcArdle(weightKg: number, bodyFatPct: number): number {
  const lbm = weightKg * (1 - bodyFatPct / 100);
  return 370 + 21.6 * lbm;
}

export function bmr(p: { sex: Sex; weightKg: number; heightCm: number; age: number; bodyFatPct?: number | null }): { kcal: number; method: 'mifflin_st_jeor' | 'katch_mcardle' } {
  if (p.bodyFatPct != null && p.bodyFatPct > 3 && p.bodyFatPct < 60) {
    return { kcal: katchMcArdle(p.weightKg, p.bodyFatPct), method: 'katch_mcardle' };
  }
  return { kcal: mifflinStJeor(p.sex, p.weightKg, p.heightCm, p.age), method: 'mifflin_st_jeor' };
}

/**
 * Lifestyle multipliers EXCLUDING walking and deliberate exercise (those are added
 * separately from steps and training so nothing is counted twice). 1.2 ≈ seated day
 * incl. thermic effect of food; higher levels reflect non-walking physical work.
 */
export const LIFESTYLE_FACTOR: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.25,
  moderate: 1.3,
  active: 1.4,
  very_active: 1.5,
};

export const ACTIVITY_LABELS: Record<ActivityLevel, { label: string; hint: string }> = {
  sedentary: { label: 'Sedentary', hint: 'Desk job, mostly seated' },
  light: { label: 'Lightly active', hint: 'Seated with some standing (teacher, lab work)' },
  moderate: { label: 'Moderately active', hint: 'On your feet most of the day (retail, nursing)' },
  active: { label: 'Active', hint: 'Physical work (construction, warehouse)' },
  very_active: { label: 'Very active', hint: 'Heavy manual labour most of the day' },
};

/** Steps already implied by the 1.2 baseline (activities of daily living). */
export const BASELINE_STEPS = 3500;

/** Net walking energy above rest, kcal per step per kg bodyweight. */
export const KCAL_PER_STEP_PER_KG = 0.00035;

export function stepEnergy(avgSteps: number, weightKg: number): number {
  return Math.max(0, avgSteps - BASELINE_STEPS) * KCAL_PER_STEP_PER_KG * weightKg;
}

/** Net kcal for an activity at a MET value: (MET − 1) × 3.5 ml/kg/min × kg / 200. */
export function netMetKcal(met: number, weightKg: number, minutes: number): number {
  return (Math.max(0, met - 1) * 3.5 * weightKg * minutes) / 200;
}

/** Resistance training averaged across a session including rest periods ≈ 3.5 MET. */
export const RESISTANCE_TRAINING_MET = 3.5;

export const CARDIO_METS: Record<string, number> = {
  walking: 3.5,
  walking_pad: 3.0,
  incline_walk: 5.5,
  running: 9.8,
  treadmill: 8.5,
  cycling: 7.5,
  stationary_bike: 6.8,
  stairmaster: 9.0,
  elliptical: 5.0,
  rowing: 7.0,
  swimming: 7.0,
  hiking: 6.0,
  hiit: 8.0,
  sports: 7.0,
  other: 5.0,
};

export function trainingEnergyPerDay(sessionsPerWeek: number, minutesPerSession: number, weightKg: number): number {
  return (sessionsPerWeek * netMetKcal(RESISTANCE_TRAINING_MET, weightKg, minutesPerSession)) / 7;
}

export interface TdeeInput {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  age: number;
  bodyFatPct?: number | null;
  activity: ActivityLevel;
  avgSteps?: number | null;
  trainingDaysPerWeek: number;
  sessionMinutes: number;
}

export interface TdeeBreakdown {
  bmr: number;
  bmrMethod: 'mifflin_st_jeor' | 'katch_mcardle';
  lifestyle: number;
  steps: number;
  training: number;
  tdee: number;
}

/** Steps assumed when the user doesn't know their daily average. */
export const TYPICAL_STEPS: Record<ActivityLevel, number> = { sedentary: 4000, light: 6000, moderate: 8000, active: 10000, very_active: 12000 };

export function estimateTdee(i: TdeeInput): TdeeBreakdown {
  const b = bmr(i);
  const lifestyle = b.kcal * LIFESTYLE_FACTOR[i.activity] - b.kcal;
  // If the user doesn't know their steps, infer a typical count from lifestyle level.
  const steps = i.avgSteps ?? TYPICAL_STEPS[i.activity];
  const s = stepEnergy(steps, i.weightKg);
  const t = trainingEnergyPerDay(i.trainingDaysPerWeek, i.sessionMinutes, i.weightKg);
  return { bmr: b.kcal, bmrMethod: b.method, lifestyle, steps: s, training: t, tdee: b.kcal + lifestyle + s + t };
}
