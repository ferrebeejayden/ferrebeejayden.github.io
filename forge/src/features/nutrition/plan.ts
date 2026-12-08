/**
 * Bridges profile/goal data and the pure nutrition engine: computes the calculated plan
 * (resting energy → maintenance → calorie target → macros) and stores targets.
 *
 * Saved targets are never rewritten by a formula change: `targetsReview()` compares the latest
 * calculated target with what the formula gives now, and nothing changes until the person
 * accepts it (`acceptTargetsReview`).
 */
import { ageFromBirthDate, today, weekday, type DayKey } from '@/core/dates';
import { resolveDayType, type DayTypeInfo } from '@/core/nutrition/dayType';
import {
  estimateMaintenance,
  STANDARD_ACTIVITY_LABELS,
  whatIfMaintenance,
  type ActivitySuggestion,
  type MaintenanceEstimate,
  type MaintenanceInput,
  type TdeeBreakdown,
  type TdeeInput,
} from '@/core/nutrition/energy';
import { explainPlan, type ExplainSection } from '@/core/nutrition/explain';
import { normalizeGoals, nutritionStrategyFor, type NutritionStrategy } from '@/core/nutrition/goals';
import { calorieTarget, defaultStrategyForGoals, macroTargets, type CalorieStrategy, type CalorieTarget, type MacroTargets } from '@/core/nutrition/targets';
import { compareTargets, maintenanceRange, MAX_MAINTENANCE, MIN_MAINTENANCE, type MaintenanceRange, type TargetComparison } from '@/core/nutrition/targetEditor';
import type { FitnessGoal, StandardActivity, TdeeMethod } from '@/core/types';
import { batch, emit } from '@/db/bus';
import { db } from '@/db/driver';
import { ALIVE, insert, kvGet, kvSet, removeWhere } from '@/db/helpers';
import { latestBodyFat, latestWeightKg } from '@/db/repos/body';
import { getActiveGoal, getProfile, type Profile } from '@/db/repos/settings';

export interface PlanInput {
  profile: Profile;
  weightKg: number;
  bodyFatPct?: number | null;
  /** Primary goal. */
  goal: FitnessGoal;
  /** The other selected goals (default: `profile.secondary_goals`). All goals shape macros. */
  secondaryGoals?: readonly FitnessGoal[] | null;
  /** Calorie approach (default: from the body-composition goals, see `defaultStrategyForGoals`). */
  strategy?: CalorieStrategy;
  customAdjust?: number | null;
  /** Maintenance the user set themselves (goal.maintenance_override_kcal); replaces the estimate. */
  maintenanceOverride?: number | null;
  /** Maintenance method (default: `profile.tdee_method`, else standard). */
  method?: TdeeMethod | null;
  /** Standard activity level chosen by hand (undefined: `profile.standard_activity`; null: Forge's suggestion). */
  standardActivity?: StandardActivity | null;
}

export interface Plan {
  /** Advanced (component) breakdown, always computed so either method can be shown. */
  tdee: TdeeBreakdown;
  /** Both estimates and the chosen method. */
  estimate: MaintenanceEstimate;
  method: TdeeMethod;
  /** Suggested standard activity level, with its reasons (current activity only). */
  activity: ActivitySuggestion;
  /** Maintenance the calorie target is built on: the estimate, or the user's own number. */
  maintenance: number;
  maintenanceSource: 'formula' | 'custom';
  /** Likely range around the estimate (±10%; none for the user's own number). */
  range: MaintenanceRange;
  calories: CalorieTarget;
  macros: MacroTargets;
  strategy: CalorieStrategy;
  /** Every selected goal, primary first. */
  goals: FitnessGoal[];
  /** How the goals combine (calorie direction, protein, carb range). */
  nutrition: NutritionStrategy;
  /** Lifts now or plans to (protein and carbs follow lifting needs). */
  resistanceTraining: boolean;
}

/**
 * Sessions a week the person trains NOW. Maintenance uses this, never the plan they are
 * building: `current_sessions_per_week` when set, else the planned training days (how
 * profiles worked before it existed).
 */
