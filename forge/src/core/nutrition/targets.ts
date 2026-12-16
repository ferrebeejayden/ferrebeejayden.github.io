import { FITNESS_GOAL_LABELS, WEIGHT_GOALS, type FitnessGoal, type Sex } from '../types';

export type CalorieStrategy = 'maintenance' | 'mild_deficit' | 'moderate_deficit' | 'lean_bulk' | 'recomp' | 'custom';

export const STRATEGY_LABELS: Record<CalorieStrategy, { label: string; hint: string }> = {
  maintenance: { label: 'Maintenance', hint: 'Eat at estimated maintenance' },
  mild_deficit: { label: 'Mild fat loss', hint: '≈200 kcal below maintenance' },
  moderate_deficit: { label: 'Moderate fat loss', hint: '≈500 kcal below maintenance' },
  lean_bulk: { label: 'Lean bulk', hint: 'A small surplus, ≈250 kcal above maintenance' },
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

/** Calorie approach for a single goal (kept for callers that only know the primary goal). */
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

export interface GoalsStrategy {
  strategy: CalorieStrategy;
  /** Body-composition goals that set the direction (empty: none selected → maintenance). */
  drivenBy: FitnessGoal[];
}

/**
 * Calorie direction from ALL selected goals: it comes from the body-composition goals (fat
 * loss, muscle building, recomposition, maintenance), never from a health or performance goal.
 * Fat loss together with muscle building is a recomposition-style plan (a small deficit).
 * Otherwise the highest-ranked body-composition goal decides; with none, maintenance.
 */
export function defaultStrategyForGoals(goals: readonly FitnessGoal[]): GoalsStrategy {
  const body = goals.filter((g) => WEIGHT_GOALS.includes(g));
  if (body.includes('fat_loss') && body.includes('muscle_building')) return { strategy: 'recomp', drivenBy: ['fat_loss', 'muscle_building'] };
  if (!body.length) return { strategy: 'maintenance', drivenBy: [] };
  return { strategy: defaultStrategyForGoal(body[0]), drivenBy: [body[0]] };
}

export interface CalorieTargetInput {
  tdee: number;
  bmr: number;
  sex: Sex;
  weightKg: number;
  strategy: CalorieStrategy;
  customAdjust?: number | null;
  /** Age in years (under 18: no deficit). */
  age?: number | null;
  /** Height, for the underweight check (adult BMI under 18.5: no deficit). */
  heightCm?: number | null;
}

export interface CalorieTarget {
  kcal: number;
  adjustment: number;
  /** Projected weekly weight change in kg (negative = loss). Short-term 7,700 kcal/kg. */
  projectedKgPerWeek: number;
  warnings: string[];
  /** The adjustment the strategy asked for, before safety limits. */
  requestedAdjustment: number;
  /** Lowest target Forge suggests: max(1,200 female / 1,500 male, estimated resting energy). */
  floor: number;
  /** Largest deficit allowed: min(25 % of maintenance, ≈1 % of body weight a week). */
  maxDeficit: number;
  /** Which safety rules changed the number (for explanations). */
  limits: ('deficit_cap' | 'surplus_cap' | 'floor' | 'no_deficit_room' | 'under_18' | 'underweight')[];
  /**
   * Estimated maintenance is below the lowest target Forge suggests: the number is shown only
   * with "talk to a professional", never as a normal target (NC-16).
   */
  needsProfessional?: boolean;
}

/**
 * Energy per kg of weight change for SHORT-TERM estimates. It overstates long-term loss
 * (Hall et al. 2011; Thomas et al. 2013): expenditure falls as weight falls.
 */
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

/** BMI under this (adults) blocks fat-loss targets. */
export const UNDERWEIGHT_BMI = 18.5;
/** Under this age Forge suggests no deficit. */
export const ADULT_AGE = 18;

/** Body mass index, or null without a usable height. */
export const bmiOf = (weightKg: number, heightCm: number | null | undefined): number | null =>
  heightCm && heightCm > 0 && weightKg > 0 ? weightKg / (heightCm / 100) ** 2 : null;

/**
 * Applies the strategy and enforces safety limits. Never returns an extreme target:
 * - under 18: no deficit (growth needs energy; Forge suggests professional support);
 * - adults with a BMI under 18.5: no deficit;
 * - a deficit is capped at 25 % of maintenance and ~1 % of body weight a week, a surplus at 500;
 * - never below the floor; when maintenance itself is below the floor the result is flagged
 *   `needsProfessional` instead of being presented as a normal target.
 */
export function calorieTarget(i: CalorieTargetInput): CalorieTarget {
  const warnings: string[] = [];
  const limits: CalorieTarget['limits'] = [];
  const requested = i.strategy === 'custom' ? (i.customAdjust ?? 0) : STRATEGY_ADJUST[i.strategy];
  let adj = requested;
  const maxDeficit = maxDeficitFor(i.tdee, i.weightKg);
  const bmi = bmiOf(i.weightKg, i.heightCm);
  if (adj < 0 && i.age != null && i.age < ADULT_AGE) {
    adj = 0;
    limits.push('under_18');
    warnings.push('Under 18, Forge suggests eating at maintenance rather than a deficit: growing bodies need the energy. A doctor or dietitian can help with weight goals.');
  } else if (adj < 0 && bmi != null && bmi < UNDERWEIGHT_BMI) {
    adj = 0;
    limits.push('underweight');
    warnings.push(`Your BMI is about ${bmi.toFixed(1)}, below 18.5, so Forge doesn’t suggest losing weight. Eating at maintenance or a little more supports your health and training. A doctor or dietitian can help if you are worried about your weight.`);
  }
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
  let needsProfessional = false;
  if (floor > i.tdee) {
    // Maintenance itself is below the floor: no normal target exists (NC-16).
    needsProfessional = true;
    kcal = Math.round(i.tdee / 10) * 10;
    limits.push('no_deficit_room');
    warnings.push(
      `Your estimated maintenance (${Math.round(i.tdee)} kcal) is below the lowest target Forge suggests (${floor} kcal). That is unusual, so please talk to a doctor or dietitian before setting a target; Forge won’t suggest one.`,
    );
  } else if (kcal < floor) {
    kcal = Math.ceil(floor / 10) * 10;
    limits.push('floor');
    warnings.push(`Target raised to ${kcal} kcal — we don't recommend eating below your estimated resting needs without medical supervision.`);
  }
  return { kcal, adjustment: kcal - Math.round(i.tdee), projectedKgPerWeek: ((kcal - i.tdee) * 7) / KCAL_PER_KG, warnings, requestedAdjustment: requested, floor, maxDeficit, limits, needsProfessional };
}

// ───────────────────────── Macros (all selected goals) ─────────────────────────

export interface MacroInput {
  kcal: number;
  weightKg: number;
  heightCm: number;
  /** Primary goal (older callers pass only this). */
  goal: FitnessGoal;
  /** Every selected goal, primary first (default: [goal]). Protein and carbs consider all of them. */
  goals?: readonly FitnessGoal[];
  bodyFatPct?: number | null;
  /** Resistance trains now or plans to (default true: Forge plans lifting). */
  resistanceTraining?: boolean;
  /** Daily adjustment vs maintenance (negative = deficit). Lifters in a deficit get more protein. */
  adjustment?: number | null;
  /** Training minutes a week now (general athletic carbs scale with it; null = unknown). */
  weeklyTrainingMinutes?: number | null;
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

export type CarbBasis = 'training' | 'endurance' | 'athletic' | 'energy_share';

export interface MacroBasis {
  /** Weight protein, fat floor and carb ranges are scaled by. */
  refKg: number;
  refReason: 'body_weight' | 'lean_mass' | 'adjusted_weight';
  proteinPerKg: number;
  /** The goal whose need set protein (the highest of all selected goals). */
  proteinGoal: FitnessGoal;
  /** Protein was raised to 2.0 g/kg because a lifter is in a calorie deficit. */
  proteinForDeficit: boolean;
  /** Fat grams per kg of the reference weight. */
  fatPerKg: number;
  /** Share of calories from fat (0–1). */
  fatPct: number;
  /** Fat floor: the higher of 20 % of calories and 0.5 g/kg. */
  fatFloorG: number;
  /** Fat ceiling: 35 % of calories. */
  fatCeilingG: number;
  /** Goal-appropriate carbohydrate range, grams. */
  carbRange: { low: number; high: number; perKg: readonly [number, number] | null; basis: CarbBasis; goal: FitnessGoal | null };
  carbsPerKg: number;
  /** Carbs above the range moved to fat, or fat lowered so carbs reach the range. */
  rebalanced: 'carbs_to_fat' | 'fat_to_carbs' | null;
  /** Carbs still outside the range (very high or low calorie targets). */
  carbsOutOfRange: 'above' | 'below' | null;
  /** Fat was lowered toward its floor (kept for older explanations). */
  fatTrimmed: boolean;
  /** Protein was reduced because calories couldn't cover it (very low targets). */
  proteinReduced: boolean;
  /** Fiber was held at a quarter of carbs (fiber is part of carbohydrate). */
  fiberCapped?: boolean;
}

/** Protein, g/kg of reference weight a day, for people who resistance train. */
export const PROTEIN_G_PER_KG: Record<FitnessGoal, number> = {
  fat_loss: 2.0,
  muscle_building: 1.8,
  recomposition: 2.0,
  maintenance: 1.6,
  strength: 1.6,
  athletic: 1.6,
  general_health: 1.6,
  endurance: 1.6,
  cardio_fitness: 1.6,
  mobility: 1.6,
  recovery: 1.6,
  habits: 1.6,
};

/** Protein, g/kg a day, without resistance training (still above the 0.8 g/kg RDA). */
export const PROTEIN_G_PER_KG_NO_LIFTING: Record<FitnessGoal, number> = {
  fat_loss: 1.6,
  muscle_building: 1.8,
  recomposition: 2.0,
  maintenance: 1.2,
  strength: 1.6,
  athletic: 1.6,
  general_health: 1.2,
  endurance: 1.6,
  cardio_fitness: 1.4,
  mobility: 1.2,
  recovery: 1.2,
  habits: 1.2,
};

/** In a calorie deficit, lifters get at least this much (Helms 2014; Jäger 2017). */
export const DEFICIT_PROTEIN_G_PER_KG = 2.0;

/** Carbohydrate ranges, g/kg a day (Thomas, Erdman & Burke 2016, not re-verified; Iraki et al. 2019). */
export const CARB_G_PER_KG = { training: [3, 5], endurance: [5, 7], athletic: [4, 6] } as const;

/** Goals whose training needs the higher endurance carbohydrate range. General athletic is not endurance (NC-11). */
const ENDURANCE_CARB_GOALS: readonly FitnessGoal[] = ['endurance'];

/**
 * General athletic carbs: 4–6 g/kg, the one-gram band moving up with weekly training minutes
 * (120 min or less → 4–5 g/kg, 600 min or more → 5–6 g/kg; unknown → the whole 4–6). An
 * engineering default inside the audit's 4–6 g/kg.
 */
export function athleticCarbRange(weeklyMinutes: number | null | undefined): readonly [number, number] {
  if (weeklyMinutes == null || !Number.isFinite(weeklyMinutes)) return CARB_G_PER_KG.athletic;
  const t = Math.max(0, Math.min(1, (weeklyMinutes - 120) / 480));
  return [4 + t, 5 + t];
}

/** General athletic keeps fat at 25 % of calories or more (NC-11). */
export const ATHLETIC_FAT_MIN_PCT = 0.25;

/** Fat: default 25 % of calories, kept between max(20 %, 0.5 g/kg) and 35 %. */
export const FAT_DEFAULT_PCT = 0.25;
export const FAT_MIN_PCT = 0.2;
export const FAT_MAX_PCT = 0.35;
export const FAT_MIN_G_PER_KG = 0.5;

/** Fiber: 14 g per 1,000 kcal (IOM 2005 adequate intake basis; Dietary Guidelines). */
export const FIBER_G_PER_1000_KCAL = 14;
/** Fiber is part of carbohydrate: never more than a quarter of it (NC-13). */
export const FIBER_MAX_SHARE_OF_CARBS = 0.25;
/** 14 g per 1,000 kcal, and no more than a quarter of carbs when carbs are given. */
export const fiberForKcal = (kcal: number, carbs?: number | null): number => {
  const byKcal = Math.round((kcal / 1000) * FIBER_G_PER_1000_KCAL);
  return carbs != null && Number.isFinite(carbs) ? Math.min(byKcal, Math.floor(Math.max(0, carbs) * FIBER_MAX_SHARE_OF_CARBS)) : byKcal;
};

/** Carbohydrate RDA for adults (IOM 2005). */
export const CARB_RDA_G = 130;

/**
 * Reference weight for protein and g/kg ranges:
 * - body fat known and above 15 %: lean mass at a typical 15 % (lean ÷ 0.85);
 * - otherwise, BMI 30 or more: adjusted body weight, ideal (BMI 25) + 0.25 × (actual − ideal)
 *   (Joslin 2018 guideline for adults with obesity);
 * - else body weight.
 */
export function referenceWeight(weightKg: number, heightCm: number, bodyFatPct?: number | null): { refKg: number; refReason: MacroBasis['refReason'] } {
  const h = heightCm / 100;
  if (bodyFatPct != null && bodyFatPct > 0 && bodyFatPct < 70) {
    const lean = (weightKg * (1 - bodyFatPct / 100)) / 0.85;
    if (lean < weightKg) return { refKg: lean, refReason: 'lean_mass' };
    return { refKg: weightKg, refReason: 'body_weight' };
  }
  const bmi = h > 0 ? weightKg / (h * h) : 0;
  if (bmi >= 30) {
    const ideal = 25 * h * h;
    return { refKg: ideal + 0.25 * (weightKg - ideal), refReason: 'adjusted_weight' };
  }
  return { refKg: weightKg, refReason: 'body_weight' };
}

/** Protein need of one goal (g/kg of reference weight). */
export function proteinPerKgFor(goal: FitnessGoal, resistanceTraining = true, deficit = false): number {
  const base = resistanceTraining ? PROTEIN_G_PER_KG[goal] : PROTEIN_G_PER_KG_NO_LIFTING[goal];
  return resistanceTraining && deficit ? Math.max(base, DEFICIT_PROTEIN_G_PER_KG) : base;
}

const GOAL_RANK_BODY: readonly FitnessGoal[] = ['fat_loss', 'muscle_building', 'recomposition'];
const GOAL_RANK_PERFORMANCE: readonly FitnessGoal[] = ['strength', 'athletic', 'endurance', 'cardio_fitness'];

/** The highest protein need across all selected goals, and which goal set it. */
export function proteinForGoals(goals: readonly FitnessGoal[], resistanceTraining = true, deficit = false): { perKg: number; goal: FitnessGoal; forDeficit: boolean } {
  const list = goals.length ? goals : (['general_health'] as FitnessGoal[]);
  // Highest need without the deficit floor; on a tie the more specific goal names it
  // (body composition, then performance, then maintenance and health goals).
  const rank = (g: FitnessGoal) => (g === 'maintenance' ? 2 : GOAL_RANK_BODY.includes(g) ? 0 : GOAL_RANK_PERFORMANCE.includes(g) ? 1 : 3);
  let goal = list[0];
  let base = 0;
  for (const g of list) {
    const v = proteinPerKgFor(g, resistanceTraining, false);
    if (v > base + 1e-9 || (Math.abs(v - base) <= 1e-9 && rank(g) < rank(goal))) {
      base = v;
      goal = g;
    }
  }
  const perKg = resistanceTraining && deficit ? Math.max(base, DEFICIT_PROTEIN_G_PER_KG) : base;
  const forDeficit = perKg > base + 1e-9;
  // The deficit floor comes from the goal behind the deficit, when one is selected.
  if (forDeficit) goal = list.find((g) => g === 'fat_loss' || g === 'recomposition') ?? goal;
  return { perKg, goal, forDeficit };
}

/**
 * Goal-appropriate carbohydrate range in grams. Lifting goals: 3–5 g/kg; endurance or athletic
 * goals: 5–7 g/kg (about an hour a day of moderate training; more volume needs more, set it by
 * hand). No training and no performance goal: 45–65 % of calories (IOM AMDR), at least 130 g.
 */
export function carbRangeFor(goals: readonly FitnessGoal[], refKg: number, kcal: number, resistanceTraining = true, weeklyMinutes?: number | null): MacroBasis['carbRange'] {
  const endurance = goals.find((g) => ENDURANCE_CARB_GOALS.includes(g)) ?? null;
  if (endurance) return { low: CARB_G_PER_KG.endurance[0] * refKg, high: CARB_G_PER_KG.endurance[1] * refKg, perKg: CARB_G_PER_KG.endurance, basis: 'endurance', goal: endurance };
  if (goals.includes('athletic')) {
    const r = athleticCarbRange(weeklyMinutes);
    return { low: r[0] * refKg, high: r[1] * refKg, perKg: r, basis: 'athletic', goal: 'athletic' };
  }
  const performance = goals.find((g) => g === 'strength' || g === 'cardio_fitness' || g === 'muscle_building' || g === 'recomposition') ?? null;
  if (resistanceTraining || performance) return { low: CARB_G_PER_KG.training[0] * refKg, high: CARB_G_PER_KG.training[1] * refKg, perKg: CARB_G_PER_KG.training, basis: 'training', goal: performance };
  return { low: Math.max(CARB_RDA_G, (kcal * 0.45) / 4), high: (kcal * 0.65) / 4, perKg: null, basis: 'energy_share', goal: null };
}

const r = Math.round;

/**
 * Macros for a calorie target and ALL selected goals:
 *
 * 1. Protein = the highest need of any selected goal × reference weight (a lifter in a deficit
 *    gets at least 2.0 g/kg). A health or habit goal never lowers it.
 * 2. Fat = 25 % of calories, kept between max(20 %, 0.5 g/kg) and 35 % (AMDR 20–35 %).
 * 3. Carbohydrate = the remainder, kept inside the goal-appropriate range: carbs above the
 *    range move to fat (up to 35 %); carbs below it take fat down toward its floor. What is
 *    still outside the range stays as carbohydrate and is noted.
 * 4. Fiber = 14 g per 1,000 kcal. It is part of carbohydrate (total carbohydrate includes
 *    fiber, as in USDA data), so it doesn't add calories: kcal = 4P + 4C + 9F.
 */
export function macroTargets(i: MacroInput): MacroTargets {
  const notes: string[] = [];
  const goals = i.goals?.length ? [...i.goals] : [i.goal];
  const rt = i.resistanceTraining ?? true;
  const deficit = (i.adjustment ?? 0) <= -50;
  const { refKg, refReason } = referenceWeight(i.weightKg, i.heightCm, i.bodyFatPct);
  if (refReason === 'adjusted_weight') notes.push('Protein uses an adjusted body weight (BMI 30 or more), so it isn’t inflated by body fat.');
  const need = proteinForGoals(goals, rt, deficit);
  let protein = r(need.perKg * refKg);
  const kcal = i.kcal;
  const athletic = goals.includes('athletic') && !goals.some((g) => ENDURANCE_CARB_GOALS.includes(g));
  const fatFloorG = Math.max((kcal * (athletic ? ATHLETIC_FAT_MIN_PCT : FAT_MIN_PCT)) / 9, FAT_MIN_G_PER_KG * refKg);
  const fatCeilingG = Math.max(fatFloorG, (kcal * FAT_MAX_PCT) / 9);
  let fat = r(Math.min(fatCeilingG, Math.max(fatFloorG, (kcal * FAT_DEFAULT_PCT) / 9)));
  const carbsFor = (f: number) => r((kcal - protein * 4 - f * 9) / 4);
  let carbs = carbsFor(fat);
  const range = carbRangeFor(goals, refKg, kcal, rt, i.weeklyTrainingMinutes);
  let rebalanced: MacroBasis['rebalanced'] = null;
  if (carbs > range.high) {
    const moved = Math.min(r(fatCeilingG), r(fat + ((carbs - range.high) * 4) / 9));
    if (moved > fat) {
      fat = moved;
      carbs = carbsFor(fat);
      rebalanced = 'carbs_to_fat';
    }
  } else if (carbs < range.low) {
    const lowered = Math.max(Math.ceil(fatFloorG), r(fat - ((range.low - carbs) * 4) / 9));
    if (lowered < fat) {
      fat = lowered;
      carbs = carbsFor(fat);
      rebalanced = 'fat_to_carbs';
    }
  }
  let proteinReduced = false;
  if (carbs < 0) {
    protein = Math.max(0, r((kcal - fat * 9) / 4));
    proteinReduced = true;
    carbs = 0;
  }
  const carbsOutOfRange: MacroBasis['carbsOutOfRange'] = carbs > range.high + 2 ? 'above' : carbs < range.low - 2 ? 'below' : null;
  if (rebalanced === 'carbs_to_fat') notes.push('Carbs were kept within the range for your training; the extra calories went to fat.');
  if (carbsOutOfRange === 'above') notes.push('Carbs are above the usual range for your training. That is fine; you can move some to protein or fat.');
  if (carbsOutOfRange === 'below' && !proteinReduced) notes.push('Carbs are below the usual range for your training because the calorie target is low; training may feel harder.');
  if (proteinReduced) notes.push('Protein is limited because the calorie target is very low.');
  const fiber = fiberForKcal(kcal, carbs);
  const fiberCapped = fiber < fiberForKcal(kcal);
  if (fiberCapped) notes.push('Fiber is kept to a quarter of your carbs, because fiber is part of carbohydrate.');
  return {
    kcal,
    protein,
    carbs,
    fat,
    fiber,
    notes,
    basis: {
      refKg,
      refReason,
      proteinPerKg: need.perKg,
      proteinGoal: need.goal,
      proteinForDeficit: need.forDeficit,
      fatPerKg: refKg > 0 ? fat / refKg : 0,
      fatPct: kcal > 0 ? (fat * 9) / kcal : 0,
      fatFloorG,
      fatCeilingG,
      carbRange: range,
      carbsPerKg: refKg > 0 ? carbs / refKg : 0,
      rebalanced,
      carbsOutOfRange,
      fatTrimmed: rebalanced === 'fat_to_carbs',
      proteinReduced,
      fiberCapped,
    },
  };
}

/** Which goal set protein, in words ("muscle building", "fat loss in a deficit"). */
export const proteinGoalLabel = (b: Pick<MacroBasis, 'proteinGoal' | 'proteinForDeficit'>): string =>
  `${FITNESS_GOAL_LABELS[b.proteinGoal].toLowerCase()}${b.proteinForDeficit ? ', in a calorie deficit' : ''}`;

/** The rest-day cut is never more than this share of the base (NC-10). */
export const MAX_REST_CUT_PCT = 0.15;

/**
 * Training/rest day split that keeps the weekly total. `shift` kcal is added on each training
 * day (as carbohydrate) and taken from rest days: rest = base − shift × td ÷ (7 − td).
 * `trainingDays` must be the ACTUAL sessions a week (the schedule, or logged sessions), never
 * the plan (NC-10). The shift shrinks so that rest days lose at most 15 % of the base, never
 * drop below `floorKcal`, and never have negative carbs.
 */
export function trainingRestSplit(m: MacroTargets, trainingDays: number, shift = 200, floorKcal = 0, maxRestCutPct = MAX_REST_CUT_PCT): { training: MacroTargets; rest: MacroTargets; shift: number } {
  const td = Math.min(7, Math.max(0, Math.round(trainingDays)));
  if (td === 0 || td === 7 || !(shift > 0)) return { training: m, rest: m, shift: 0 };
  const restDays = 7 - td;
  // Largest cut that keeps rest days at/above the floor, within 15 % of base, with carbs ≥ 0.
  const maxRestCut = Math.max(0, Math.min(floorKcal > 0 ? m.kcal - floorKcal : Infinity, m.carbs * 4, m.kcal * maxRestCutPct));
  const used = Math.max(0, Math.min(shift, Math.floor((maxRestCut * restDays) / td / 10) * 10));
  if (used === 0) return { training: m, rest: m, shift: 0 };
  const restShift = (used * td) / restDays;
  const mk = (delta: number, round: (v: number) => number): MacroTargets => {
    const kcal = round((m.kcal + delta) / 10) * 10;
    const carbs = Math.max(0, Math.round(m.carbs + (kcal - m.kcal) / 4));
    return { ...m, kcal, carbs, fiber: fiberForKcal(kcal, carbs) };
  };
  // Rest days round up so rounding can never push them under the floor.
  return { training: mk(used, Math.round), rest: mk(-restShift, Math.ceil), shift: used };
}

export function macroKcal(p: number, c: number, f: number): number {
  return p * 4 + c * 4 + f * 9;
}
