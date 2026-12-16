/**
 * Bridges profile/goal data and the pure nutrition engine: computes the calculated plan
 * (resting energy → maintenance → calorie target → macros) and stores targets.
 *
 * Saved targets are never rewritten by a formula change: `targetsReview()` compares the latest
 * calculated target with what the formula gives now, and nothing changes until the person
 * accepts it (`acceptTargetsReview`).
 */
import { addDays, ageFromBirthDate, startOfWeek, today, weekday, type DayKey } from '@/core/dates';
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
import { exerciseHours, legacyCurrentActivity, rangeWithUnknownTraining, totalSessions, type CurrentActivity, type ForgeEstimate, type SessionType } from '@/core/nutrition/forgeEstimate';
import { parseBasis, type TargetBasis } from '@/core/nutrition/macroFormats';
import { nutritionSafety, type NutritionSafety } from '@/core/nutrition/safety';
import { actualTrainingDays, type TrainingDaysSource } from '@/core/nutrition/weekly';
import { explainPlan, type ExplainSection } from '@/core/nutrition/explain';
import { normalizeGoals, nutritionStrategyFor, type NutritionStrategy } from '@/core/nutrition/goals';
import { calorieFloor, calorieTarget, defaultStrategyForGoals, macroTargets, trainingRestSplit, type CalorieStrategy, type CalorieTarget, type MacroTargets } from '@/core/nutrition/targets';
import { compareTargets, maintenanceRange, MAX_MAINTENANCE, MIN_MAINTENANCE, rangeFrom, type MaintenanceRange, type TargetComparison } from '@/core/nutrition/targetEditor';
import type { FitnessGoal, StandardActivity, TdeeMethod } from '@/core/types';
import { batch, emit } from '@/db/bus';
import { db } from '@/db/driver';
import { ALIVE, insert, kvGet, kvSet, removeWhere } from '@/db/helpers';
import { latestBodyFat, latestWeightKg } from '@/db/repos/body';
import { getNutritionPrefs } from '@/db/repos/nutrition/prefs';
import { getActiveGoal, getPreferences, getProfile, type Profile } from '@/db/repos/settings';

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
  /** Maintenance method (default: `profile.tdee_method`, else the Forge estimate). */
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
  /** The Forge estimate behind the plan (null with the classic multiplier only when measurements are impossible). */
  forge: ForgeEstimate | null;
  /** Current training was never answered (older profiles): counted as none, range reaches up to the plan. */
  trainingUnknown: boolean;
  /** Under 18 or underweight: no deficits (see core/nutrition/safety.ts). */
  safety: NutritionSafety;
}

/**
 * What the person does NOW: `current_activity` (1.6), else the 1.5 count as weight training,
 * else null (not known). Never the planned training days (audit NC-2).
 */
export function currentActivityFor(p: Pick<Profile, 'current_sessions_per_week' | 'session_minutes'> & { current_activity?: CurrentActivity | null }): CurrentActivity | null {
  return p.current_activity ?? legacyCurrentActivity(p.current_sessions_per_week, p.session_minutes);
}

/** Sessions a week the person trains NOW; null = not known (never the planned days). */
export function currentSessionsPerWeek(p: Pick<Profile, 'current_sessions_per_week' | 'session_minutes'> & { current_activity?: CurrentActivity | null }): number | null {
  const a = currentActivityFor(p);
  return a ? totalSessions(a) : null;
}

/** Sessions a week the person plans (their preferred training days). Only ever a what-if for maintenance. */
export const plannedSessionsPerWeek = (p: Pick<Profile, 'training_days'>): number => p.training_days.length;

/** Planned training as an activity (weight training on the planned days), for the what-if. */
export const plannedActivityFor = (p: Pick<Profile, 'training_days' | 'session_minutes'>): CurrentActivity => ({
  sessions: p.training_days.length ? [{ type: 'resistance', perWeek: p.training_days.length, minutes: p.session_minutes > 0 ? p.session_minutes : 60 }] : [],
  stepsIncludeWorkouts: null,
  source: 'answer',
  updatedAt: null,
});

const CARDIO_TYPE: Record<string, SessionType> = {
  walking: 'walk',
  walking_pad: 'walk',
  incline_walk: 'walk',
  hiking: 'walk',
  running: 'run',
  treadmill: 'run',
  cycling: 'cycle',
  stationary_bike: 'cycle',
  swimming: 'swim',
  sports: 'sport',
  hiit: 'circuit',
  stairmaster: 'circuit',
  elliptical: 'circuit',
  rowing: 'circuit',
};

