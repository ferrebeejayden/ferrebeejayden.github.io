/**
 * Plain-language derivations of a calorie recommendation, with the actual numbers, so every
 * target in the app (onboarding plan, targets screen, weekly check-in) can show how it was
 * worked out. Pure: the screens pass in what they computed.
 */
import { FITNESS_GOAL_LABELS, type ActivityLevel, type FitnessGoal, type Sex } from '../types';
import { ACTIVITY_LABELS, KCAL_PER_STEP_PER_KG, LIFESTYLE_FACTOR, RESISTANCE_TRAINING_MET, sessionEnergy, TEF_FRACTION, TYPICAL_STEPS, type TdeeBreakdown } from './energy';
import { maintenanceRange } from './targetEditor';
import { KCAL_PER_KG, MAX_SURPLUS, STRATEGY_LABELS, type CalorieStrategy, type CalorieTarget, type MacroTargets } from './targets';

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
  goal: FitnessGoal;
  strategy: CalorieStrategy;
  /** Formula breakdown (null when only an adaptive estimate is used). */
  tdee: TdeeBreakdown | null;
  /** Maintenance the user set themselves (wins over the formula and check-ins). */
  maintenanceOverride?: number | null;
  calories: CalorieTarget;
  macros: MacroTargets | null;
  /** When maintenance comes from the weekly check-ins instead of the formula. */
  adaptive?: { tdee: number; confidence: number } | null;
  /** Show body weight in lb next to kg. */
  weightUnit?: 'kg' | 'lb';
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const n1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('en-US');
const kgLabel = (kg: number, unit?: 'kg' | 'lb') => (unit === 'lb' ? `${n1(kg)} kg (${n0(kg * 2.20462262)} lb)` : `${n1(kg)} kg`);

/** Resting energy, daily life, steps, training → maintenance. */
export function explainMaintenance(i: PlanExplainInput): ExplainSection {
  const lines: string[] = [];
  const t = i.tdee;
  if (t) {
    if (t.bmrMethod === 'katch_mcardle' && i.bodyFatPct != null) {
      const lean = i.weightKg * (1 - i.bodyFatPct / 100);
      lines.push(`Resting energy (Katch–McArdle, using your ${n1(i.bodyFatPct)}% body fat): lean mass ${n1(lean)} kg → 370 + 21.6 × ${n1(lean)} = ${n0(t.bmr)} kcal.`);
    } else {
      lines.push(`Resting energy (Mifflin–St Jeor): 10 × ${kgLabel(i.weightKg, i.weightUnit)} + 6.25 × ${n0(i.heightCm)} cm − 5 × ${i.age} years ${i.sex === 'male' ? '+ 5' : '− 161'} = ${n0(t.bmr)} kcal.`);
    }
    const f = LIFESTYLE_FACTOR[i.activity];
    lines.push(
      `Daily life (${ACTIVITY_LABELS[i.activity].label.toLowerCase()}): ${n0(t.bmr)} × ${(f - 1).toFixed(2)} = +${n0(t.lifestyle)} kcal. This covers sitting, standing, chores and self-care — not walking, workouts or digestion, which are counted next.`,
    );
    const steps = t.stepsUsed ?? i.avgSteps ?? TYPICAL_STEPS[i.activity];
    const source = i.avgSteps != null ? 'your current' : 'a typical';
    lines.push(`Walking: ${n0(steps)} ${source} daily steps × ${KCAL_PER_STEP_PER_KG} kcal × ${n1(i.weightKg)} kg = +${n0(t.steps)} kcal. A step goal isn’t counted until you walk it.`);
    const sessions = i.trainingDaysPerWeek;
    const planned = i.plannedSessionsPerWeek;
    const planNote = planned != null && planned !== sessions ? ` Your plan has ${planned} a week; maintenance counts what you do now.` : '';
    if (sessions > 0) {
      const perSession = sessionEnergy(i.sessionMinutes, i.weightKg);
      lines.push(
        `Training: ${n1(sessions)} session${sessions === 1 ? '' : 's'} a week now × ${i.sessionMinutes} min of lifting ≈ ${n0(perSession)} kcal each above resting (about ${RESISTANCE_TRAINING_MET} METs including rests), spread over the week = +${n0(t.training)} kcal a day.${planNote}`,
      );
    } else lines.push(`Training: no sessions a week yet, so +0 kcal.${planNote}`);
    const before = t.bmr + t.lifestyle + t.steps + t.training;
    lines.push(
      `Digestion: about ${Math.round(TEF_FRACTION * 100)}% of what you eat at maintenance — ${n0(before)} ÷ ${(1 - TEF_FRACTION).toFixed(1)} − ${n0(before)} = +${n0(t.tef)} kcal.`,
    );
    const r = maintenanceRange(t.tdee);
    lines.push(
      `Estimated maintenance: ${n0(t.bmr)} + ${n0(t.lifestyle)} + ${n0(t.steps)} + ${n0(t.training)} + ${n0(t.tef)} = ${n0(t.tdee)} kcal a day, likely between ${n0(r.low)} and ${n0(r.high)} kcal (formulas are typically within about 10%).`,
    );
    lines.push('Device “active calories” and logged cardio are not added on top, so nothing is counted twice; the weekly check-in measures what you really burn.');
  }
  if (i.maintenanceOverride != null) lines.push(`${t ? 'Used instead: ' : ''}the maintenance you set yourself, ${n0(i.maintenanceOverride)} kcal.`);
  else if (i.adaptive) {
    lines.push(
      `${t ? 'Used instead: ' : ''}your weekly check-ins estimate maintenance at ${n0(i.adaptive.tdee)} kcal (${Math.round(i.adaptive.confidence * 100)}% confidence), from what you logged and how your trend weight moved.`,
    );
  }
  return { title: 'Maintenance', lines };
}

