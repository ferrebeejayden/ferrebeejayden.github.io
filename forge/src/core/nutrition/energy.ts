import type { ActivityLevel, OccupationType, Sex, StandardActivity, TdeeMethod, TrainingIntensity } from '../types';
import { forgeEstimate, legacyCurrentActivity, type AssumptionOverrides, type CurrentActivity, type ForgeEstimate } from './forgeEstimate';
import { katchMcArdle, mifflinStJeor, type BmrMethod } from './rmr';

/**
 * Energy expenditure estimates. These are population equations — starting points only. The
 * adaptive engine (adaptive.ts) replaces them with the person's measured energy balance.
 *
 * Methods (docs/nutrition-calculations.md has formulas, references and a worked example):
 *
 * - **Forge estimate** (default since 1.6, forgeEstimate.ts): resting energy × a base for the
 *   work day, plus steps above a baseline, plus each kind of current exercise, with an 80 %
 *   range from the uncertainty of each part. Planned training is never counted.
 * - **Classic multiplier** (`standard`, optional): resting energy × a conventional multiplier
 *   (1.2 / 1.375 / 1.55 / 1.725 / 1.9). The multiplier is the whole day: walking, training and
 *   digestion are inside it. These multipliers are approximations, not validated values.
 * - **Detailed** (`advanced`, 1.5): kept for comparison only; the app reads it as the Forge
 *   estimate, which replaces it (audit NC-4, NC-5).
 *
 * Every calculation uses exact metric values (kg, cm); rounding happens only for display.
 */

// ───────────────────────── Resting energy ─────────────────────────

export { katchMcArdle, mifflinStJeor, type BmrMethod };

export function bmr(p: { sex: Sex; weightKg: number; heightCm: number; age: number; bodyFatPct?: number | null }): { kcal: number; method: BmrMethod } {
  if (p.bodyFatPct != null && p.bodyFatPct > 3 && p.bodyFatPct < 60) {
    return { kcal: katchMcArdle(p.weightKg, p.bodyFatPct), method: 'katch_mcardle' };
  }
  return { kcal: mifflinStJeor(p.sex, p.weightKg, p.heightCm, p.age), method: 'mifflin_st_jeor' };
}

/** Display rounding for energy: nearest 10 kcal (estimates are never precise to the unit). */
export const roundKcal = (v: number, step = 10): number => (Number.isFinite(v) ? Math.round(v / step) * step : 0);

// ───────────────────────── Standard method ─────────────────────────

/**
 * Conventional activity multipliers ("Harris–Benedict activity coefficients"). Widely used but
 * not validated against measured expenditure; the total already includes walking, exercise
 * and digestion, so nothing is added on top.
 */
export const STANDARD_MULTIPLIER: Record<StandardActivity, number> = { sedentary: 1.2, lightly: 1.375, moderately: 1.55, very: 1.725, extremely: 1.9 };

export const STANDARD_ACTIVITY_ORDER: readonly StandardActivity[] = ['sedentary', 'lightly', 'moderately', 'very', 'extremely'];

export const STANDARD_ACTIVITY_LABELS: Record<StandardActivity, { label: string; hint: string }> = {
  sedentary: { label: 'Sedentary', hint: 'Desk day, few steps, little or no exercise' },
  lightly: { label: 'Lightly active', hint: 'Some exercise, or an active job or many steps' },
  moderately: { label: 'Moderately active', hint: 'Regular training most of the week' },
  very: { label: 'Very active', hint: 'Lots of hard training plus an active day' },
  extremely: { label: 'Extremely active', hint: 'Very hard daily training and physical work' },
};

/** Weight of an hour of training by effort, as "hard-equivalent" hours. */
export const INTENSITY_WEIGHT: Record<TrainingIntensity, number> = { light: 0.5, moderate: 0.7, hard: 1.0 };

