/**
 * Plain-language derivations of a calorie recommendation, so every target in the app
 * (onboarding plan, targets screen, weekly check-in) can show how it was worked out. Energy is
 * rounded to 10 kcal and macros to whole grams: the estimates are not precise to the unit.
 * Pure: the screens pass in what they computed.
 */
import { FITNESS_GOAL_LABELS, type ActivityLevel, type FitnessGoal, type Sex, type TdeeMethod, type TrainingIntensity } from '../types';
import {
  ACTIVITY_LABELS,
  OCCUPATION_LABELS,
  KCAL_PER_STEP_PER_KG,
  LIFESTYLE_FACTOR,
  LIFESTYLE_FACTOR_DERIVED,
  RESISTANCE_MET_BY_INTENSITY,
  roundKcal,
  STANDARD_ACTIVITY_LABELS,
  TEF_FRACTION,
  TYPICAL_STEPS,
  type MaintenanceEstimate,
  type TdeeBreakdown,
} from './energy';
import { WIDEN_TEXT } from './forgeEstimate';
import { normalizeGoals, goalNutritionLines } from './goals';
import { maintenanceRange, rateText } from './targetEditor';
import { FAT_MAX_PCT, FAT_MIN_PCT, MAX_SURPLUS, proteinGoalLabel, STRATEGY_LABELS, type CalorieStrategy, type CalorieTarget, type MacroTargets } from './targets';

export interface ExplainSection {
  title: string;
  lines: string[];
}