/**
 * What logged workouts say the person does now, once there are 4+ weeks of workout history: the
 * last 28 days, a week at a time. Offered as a suggestion only; nothing is saved without a tap.
 */
export function loggedActivitySuggestion(date: DayKey = today()): CurrentActivity | null {
  const firstW = db().get<{ d: string | null }>(`SELECT MIN(date) AS d FROM workout_sessions WHERE ${ALIVE}`)?.d ?? null;
  const firstC = db().get<{ d: string | null }>(`SELECT MIN(date) AS d FROM cardio_sessions WHERE ${ALIVE}`)?.d ?? null;
  const first = [firstW, firstC].filter((d): d is string => !!d).sort()[0];
  if (!first || first > addDays(date, -28)) return null;
  const from = addDays(date, -28);
  const sessions: CurrentActivity['sessions'] = [];
  const w = db().get<{ n: number; sec: number | null }>(`SELECT COUNT(*) AS n, AVG(duration_sec) AS sec FROM workout_sessions WHERE ${ALIVE} AND date >= ? AND date < ?`, [from, date]);
  const half = (n: number) => Math.round((n / 4) * 2) / 2;
  const mins = (sec: number | null | undefined, d: number) => (sec && sec > 0 ? Math.max(5, Math.round(sec / 60 / 5) * 5) : d);
  if (w && w.n > 0 && half(w.n) > 0) sessions.push({ type: 'resistance', perWeek: half(w.n), minutes: mins(w.sec, 60), effort: null });
  const rows = db().all<{ activity: string; n: number; sec: number | null }>(
    `SELECT activity, COUNT(*) AS n, AVG(duration_sec) AS sec FROM cardio_sessions WHERE ${ALIVE} AND date >= ? AND date < ? GROUP BY activity`,
    [from, date],
  );
  const byType = new Map<SessionType, { n: number; sec: number }>();
  for (const r of rows) {
    const t = CARDIO_TYPE[r.activity];
    if (!t) continue;
    const cur = byType.get(t) ?? { n: 0, sec: 0 };
    byType.set(t, { n: cur.n + r.n, sec: cur.sec + (r.sec ?? 0) * r.n });
  }
  for (const [type, v] of byType) if (half(v.n) > 0) sessions.push({ type, perWeek: half(v.n), minutes: mins(v.n ? v.sec / v.n : null, 30), effort: 'moderate' });
  return { sessions, stepsIncludeWorkouts: null, source: 'logged', updatedAt: null };
}

/** The method the app uses: the classic multiplier only when chosen; null and the 1.5 detailed method read as the Forge estimate. */
export const resolveMethod = (m: TdeeMethod | null | undefined): TdeeMethod => (m === 'standard' ? 'standard' : 'forge');

/** Formula input from a profile (null when sex, height or age is missing). */
export function tdeeInputFor(p: Profile, weightKg: number, bodyFatPct?: number | null): TdeeInput | null {
  if (!p.sex || !p.height_cm || !p.birth_date || !weightKg) return null;
  const current = currentActivityFor(p);
  const sessions = totalSessions(current);
  return {
    sex: p.sex,
    weightKg,
    heightCm: p.height_cm,
    age: ageFromBirthDate(p.birth_date),
    bodyFatPct,
    activity: p.activity_level,
    avgSteps: p.avg_steps,
    trainingDaysPerWeek: sessions,
    sessionMinutes: sessions > 0 && current ? (exerciseHours(current) * 60) / sessions : p.session_minutes,
    intensity: p.training_intensity,
  };
}

/** Maintenance input (every method) from a profile; `method`/`standardActivity` override the profile's. */
export function maintenanceInputFor(
  p: Profile,
  weightKg: number,
  bodyFatPct?: number | null,
  o: { method?: TdeeMethod | null; standardActivity?: StandardActivity | null; current?: CurrentActivity | null } = {},
): MaintenanceInput | null {
  const base = tdeeInputFor(p, weightKg, bodyFatPct);
  if (!base) return null;
  const prefs = safePrefs();
  // "Not sure" about steps: the level picked in setup or on the targets screen sets assumed steps.
  const notSure = (prefs.notSureLevel ?? (p.avg_steps == null ? p.standard_activity : null)) as StandardActivity | null;
  return {
    ...base,
    method: resolveMethod(o.method ?? p.tdee_method),
    standardActivity: o.standardActivity !== undefined ? o.standardActivity : p.standard_activity,
    occupation: p.occupation,
    current: o.current !== undefined ? o.current : currentActivityFor(p),
    notSureLevel: notSure && notSure in STANDARD_ACTIVITY_LABELS ? notSure : null,
    overrides: prefs.useAssumptions ? prefs.assumptions : null,
  };
}