export const INTENSITY_LABELS: Record<TrainingIntensity, { label: string; hint: string }> = {
  light: { label: 'Light', hint: 'Easy sets, long rests, technique work' },
  moderate: { label: 'Moderate', hint: 'Most sets a few reps short of failure' },
  hard: { label: 'Hard', hint: 'Heavy, near-failure sets, short rests' },
};

export const OCCUPATION_POINTS: Record<OccupationType, number> = { desk: 0, standing: 1, physical: 2, heavy: 3 };

export const OCCUPATION_LABELS: Record<OccupationType, { label: string; hint: string }> = {
  desk: { label: 'Desk', hint: 'Mostly seated: office, study, driving' },
  standing: { label: 'Standing', hint: 'On your feet most of the day: retail, teaching, nursing' },
  physical: { label: 'Physical', hint: 'Walking and lifting: warehouse, trades, hospitality' },
  heavy: { label: 'Heavy', hint: 'Hard manual work most of the day: construction, farming' },
};

/** Work day implied by the older activity level, for profiles without an occupation. */
export const ACTIVITY_LEVEL_OCCUPATION: Record<ActivityLevel, OccupationType> = { sedentary: 'desk', light: 'desk', moderate: 'standing', active: 'physical', very_active: 'heavy' };

/** Activity level (used by the advanced method) that matches a work day. */
export const OCCUPATION_ACTIVITY_LEVEL: Record<OccupationType, ActivityLevel> = { desk: 'sedentary', standing: 'moderate', physical: 'active', heavy: 'very_active' };

/** Step bands from Tudor-Locke & Bassett (2004): 7,500 "somewhat active", 12,500 "highly active". */
export const STEP_BANDS = { somewhat: 7500, high: 12500 } as const;

/** Points for hard-equivalent training hours a week: <1 → 0, 1–3 → 1, 3–6 → 2, 6–9 → 3, 9+ → 4. */
export function exercisePoints(hardHours: number): number {
  const h = Number.isFinite(hardHours) ? hardHours : 0;
  return h < 1 ? 0 : h < 3 ? 1 : h < 6 ? 2 : h < 9 ? 3 : 4;
}

/** Points for current daily steps: under 7,500 → 0, 7,500–12,499 → 1, 12,500+ → 2. */
export function stepPoints(steps: number | null | undefined): number {
  if (steps == null || !Number.isFinite(steps)) return 0;
  return steps >= STEP_BANDS.high ? 2 : steps >= STEP_BANDS.somewhat ? 1 : 0;
}

export interface ActivityInput {
  /** Sessions a week the person trains NOW (a plan they haven't started is a what-if). */
  sessionsPerWeek: number;
  sessionMinutes: number;
  /** Typical effort; null = moderate. */
  intensity?: TrainingIntensity | null;
  /** Kind of work day; null = from `activityLevel`, else desk. */
  occupation?: OccupationType | null;
  /** Older non-training activity level (fallback for the work day). */
  activityLevel?: ActivityLevel | null;
  /** CURRENT average daily steps (never a step goal); null = unknown. */
  avgSteps?: number | null;
}

export interface ActivitySuggestion {
  level: StandardActivity;
  /** 0 (sedentary) … 4 (extremely active). */
  index: number;
  multiplier: number;
  /** Training hours a week weighted by effort (light 0.5, moderate 0.7, hard 1.0). */
  hardHours: number;
  exercisePoints: number;
  occupation: OccupationType;
  /** The work day came from the older activity level or a default, not the person's answer. */
  occupationAssumed: boolean;
  occupationPoints: number;
  stepsKnown: boolean;
  stepPoints: number;
  /** max(work, steps): a physical job and many steps are mostly the same movement. */
  lifePoints: number;
  intensity: TrainingIntensity;
  /** Plain-language reasons, one per input, then the result. */
  reasons: string[];
}

const fmt = (v: number) => Math.round(v).toLocaleString('en-US');
const fmt1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('en-US');