export function currentSessionsPerWeek(p: Pick<Profile, 'current_sessions_per_week' | 'training_days'>): number {
  const n = p.current_sessions_per_week;
  return n != null && Number.isFinite(n) ? Math.max(0, Math.min(14, n)) : p.training_days.length;
}

/** Sessions a week the person plans (their preferred training days). */
export const plannedSessionsPerWeek = (p: Pick<Profile, 'training_days'>): number => p.training_days.length;

/** Formula input from a profile (null when sex, height or age is missing). */
export function tdeeInputFor(p: Profile, weightKg: number, bodyFatPct?: number | null): TdeeInput | null {
  if (!p.sex || !p.height_cm || !p.birth_date || !weightKg) return null;
  return {
    sex: p.sex,
    weightKg,
    heightCm: p.height_cm,
    age: ageFromBirthDate(p.birth_date),
    bodyFatPct,
    activity: p.activity_level,
    avgSteps: p.avg_steps,
    trainingDaysPerWeek: currentSessionsPerWeek(p),
    sessionMinutes: p.session_minutes,
    intensity: p.training_intensity,
  };
}

/** Maintenance input (both methods) from a profile; `method`/`standardActivity` override the profile's. */
export function maintenanceInputFor(
  p: Profile,
  weightKg: number,
  bodyFatPct?: number | null,
  o: { method?: TdeeMethod | null; standardActivity?: StandardActivity | null } = {},
): MaintenanceInput | null {
  const base = tdeeInputFor(p, weightKg, bodyFatPct);
  if (!base) return null;
  return {
    ...base,
    method: o.method ?? p.tdee_method ?? 'standard',
    standardActivity: o.standardActivity !== undefined ? o.standardActivity : p.standard_activity,
    occupation: p.occupation,
  };
}

const validOverride = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v >= MIN_MAINTENANCE && v <= MAX_MAINTENANCE;

/** Primary goal first, then the others (deduplicated). */
export const planGoals = (goal: FitnessGoal, secondary: readonly FitnessGoal[] | null | undefined): FitnessGoal[] => [goal, ...(secondary ?? []).filter((g, i, a) => g !== goal && a.indexOf(g) === i)];

/**
 * The calculated plan for a profile and goals.
 *
 * Maintenance comes from the chosen method (standard: resting energy × activity multiplier;
 * advanced: resting + everyday movement + walking + training + digestion), or the person's
 * own number. The calorie direction comes from the body-composition goals; protein, fat,
 * carbs and fiber consider every goal (see `macroTargets`).
 */
export function computePlan(i: PlanInput): Plan | null {
  const p = i.profile;
  const input = maintenanceInputFor(p, i.weightKg, i.bodyFatPct, { method: i.method, standardActivity: i.standardActivity });
  if (!input || !p.sex || !p.height_cm) return null;
  const estimate = estimateMaintenance(input);
  const custom = validOverride(i.maintenanceOverride);
  const maintenance = custom ? (i.maintenanceOverride as number) : estimate.tdee;
  const goals = planGoals(i.goal, i.secondaryGoals !== undefined ? i.secondaryGoals : p.secondary_goals);
  const strategy = i.strategy ?? defaultStrategyForGoals(goals).strategy;
  const calories = calorieTarget({ tdee: maintenance, bmr: estimate.bmr, sex: p.sex, weightKg: i.weightKg, strategy, customAdjust: i.customAdjust });
  const resistanceTraining = currentSessionsPerWeek(p) > 0 || plannedSessionsPerWeek(p) > 0;
  const macros = macroTargets({
    kcal: calories.kcal,
    weightKg: i.weightKg,
    heightCm: p.height_cm,
    goal: i.goal,
    goals,
    bodyFatPct: i.bodyFatPct,
    resistanceTraining,
    adjustment: calories.kcal - maintenance,
  });
  const nutrition = nutritionStrategyFor(normalizeGoals(i.goal, goals.slice(1)), { resistanceTraining });
  return {
    tdee: estimate.advanced,
    estimate,
    method: estimate.method,
    activity: estimate.standard.suggestion,
    maintenance,
    maintenanceSource: custom ? 'custom' : 'formula',
    range: maintenanceRange(maintenance, custom ? 'custom' : 'formula'),
    calories,
    macros,
    strategy,
    goals,
    nutrition,
    resistanceTraining,
  };
}

