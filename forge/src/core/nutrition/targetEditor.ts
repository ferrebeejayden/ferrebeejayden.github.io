/**
 * Maths behind the nutrition target editor: maintenance as a range, which maintenance to use
 * (formula, adaptive check-ins or the user's own number), quick deficit/surplus adjustments
 * with safety limits, expected weekly change, and macro rebalancing that keeps calories equal
 * to 4 × protein + 4 × carbs + 9 × fat.
 *
 * Pure (tests/targetEditor.test.ts); the screen only renders what these functions return.
 */
import type { FitnessGoal, Sex } from '../types';
import { ADULT_AGE, bmiOf, calorieFloor, FIBER_MAX_SHARE_OF_CARBS, KCAL_PER_KG, MAX_DEFICIT_FRACTION, MAX_LOSS_PCT_PER_WEEK, MAX_SURPLUS, STRATEGY_ADJUST, UNDERWEIGHT_BMI, type CalorieStrategy } from './targets';

const round10 = (v: number) => Math.round(v / 10) * 10;

// ───────────────────────── Maintenance ─────────────────────────

export type MaintenanceSource = 'formula' | 'adaptive' | 'custom';

export const MAINTENANCE_SOURCE_LABELS: Record<MaintenanceSource, string> = { formula: 'Estimate', adaptive: 'From your check-ins', custom: 'Your number' };

export interface MaintenanceRange {
  low: number;
  mid: number;
  high: number;
  /** Half-width as a fraction (0.1 = ±10 %). 0 for a number the user set. */
  spread: number;
}

/** Older fixed spread (1.5): ±10 %. 1.6 computes the range from the estimate's parts (`rangeFrom`). */
export const FORMULA_SPREAD = 0.1;

/** A range computed elsewhere (the Forge estimate's parts, or the adaptive 80 % interval), rounded for display. */
export function rangeFrom(mid: number, low: number, high: number): MaintenanceRange {
  return { low: round10(low), mid: round10(mid), high: round10(high), spread: mid > 0 ? Math.max(mid - low, high - mid) / mid : 0 };
}

/**
 * Maintenance as a range. The formula is ±10 %; a check-in estimate narrows with confidence
 * (±10 % at no confidence down to ±4 % at full confidence); a number the user set is exact.
 */
export function maintenanceRange(kcal: number, source: MaintenanceSource = 'formula', confidence = 0): MaintenanceRange {
  const spread = source === 'custom' ? 0 : source === 'adaptive' ? 0.04 + 0.06 * (1 - Math.max(0, Math.min(1, confidence))) : FORMULA_SPREAD;
  return { low: round10(kcal * (1 - spread)), mid: round10(kcal), high: round10(kcal * (1 + spread)), spread };
}

/**
 * Which maintenance the targets are built on. The user's own number wins when they set one;
 * otherwise the check-in (adaptive) estimate once there is one, else the formula. `prefer`
 * lets the editor switch explicitly; an unavailable choice falls back in that same order.
 */
export function resolveMaintenance(i: { formula: number | null; adaptive?: number | null; override?: number | null; prefer?: MaintenanceSource }): { kcal: number; source: MaintenanceSource } | null {
  const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v > 0;
  const pick: Record<MaintenanceSource, number | null | undefined> = { custom: i.override, adaptive: i.adaptive, formula: i.formula };
  if (i.prefer && ok(pick[i.prefer])) return { kcal: pick[i.prefer] as number, source: i.prefer };
  for (const s of ['custom', 'adaptive', 'formula'] as const) if (ok(pick[s])) return { kcal: pick[s] as number, source: s };
  return null;
}

/** Plausible bounds for a maintenance number a person types in. */
export const MIN_MAINTENANCE = 1000;
export const MAX_MAINTENANCE = 7000;

// ───────────────────────── Adjustments ─────────────────────────

export interface QuickAdjustment {
  id: string;
  label: string;
  /** kcal/day; null for "Custom". */
  kcal: number | null;
}

/** The older quick-adjustment row (kept for the onboarding editor until it moves to TARGET_OPTIONS). */
export const QUICK_ADJUSTMENTS: readonly QuickAdjustment[] = [
  { id: 'maintenance', label: 'Maintenance', kcal: 0 },
  { id: 'minus100', label: '−100', kcal: -100 },
  { id: 'minus200', label: '−200', kcal: -200 },
  { id: 'minus300', label: '−300', kcal: -300 },
  { id: 'minus500', label: '−500', kcal: -500 },
  { id: 'plus150', label: '+150', kcal: 150 },
  { id: 'plus200', label: '+200', kcal: 200 },
  { id: 'plus300', label: '+300', kcal: 300 },
  { id: 'custom', label: 'Custom', kcal: null },
];