/**
 * Suggests a standard activity level from current training (frequency × duration × effort),
 * the work day and current steps:
 *
 *   hard-equivalent hours H = sessions × minutes ÷ 60 × effort weight
 *   exercise points        = 0 (H < 1) · 1 (< 3) · 2 (< 6) · 3 (< 9) · 4
 *   daily-life points      = max(work: desk 0 · standing 1 · physical 2 · heavy 3,
 *                                steps: < 7,500 → 0 · < 12,500 → 1 · else 2)
 *   level                  = min(4, exercise + daily life)
 *
 * Six lifting sessions alone never make someone "very active": lifting time is weighted by
 * effort, and most of a session is rest between sets. Planned training is never used here.
 */
export function suggestActivity(i: ActivityInput): ActivitySuggestion {
  const intensity = i.intensity ?? 'moderate';
  const sessions = Math.max(0, Number.isFinite(i.sessionsPerWeek) ? i.sessionsPerWeek : 0);
  const minutes = Math.max(0, Number.isFinite(i.sessionMinutes) ? i.sessionMinutes : 0);
  const hardHours = ((sessions * minutes) / 60) * INTENSITY_WEIGHT[intensity];
  const ex = exercisePoints(hardHours);
  const occupationAssumed = i.occupation == null;
  const occupation = i.occupation ?? (i.activityLevel ? ACTIVITY_LEVEL_OCCUPATION[i.activityLevel] : 'desk');
  const occ = OCCUPATION_POINTS[occupation];
  const stepsKnown = i.avgSteps != null && Number.isFinite(i.avgSteps);
  const st = stepPoints(i.avgSteps);
  const life = Math.max(occ, st);
  const index = Math.min(4, ex + life);
  const level = STANDARD_ACTIVITY_ORDER[index];
  const reasons: string[] = [];
  reasons.push(
    sessions > 0
      ? `Training: ${fmt1(sessions)} × ${fmt(minutes)} min at ${INTENSITY_LABELS[intensity].label.toLowerCase()} effort ≈ ${fmt1(hardHours)} hard-equivalent hours a week → ${ex} point${ex === 1 ? '' : 's'}.`
      : 'Training: none at the moment → 0 points.',
  );
  reasons.push(`Work: ${OCCUPATION_LABELS[occupation].label.toLowerCase()}${occupationAssumed ? (i.activityLevel ? ' (from your activity level)' : ' (assumed)') : ''} → ${occ} point${occ === 1 ? '' : 's'}.`);
  reasons.push(
    stepsKnown
      ? `Steps: ${fmt(i.avgSteps as number)} a day → ${st} point${st === 1 ? '' : 's'} (7,500+ is 1, 12,500+ is 2).`
      : 'Steps: not known, counted as under 7,500 → 0 points.',
  );
  reasons.push(`Daily life counts the higher of work and steps (${life}), plus training (${ex}): ${STANDARD_ACTIVITY_LABELS[level].label.toLowerCase()}, × ${STANDARD_MULTIPLIER[level]}.`);
  if (sessions >= 5 && index < 3) reasons.push('Frequent lifting alone doesn’t make a day very active: much of a session is rest between sets, so time is weighted by effort.');
  return { level, index, multiplier: STANDARD_MULTIPLIER[level], hardHours, exercisePoints: ex, occupation, occupationAssumed, occupationPoints: occ, stepsKnown, stepPoints: st, lifePoints: life, intensity, reasons };
}

// ───────────────────────── Advanced method ─────────────────────────

/**
 * Non-exercise activity EXCLUDING walking, as 1 + a fraction of resting energy: sitting,
 * standing, chores, self-care and the physical part of work. Walking comes from steps,
 * exercise from sessions and digestion from TEF_FRACTION, so nothing overlaps.
 *
 * Calibration: FAO/WHO/UNU (2004) office-worker day, PAL 36.7 ÷ 24 = 1.53, includes 1 h of
 * walking (PAR 3.2) and digestion. Removing both: 1.53 − 1 − (3.2 − 1) ÷ 24 − 0.10 × 1.53
 * ≈ 0.28 × resting energy → the desk (`sedentary`) value. The other levels are Forge's
 * assumptions, chosen so a day with typical steps and no exercise lands inside the matching
 * FAO/WHO/UNU PAL band (sedentary/light 1.40–1.69, active 1.70–1.99, vigorous 2.00–2.40).
 */