export interface PlanWhatIf {
  id: 'planned_training' | 'step_goal';
  title: string;
  detail: string;
  /** Maintenance with the change, and the difference from now (kcal/day). */
  tdee: number;
  delta: number;
}

/**
 * What-ifs that never change targets: the planned training days when they differ from what the
 * person does now, and the step goal when it is above their current steps. Uses the profile's
 * maintenance method (a hand-picked standard level stays as chosen).
 */
export function planWhatIfs(p: Profile, weightKg: number, bodyFatPct: number | null | undefined, stepGoal: number | null | undefined, method?: TdeeMethod | null): PlanWhatIf[] {
  const input = maintenanceInputFor(p, weightKg, bodyFatPct, { method });
  if (!input) return [];
  const out: PlanWhatIf[] = [];
  const planned = plannedSessionsPerWeek(p);
  if (planned !== input.trainingDaysPerWeek) {
    const r = whatIfMaintenance(input, { trainingDaysPerWeek: planned });
    if (Math.abs(r.delta) >= 5 || input.method === 'advanced')
      out.push({
        id: 'planned_training',
        title: `If you train ${planned}× a week as planned`,
        detail:
          input.method === 'standard' && r.scenario.standard.level !== r.base.standard.level
            ? `You train ${input.trainingDaysPerWeek}× a week now; the plan would suggest ${STANDARD_ACTIVITY_LABELS[r.scenario.standard.level].label.toLowerCase()}. Maintenance counts what you do now.`
            : `You train ${input.trainingDaysPerWeek}× a week now. Maintenance counts what you do now; update it once the plan is a habit.`,
        tdee: r.scenario.tdee,
        delta: r.delta,
      });
  }
  const current = input.avgSteps ?? null;
  if (stepGoal && stepGoal > 0 && (current == null || stepGoal > current)) {
    const r = whatIfMaintenance(input, { avgSteps: stepGoal });
    if (Math.abs(r.delta) >= 5)
      out.push({
        id: 'step_goal',
        title: `If you walked ${stepGoal.toLocaleString('en-US')} steps a day`,
        detail:
          current == null
            ? 'Your step goal, compared with typical steps for your activity level. A goal isn’t counted until you walk it.'
            : `Your step goal, compared with your current ${current.toLocaleString('en-US')} a day. A goal isn’t counted until you walk it.`,
        tdee: r.scenario.tdee,
        delta: r.delta,
      });
  }
  return out;
}

/** Step-by-step derivation of a computed plan, with the actual numbers (for onboarding and the targets screen). */
export function explainComputedPlan(i: PlanInput, plan: Plan, weightUnit: 'kg' | 'lb' = 'kg'): ExplainSection[] {
  const p = i.profile;
  if (!p.sex || !p.height_cm || !p.birth_date) return [];
  return explainPlan({
    sex: p.sex,
    weightKg: i.weightKg,
    heightCm: p.height_cm,
    age: ageFromBirthDate(p.birth_date),
    bodyFatPct: i.bodyFatPct,
    activity: p.activity_level,
    avgSteps: p.avg_steps,
    trainingDaysPerWeek: currentSessionsPerWeek(p),
    plannedSessionsPerWeek: plannedSessionsPerWeek(p),
    sessionMinutes: p.session_minutes,
    intensity: p.training_intensity,
    goal: i.goal,
    goals: plan.goals,
    strategy: plan.strategy,
    method: plan.method,
    estimate: plan.estimate,
    tdee: plan.tdee,
    maintenanceOverride: plan.maintenanceSource === 'custom' ? plan.maintenance : null,
    calories: plan.calories,
    macros: plan.macros,
    weightUnit,
  });
}