export type TargetOptionId = 'maintenance' | 'minus100' | 'minus200' | 'minus300' | 'minus500' | 'custom_deficit' | 'small_surplus' | 'custom_surplus';

export interface TargetOption {
  id: TargetOptionId;
  /** Chip label. */
  label: string;
  /** Spoken / longer label. */
  title: string;
  /** kcal/day; null for the custom options. */
  kcal: number | null;
  kind: 'maintenance' | 'deficit' | 'surplus';
}

/** A small surplus for lean gain: ≈0.25 % of body weight a week at 90 kg (Iraki et al. 2019: 0.25–0.5 %). */
export const SMALL_SURPLUS = 250;

/** Calorie target options: maintenance, four deficits, a custom deficit, a small surplus and a custom surplus. */
export const TARGET_OPTIONS: readonly TargetOption[] = [
  { id: 'maintenance', label: 'Maintenance', title: 'Eat at maintenance', kcal: 0, kind: 'maintenance' },
  { id: 'minus100', label: '−100', title: '100 kcal deficit', kcal: -100, kind: 'deficit' },
  { id: 'minus200', label: '−200', title: '200 kcal deficit', kcal: -200, kind: 'deficit' },
  { id: 'minus300', label: '−300', title: '300 kcal deficit', kcal: -300, kind: 'deficit' },
  { id: 'minus500', label: '−500', title: '500 kcal deficit', kcal: -500, kind: 'deficit' },
  { id: 'custom_deficit', label: 'Custom deficit', title: 'Custom deficit', kcal: null, kind: 'deficit' },
  { id: 'small_surplus', label: `+${SMALL_SURPLUS}`, title: `Small surplus, ${SMALL_SURPLUS} kcal`, kcal: SMALL_SURPLUS, kind: 'surplus' },
  { id: 'custom_surplus', label: 'Custom surplus', title: 'Custom surplus', kcal: null, kind: 'surplus' },
];

/** The option that describes an adjustment (a preset when it matches exactly, else the custom one of its sign). */
export function targetOptionFor(adjustment: number): TargetOptionId {
  const preset = TARGET_OPTIONS.find((o) => o.kcal != null && o.kcal === adjustment);
  if (preset) return preset.id;
  return adjustment < 0 ? 'custom_deficit' : adjustment > 0 ? 'custom_surplus' : 'maintenance';
}

const KG_PER_LB_EXACT = 0.45359237;

/**
 * Expected weekly change in words, rounded to 0.1 in both units, preferred unit first:
 * "about 0.3 kg (0.6 lb) a week". Under 0.05 kg a week reads "about stable".
 */
export function rateText(kgPerWeek: number, unit: 'kg' | 'lb' = 'kg'): string {
  const kg = Math.abs(kgPerWeek);
  if (!(kg >= 0.05)) return 'about stable';
  const lb = kg / KG_PER_LB_EXACT;
  const one = (v: number) => Math.max(0.1, Math.round(v * 10) / 10).toFixed(1);
  return unit === 'lb' ? `about ${one(lb)} lb (${one(kg)} kg) a week` : `about ${one(kg)} kg (${one(lb)} lb) a week`;
}

/** "Lose about 0.3 kg (0.6 lb) a week" / "Gain …" / "About stable". */
export function rateLabel(kgPerWeek: number, unit: 'kg' | 'lb' = 'kg'): string {
  const t = rateText(kgPerWeek, unit);
  if (t === 'about stable') return 'About stable';
  return `${kgPerWeek < 0 ? 'Lose' : 'Gain'} ${t}`;
}

/** Signed adjustment for display: "−100 kcal", "+250 kcal", "±0 kcal". */
export const adjustmentText = (adjustment: number): string => `${adjustment > 0 ? '+' : adjustment < 0 ? '−' : '±'}${Math.abs(Math.round(adjustment)).toLocaleString('en-US')} kcal`;

export interface EnergyContext {
  maintenance: number;
  bmr: number;
  sex: Sex;
  weightKg: number;
  /** Primary goal, to flag adjustments that work against it. */
  goal?: FitnessGoal | null;
  /** Age (under 18: no deficit). */
  age?: number | null;
  /** Height (adult BMI under 18.5: no deficit). */
  heightCm?: number | null;
}