export const LIFESTYLE_FACTOR: Record<ActivityLevel, number> = {
  sedentary: 1.28,
  light: 1.35,
  moderate: 1.45,
  active: 1.6,
  very_active: 1.8,
};

/** Which lifestyle factors are derived from a reference (the rest are labelled assumptions). */
export const LIFESTYLE_FACTOR_DERIVED: Record<ActivityLevel, boolean> = { sedentary: true, light: false, moderate: false, active: false, very_active: false };

export const ACTIVITY_LABELS: Record<ActivityLevel, { label: string; hint: string }> = {
  sedentary: { label: 'Sedentary', hint: 'Desk job, mostly seated' },
  light: { label: 'Lightly active', hint: 'Seated with some standing (teacher, lab work)' },
  moderate: { label: 'Moderately active', hint: 'On your feet most of the day (retail, nursing)' },
  active: { label: 'Active', hint: 'Physical work (construction, warehouse)' },
  very_active: { label: 'Very active', hint: 'Heavy manual labour most of the day' },
};

/**
 * Thermic effect of food: digesting and storing food costs about 10 % of intake (mixed diet:
 * 5–15 % of daily expenditure, Westerterp 2004). At maintenance intake equals expenditure, so
 * TDEE = (everything else) ÷ (1 − 0.10). Only used when building TDEE from parts.
 */
export const TEF_FRACTION = 0.1;

/**
 * Net walking energy above rest, kcal per step per kg (ACSM walking equation: 0.1 ml O₂/kg/m
 * ≈ 0.5 kcal/kg/km). The 0.7 m step length is Forge's assumption (a typical adult step).
 */
export const KCAL_PER_STEP_PER_KG = 0.00035;
export const STEP_LENGTH_M = 0.7;

/** Walking energy for an average daily step count (kcal above resting). */
export function stepEnergy(avgSteps: number, weightKg: number): number {
  return Math.max(0, avgSteps) * KCAL_PER_STEP_PER_KG * weightKg;
}

/** Net kcal for an activity at a MET value: (MET − 1) × 3.5 ml/kg/min × kg ÷ 200 per minute. */
export function netMetKcal(met: number, weightKg: number, minutes: number): number {
  return (Math.max(0, met - 1) * 3.5 * weightKg * minutes) / 200;
}

/** Resistance training, multiple exercises, 8–15 reps (Compendium code 02054): 3.5 MET. */
export const RESISTANCE_TRAINING_MET = 3.5;

/**
 * Session MET by effort (Compendium of Physical Activities 2011/2024): light and moderate use
 * the general code 02054 (3.5 MET; Forge doesn't go below the lowest lifting code), hard uses
 * 02050 "power lifting or body building, vigorous effort" (6.0 MET).
 */
export const RESISTANCE_MET_BY_INTENSITY: Record<TrainingIntensity, number> = { light: 3.5, moderate: 3.5, hard: 6.0 };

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
export function sessionEnergy(minutesPerSession: number, weightKg: number, intensity: TrainingIntensity = 'moderate'): number {
  return netMetKcal(RESISTANCE_MET_BY_INTENSITY[intensity], weightKg, minutesPerSession);
}

export function trainingEnergyPerDay(sessionsPerWeek: number, minutesPerSession: number, weightKg: number, intensity: TrainingIntensity = 'moderate'): number {
  return (Math.max(0, sessionsPerWeek) * sessionEnergy(minutesPerSession, weightKg, intensity)) / 7;
}

