/**
 * Who Forge's nutrition targets are for, and the limits it keeps (1.6, audit NC-15, NC-16, NC-20).
 *
 * - Under 18: maintenance only (no deficits); growing bodies need more, so Forge suggests a
 *   doctor or dietitian.
 * - Adults with a BMI under 18.5, or a target weight under BMI 18.5: no fat-loss strategies or
 *   targets.
 * - Pregnancy, breastfeeding and eating disorders are not covered; the app says so where it
 *   matters.
 *
 * Projections widen with the horizon: the further ahead, the less certain.
 *
 * Pure: no database, no UI.
 */
import { addDays, type DayKey } from '../dates';
import { ADULT_AGE, bmiOf, KCAL_PER_KG, UNDERWEIGHT_BMI } from './targets';

export const COVERAGE_NOTE =
  'Forge’s targets aren’t designed for pregnancy, breastfeeding or eating disorders. If any of these applies to you, please plan your eating with a doctor or dietitian.';

export const PROFESSIONAL_NOTE = 'This is general information, not medical advice.';

export type SafetyReason = 'under_18' | 'underweight' | null;

export interface NutritionSafety {
  /** Fat-loss strategies (deficits) can be offered. */
  allowDeficit: boolean;
  reason: SafetyReason;
  /** Supportive message to show instead of fat-loss options. */
  message: string | null;
}

/** Whether deficits can be offered to this person (age and current BMI). */
export function nutritionSafety(i: { age: number | null | undefined; weightKg: number | null | undefined; heightCm: number | null | undefined }): NutritionSafety {
  if (i.age != null && Number.isFinite(i.age) && i.age < ADULT_AGE)
    return {
      allowDeficit: false,
      reason: 'under_18',
      message: 'Under 18, Forge sets calories at maintenance only: growing bodies need enough energy. For weight goals, a doctor or dietitian can help.',
    };
  const bmi = i.weightKg != null && i.heightCm != null ? bmiOf(i.weightKg, i.heightCm) : null;
  if (bmi != null && bmi < UNDERWEIGHT_BMI)
    return {
      allowDeficit: false,
      reason: 'underweight',
      message: 'Your weight is already in the underweight range for your height, so Forge won’t suggest eating less. If you’d like support with your weight, a doctor or dietitian can help.',
    };
  return { allowDeficit: true, reason: null, message: null };
}

/** Lowest target weight Forge accepts for a height (BMI 18.5), kg. */
export const minTargetWeightKg = (heightCm: number): number => UNDERWEIGHT_BMI * (heightCm / 100) ** 2;

/**
 * A target weight Forge won't set: under BMI 18.5 for the height, or any loss target under 18.
 * Returns the supportive message, or null when it's fine.
 */
export function targetWeightIssue(i: { targetKg: number | null | undefined; heightCm: number | null | undefined; age?: number | null; currentKg?: number | null }): string | null {
  if (i.targetKg == null || !Number.isFinite(i.targetKg)) return null;
  if (i.age != null && i.age < ADULT_AGE && i.currentKg != null && i.targetKg < i.currentKg)
    return 'Under 18, Forge doesn’t set weight-loss targets. A doctor or dietitian can help with weight goals.';
  if (i.heightCm == null || !Number.isFinite(i.heightCm) || i.heightCm <= 0) return null;
  const bmi = bmiOf(i.targetKg, i.heightCm);
  if (bmi != null && bmi < UNDERWEIGHT_BMI)
    return 'That weight would be in the underweight range for your height, so Forge can’t set it as a target. If you’re unsure what’s healthy for you, a doctor or dietitian can help.';
  return null;
}

// ───────────────────────── Projections ─────────────────────────

export const Z80 = 1.2816;

/**
 * Weight-trend noise added to every projected point (kg SD, engineering default): day-to-day
 * water and gut contents move a trend by roughly this much.
 */
export const TREND_NOISE_KG = 0.4;
/**
 * Extra rate uncertainty per week of horizon (fraction of the rate, engineering default):
 * expenditure falls as weight falls (and rises with gain), and habits drift.
 */
export const DRIFT_PER_WEEK = 0.02;

export interface ProjectionPoint {
  week: number;
  date: DayKey;
  kg: number;
  low: number;
  high: number;
}

/**
 * Weight projected from an expenditure estimate and a calorie target: rate = (target −
 * expenditure) × 7 ÷ 7,700 kg a week. The 80 % band combines the estimate's uncertainty (its SD
 * carried into the rate, growing with time), trend noise and drift, so it widens with the horizon.
 */
export function projectWeight(i: { from: DayKey; startKg: number; targetKcal: number; expenditure: number; expenditureSd: number; weeks: number }): ProjectionPoint[] {
  const rate = ((i.targetKcal - i.expenditure) * 7) / KCAL_PER_KG;
  const rateSd = (Math.max(0, i.expenditureSd) * 7) / KCAL_PER_KG;
  const out: ProjectionPoint[] = [];
  for (let w = 0; w <= Math.max(0, Math.round(i.weeks)); w++) {
    const kg = i.startKg + rate * w;
    const drift = DRIFT_PER_WEEK * Math.abs(rate) * w * w;
    const sd = Math.sqrt((rateSd * w) ** 2 + (w > 0 ? TREND_NOISE_KG ** 2 : 0) + drift ** 2);
    out.push({ week: w, date: addDays(i.from, w * 7), kg, low: kg - Z80 * sd, high: kg + Z80 * sd });
  }
  return out;
}

/**
 * When the goal weight might be reached, from an adaptive (or formula) expenditure: the rate at
 * the estimate ± its 80 % interval. `latest` is null when the slow end isn't moving toward the
 * goal (Forge can't say). Null when the target doesn't move toward the goal at all.
 */
export function projectGoalFromEstimate(i: { from: DayKey; currentKg: number; goalKg: number; targetKcal: number; expenditure: number; expenditureSd: number }): { earliest: DayKey; latest: DayKey | null; weeks: number; kgPerWeek: number } | null {
  const diff = i.goalKg - i.currentKg;
  if (diff === 0) return null;
  const rateAt = (e: number) => ((i.targetKcal - e) * 7) / KCAL_PER_KG;
  const rate = rateAt(i.expenditure);
  if (Math.sign(rate) !== Math.sign(diff) || Math.abs(rate) < 0.02) return null;
  const half = Z80 * Math.max(0, i.expenditureSd);
  const fastRate = rateAt(diff < 0 ? i.expenditure + half : i.expenditure - half);
  const slowRate = rateAt(diff < 0 ? i.expenditure - half : i.expenditure + half);
  const weeks = diff / rate;
  if (weeks > 260) return null;
  const earliest = addDays(i.from, Math.round((diff / fastRate) * 7));
  const slowOk = Math.sign(slowRate) === Math.sign(diff) && Math.abs(slowRate) >= 0.02 && diff / slowRate <= 260;
  return { earliest, latest: slowOk ? addDays(i.from, Math.round((diff / slowRate) * 7)) : null, weeks, kgPerWeek: rate };
}