export type IssueLevel = 'caution' | 'unsuitable';

export interface TargetIssue {
  code:
    | 'below_floor'
    | 'near_floor'
    | 'rate_too_fast'
    | 'deficit_too_large'
    | 'surplus_too_large'
    | 'surplus_large'
    | 'against_goal'
    | 'protein_low'
    | 'protein_below_goal'
    | 'fat_low'
    | 'fat_very_low'
    | 'carbs_low'
    | 'fiber_low'
    | 'fiber_high'
    | 'macro_mismatch'
    | 'under_18'
    | 'underweight'
    | 'maintenance_below_floor';
  level: IssueLevel;
  message: string;
}

export interface AdjustmentEval {
  adjustment: number;
  kcal: number;
  kgPerWeek: number;
  /** % of body weight a week (negative = loss). */
  pctPerWeek: number;
  status: 'ok' | IssueLevel;
  issues: TargetIssue[];
}

/** Expected weekly change for a daily adjustment (7,700 kcal per kg; an estimate). */
export function weeklyChange(adjustmentKcal: number, weightKg: number): { kgPerWeek: number; pctPerWeek: number } {
  const kgPerWeek = (adjustmentKcal * 7) / KCAL_PER_KG;
  return { kgPerWeek, pctPerWeek: weightKg > 0 ? (kgPerWeek / weightKg) * 100 : 0 };
}

/** Daily adjustment for a weekly rate in % of body weight (negative = loss). */
export const adjustmentForRate = (pctPerWeek: number, weightKg: number): number => round10(((pctPerWeek / 100) * weightKg * KCAL_PER_KG) / 7);

const LIFTING_GOALS: readonly FitnessGoal[] = ['fat_loss', 'muscle_building', 'recomposition', 'strength', 'athletic'];

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

/**
 * Checks a deficit or surplus against Forge's safety limits:
 * - `unsuitable`: below the calorie floor (the higher of 1,200 kcal for women / 1,500 kcal for
 *   men and estimated resting energy), a loss faster than 1 % of body weight a week, a deficit
 *   over 25 % of maintenance, or a surplus over 500 kcal;
 * - `caution`: within 10 % of resting energy, a surplus over 300 kcal, or a direction that
 *   works against the primary goal.
 */
export function evaluateAdjustment(ctx: EnergyContext, adjustment: number): AdjustmentEval {
  const kcal = round10(ctx.maintenance + adjustment);
  const { kgPerWeek, pctPerWeek } = weeklyChange(kcal - ctx.maintenance, ctx.weightKg);
  const issues: TargetIssue[] = [];
  const floor = calorieFloor(ctx.sex, ctx.bmr);
  if (ctx.maintenance < floor)
    issues.push({ code: 'maintenance_below_floor', level: 'unsuitable', message: `Your maintenance is below ${n0(floor)} kcal, the lowest target Forge suggests. Please talk to a doctor or dietitian before choosing a target.` });
  else if (kcal < floor) issues.push({ code: 'below_floor', level: 'unsuitable', message: `${n0(kcal)} kcal is below ${n0(floor)} kcal, the lowest target Forge suggests for you (your estimated resting energy, and never under ${ctx.sex === 'female' ? '1,200' : '1,500'} kcal).` });
  else if (kcal < ctx.bmr * 1.1) issues.push({ code: 'near_floor', level: 'caution', message: `${n0(kcal)} kcal is close to your estimated resting energy (${n0(ctx.bmr)} kcal). Fine for a short phase, hard to sustain for long.` });
  const bmi = bmiOf(ctx.weightKg, ctx.heightCm);
  if (adjustment < 0 && ctx.age != null && ctx.age < ADULT_AGE)
    issues.push({ code: 'under_18', level: 'unsuitable', message: 'Under 18, Forge suggests maintenance rather than a deficit: growing bodies need the energy. A doctor or dietitian can help with weight goals.' });
  else if (adjustment < 0 && bmi != null && bmi < UNDERWEIGHT_BMI)
    issues.push({ code: 'underweight', level: 'unsuitable', message: `With a BMI of about ${bmi.toFixed(1)}, a deficit isn’t a healthy step. Maintenance or a small surplus supports your health; a doctor or dietitian can help.` });
  if (adjustment < 0) {
    if (-pctPerWeek > MAX_LOSS_PCT_PER_WEEK + 1e-9)
      issues.push({ code: 'rate_too_fast', level: 'unsuitable', message: `That is about ${(-pctPerWeek).toFixed(1)}% of your body weight a week. Faster than 1% a week costs muscle, energy and training quality.` });
    if (-adjustment > ctx.maintenance * MAX_DEFICIT_FRACTION + 1e-9)
      issues.push({ code: 'deficit_too_large', level: 'unsuitable', message: `A deficit over 25% of maintenance (${n0(ctx.maintenance * MAX_DEFICIT_FRACTION)} kcal for you) is hard to sustain and risks muscle loss.` });
    if (ctx.goal === 'muscle_building') issues.push({ code: 'against_goal', level: 'caution', message: 'A deficit works against muscle building: expect slow gains. Body recomposition may describe your goal better.' });
  } else if (adjustment > 0) {
    if (adjustment > MAX_SURPLUS) issues.push({ code: 'surplus_too_large', level: 'unsuitable', message: `Surpluses over ${MAX_SURPLUS} kcal mostly add fat, not muscle.` });
    else if (adjustment > 300) issues.push({ code: 'surplus_large', level: 'caution', message: 'Above about +300 kcal a day, more of the weight you gain is fat. +150 to +300 suits most lifters.' });
    if (ctx.goal === 'fat_loss' || ctx.goal === 'recomposition') issues.push({ code: 'against_goal', level: 'caution', message: `A surplus works against ${ctx.goal === 'fat_loss' ? 'fat loss' : 'body recomposition'}.` });
  }
  const status = issues.some((x) => x.level === 'unsuitable') ? 'unsuitable' : issues.length ? 'caution' : 'ok';
  return { adjustment, kcal, kgPerWeek, pctPerWeek, status, issues };
}