export interface TdeeInput {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  age: number;
  bodyFatPct?: number | null;
  /** Non-training activity level (the advanced method's everyday movement). */
  activity: ActivityLevel;
  /** CURRENT average daily steps (never a step goal); null → typical for the activity level. */
  avgSteps?: number | null;
  /** Sessions a week the person trains NOW (a plan they haven't started is a what-if). */
  trainingDaysPerWeek: number;
  sessionMinutes: number;
  /** Typical effort (null = moderate). */
  intensity?: TrainingIntensity | null;
}

export interface TdeeBreakdown {
  bmr: number;
  bmrMethod: BmrMethod;
  /** Non-walking daily movement above resting. */
  lifestyle: number;
  /** Walking, from every step. */
  steps: number;
  /** Resistance training averaged over the week (net of resting). */
  training: number;
  /** Digestion (thermic effect of food). */
  tef: number;
  tdee: number;
  /** Steps the estimate used, and whether they were assumed from the activity level. */
  stepsUsed: number;
  stepsAssumed: boolean;
  sessionsPerWeek: number;
  intensity?: TrainingIntensity;
  /** Everyday-movement level the estimate used. */
  activity?: ActivityLevel;
}

/** Steps assumed when the person doesn't know their daily average. */
export const TYPICAL_STEPS: Record<ActivityLevel, number> = { sedentary: 4000, light: 6000, moderate: 8000, active: 10000, very_active: 12000 };

/** The advanced (component) estimate: five parts, each counted once. */
export function estimateTdee(i: TdeeInput): TdeeBreakdown {
  const b = bmr(i);
  const lifestyle = b.kcal * (LIFESTYLE_FACTOR[i.activity] - 1);
  const stepsUsed = i.avgSteps != null && Number.isFinite(i.avgSteps) ? Math.max(0, i.avgSteps) : TYPICAL_STEPS[i.activity];
  const s = stepEnergy(stepsUsed, i.weightKg);
  const sessions = Math.max(0, i.trainingDaysPerWeek);
  const intensity = i.intensity ?? 'moderate';
  const t = trainingEnergyPerDay(sessions, i.sessionMinutes, i.weightKg, intensity);
  const beforeDigestion = b.kcal + lifestyle + s + t;
  const tdee = beforeDigestion / (1 - TEF_FRACTION);
  return { bmr: b.kcal, bmrMethod: b.method, lifestyle, steps: s, training: t, tef: tdee - beforeDigestion, tdee, stepsUsed, stepsAssumed: i.avgSteps == null, sessionsPerWeek: sessions, intensity, activity: i.activity };
}

// ───────────────────────── Earlier formulas (regression only) ─────────────────────────

/** Formula version 1 (before the Phase 9 audit) used 1.2 that also had to hold digestion and 3,500 steps. */
export const V1_BASELINE_STEPS = 3500;
/** Daily-life factors used by versions 1 and 2 (Forge 1.0–1.2). */
export const V1_LIFESTYLE_FACTOR: Record<ActivityLevel, number> = { sedentary: 1.2, light: 1.25, moderate: 1.3, active: 1.4, very_active: 1.5 };

/** The pre-audit formula (version 1), for the audit document and its regression test only. */
export function estimateTdeeV1(i: TdeeInput): { bmr: number; lifestyle: number; steps: number; training: number; tdee: number } {
  const b = bmr(i).kcal;
  const lifestyle = b * (V1_LIFESTYLE_FACTOR[i.activity] - 1);
  const steps = Math.max(0, (i.avgSteps ?? TYPICAL_STEPS[i.activity]) - V1_BASELINE_STEPS) * KCAL_PER_STEP_PER_KG * i.weightKg;
  const training = trainingEnergyPerDay(i.trainingDaysPerWeek, i.sessionMinutes, i.weightKg);
  return { bmr: b, lifestyle, steps, training, tdee: b + lifestyle + steps + training };
}