/** Nutrition preferences, or the defaults when the database isn't open (pure callers in tests). */
function safePrefs() {
  try {
    return getNutritionPrefs();
  } catch {
    return { assumptions: null, useAssumptions: false, notSureLevel: null } as Pick<ReturnType<typeof getNutritionPrefs>, 'assumptions' | 'useAssumptions' | 'notSureLevel'>;
  }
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
  const safety = nutritionSafety({ age: input.age, weightKg: i.weightKg, heightCm: p.height_cm });
  const calories = calorieTarget({ tdee: maintenance, bmr: estimate.bmr, sex: p.sex, weightKg: i.weightKg, strategy, customAdjust: i.customAdjust, age: input.age, heightCm: p.height_cm });
  const current = input.current ?? null;
  const resistanceTraining = (current?.sessions ?? []).some((x) => x.type === 'resistance' || x.type === 'circuit') || plannedSessionsPerWeek(p) > 0;
  const macros = macroTargets({
    kcal: calories.kcal,
    weightKg: i.weightKg,
    heightCm: p.height_cm,
    goal: i.goal,
    goals,
    bodyFatPct: i.bodyFatPct,
    resistanceTraining,
    adjustment: calories.kcal - maintenance,
    weeklyTrainingMinutes: current ? exerciseHours(current) * 60 : null,
  });
  const nutrition = nutritionStrategyFor(normalizeGoals(i.goal, goals.slice(1)), { resistanceTraining });
  const forge = estimate.forge;
  const trainingUnknown = current == null;
  let range = maintenanceRange(maintenance, custom ? 'custom' : 'formula');
  if (!custom && estimate.method === 'forge' && forge) {
    // The range comes from the parts (audit §3.4); unknown current training reaches up to the plan.
    const planned = trainingUnknown ? estimateMaintenance({ ...input, current: plannedActivityFor(p) }).tdee - estimate.tdee : 0;
    const r = trainingUnknown ? rangeWithUnknownTraining(forge, planned) : forge.range;
    range = rangeFrom(maintenance, r.low, r.high);
  }
  return {
    tdee: estimate.advanced,
    estimate,
    method: estimate.method,
    activity: estimate.standard.suggestion,
    maintenance,
    maintenanceSource: custom ? 'custom' : 'formula',
    range,
    calories,
    macros,
    strategy,
    goals,
    nutrition,
    resistanceTraining,
    forge,
    trainingUnknown,
    safety,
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
 * What-ifs that never change targets: the planned training when it differs from what the person
 * does now, and the step goal when it is above their current steps. Planned training is only ever
 * a what-if (audit NC-2): "A future goal of six gym sessions must not count as six sessions now."
 */
export function planWhatIfs(p: Profile, weightKg: number, bodyFatPct: number | null | undefined, stepGoal: number | null | undefined, method?: TdeeMethod | null): PlanWhatIf[] {
  const input = maintenanceInputFor(p, weightKg, bodyFatPct, { method });
  if (!input) return [];
  const out: PlanWhatIf[] = [];
  const planned = plannedSessionsPerWeek(p);
  const now = input.current ? totalSessions(input.current) : null;
  if (planned > 0 && planned !== now) {
    const plan = plannedActivityFor(p);
    // Planned sessions are added to anything else done now that isn't weight training.
    const others = (input.current?.sessions ?? []).filter((x) => x.type !== 'resistance');
    const r = whatIfMaintenance(input, { current: { ...(input.current ?? plan), sessions: [...others, ...plan.sessions] }, trainingDaysPerWeek: planned, sessionMinutes: plan.sessions[0]?.minutes ?? p.session_minutes });
    const nowText = now == null ? 'Forge doesn’t know how often you train now, so it counts none until you say.' : now === 0 ? 'You don’t train yet.' : `You train ${now}× a week now.`;
    if (Math.abs(r.delta) >= 5)
      out.push({
        id: 'planned_training',
        title: `If you train ${planned}× a week as planned`,
        detail:
          input.method === 'standard' && r.scenario.standard.level !== r.base.standard.level
            ? `${nowText} The plan would suggest ${STANDARD_ACTIVITY_LABELS[r.scenario.standard.level].label.toLowerCase()}. Maintenance counts what you do now.`
            : `${nowText} Maintenance counts what you do now; update it once the plan is a habit.`,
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
            ? 'Your step goal, compared with typical steps for your day. A goal isn’t counted until you walk it.'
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
    trainingDaysPerWeek: currentSessionsPerWeek(p) ?? 0,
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
  /** Why the numbers differ, in plain words. */
  reasons: string[];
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
  // Until Forge knows how the person trains now, a lower number could just be missing training.
  if (plan.trainingUnknown) return null;
  const next = planMacroSet(plan);
  const diff = compareTargets(saved, next);
  if (!diff.noticeable) return null;
  const d = kvGet<ReviewDismissal | null>(TARGETS_REVIEW_KEY, null);
  if (d && d.targetId === saved.id && d.kcal === next.kcal && d.protein === next.protein) return null;
  return { saved, plan, next, diff, reasons: reviewReasons(saved, plan) };
}

const k10 = (v: number) => (Math.round(v / 10) * 10).toLocaleString('en-US');

/** Why a calculated target and today's plan differ (shown on the review card). */
export function reviewReasons(saved: Pick<TargetRow, 'kcal' | 'tdee_estimate'>, plan: Plan): string[] {
  const out: string[] = [];
  const before = saved.tdee_estimate;
  if (before != null && Math.abs(before - plan.maintenance) >= 30)
    out.push(`Maintenance was ${k10(before)} kcal when these targets were saved; it’s now about ${k10(plan.maintenance)} (likely ${k10(plan.range.low)}–${k10(plan.range.high)}).`);
  if (plan.method === 'forge')
    out.push('Since 1.6, Forge estimates maintenance from what you do now (work day, steps and each kind of training) instead of a multiplier, and planned sessions are only a what-if.');
  out.push('Nothing changes unless you choose to update.');
  return out;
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
  /** 'weekday' rows (1.6) hold one weekday's target (`weekday`, 0 = Monday); 1.5 ignores them. */
  day_type: 'all' | 'training' | 'rest' | 'weekday';
  weekday?: number | null;
  /** How each macro was entered (g, g/kg, g/lb, %), the split shift… (1.6). */
  basis_json?: string | null;
  /** Optional targets: sodium range, sugar and saturated fat limits (1.6). */
  extras_json?: string | null;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  source: 'calculated' | 'adaptive' | 'manual' | 'coach';
  tdee_estimate: number | null;
  notes: string | null;
}

export function saveTargets(
  t: Omit<TargetRow, 'id' | 'effective_from' | 'day_type' | 'basis_json' | 'extras_json'> & { effective_from?: DayKey; day_type?: TargetRow['day_type']; basis?: TargetBasis | null; extras?: Record<string, unknown> | null },
): string {
  const id = insert('nutrition_targets', {
    effective_from: t.effective_from ?? today(),
    day_type: t.day_type ?? 'all',
    weekday: t.day_type === 'weekday' ? (t.weekday ?? null) : null,
    basis_json: t.basis ? JSON.stringify(t.basis) : null,
    extras_json: t.extras ? JSON.stringify(t.extras) : null,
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
  const m = plan.macros;
  return saveTargets({
    kcal: plan.calories.kcal,
    protein: m.protein,
    carbs: m.carbs,
    fat: m.fat,
    fiber: m.fiber,
    source,
    tdee_estimate: plan.maintenance,
    notes: [...plan.calories.warnings, ...m.notes].join('\n') || null,
    basis: { carbsRemainder: true },
  });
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

/**
 * Training days a week from the actual schedule (scheduled sessions in the 4 weeks from `date`),
 * else workouts logged in the 4 weeks before it (audit NC-10). Never the planned weekdays.
 */
export function actualTrainingDaysFor(date: DayKey = today()): { perWeek: number; source: TrainingDaysSource } {
  const end = addDays(date, 27);
  const scheduled = db()
    .all<{ date: string }>(`SELECT DISTINCT date FROM scheduled_workouts WHERE ${ALIVE} AND date >= ? AND date <= ? AND kind = 'workout' AND status != 'skipped'`, [date, end])
    .map((r) => r.date);
  const logged = db()
    .all<{ date: string }>(`SELECT DISTINCT date FROM workout_sessions WHERE ${ALIVE} AND date >= ? AND date < ?`, [addDays(date, -28), date])
    .map((r) => r.date);
  return actualTrainingDays({ from: date, scheduled, logged });
}

/** Weekday target rows in effect on a date (Monday first), when newer than the all-days row. */
export function weekdayTargets(date: DayKey = today()): (TargetRow | null)[] | null {
  const all = targetsFor(date);
  const rows = db().all<TargetRow>(
    `SELECT * FROM nutrition_targets WHERE ${ALIVE} AND effective_from <= ? AND day_type = 'weekday' AND effective_from >= ? ORDER BY effective_from DESC, created_at DESC`,
    [date, all?.effective_from ?? '0000-01-01'],
  );
  if (!rows.length) return null;
  const from = rows[0].effective_from;
  const out: (TargetRow | null)[] = Array.from({ length: 7 }, () => null);
  for (const r of rows) if (r.effective_from === from && r.weekday != null && r.weekday >= 0 && r.weekday < 7 && !out[r.weekday]) out[r.weekday] = r;
  return out;
}

/** Training-type days in the calendar week holding `date` (each day typed as `dayTypeFor` does). */
export function trainingDaysInWeek(date: DayKey = today(), profile: Pick<Profile, 'training_days'> = getProfile()): number {
  const start = startOfWeek(date, getPreferences().week_start);
  let n = 0;
  for (let i = 0; i < 7; i++) if (dayTypeFor(addDays(start, i), profile) === 'training') n++;
  return n;
}

/**
 * Targets for a date: a weekday target when set; else a training/rest split rebuilt for this
 * week's training days (logged, scheduled, else the training weekdays: the same rule that types
 * each day), so the week's total stays 7 × the daily target whatever the schedule does; else the
 * all-days target.
 */
export function targetsForDay(date: DayKey = today()): TargetRow | null {
  const week = weekdayTargets(date);
  const wd = week?.[weekday(date)];
  if (wd) return wd;
  const set = currentTargetSet(date);
  const type = dayTypeFor(date);
  if (set.split && set.all && set.training && set.rest) {
    const shift = parseBasis(set.all.basis_json).split?.shift;
    if (shift != null && shift > 0) {
      const profile = getProfile();
      const floor = calorieFloor(profile.sex ?? 'male', 0);
      const s = trainingRestSplit({ ...set.all, notes: [] }, trainingDaysInWeek(date), shift, floor);
      const day = type === 'training' ? s.training : s.rest;
      const row = type === 'training' ? set.training : set.rest;
      return { ...row, kcal: day.kcal, protein: day.protein, carbs: day.carbs, fat: day.fat, fiber: day.fiber };
    }
  }
  return targetsFor(date, type);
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
export function saveTargetSet(i: {
  base: MacroSet;
  split?: { training: MacroSet; rest: MacroSet; shift?: number } | null;
  /** Seven weekday targets, Monday first (1.6); `locked` marks days fixed by hand. */
  week?: { days: MacroSet[]; locked: boolean[] } | null;
  source: TargetRow['source'];
  tdee?: number | null;
  notes?: string | null;
  effectiveFrom?: DayKey;
  basis?: TargetBasis | null;
  extras?: Record<string, unknown> | null;
}): string[] {
  const from = i.effectiveFrom ?? today();
  const common = { source: i.source, tdee_estimate: i.tdee != null ? Math.round(i.tdee) : null, notes: i.notes ?? null, effective_from: from };
  const ids: string[] = [];
  const basis: TargetBasis | null = i.split?.shift != null ? { ...(i.basis ?? {}), split: { shift: i.split.shift } } : (i.basis ?? null);
  batch(() =>
    db().tx(() => {
      removeWhere('nutrition_targets', 'effective_from = ?', [from], { emit: false });
      ids.push(saveTargets({ ...i.base, ...common, day_type: 'all', basis, extras: i.extras }));
      if (i.split) {
        ids.push(saveTargets({ ...i.split.training, ...common, day_type: 'training', basis: i.basis, extras: i.extras }));
        ids.push(saveTargets({ ...i.split.rest, ...common, day_type: 'rest', basis: i.basis, extras: i.extras }));
      }
      if (i.week && i.week.days.length === 7)
        i.week.days.forEach((d, wd) => ids.push(saveTargets({ ...d, ...common, day_type: 'weekday', weekday: wd, basis: { ...(i.basis ?? {}), locked: !!i.week?.locked[wd] }, extras: i.extras })));
    }),
  );
  return ids;
}

/** Undo for a set saved by `saveTargetSet` (e.g. an automatic adjustment): removes those rows. */
export function removeTargetRows(ids: readonly string[]): void {
  if (!ids.length) return;
  batch(() => db().tx(() => ids.forEach((id) => removeWhere('nutrition_targets', 'id = ?', [id], { emit: false }))));
  emit('nutrition_targets');
}