/** Plan from the stored profile, latest weight and active goal (all selected goals). */
export function currentPlan(): Plan | null {
  const goal = getActiveGoal();
  const w = latestWeightKg();
  if (!goal || !w) return null;
  const profile = getProfile();
  return computePlan({
    profile,
    weightKg: w,
    bodyFatPct: latestBodyFat(),
    goal: goal.type,
    secondaryGoals: profile.secondary_goals,
    strategy: goal.calorie_strategy,
    customAdjust: goal.custom_adjust_kcal,
    maintenanceOverride: goal.maintenance_override_kcal,
  });
}

// ───────────────────────── Review (never a silent change) ─────────────────────────

export interface TargetsReview {
  /** The saved target in effect now. */
  saved: TargetRow;
  /** What the current formula and goals give. */
  plan: Plan;
  next: MacroSet;
  /** next − saved. */
  diff: TargetComparison;
}

/** kv key remembering a dismissed review (the saved target id and the numbers that were offered). */
export const TARGETS_REVIEW_KEY = 'nutrition.targets_review_dismissed';

interface ReviewDismissal {
  targetId: string;
  kcal: number;
  protein: number;
}

const planMacroSet = (plan: Plan): MacroSet => ({ kcal: plan.calories.kcal, protein: plan.macros.protein, carbs: plan.macros.carbs, fat: plan.macros.fat, fiber: plan.macros.fiber });

/**
 * Whether to offer "Review your targets": the target in effect was calculated (not the
 * person's own numbers, a coach's or a check-in's), there is no training/rest split, and what
 * the formula gives now differs noticeably (see `compareTargets`). A dismissed review stays
 * hidden until the saved target or the offered numbers change. Reading never writes.
 */
export function targetsReview(plan: Plan | null = currentPlan(), date: DayKey = today()): TargetsReview | null {
  if (!plan) return null;
  const set = currentTargetSet(date);
  const saved = set.all;
  if (!saved || set.split || saved.source !== 'calculated') return null;
  const next = planMacroSet(plan);
  const diff = compareTargets(saved, next);
  if (!diff.noticeable) return null;
  const d = kvGet<ReviewDismissal | null>(TARGETS_REVIEW_KEY, null);
  if (d && d.targetId === saved.id && d.kcal === next.kcal && d.protein === next.protein) return null;
  return { saved, plan, next, diff };
}

/** "Keep my targets": hides this review; the saved targets stay exactly as they are. */
export function dismissTargetsReview(r: Pick<TargetsReview, 'saved' | 'next'>): void {
  kvSet(TARGETS_REVIEW_KEY, { targetId: r.saved.id, kcal: r.next.kcal, protein: r.next.protein } satisfies ReviewDismissal);
}

/** "Use new targets": saves the reviewed plan as a new calculated target from today (history is kept). */
export function acceptTargetsReview(r: Pick<TargetsReview, 'plan'>): string {
  return applyPlan(r.plan, 'calculated');
}

export interface TargetRow {
  id: string;
  effective_from: DayKey;
  day_type: 'all' | 'training' | 'rest';
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  source: 'calculated' | 'adaptive' | 'manual' | 'coach';
  tdee_estimate: number | null;
  notes: string | null;
}

export function saveTargets(t: Omit<TargetRow, 'id' | 'effective_from' | 'day_type'> & { effective_from?: DayKey; day_type?: TargetRow['day_type'] }): string {
  const id = insert('nutrition_targets', {
    effective_from: t.effective_from ?? today(),
    day_type: t.day_type ?? 'all',
    kcal: Math.round(t.kcal),
    protein: Math.round(t.protein),
    carbs: Math.round(t.carbs),
    fat: Math.round(t.fat),
    fiber: Math.round(t.fiber),
    source: t.source,
    tdee_estimate: t.tdee_estimate,
    notes: t.notes,
  });
  emit('nutrition_targets');
  return id;
}