/** The Forge 1.2 formula (version 2): same parts as today with uncalibrated daily-life factors. Regression only. */
export function estimateTdeeV2(i: TdeeInput): TdeeBreakdown {
  const b = bmr(i);
  const lifestyle = b.kcal * (V1_LIFESTYLE_FACTOR[i.activity] - 1);
  const stepsUsed = i.avgSteps != null && Number.isFinite(i.avgSteps) ? Math.max(0, i.avgSteps) : TYPICAL_STEPS[i.activity];
  const s = stepEnergy(stepsUsed, i.weightKg);
  const sessions = Math.max(0, i.trainingDaysPerWeek);
  const t = trainingEnergyPerDay(sessions, i.sessionMinutes, i.weightKg);
  const before = b.kcal + lifestyle + s + t;
  const tdee = before / (1 - TEF_FRACTION);
  return { bmr: b.kcal, bmrMethod: b.method, lifestyle, steps: s, training: t, tef: tdee - before, tdee, stepsUsed, stepsAssumed: i.avgSteps == null, sessionsPerWeek: sessions };
}

// ───────────────────────── Both methods ─────────────────────────

export interface StandardEstimate {
  bmr: number;
  bmrMethod: BmrMethod;
  level: StandardActivity;
  multiplier: number;
  /** `manual`: the person chose the level; `suggested`: Forge's suggestion. */
  levelSource: 'suggested' | 'manual';
  suggestion: ActivitySuggestion;
  tdee: number;
}

export interface MaintenanceInput extends TdeeInput {
  /** null/undefined = the Forge estimate (1.6 default). */
  method?: TdeeMethod | null;
  /** Manual activity level for the standard method (null = suggestion). */
  standardActivity?: StandardActivity | null;
  occupation?: OccupationType | null;
  /**
   * What the person does now, by session type (Forge estimate). `undefined`: built from
   * `trainingDaysPerWeek` × `sessionMinutes` as weight training; `null`: not known.
   */
  current?: CurrentActivity | null;
  /** Under "Not sure" about steps, the daily-life level picked instead. */
  notSureLevel?: StandardActivity | null;
  stepsFromDevice?: boolean;
  /** The person's edited assumptions ("Adjust assumptions"). */
  overrides?: AssumptionOverrides | null;
}

export interface MaintenanceEstimate {
  method: TdeeMethod;
  /** Maintenance from the chosen method (exact; round for display). */
  tdee: number;
  bmr: number;
  bmrMethod: BmrMethod;
  /** Maintenance ÷ resting energy. */
  pal: number;
  /** Always computed, so the methods can be compared. */
  standard: StandardEstimate;
  advanced: TdeeBreakdown;
  /** The Forge estimate (null only when the measurements are impossible). */
  forge: ForgeEstimate | null;
}

/** Current activity for the Forge estimate from a maintenance input (see `MaintenanceInput.current`). */
export function currentActivityOf(i: Pick<MaintenanceInput, 'current' | 'trainingDaysPerWeek' | 'sessionMinutes'>): CurrentActivity | null {
  if (i.current !== undefined) return i.current;
  return legacyCurrentActivity(i.trainingDaysPerWeek, i.sessionMinutes);
}

/** Forge estimate from a maintenance input. */
export function forgeOf(i: MaintenanceInput): ForgeEstimate | null {
  return forgeEstimate({
    sex: i.sex,
    weightKg: i.weightKg,
    heightCm: i.heightCm,
    age: i.age,
    bodyFatPct: i.bodyFatPct,
    occupation: i.occupation ?? null,
    occupationFallback: i.activity ? ACTIVITY_LEVEL_OCCUPATION[i.activity] : null,
    avgSteps: i.avgSteps,
    stepsFromDevice: i.stepsFromDevice,
    notSureLevel: i.notSureLevel,
    current: currentActivityOf(i),
    overrides: i.overrides,
  });
}

const activityInputOf = (i: MaintenanceInput): ActivityInput => ({
  sessionsPerWeek: i.trainingDaysPerWeek,
  sessionMinutes: i.sessionMinutes,
  intensity: i.intensity,
  occupation: i.occupation,
  activityLevel: i.activity,
  avgSteps: i.avgSteps,
});