/** The adjustment range the custom control allows (within every unsuitable limit). */
export function safeAdjustmentRange(ctx: EnergyContext): { min: number; max: number } {
  const bmi = bmiOf(ctx.weightKg, ctx.heightCm);
  if ((ctx.age != null && ctx.age < ADULT_AGE) || (bmi != null && bmi < UNDERWEIGHT_BMI) || ctx.maintenance < calorieFloor(ctx.sex, ctx.bmr)) return { min: 0, max: MAX_SURPLUS };
  const byFloor = calorieFloor(ctx.sex, ctx.bmr) - ctx.maintenance;
  const byRate = -((ctx.weightKg * (MAX_LOSS_PCT_PER_WEEK / 100) * KCAL_PER_KG) / 7);
  const byFraction = -ctx.maintenance * MAX_DEFICIT_FRACTION;
  const min = Math.ceil(Math.max(byFloor, byRate, byFraction) / 10) * 10;
  return { min: Math.min(0, min), max: MAX_SURPLUS };
}

/**
 * The adjustment behind a saved target: a quick adjustment or the goal's approach when it
 * produces exactly that target, else the plain difference from maintenance.
 */
export function adjustmentForTarget(maintenance: number, kcal: number, preferred: readonly number[] = []): number {
  const candidates = [...preferred, ...QUICK_ADJUSTMENTS.map((q) => q.kcal).filter((k): k is number => k != null)];
  const hit = candidates.find((q) => round10(maintenance + q) === kcal);
  return hit ?? Math.round(kcal - maintenance);
}

/** The calorie approach to store for an adjustment: a named one when it matches, else custom. */
export function strategyForAdjustment(adjustment: number, current?: CalorieStrategy | null): { strategy: CalorieStrategy; customAdjust: number | null } {
  if (current && current !== 'custom' && STRATEGY_ADJUST[current] === adjustment) return { strategy: current, customAdjust: null };
  // Body recomposition is about more than calories, so −100 alone doesn't name it.
  const named = (Object.keys(STRATEGY_ADJUST) as Exclude<CalorieStrategy, 'custom'>[]).find((s) => s !== 'recomp' && STRATEGY_ADJUST[s] === adjustment);
  return named ? { strategy: named, customAdjust: null } : { strategy: 'custom', customAdjust: Math.round(adjustment) };
}

/** Weekly rate needed to reach a target weight by a date (null without a usable date or target). */
export function requiredRate(currentKg: number, targetKg: number, days: number): { kgPerWeek: number; pctPerWeek: number; weeks: number; adjustment: number } | null {
  if (!(days > 0) || !(currentKg > 0) || !(targetKg > 0)) return null;
  const weeks = days / 7;
  const kgPerWeek = (targetKg - currentKg) / weeks;
  return { kgPerWeek, pctPerWeek: (kgPerWeek / currentKg) * 100, weeks, adjustment: round10((kgPerWeek * KCAL_PER_KG) / 7) };
}

