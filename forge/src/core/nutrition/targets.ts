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
    case 'cardio_fitness':
    case 'mobility':
    case 'recovery':
    case 'habits':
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
  /** The adjustment the strategy asked for, before safety limits. */
  requestedAdjustment: number;
  /** Lowest target Forge suggests: max(1,200 female / 1,500 male, estimated BMR). */
  floor: number;
  /** Largest deficit allowed: min(25 % of maintenance, ≈1 % of body weight a week). */
  maxDeficit: number;
  /** Which safety rules changed the number (for explanations). */
  limits: ('deficit_cap' | 'surplus_cap' | 'floor' | 'no_deficit_room')[];
}

export const KCAL_PER_KG = 7700;
export const MIN_KCAL: Record<Sex, number> = { female: 1200, male: 1500 };
export const MAX_DEFICIT_FRACTION = 0.25;
export const MAX_LOSS_PCT_PER_WEEK = 1.0;
export const MAX_SURPLUS = 500;

/** Lowest target Forge recommends: the 1,200 / 1,500 kcal minimum or estimated resting needs, whichever is higher. */
export const calorieFloor = (sex: Sex, bmr: number): number => Math.max(MIN_KCAL[sex], Math.round(Number.isFinite(bmr) ? bmr : 0));

/** Largest daily deficit Forge allows: 25 % of maintenance and ≈1 % of body weight per week, whichever is smaller. */
export function maxDeficitFor(tdee: number, weightKg: number): number {
  const byFraction = tdee * MAX_DEFICIT_FRACTION;
  const byRate = (weightKg * (MAX_LOSS_PCT_PER_WEEK / 100) * KCAL_PER_KG) / 7;
  return Math.max(0, Math.min(byFraction, byRate));
}

/** Applies the strategy and enforces safety limits. Never returns an extreme target. */
export function calorieTarget(i: CalorieTargetInput): CalorieTarget {
  const warnings: string[] = [];
  const limits: CalorieTarget['limits'] = [];
  const requested = i.strategy === 'custom' ? (i.customAdjust ?? 0) : STRATEGY_ADJUST[i.strategy];
  let adj = requested;
  const maxDeficit = maxDeficitFor(i.tdee, i.weightKg);
  if (adj < 0) {
    if (-adj > maxDeficit) {
      adj = -Math.floor(maxDeficit / 10) * 10;
      limits.push('deficit_cap');
      warnings.push(`Deficit limited to ${-adj} kcal/day (max 25% of maintenance and ~1% of bodyweight per week).`);
    }
  } else if (adj > MAX_SURPLUS) {
    adj = MAX_SURPLUS;
    limits.push('surplus_cap');
    warnings.push(`Surplus limited to ${MAX_SURPLUS} kcal/day — larger surpluses mostly add fat.`);
  }
  let kcal = Math.round((i.tdee + adj) / 10) * 10;
  const floor = calorieFloor(i.sex, i.bmr);
  if (kcal < floor) {
    if (requested < 0 && floor > i.tdee) {
      // A fat-loss goal must never turn into a surplus: stay at maintenance instead.
      kcal = Math.round(i.tdee / 10) * 10;
      limits.push('no_deficit_room');
      warnings.push(
        `Your estimated maintenance (${Math.round(i.tdee)} kcal) is already below the lowest target Forge suggests (${floor} kcal), so the target stays at maintenance. Talk to a healthcare professional before eating less.`,
      );
    } else {
      kcal = Math.ceil(floor / 10) * 10;
      limits.push('floor');
      warnings.push(`Target raised to ${kcal} kcal — we don't recommend eating below your estimated resting needs without medical supervision.`);
    }
  }
  return { kcal, adjustment: kcal - Math.round(i.tdee), projectedKgPerWeek: ((kcal - i.tdee) * 7) / KCAL_PER_KG, warnings, requestedAdjustment: requested, floor, maxDeficit, limits };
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
  /** How the numbers were derived (for plain-language explanations). */
  basis?: MacroBasis;
}

export interface MacroBasis {
  /** Weight protein and fat are scaled by. */
  refKg: number;
  refReason: 'body_weight' | 'lean_mass' | 'bmi_25';
  proteinPerKg: number;
  /** Fat grams per kg of the reference weight actually used (0.8, or less when trimmed). */
  fatPerKg: number;
  /** Fat grams that make up 20 % of calories (the fat floor). */
  fatFloorG: number;
  /** Fat was trimmed toward 0.5 g/kg so carbs don't drop below 50 g. */
  fatTrimmed: boolean;
  /** Protein was reduced because calories couldn't cover it (very low targets). */
  proteinReduced: boolean;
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
  cardio_fitness: 1.6,
  mobility: 1.4,
  recovery: 1.6,
  habits: 1.4,
};