/** Standard estimate: resting energy × the multiplier (suggested, or the person's own choice). */
export function estimateStandard(i: MaintenanceInput): StandardEstimate {
  const b = bmr(i);
  const suggestion = suggestActivity(activityInputOf(i));
  const level = i.standardActivity ?? suggestion.level;
  const multiplier = STANDARD_MULTIPLIER[level];
  return { bmr: b.kcal, bmrMethod: b.method, level, multiplier, levelSource: i.standardActivity ? 'manual' : 'suggested', suggestion, tdee: b.kcal * multiplier };
}

/** Maintenance by the chosen method, with the others alongside for comparison. */
export function estimateMaintenance(i: MaintenanceInput): MaintenanceEstimate {
  const current = currentActivityOf(i);
  // The standard and detailed methods only know one kind of session: all current sessions, at their average length.
  const sessions = current ? current.sessions.reduce((t, s) => t + s.perWeek, 0) : 0;
  const minutes = sessions > 0 && current ? current.sessions.reduce((t, s) => t + s.perWeek * s.minutes, 0) / sessions : i.sessionMinutes;
  const legacy: MaintenanceInput = { ...i, trainingDaysPerWeek: sessions, sessionMinutes: minutes };
  const standard = estimateStandard(legacy);
  // The work day, when answered, sets everyday movement too, so both methods read the same answer.
  const advanced = estimateTdee(i.occupation ? { ...legacy, activity: OCCUPATION_ACTIVITY_LEVEL[i.occupation] } : legacy);
  const forge = forgeOf({ ...i, current });
  const method: TdeeMethod = i.method === 'standard' ? 'standard' : i.method === 'advanced' ? 'advanced' : forge ? 'forge' : 'standard';
  const tdee = method === 'advanced' ? advanced.tdee : method === 'forge' && forge ? forge.tdee : standard.tdee;
  const rmr = method === 'forge' && forge ? forge.rmr : standard.bmr;
  return { method, tdee, bmr: rmr, bmrMethod: method === 'forge' && forge ? forge.rmrMethod : standard.bmrMethod, pal: rmr > 0 ? tdee / rmr : 0, standard, advanced, forge };
}

// ───────────────────────── What-if ─────────────────────────

/** A change to try in a what-if (current activity stays as it is). */
export type WhatIfChange = Partial<Pick<MaintenanceInput, 'avgSteps' | 'trainingDaysPerWeek' | 'sessionMinutes' | 'activity' | 'intensity' | 'occupation' | 'current'>>;

export interface WhatIfResult {
  base: TdeeBreakdown;
  scenario: TdeeBreakdown;
  /** Scenario maintenance minus current maintenance, kcal/day. */
  delta: number;
}

/** Advanced-method what-if ("what if I walked 8,000 steps?"). Pure: nothing is changed. */
export function whatIf(input: Readonly<TdeeInput>, change: Readonly<WhatIfChange>): WhatIfResult {
  const base = estimateTdee(input);
  const scenario = estimateTdee({ ...input, ...change });
  return { base, scenario, delta: scenario.tdee - base.tdee };
}

export interface MaintenanceWhatIf {
  base: MaintenanceEstimate;
  scenario: MaintenanceEstimate;
  delta: number;
}

/**
 * What-if for either method. With the standard method a manual activity level stays as chosen;
 * a suggested level is re-suggested for the scenario. Never used for targets.
 */
export function whatIfMaintenance(input: Readonly<MaintenanceInput>, change: Readonly<WhatIfChange>): MaintenanceWhatIf {
  const base = estimateMaintenance(input);
  const scenario = estimateMaintenance({ ...input, ...change });
  return { base, scenario, delta: scenario.tdee - base.tdee };
}

/** Physical activity level (maintenance ÷ resting energy), for comparisons with reference values. */
export const physicalActivityLevel = (t: Pick<TdeeBreakdown, 'tdee' | 'bmr'>): number => (t.bmr > 0 ? t.tdee / t.bmr : 0);
