import type { ActivityLevel, Sex } from '../types';

/**
 * Energy expenditure estimates. These are population equations — starting points only.
 * The adaptive engine (adaptive.ts) replaces them with the user's measured energy balance.
 *
 * Maintenance (TDEE) is built from five separate parts, each counted once
 * (docs/nutrition-calculations.md has the audit and a worked example):
 *
 *   resting (BMR) + daily life (non-walking movement) + walking (every step)
 *   + training (current sessions, net of rest) + digestion (≈10 % of intake)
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
 * Daily-life multipliers: BMR plus everyday movement that is NOT walking, deliberate exercise
 * or digestion (sitting, standing, self-care, chores, occupational work). Walking comes from
 * steps, training from sessions and digestion from TEF_FRACTION, so nothing is counted twice.
 * 1.2 is a desk-based day (≈0.2 × BMR of sitting, standing and chores above lying at rest).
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

/**
 * Thermic effect of food: digesting and storing food costs about 10 % of what is eaten. At
 * maintenance intake equals expenditure, so TDEE = (everything else) ÷ (1 − 0.10).
 */
export const TEF_FRACTION = 0.1;

/**
 * Net walking energy above rest, kcal per step per kg bodyweight (ACSM walking equation:
 * 0.1 ml O₂/kg/m ≈ 0.5 kcal/kg/km, at ≈0.7 m per step). Every step counts: the daily-life
 * factor excludes walking.
 */
export const KCAL_PER_STEP_PER_KG = 0.00035;

/**
 * Formula version 1 (before the Phase 9 audit) treated the first 3,500 steps as part of a 1.2
 * multiplier that also had to hold digestion, which under-counted maintenance. Kept only so the
 * audit document and its test can show the old numbers.
 */
export const V1_BASELINE_STEPS = 3500;

/** Walking energy for an average daily step count (kcal above resting). */
export function stepEnergy(avgSteps: number, weightKg: number): number {
  return Math.max(0, avgSteps) * KCAL_PER_STEP_PER_KG * weightKg;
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

/** Net energy of one resistance-training session (above resting). */
export function sessionEnergy(minutesPerSession: number, weightKg: number): number {
  return netMetKcal(RESISTANCE_TRAINING_MET, weightKg, minutesPerSession);
}

export function trainingEnergyPerDay(sessionsPerWeek: number, minutesPerSession: number, weightKg: number): number {
  return (Math.max(0, sessionsPerWeek) * sessionEnergy(minutesPerSession, weightKg)) / 7;
}

export interface TdeeInput {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  age: number;
  bodyFatPct?: number | null;
  activity: ActivityLevel;
  /** CURRENT average daily steps (never a step goal); null → typical for the activity level. */
  avgSteps?: number | null;
  /** Sessions a week the person trains NOW (a plan they haven't started is a what-if). */
  trainingDaysPerWeek: number;
  sessionMinutes: number;
}

export interface TdeeBreakdown {
  bmr: number;
  bmrMethod: 'mifflin_st_jeor' | 'katch_mcardle';
  /** Non-walking daily movement above BMR. */
  lifestyle: number;
  /** Walking, from every step. */
  steps: number;
  /** Resistance training averaged over the week. */
  training: number;
  /** Digestion (thermic effect of food). */
  tef: number;
  tdee: number;
  /** Steps the estimate used, and whether they were assumed from the activity level. */
  stepsUsed: number;
  stepsAssumed: boolean;
  sessionsPerWeek: number;
}

/** Steps assumed when the user doesn't know their daily average. */
export const TYPICAL_STEPS: Record<ActivityLevel, number> = { sedentary: 4000, light: 6000, moderate: 8000, active: 10000, very_active: 12000 };

export function estimateTdee(i: TdeeInput): TdeeBreakdown {
  const b = bmr(i);
  const lifestyle = b.kcal * (LIFESTYLE_FACTOR[i.activity] - 1);
  // If the user doesn't know their steps, infer a typical count from lifestyle level.
  const stepsUsed = i.avgSteps != null && Number.isFinite(i.avgSteps) ? Math.max(0, i.avgSteps) : TYPICAL_STEPS[i.activity];
  const s = stepEnergy(stepsUsed, i.weightKg);
  const sessions = Math.max(0, i.trainingDaysPerWeek);
  const t = trainingEnergyPerDay(sessions, i.sessionMinutes, i.weightKg);
  const beforeDigestion = b.kcal + lifestyle + s + t;
  const tdee = beforeDigestion / (1 - TEF_FRACTION);
  return { bmr: b.kcal, bmrMethod: b.method, lifestyle, steps: s, training: t, tef: tdee - beforeDigestion, tdee, stepsUsed, stepsAssumed: i.avgSteps == null, sessionsPerWeek: sessions };
}

/** The pre-audit formula (version 1), for the audit document and its regression test only. */
export function estimateTdeeV1(i: TdeeInput): { bmr: number; lifestyle: number; steps: number; training: number; tdee: number } {
  const b = bmr(i).kcal;
  const lifestyle = b * (LIFESTYLE_FACTOR[i.activity] - 1);
  const steps = Math.max(0, (i.avgSteps ?? TYPICAL_STEPS[i.activity]) - V1_BASELINE_STEPS) * KCAL_PER_STEP_PER_KG * i.weightKg;
  const training = trainingEnergyPerDay(i.trainingDaysPerWeek, i.sessionMinutes, i.weightKg);
  return { bmr: b, lifestyle, steps, training, tdee: b + lifestyle + steps + training };
}

/** A change to try in a what-if (current activity stays as it is). */
export type WhatIfChange = Partial<Pick<TdeeInput, 'avgSteps' | 'trainingDaysPerWeek' | 'sessionMinutes' | 'activity'>>;

export interface WhatIfResult {
  base: TdeeBreakdown;
  scenario: TdeeBreakdown;
  /** Scenario maintenance minus current maintenance, kcal/day. */
  delta: number;
}

/**
 * "What if I walked 8,000 steps / trained 4×?" — maintenance with one change, next to the
 * current estimate. Pure: neither the input nor any target is changed.
 */
export function whatIf(input: Readonly<TdeeInput>, change: Readonly<WhatIfChange>): WhatIfResult {
  const base = estimateTdee(input);
  const scenario = estimateTdee({ ...input, ...change });
  return { base, scenario, delta: scenario.tdee - base.tdee };
}

/** Physical activity level (maintenance ÷ resting energy), for comparisons with reference values. */
export const physicalActivityLevel = (t: Pick<TdeeBreakdown, 'tdee' | 'bmr'>): number => (t.bmr > 0 ? t.tdee / t.bmr : 0);