/**
 * Protein by goal (g/kg of a reference weight that avoids inflating targets at high body
 * fat), fat ≈ 0.8 g/kg of the same reference weight with a 20 % energy floor, carbs fill the
 * rest, fiber 14 g/1,000 kcal.
 */
export function macroTargets(i: MacroInput): MacroTargets {
  const notes: string[] = [];
  const h = i.heightCm / 100;
  const bmi = i.weightKg / (h * h);
  let refKg = i.weightKg;
  let refReason: MacroBasis['refReason'] = 'body_weight';
  if (i.bodyFatPct != null && i.bodyFatPct > 0) {
    // Lean mass at a healthy ~15 % (normalises for very high or very low body fat).
    const lean = (i.weightKg * (1 - i.bodyFatPct / 100)) / 0.85;
    if (lean < i.weightKg) {
      refKg = lean;
      refReason = 'lean_mass';
    }
  } else if (bmi > 30) {
    refKg = 25 * h * h;
    refReason = 'bmi_25';
    notes.push('Protein is based on a reference weight (BMI 25) rather than total bodyweight.');
  }
  const proteinPerKg = PROTEIN_G_PER_KG[i.goal];
  let protein = Math.round(proteinPerKg * refKg);
  const fatFloorG = (i.kcal * 0.2) / 9;
  let fat = Math.round(Math.max(0.8 * refKg, fatFloorG));
  let carbs = Math.round((i.kcal - protein * 4 - fat * 9) / 4);
  let fatTrimmed = false;
  let proteinReduced = false;
  if (carbs < 50) {
    // Low-calorie targets: trim fat toward 0.5 g/kg before going very low carb.
    const minFat = Math.round(Math.max(0.5 * refKg, fatFloorG));
    const trimmed = Math.max(minFat, fat - Math.ceil(((50 - carbs) * 4) / 9));
    fatTrimmed = trimmed < fat;
    fat = trimmed;
    carbs = Math.round((i.kcal - protein * 4 - fat * 9) / 4);
  }
  if (carbs < 0) {
    protein = Math.max(0, Math.round((i.kcal - fat * 9) / 4));
    proteinReduced = true;
    carbs = 0;
  }
  const fiber = Math.round((i.kcal / 1000) * 14);
  return { kcal: i.kcal, protein, carbs, fat, fiber, notes, basis: { refKg, refReason, proteinPerKg, fatPerKg: refKg > 0 ? fat / refKg : 0, fatFloorG, fatTrimmed, proteinReduced } };
}

/**
 * Training/rest day split that preserves the weekly average. `shift` kcal is moved to
 * training days (mostly as carbohydrate). With `floorKcal`, the shift is reduced so rest days
 * never drop below the calorie floor (and rest-day carbs never go negative).
 */
export function trainingRestSplit(m: MacroTargets, trainingDays: number, shift = 200, floorKcal = 0): { training: MacroTargets; rest: MacroTargets; shift: number } {
  const td = Math.min(7, Math.max(0, Math.round(trainingDays)));
  if (td === 0 || td === 7 || !(shift > 0)) return { training: m, rest: m, shift: 0 };
  const restDays = 7 - td;
  // Largest shift that keeps rest days at/above the floor and their carbs ≥ 0.
  const maxRestCut = Math.max(0, Math.min(floorKcal > 0 ? m.kcal - floorKcal : Infinity, m.carbs * 4));
  const used = Math.max(0, Math.min(shift, Math.floor((maxRestCut * restDays) / td / 10) * 10));
  if (used === 0) return { training: m, rest: m, shift: 0 };
  const restShift = (used * td) / restDays;
  const mk = (delta: number, round: (v: number) => number): MacroTargets => {
    const kcal = round((m.kcal + delta) / 10) * 10;
    const carbs = Math.max(0, Math.round(m.carbs + (kcal - m.kcal) / 4));
    return { ...m, kcal, carbs, fiber: Math.round((kcal / 1000) * 14) };
  };
  // Rest days round up so rounding can never push them under the floor.
  return { training: mk(used, Math.round), rest: mk(-restShift, Math.ceil), shift: used };
}

export function macroKcal(p: number, c: number, f: number): number {
  return p * 4 + c * 4 + f * 9;
}