// ───────────────────────── Macros ─────────────────────────

export interface MacroSet {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

export type MacroKey = 'kcal' | 'protein' | 'carbs' | 'fat';

export const macroEnergy = (m: Pick<MacroSet, 'protein' | 'carbs' | 'fat'>): number => m.protein * 4 + m.carbs * 4 + m.fat * 9;

/** Fiber guideline: 14 g per 1,000 kcal. */
export const fiberFor = (kcal: number): number => Math.round((kcal / 1000) * 14);

export interface RebalanceOptions {
  /** Lowest carbs the rebalance will go to before moving fat instead (default 0). */
  minCarbs?: number;
  /** Lowest fat the rebalance will go to (default 0). */
  minFat?: number;
}

export interface RebalanceResult extends MacroSet {
  /** Macros that moved to keep calories consistent. */
  moved: ('protein' | 'carbs' | 'fat')[];
  /** The edited value was limited because the others had no room left. */
  limited: boolean;
}

/**
 * Applies one edit and rebalances so calories stay equal to 4P + 4C + 9F (within rounding of a
 * few kcal):
 *  - protein or fat changed → carbs absorb the difference (then fat or protein when carbs hit
 *    their minimum);
 *  - carbs changed → fat absorbs it (then the carbs edit is limited at the fat minimum);
 *  - calories changed → carbs absorb it, then fat, keeping protein.
 * Fiber follows 14 g per 1,000 kcal when it was on that guideline; a custom fiber is kept.
 */
export function rebalanceMacros(m: MacroSet, key: MacroKey, value: number, opts: RebalanceOptions = {}): RebalanceResult {
  const minC = Math.max(0, opts.minCarbs ?? 0);
  const minF = Math.max(0, opts.minFat ?? 0);
  const v = Math.max(0, Math.round(Number.isFinite(value) ? value : 0));
  let { kcal, protein: p, carbs: c, fat: f } = m;
  const moved = new Set<'protein' | 'carbs' | 'fat'>();
  let limited = false;
  const carbsFor = (k: number, pp: number, ff: number) => Math.round((k - pp * 4 - ff * 9) / 4);
  const fatFor = (k: number, pp: number, cc: number) => Math.round((k - pp * 4 - cc * 4) / 9);
  switch (key) {
    case 'protein': {
      p = v;
      c = carbsFor(kcal, p, f);
      moved.add('carbs');
      if (c < minC) {
        c = minC;
        f = fatFor(kcal, p, c);
        moved.add('fat');
        if (f < minF) {
          f = minF;
          p = Math.max(0, Math.floor((kcal - c * 4 - f * 9) / 4));
          c = carbsFor(kcal, p, f);
          limited = true;
        }
      }
      break;
    }
    case 'fat': {
      f = v;
      c = carbsFor(kcal, p, f);
      moved.add('carbs');
      if (c < minC) {
        c = minC;
        f = Math.max(minF, Math.floor((kcal - p * 4 - c * 4) / 9));
        c = carbsFor(kcal, p, f);
        limited = true;
      }
      break;
    }
    case 'carbs': {
      c = v;
      f = fatFor(kcal, p, c);
      moved.add('fat');
      if (f < minF) {
        f = minF;
        c = Math.max(0, carbsFor(kcal, p, f));
        limited = true;
      }
      break;
    }
    case 'kcal': {
      kcal = v;
      c = carbsFor(kcal, p, f);
      moved.add('carbs');
      if (c < minC) {
        c = minC;
        f = fatFor(kcal, p, c);
        moved.add('fat');
        if (f < minF) {
          f = minF;
          p = Math.max(0, Math.floor((kcal - c * 4 - f * 9) / 4));
          moved.add('protein');
          c = carbsFor(kcal, p, f);
        }
      }
      break;
    }
  }
  // Very low targets can leave nothing for carbs: never negative grams.
  if (c < 0) {
    c = 0;
    limited = true;
  }
  if (f < 0) f = 0;
  const fiber = key === 'kcal' && m.fiber === fiberFor(m.kcal) ? fiberFor(kcal) : m.fiber;
  return { kcal, protein: p, carbs: c, fat: f, fiber, moved: [...moved], limited };
}

/**
 * Macro checks: protein and fat minimums, very low carbs or fiber, and totals that don't add up.
 * `opts.resistanceTraining` flags protein under 1.6 g/kg for anyone who lifts, whatever the goal;
 * `opts.refKg` is the reference weight protein was based on (adjusted weight at BMI 30+).
 */
export function macroIssues(m: MacroSet, weightKg: number | null, goal?: FitnessGoal | null, opts: { resistanceTraining?: boolean; refKg?: number | null } = {}): TargetIssue[] {
  const out: TargetIssue[] = [];
  const perKgBase = opts.refKg && opts.refKg > 0 ? opts.refKg : weightKg;
  if (perKgBase && perKgBase > 0 && weightKg && m.protein > 0) {
    const perKg = m.protein / perKgBase;
    const actual = m.protein / weightKg;
    const lifts = opts.resistanceTraining ?? (goal ? LIFTING_GOALS.includes(goal) : false);
    if (actual < 0.8) out.push({ code: 'protein_low', level: 'unsuitable', message: `Protein is ${actual.toFixed(1)} g per kg, below 0.8 g per kg, the minimum for adults.` });
    else if (lifts && perKg < 1.6 - 1e-9)
      out.push({ code: 'protein_below_goal', level: 'caution', message: `Protein is ${perKg.toFixed(1)} g per kg. About 1.6–2.2 g per kg supports muscle when you train.` });
  }
  if (m.fiber > 0 && m.fiber > m.carbs * FIBER_MAX_SHARE_OF_CARBS + 0.5)
    out.push({ code: 'fiber_high', level: 'caution', message: 'Fiber is part of carbohydrate; more than a quarter of your carbs is unusual and hard to eat.' });
  if (m.kcal > 0) {
    const fatPct = (m.fat * 9) / m.kcal;
    // The same reference weight as the generator (NC-12): adjusted weight at BMI 30+, lean mass with body fat.
    if (fatPct < 0.15 || (perKgBase && m.fat < perKgBase * 0.5 - 0.5))
      out.push({ code: 'fat_very_low', level: 'unsuitable', message: 'Fat is very low (under 15% of calories or 0.5 g per kg). Some fat is needed for hormones and absorbing vitamins.' });
    else if (fatPct < 0.2) out.push({ code: 'fat_low', level: 'caution', message: `Fat is ${Math.round(fatPct * 100)}% of calories; 20–35% is a typical range.` });
    if (m.carbs < 50) out.push({ code: 'carbs_low', level: 'caution', message: 'Carbs are under 50 g a day. That is a low-carb diet; training performance may drop at first.' });
    if (m.fiber > 0 && m.fiber < (m.kcal / 1000) * 10) out.push({ code: 'fiber_low', level: 'caution', message: 'Fiber is below 10 g per 1,000 kcal; about 14 g per 1,000 kcal is a common guideline.' });
    const sum = macroEnergy(m);
    if (Math.abs(sum - m.kcal) > Math.max(50, m.kcal * 0.05))
      out.push({ code: 'macro_mismatch', level: 'caution', message: `Protein, carbs and fat add up to ${n0(sum)} kcal, not ${n0(m.kcal)} kcal.` });
  }
  return out;
}

// ───────────────────────── Review saved targets ─────────────────────────

export interface TargetComparison {
  /** The difference is big enough to tell the person (≥ 100 kcal and ≥ 4 %, or protein ≥ 15 g and ≥ 10 %). */
  noticeable: boolean;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

/**
 * How a newly calculated target differs from a saved one. Used only to OFFER a review: saved
 * targets are never rewritten without the person confirming.
 */
export function compareTargets(saved: MacroSet, next: MacroSet): TargetComparison {
  const d = { kcal: next.kcal - saved.kcal, protein: next.protein - saved.protein, carbs: next.carbs - saved.carbs, fat: next.fat - saved.fat, fiber: next.fiber - saved.fiber };
  const kcalBig = Math.abs(d.kcal) >= 100 && Math.abs(d.kcal) >= saved.kcal * 0.04;
  const proteinBig = Math.abs(d.protein) >= 15 && Math.abs(d.protein) >= saved.protein * 0.1;
  return { noticeable: kcalBig || proteinBig, ...d };
}

/** Share of calories from each macro (whole percentages). */
export function macroPercents(m: Pick<MacroSet, 'kcal' | 'protein' | 'carbs' | 'fat'>): { protein: number; carbs: number; fat: number } {
  const k = m.kcal > 0 ? m.kcal : 1;
  return { protein: Math.round(((m.protein * 4) / k) * 100), carbs: Math.round(((m.carbs * 4) / k) * 100), fat: Math.round(((m.fat * 9) / k) * 100) };
}