/** Targets in effect on a date (a specific day type wins over 'all'). */
export function targetsFor(date: DayKey = today(), dayType: 'training' | 'rest' | null = null): TargetRow | null {
  if (dayType) {
    const specific = db().get<TargetRow>(`SELECT * FROM nutrition_targets WHERE ${ALIVE} AND effective_from <= ? AND day_type = ? ORDER BY effective_from DESC, created_at DESC LIMIT 1`, [date, dayType]);
    const all = db().get<TargetRow>(`SELECT * FROM nutrition_targets WHERE ${ALIVE} AND effective_from <= ? AND day_type = 'all' ORDER BY effective_from DESC, created_at DESC LIMIT 1`, [date]);
    if (specific && (!all || specific.effective_from >= all.effective_from)) return specific;
    return all ?? null;
  }
  return db().get<TargetRow>(`SELECT * FROM nutrition_targets WHERE ${ALIVE} AND effective_from <= ? AND day_type = 'all' ORDER BY effective_from DESC, created_at DESC LIMIT 1`, [date]) ?? null;
}

export function applyPlan(plan: Plan, source: TargetRow['source'] = 'calculated'): string {
  return saveTargets({ ...plan.macros, kcal: plan.calories.kcal, source, tdee_estimate: plan.maintenance, notes: [...plan.calories.warnings, ...plan.macros.notes].join('\n') || null });
}

/** Training vs rest day: a workout logged that day, else the day's schedule, else the profile's training weekdays (0 = Monday). */
export function dayTypeInfo(date: DayKey, profile: Pick<Profile, 'training_days'> = getProfile()): DayTypeInfo {
  const logged = db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM workout_sessions WHERE ${ALIVE} AND date = ?`, [date])?.n ?? 0;
  const scheduled = logged ? [] : db().all<{ kind: string; status: string }>(`SELECT kind, status FROM scheduled_workouts WHERE ${ALIVE} AND date = ?`, [date]);
  return resolveDayType({ loggedWorkouts: logged, scheduled, plannedWeekday: profile.training_days.includes(weekday(date)) });
}

export function dayTypeFor(date: DayKey, profile: Pick<Profile, 'training_days'> = getProfile()): 'training' | 'rest' {
  return dayTypeInfo(date, profile).type;
}

/** Targets for a date honouring a training/rest split when one is set. */
export function targetsForDay(date: DayKey = today()): TargetRow | null {
  return targetsFor(date, dayTypeFor(date));
}

export interface MacroSet {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

export interface TargetSet {
  all: TargetRow | null;
  training: TargetRow | null;
  rest: TargetRow | null;
  /** Training/rest rows are newer than (or as new as) the all-days row. */
  split: boolean;
}

export function currentTargetSet(date: DayKey = today()): TargetSet {
  const all = targetsFor(date);
  const specific = (t: 'training' | 'rest') =>
    db().get<TargetRow>(`SELECT * FROM nutrition_targets WHERE ${ALIVE} AND effective_from <= ? AND day_type = ? ORDER BY effective_from DESC, created_at DESC LIMIT 1`, [date, t]) ?? null;
  const training = specific('training');
  const rest = specific('rest');
  const split = !!(training && rest && (!all || (training.effective_from >= all.effective_from && rest.effective_from >= all.effective_from)));
  return { all, training: split ? training : null, rest: split ? rest : null, split };
}

/**
 * Saves the all-days target plus optional training/rest targets effective from a date.
 * Rows already effective that same day are replaced, so turning a split off takes effect
 * immediately.
 */
export function saveTargetSet(i: { base: MacroSet; split?: { training: MacroSet; rest: MacroSet } | null; source: TargetRow['source']; tdee?: number | null; notes?: string | null; effectiveFrom?: DayKey }): void {
  const from = i.effectiveFrom ?? today();
  const common = { source: i.source, tdee_estimate: i.tdee != null ? Math.round(i.tdee) : null, notes: i.notes ?? null, effective_from: from };
  batch(() =>
    db().tx(() => {
      removeWhere('nutrition_targets', 'effective_from = ?', [from], { emit: false });
      saveTargets({ ...i.base, ...common, day_type: 'all' });
      if (i.split) {
        saveTargets({ ...i.split.training, ...common, day_type: 'training' });
        saveTargets({ ...i.split.rest, ...common, day_type: 'rest' });
      }
    }),
  );
}
