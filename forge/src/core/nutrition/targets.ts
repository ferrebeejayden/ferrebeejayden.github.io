import type { FitnessGoal, Sex } from '../types';

export type CalorieStrategy = 'maintenance' | 'mild_deficit' | 'moderate_deficit' | 'lean_bulk' | 'recomp' | 'custom';

export const STRATEGY_LABELS: Record<CalorieStrategy, { label: string; hint: string }> = {
  maintenance: { label: 'Maintenance', hint: 'Eat at estimated maintenance' },
  mild_deficit: { label: 'Mild fat loss', hint: '≈200 kcal below maintenance' },
  moderate_deficit: { label: 'Moderate fat loss', hint: '≈500 kcal below maintenance' },
  lean_bulk: { label: 'Lean bulk', hint: '≈150–300 kcal above maintenance' },
  recomp: { label: 'Body recomposition', hint: 'Slightly below maintenance, high protein' },
  custom: { label: 'Custom', hint: 'Set your own adjustment' },
};

export const STRATEGY_ADJUST: Record<Exclude<CalorieStrategy, 'custom'>, number> = {
  maintenance: 0,
  mild_deficit: -200,
  moderate_deficit: -500,
  lean_bulk: 250,
  recomp: -100,
};

export function defaultStrategyForGoal(goal: FitnessGoal): CalorieStrategy {
  switch (goal) {
    case 'fat_loss':
      return 'moderate_deficit';
    case 'muscle_building':
      return 'lean_bulk';
    case 'recomposition':
      return 'recomp';
    case 'strength':
    case 'athletic':
    case 'endurance':
    case 'maintenance':
    case 'general_health':
      return 'maintenance';
  }
}

export interface CalorieTargetInput {
  tdee: number;
  bmr: number;
  sex: Sex;
  weightKg: number;
  strategy: CalorieStrategy;
  customAdjust?: number | null;
}

export interface CalorieTarget {
  kcal: number;
  adjustment: number;
  /** Projected weekly weight change in kg (negative = loss). Simplified 7,700 kcal/kg. */
  projectedKgPerWeek: number;
  warnings: string[];
}

export const KCAL_PER_KG = 7700;
export const MIN_KCAL: Record<Sex, number> = { female: 1200, male: 1500 };
export const MAX_DEFICIT_FRACTION = 0.25;
export const MAX_LOSS_PCT_PER_WEEK = 1.0;
export const MAX_SURPLUS = 500;

/** Applies the strategy and enforces safety limits. Never returns an extreme target. */
export function calorieTarget(i: CalorieTargetInput): CalorieTarget {
  const warnings: string[] = [];
  let adj = i.strategy === 'custom' ? i.customAdjust ?? 0 : STRATEGY_ADJUST[i.strategy];
  if (adj < 0) {
    const maxByFraction = i.tdee * MAX_DEFICIT_FRACTION;
    const maxByRate = (i.weightKg * (MAX_LOSS_PCT_PER_WEEK / 100) * KCAL_PER_KG) / 7;
    const maxDeficit = Math.min(maxByFraction, maxByRate);
    if (-adj > maxDeficit) {
      adj = -Math.floor(maxDeficit / 10) * 10;
      warnings.push(`Deficit limited to ${-adj} kcal/day (max 25% of maintenance and ~1% of bodyweight per week).`);
    }
  } else if (adj > MAX_SURPLUS) {
    adj = MAX_SURPLUS;
    warnings.push(`Surplus limited to ${MAX_SURPLUS} kcal/day — larger surpluses mostly add fat.`);
  }
  let kcal = i.tdee + adj;
  const floor = Math.max(MIN_KCAL[i.sex], Math.round(i.bmr));
  if (kcal < floor) {
    kcal = floor;
    warnings.push(`Target raised to ${floor} kcal — we don't recommend eating below your estimated resting needs without medical supervision.`);
  }
  kcal = Math.round(kcal / 10) * 10;
  return { kcal, adjustment: kcal - Math.round(i.tdee), projectedKgPerWeek: ((kcal - i.tdee) * 7) / KCAL_PER_KG, warnings };
}

export interface MacroInput {
  kcal: number;
  weightKg: number;
  heightCm: number;
  goal: FitnessGoal;
  bodyFatPct?: number | null;
}

export interface MacroTargets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  notes: string[];
}

export const PROTEIN_G_PER_KG: Record<FitnessGoal, number> = {
  fat_loss: 2.0,
  muscle_building: 1.8,
  recomposition: 2.0,
  maintenance: 1.6,
  strength: 1.8,
  athletic: 1.7,
  general_health: 1.4,
  endurance: 1.6,
};

/**
 * Protein by goal (g/kg of a reference weight that avoids inflating targets at high body
 * fat), fat ≈ 0.8 g/kg with a 20 % energy floor, carbs fill the rest, fiber 14 g/1,000 kcal.
 */
export function macroTargets(i: MacroInput): MacroTargets {
  const notes: string[] = [];
  const h = i.heightCm / 100;
  const bmi = i.weightKg / (h * h);
  let refKg = i.weightKg;
  if (i.bodyFatPct != null && i.bodyFatPct > 0) {
    // Lean mass at a healthy ~15 % (normalises for very high or very low body fat).
    refKg = Math.min(i.weightKg, (i.weightKg * (1 - i.bodyFatPct / 100)) / 0.85);
  } else if (bmi > 30) {
    refKg = 25 * h * h;
    notes.push('Protein is based on a reference weight (BMI 25) rather than total bodyweight.');
  }
  let protein = Math.round(PROTEIN_G_PER_KG[i.goal] * refKg);
  let fat = Math.round(Math.max(0.8 * i.weightKg, (i.kcal * 0.2) / 9));
  let carbs = Math.round((i.kcal - protein * 4 - fat * 9) / 4);
  if (carbs < 50) {
    // Low-calorie targets: trim fat toward 0.5 g/kg before going very low carb.
    const minFat = Math.round(Math.max(0.5 * i.weightKg, (i.kcal * 0.2) / 9));
    fat = Math.max(minFat, fat - Math.ceil((50 - carbs) * 4 / 9));
    carbs = Math.max(0, Math.round((i.kcal - protein * 4 - fat * 9) / 4));
  }
  if (carbs < 0) {
    protein = Math.max(0, Math.round((i.kcal - fat * 9) / 4));
    carbs = 0;
  }
  const fiber = Math.round((i.kcal / 1000) * 14);
  return { kcal: i.kcal, protein, carbs, fat, fiber, notes };
}

/**
 * Training/rest day split that preserves the weekly average. `shift` kcal is moved to
 * training days (mostly as carbohydrate).
 */
export function trainingRestSplit(m: MacroTargets, trainingDays: number, shift = 200): { training: MacroTargets; rest: MacroTargets } {
  const td = Math.min(7, Math.max(0, trainingDays));
  if (td === 0 || td === 7 || shift === 0) return { training: m, rest: m };
  const restDays = 7 - td;
  const restShift = (shift * td) / restDays;
  const mk = (delta: number): MacroTargets => {
    const kcal = Math.round((m.kcal + delta) / 10) * 10;
    const carbs = Math.max(0, Math.round(m.carbs + (kcal - m.kcal) / 4));
    return { ...m, kcal, carbs, fiber: Math.round((kcal / 1000) * 14) };
  };
  return { training: mk(shift), rest: mk(-restShift) };
}

export function macroKcal(p: number, c: number, f: number): number {
  return p * 4 + c * 4 + f * 9;
}
