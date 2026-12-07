/**
 * Bridges profile/goal data and the pure nutrition engine: computes the initial
 * calculated plan (BMR → TDEE → calorie target → macros) and stores targets.
 */
import { ageFromBirthDate, today, weekday, type DayKey } from '@/core/dates';
import { resolveDayType, type DayTypeInfo } from '@/core/nutrition/dayType';
import { estimateTdee, whatIf, type TdeeBreakdown, type TdeeInput } from '@/core/nutrition/energy';
import { explainPlan, type ExplainSection } from '@/core/nutrition/explain';
import { calorieTarget, defaultStrategyForGoal, macroTargets, type CalorieStrategy, type CalorieTarget, type MacroTargets } from '@/core/nutrition/targets';
import { MAX_MAINTENANCE, MIN_MAINTENANCE } from '@/core/nutrition/targetEditor';
import type { FitnessGoal } from '@/core/types';
import { batch, emit } from '@/db/bus';
import { db } from '@/db/driver';
import { ALIVE, insert, removeWhere } from '@/db/helpers';
import { latestBodyFat, latestWeightKg } from '@/db/repos/body';
import { getActiveGoal, getProfile, type Profile } from '@/db/repos/settings';

export interface PlanInput {
  profile: Profile;
  weightKg: number;
  bodyFatPct?: number | null;
  goal: FitnessGoal;
  strategy?: CalorieStrategy;
  customAdjust?: number | null;
  /** Maintenance the user set themselves (goal.maintenance_override_kcal); replaces the estimate. */
  maintenanceOverride?: number | null;
}

export interface Plan {
  tdee: TdeeBreakdown;
  /** Maintenance the calorie target is built on: the estimate, or the user's own number. */
  maintenance: number;
  maintenanceSource: 'formula' | 'custom';
  calories: CalorieTarget;
  macros: MacroTargets;
  strategy: CalorieStrategy;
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
  };
}

const validOverride = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v >= MIN_MAINTENANCE && v <= MAX_MAINTENANCE;

export function computePlan(i: PlanInput): Plan | null {
  const p = i.profile;
  const input = tdeeInputFor(p, i.weightKg, i.bodyFatPct);
  if (!input || !p.sex || !p.height_cm) return null;
  const tdee = estimateTdee(input);
  const custom = validOverride(i.maintenanceOverride);
  const maintenance = custom ? (i.maintenanceOverride as number) : tdee.tdee;
  const strategy = i.strategy ?? defaultStrategyForGoal(i.goal);
  const calories = calorieTarget({ tdee: maintenance, bmr: tdee.bmr, sex: p.sex, weightKg: i.weightKg, strategy, customAdjust: i.customAdjust });
  const macros = macroTargets({ kcal: calories.kcal, weightKg: i.weightKg, heightCm: p.height_cm, goal: i.goal, bodyFatPct: i.bodyFatPct });
  return { tdee, maintenance, maintenanceSource: custom ? 'custom' : 'formula', calories, macros, strategy };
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
 * person does now, and the step goal when it is above their current steps.
 */
export function planWhatIfs(p: Profile, weightKg: number, bodyFatPct: number | null | undefined, stepGoal: number | null | undefined): PlanWhatIf[] {
  const input = tdeeInputFor(p, weightKg, bodyFatPct);
  if (!input) return [];
  const out: PlanWhatIf[] = [];
  const planned = plannedSessionsPerWeek(p);
  if (planned !== input.trainingDaysPerWeek) {
    const r = whatIf(input, { trainingDaysPerWeek: planned });
    out.push({
      id: 'planned_training',
      title: `If you train ${planned}× a week as planned`,
      detail: `You train ${input.trainingDaysPerWeek}× a week now. Maintenance counts what you do now; update it once the plan is a habit.`,
      tdee: r.scenario.tdee,
      delta: r.delta,
    });
  }
  const current = input.avgSteps ?? null;
  if (stepGoal && stepGoal > 0 && (current == null || stepGoal > current)) {
    const r = whatIf(input, { avgSteps: stepGoal });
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
    goal: i.goal,
    strategy: plan.strategy,
    tdee: plan.tdee,
    maintenanceOverride: plan.maintenanceSource === 'custom' ? plan.maintenance : null,
    calories: plan.calories,
    macros: plan.macros,
    weightUnit,
  });
}

/** Plan from the stored profile, latest weight and active goal. */
export function currentPlan(): Plan | null {
  const goal = getActiveGoal();
  const w = latestWeightKg();
  if (!goal || !w) return null;
  return computePlan({
    profile: getProfile(),
    weightKg: w,
    bodyFatPct: latestBodyFat(),
    goal: goal.type,
    strategy: goal.calorie_strategy,
    customAdjust: goal.custom_adjust_kcal,
    maintenanceOverride: goal.maintenance_override_kcal,
  });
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