/** Goal adjustment and the safety limits that changed it. */
export function explainGoal(i: Pick<PlanExplainInput, 'strategy' | 'calories' | 'weightKg' | 'weightUnit'> & { maintenance: number }): ExplainSection {
  const c = i.calories;
  const lines: string[] = [];
  const label = STRATEGY_LABELS[i.strategy].label;
  const req = c.requestedAdjustment;
  const reqText = req === 0 ? 'eat at maintenance' : `${req > 0 ? '+' : '−'}${n0(Math.abs(req))} kcal a day`;
  lines.push(`${label}: ${reqText}.`);
  if (c.limits.includes('deficit_cap')) {
    lines.push(
      `Forge limits a deficit to 25% of maintenance (${n0(i.maintenance * 0.25)} kcal) and about 1% of body weight a week (${n0((i.weightKg * 0.01 * KCAL_PER_KG) / 7)} kcal a day for ${n1(i.weightKg)} kg), whichever is smaller — so −${n0(Math.floor(c.maxDeficit / 10) * 10)} kcal.`,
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
    const raw = i.maintenance + applied;
    const rounded = Math.round(raw) !== c.kcal ? `, rounded to ${n0(c.kcal)} kcal` : ' kcal';
    lines.push(`Target: ${n0(i.maintenance)} ${applied >= 0 ? '+' : '−'} ${n0(Math.abs(applied))} = ${n0(raw)}${rounded}.`);
  }
  const kg = c.projectedKgPerWeek;
  if (Math.abs(kg) >= 0.02) {
    const shown = i.weightUnit === 'lb' ? `${n1(Math.abs(kg) * 2.20462262)} lb` : `${(Math.round(Math.abs(kg) * 100) / 100).toFixed(2)} kg`;
    lines.push(`Expected change: ${c.adjustment >= 0 ? '+' : '−'}${n0(Math.abs(c.adjustment))} kcal × 7 days ÷ 7,700 kcal per kg ≈ ${kg > 0 ? '+' : '−'}${shown} a week (an estimate — real weeks vary).`);
  } else lines.push('Expected change: about stable.');
  return { title: 'Goal', lines };
}

/** Protein, fat, carbs and fiber from the calorie target. */
export function explainMacros(m: MacroTargets, goal: FitnessGoal, weightKg: number): ExplainSection {
  const b = m.basis;
  const lines: string[] = [];
  if (b) {
    const ref =
      b.refReason === 'bmi_25'
        ? `${n1(b.refKg)} kg (the weight at BMI 25 for your height, so protein isn’t inflated by body fat)`
        : b.refReason === 'lean_mass'
          ? `${n1(b.refKg)} kg (your lean mass at a typical 15% body fat)`
          : `${n1(weightKg)} kg (your body weight)`;
    lines.push(
      b.proteinReduced ? `Protein: limited to ${m.protein} g because the calorie target is very low.` : `Protein (${FITNESS_GOAL_LABELS[goal].toLowerCase()}): ${b.proteinPerKg} g per kg × ${ref} = ${m.protein} g.`,
    );
    lines.push(
      b.fatTrimmed
        ? `Fat: trimmed to ${m.fat} g (${n1(b.fatPerKg)} g per kg, and at least 20% of calories) so carbs don’t drop below 50 g.`
        : m.fat > Math.round(0.8 * b.refKg)
          ? `Fat: at least 20% of calories = ${n0(m.kcal)} × 0.2 ÷ 9 = ${m.fat} g.`
          : `Fat: 0.8 g per kg × ${n1(b.refKg)} kg = ${m.fat} g (at least 20% of calories, ${n0(b.fatFloorG)} g).`,
    );
  } else {
    lines.push(`Protein: ${m.protein} g.`, `Fat: ${m.fat} g.`);
  }
  lines.push(`Carbs: the calories left — (${n0(m.kcal)} − ${m.protein} × 4 − ${m.fat} × 9) ÷ 4 = ${m.carbs} g.`);
  lines.push(`Fiber: 14 g per 1,000 kcal = ${m.fiber} g.`);
  return { title: 'Macros', lines };
}

/** Full derivation for a plan: maintenance → goal → macros. */
export function explainPlan(i: PlanExplainInput): ExplainSection[] {
  const maintenance = i.maintenanceOverride ?? i.adaptive?.tdee ?? i.tdee?.tdee ?? null;
  const out: ExplainSection[] = [];
  if (i.tdee || i.adaptive || i.maintenanceOverride != null) out.push(explainMaintenance(i));
  if (maintenance != null) out.push(explainGoal({ strategy: i.strategy, calories: i.calories, weightKg: i.weightKg, weightUnit: i.weightUnit, maintenance }));
  if (i.macros) out.push(explainMacros(i.macros, i.goal, i.weightKg));
  return out;
}

/** Plain-text version (for notes and accessibility). */
export const explanationText = (sections: readonly ExplainSection[]) => sections.map((s) => `${s.title}\n${s.lines.map((l) => `• ${l}`).join('\n')}`).join('\n\n');