export interface PlanExplainInput {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  age: number;
  bodyFatPct?: number | null;
  activity: ActivityLevel;
  avgSteps?: number | null;
  /** Sessions a week trained now (what maintenance counts). */
  trainingDaysPerWeek: number;
  /** Sessions a week planned, when known (shown when it differs from now). */
  plannedSessionsPerWeek?: number | null;
  sessionMinutes: number;
  intensity?: TrainingIntensity | null;
  /** Primary goal. */
  goal: FitnessGoal;
  /** Every selected goal, primary first (default: [goal]). */
  goals?: readonly FitnessGoal[];
  strategy: CalorieStrategy;
  /** How maintenance was estimated (default: advanced when only `tdee` is given). */
  method?: TdeeMethod;
  /** Both estimates (standard and advanced); preferred over `tdee`. */
  estimate?: MaintenanceEstimate | null;
  /** Advanced breakdown (null when only an adaptive estimate is used). */
  tdee: TdeeBreakdown | null;
  /** Maintenance the person set themselves (wins over the formula and check-ins). */
  maintenanceOverride?: number | null;
  calories: CalorieTarget;
  macros: MacroTargets | null;
  /** When maintenance comes from the weekly check-ins instead of the formula. */
  adaptive?: { tdee: number; confidence: number } | null;
  /** Show body weight in lb next to kg. */
  weightUnit?: 'kg' | 'lb';
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const n1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
const k10 = (v: number) => roundKcal(v).toLocaleString('en-US');
const kgLabel = (kg: number, unit?: 'kg' | 'lb') => (unit === 'lb' ? `${n1(kg)} kg (${n0(kg / 0.45359237)} lb)` : `${n1(kg)} kg`);
const pct = (v: number) => `${Math.round(v * 100)}%`;

function restingLine(i: PlanExplainInput, bmrKcal: number, method: 'mifflin_st_jeor' | 'katch_mcardle'): string {
  if (method === 'katch_mcardle' && i.bodyFatPct != null) {
    const lean = i.weightKg * (1 - i.bodyFatPct / 100);
    return `Resting energy (Katch–McArdle, from your ${n1(i.bodyFatPct)}% body fat): 370 + 21.6 × ${n1(lean)} kg lean mass ≈ ${k10(bmrKcal)} kcal.`;
  }
  return `Resting energy (Mifflin–St Jeor): 10 × ${kgLabel(i.weightKg, i.weightUnit)} + 6.25 × ${n1(i.heightCm)} cm − 5 × ${i.age} ${i.sex === 'male' ? '+ 5' : '− 161'} ≈ ${k10(bmrKcal)} kcal.`;
}

/** Resting energy and activity (standard) or the five parts (advanced) → maintenance. */
export function explainMaintenance(i: PlanExplainInput): ExplainSection {
  const lines: string[] = [];
  const method: TdeeMethod = i.method ?? i.estimate?.method ?? (i.tdee ? 'advanced' : 'standard');
  const est = i.estimate ?? null;
  const f = method === 'forge' ? (est?.forge ?? null) : null;
  if (f) {
    lines.push(restingLine(i, f.rmr, f.rmrMethod));
    lines.push(
      `Your day (${OCCUPATION_LABELS[f.occupation].label.toLowerCase()}${f.occupationAssumed ? ', assumed from your earlier answer' : ''}): ${f.basePal.toFixed(2)} × resting ≈ ${k10(f.base)} kcal. This covers digestion and moving around, but not walking.`,
    );
    lines.push(
      `Steps: ${n0(f.stepsUsed)} a day${f.stepsSource === 'device' ? ' (your device)' : f.stepsSource === 'answer' ? '' : ' (assumed)'}; those above ${n0(f.stepBaseline)} add ${(f.kcalPerStep * 1000).toFixed(1)} kcal per 1,000 ≈ +${k10(f.steps)} kcal. A step goal isn’t counted until you walk it.`,
    );
    const sessions = f.sessions.filter((s) => s.perWeek > 0);
    if (f.trainingUnknown) lines.push('Training: not known yet, so none is counted. Tell Forge what you do now to include it.');
    else if (!sessions.length) lines.push('Training: none at the moment, so +0 kcal.');
    for (const s of sessions)
      lines.push(
        s.inSteps
          ? `${n1(s.perWeek)} × ${s.minutes} min ${s.type === 'run' ? 'running' : 'walking'}: already in your steps, so not added again.`
          : `${n1(s.perWeek)} × ${s.minutes} min ${s.type === 'resistance' ? 'weight training' : s.type}: about ${k10(s.perSession)} kcal a session above your day (${s.type === 'resistance' ? `${n1(s.metLow)}–${n1(s.metHigh)} MET` : `${n1(s.met)} MET`}), averaged over the week ≈ +${k10(s.perDay)} kcal a day.`,
      );
    const planned = i.plannedSessionsPerWeek;
    if (planned != null && planned > 0 && planned !== i.trainingDaysPerWeek) lines.push(`Your plan has ${planned} sessions a week; maintenance counts what you do now. The plan is shown as a what-if.`);
    lines.push(`Maintenance ≈ ${k10(f.tdee)} kcal a day (${f.pal.toFixed(2)} × resting). Each part is counted once; device “active calories” are not added on top.`);
    if (i.maintenanceOverride == null && !i.adaptive)
      lines.push(
        `Likely between ${k10(f.range.low)} and ${k10(f.range.high)} kcal (80% range), from the uncertainty of each part: resting energy about ±8%, your day about ±6%, plus steps and training.${f.widenedBy.length ? ` Wider because ${f.widenedBy.map((w) => WIDEN_TEXT[w]).join('; ')}.` : ''} Weekly check-ins measure your own number.`,
      );
    for (const w of f.warnings) if (w.level === 'check') lines.push(`Check: ${w.message}`);
  } else if (method === 'standard' && est) {
    const s = est.standard;
    lines.push(restingLine(i, s.bmr, s.bmrMethod));
    lines.push(
      `Activity: ${STANDARD_ACTIVITY_LABELS[s.level].label.toLowerCase()}, × ${s.multiplier} (${s.levelSource === 'manual' ? 'your choice' : 'Forge’s suggestion'}). Maintenance ≈ ${k10(s.tdee)} kcal a day.`,
    );
    if (s.levelSource === 'suggested') lines.push(...s.suggestion.reasons);
    else lines.push(`Forge would suggest ${STANDARD_ACTIVITY_LABELS[s.suggestion.level].label.toLowerCase()} (× ${s.suggestion.multiplier}).`);
    lines.push('The multiplier covers the whole day, so walking, training and digestion are not added on top. These multipliers are conventional approximations, not measured values.');
    const planned = i.plannedSessionsPerWeek;
    if (planned != null && planned !== i.trainingDaysPerWeek) lines.push(`Your plan has ${planned} sessions a week; the estimate counts the ${n1(i.trainingDaysPerWeek)} you do now.`);
  } else {
    const t = i.tdee ?? est?.advanced ?? null;
    if (t) {
      lines.push(restingLine(i, t.bmr, t.bmrMethod));
      const act = t.activity ?? i.activity;
      const f = LIFESTYLE_FACTOR[act] - 1;
      lines.push(
        `Everyday movement, not walking (${ACTIVITY_LABELS[act].label.toLowerCase()}): ${f.toFixed(2)} × resting ≈ +${k10(t.lifestyle)} kcal. ${LIFESTYLE_FACTOR_DERIVED[act] ? 'Calibrated to the FAO/WHO/UNU office-worker day.' : 'Forge’s assumption, within the FAO/WHO/UNU activity bands.'}`,
      );
      const steps = t.stepsUsed ?? i.avgSteps ?? TYPICAL_STEPS[act];
      lines.push(`Walking: ${n0(steps)} ${i.avgSteps != null ? 'current' : 'typical'} daily steps × ${KCAL_PER_STEP_PER_KG} kcal per kg ≈ +${k10(t.steps)} kcal (ACSM walking equation, 0.7 m steps assumed). A step goal isn’t counted until you walk it.`);
      const sessions = i.trainingDaysPerWeek;
      const met = RESISTANCE_MET_BY_INTENSITY[t.intensity ?? i.intensity ?? 'moderate'];
      lines.push(
        sessions > 0
          ? `Training: ${n1(sessions)} × ${i.sessionMinutes} min a week at ${met} MET (net ${met - 1}, Compendium of Physical Activities), averaged over the week ≈ +${k10(t.training)} kcal a day.`
          : 'Training: none at the moment, so +0 kcal.',
      );
      const planned = i.plannedSessionsPerWeek;
      if (planned != null && planned !== sessions) lines.push(`Your plan has ${planned} sessions a week; maintenance counts what you do now.`);
      lines.push(`Digestion: about ${Math.round(TEF_FRACTION * 100)}% of what you eat ≈ +${k10(t.tef)} kcal.`);
      lines.push(`Maintenance ≈ ${k10(t.tdee)} kcal a day (${(t.bmr > 0 ? t.tdee / t.bmr : 0).toFixed(2)} × resting). Each part is counted once; none is a multiplier on the others.`);
      lines.push('Device “active calories” and logged cardio are not added on top, so nothing is counted twice.');
    }
  }
  const formula = f ? f.tdee : method === 'standard' && est ? est.standard.tdee : (i.tdee ?? est?.advanced)?.tdee;
  if (!f && formula != null && i.maintenanceOverride == null && !i.adaptive) {
    const r = maintenanceRange(formula);
    lines.push(`Likely between ${n0(r.low)} and ${n0(r.high)} kcal: resting-energy equations are within ±10% for about 4 in 5 adults, and activity adds uncertainty. Weekly check-ins measure your own number.`);
  }
  if (i.maintenanceOverride != null) lines.push(`${formula != null ? 'Used instead: ' : ''}the maintenance you set yourself, ${n0(i.maintenanceOverride)} kcal.`);
  else if (i.adaptive) {
    lines.push(
      `${formula != null ? 'Used instead: ' : ''}your weekly check-ins estimate maintenance at ${k10(i.adaptive.tdee)} kcal (${Math.round(i.adaptive.confidence * 100)}% confidence), from what you logged and how your trend weight moved.`,
    );
  }
  return { title: 'Maintenance', lines };
}

/** Goal adjustment, the safety limits that changed it and the expected rate. */
export function explainGoal(i: Pick<PlanExplainInput, 'strategy' | 'calories' | 'weightKg' | 'weightUnit'> & { maintenance: number }): ExplainSection {
  const c = i.calories;
  const lines: string[] = [];
  const label = STRATEGY_LABELS[i.strategy].label;
  const req = c.requestedAdjustment;
  const reqText = req === 0 ? 'eat at maintenance' : `${req > 0 ? '+' : '−'}${n0(Math.abs(req))} kcal a day`;
  lines.push(`${label}: ${reqText}.`);
  if (c.limits.includes('deficit_cap')) {
    lines.push(
      `Forge limits a deficit to 25% of maintenance (${k10(i.maintenance * 0.25)} kcal) and about 1% of body weight a week (${k10((i.weightKg * 0.01 * 7700) / 7)} kcal a day for ${n1(i.weightKg)} kg), whichever is smaller — so −${n0(Math.floor(c.maxDeficit / 10) * 10)} kcal.`,
    );
  }
  if (c.limits.includes('surplus_cap')) lines.push(`Surpluses are capped at +${MAX_SURPLUS} kcal — beyond that most extra weight is fat.`);
  if (c.limits.includes('floor'))
    lines.push(
      `That would be below ${n0(c.floor)} kcal, the lowest target Forge suggests for you (the higher of 1,200 kcal for women / 1,500 kcal for men and your estimated resting energy), so the target is raised to ${n0(c.kcal)} kcal.`,
    );
  if (c.limits.includes('no_deficit_room'))
    lines.push(`Your maintenance is already below Forge's minimum of ${n0(c.floor)} kcal, so no deficit is suggested. Please talk to a healthcare professional before eating less.`);
  if (c.limits.includes('floor') || c.limits.includes('no_deficit_room')) lines.push(`Target: ${n0(c.kcal)} kcal.`);
  else {
    const applied = c.limits.includes('deficit_cap') ? -Math.floor(c.maxDeficit / 10) * 10 : c.limits.includes('surplus_cap') ? MAX_SURPLUS : req;
    lines.push(`Target: maintenance ${applied >= 0 ? '+' : '−'} ${n0(Math.abs(applied))} ≈ ${n0(c.kcal)} kcal.`);
  }
  const kg = c.projectedKgPerWeek;
  if (Math.abs(kg) >= 0.05)
    lines.push(
      `Expected change: ${kg < 0 ? 'lose' : 'gain'} ${rateText(kg, i.weightUnit === 'lb' ? 'lb' : 'kg')} (7,700 kcal per kg). That rule is a short-term approximation: over months it overstates the change, because expenditure adapts as weight changes.`,
    );
  else lines.push('Expected change: about stable.');
  return { title: 'Goal', lines };
}

/** Protein, fat, carbs and fiber from the calorie target. */
export function explainMacros(m: MacroTargets, goal: FitnessGoal, weightKg: number): ExplainSection {
  const b = m.basis;
  const lines: string[] = [];
  if (b) {
    const ref =
      b.refReason === 'adjusted_weight'
        ? `${n1(b.refKg)} kg (adjusted body weight for BMI 30 or more, so protein isn’t inflated by body fat)`
        : b.refReason === 'lean_mass'
          ? `${n1(b.refKg)} kg (your lean mass at a typical 15% body fat)`
          : `${n1(weightKg)} kg (your body weight)`;
    lines.push(
      b.proteinReduced
        ? `Protein: limited to ${m.protein} g because the calorie target is very low.`
        : `Protein: ${b.proteinPerKg} g per kg × ${ref} ≈ ${m.protein} g — the highest need of your goals (${proteinGoalLabel(b)}).`,
    );
    lines.push(`Fat: ${pct(b.fatPct)} of calories ≈ ${m.fat} g (${n1(b.fatPerKg)} g per kg). Forge keeps fat between ${pct(FAT_MIN_PCT)} and ${pct(FAT_MAX_PCT)} of calories and at least 0.5 g per kg.`);
    const range = b.carbRange;
    const rangeText = range.perKg ? `${range.perKg[0]}–${range.perKg[1]} g per kg for ${range.basis === 'endurance' ? 'endurance training' : 'lifting'}` : '45–65% of calories';
    lines.push(`Carbs: the remaining calories ≈ ${m.carbs} g (${n1(b.carbsPerKg)} g per kg; the range for you is ${rangeText}).`);
    if (b.rebalanced === 'carbs_to_fat') lines.push('Carbs above that range were moved to fat, up to 35% of calories, instead of piling onto carbohydrate.');
    if (b.rebalanced === 'fat_to_carbs') lines.push('Fat was lowered toward its minimum so carbs could reach the range for your training.');
    if (b.carbsOutOfRange === 'above') lines.push('Carbs are still above the range; that is fine, or move some to protein or fat.');
    if (b.carbsOutOfRange === 'below') lines.push('Carbs are below the range because the calorie target is low; training may feel harder.');
  } else {
    lines.push(`Protein: ${m.protein} g.`, `Fat: ${m.fat} g.`, `Carbs: ${m.carbs} g.`);
  }
  lines.push(
    `Fiber: 14 g per 1,000 kcal ≈ ${m.fiber} g. Fiber is part of carbohydrate, so it adds no calories: 4 × ${m.protein} + 4 × ${m.carbs} + 9 × ${m.fat} ≈ ${n0(m.protein * 4 + m.carbs * 4 + m.fat * 9)} kcal.`,
  );
  if (!b) lines.push(`Goal: ${FITNESS_GOAL_LABELS[goal]}.`);
  return { title: 'Macros', lines };
}

/** Full derivation for a plan: maintenance → goals → calorie target → macros. */
export function explainPlan(i: PlanExplainInput): ExplainSection[] {
  const formula = i.estimate ? i.estimate.tdee : (i.tdee?.tdee ?? null);
  const maintenance = i.maintenanceOverride ?? i.adaptive?.tdee ?? formula;
  const out: ExplainSection[] = [];
  if (i.tdee || i.estimate || i.adaptive || i.maintenanceOverride != null) out.push(explainMaintenance(i));
  if (i.goals && i.goals.length > 1) out.push({ title: 'Your goals', lines: goalNutritionLines(normalizeGoals(i.goal, i.goals.filter((g) => g !== i.goal)), { resistanceTraining: (i.trainingDaysPerWeek ?? 0) > 0 || (i.plannedSessionsPerWeek ?? 0) > 0 }) });
  if (maintenance != null) out.push(explainGoal({ strategy: i.strategy, calories: i.calories, weightKg: i.weightKg, weightUnit: i.weightUnit, maintenance }));
  if (i.macros) out.push(explainMacros(i.macros, i.goal, i.weightKg));
  return out;
}

/** Plain-text version (for notes and accessibility). */
export const explanationText = (sections: readonly ExplainSection[]) => sections.map((s) => `${s.title}\n${s.lines.map((l) => `• ${l}`).join('\n')}`).join('\n\n');
