/**
 * Onboarding answers, their starting values (first run from the device locale, redo from what is
 * saved) and per-step validation. No React and no database writes here (see save.ts).
 *
 * Steps: Welcome · About you (name, optional picture, units) · Body · Goals (up to three) ·
 * Daily activity (what the calorie target reads: training now, its length and effort, the work
 * day, and steps or "not sure" with an activity level the person picks) · Appearance (optional,
 * saved as you tap). Body and Daily activity can be skipped ("Set up nutrition later"): no
 * targets are invented then, and Nutrition offers to set them up (audit HH-6).
 *
 * Training answers (experience, training days, equipment, injuries, training preferences) and
 * food and sleep are not asked here: the plan builder and Profile › Goals ask them, and setup
 * never changes what is saved for them. Nothing the calculation needs is filled in silently: on a
 * first run each activity answer is given, or "not sure" with a visible choice.
 */
import { addDays, ageFromBirthDate, birthDateFromAge, diffDays, today, type DayKey } from '@/core/dates';
import { OCCUPATION_ACTIVITY_LEVEL } from '@/core/nutrition/energy';
import { totalSessions, usesEffort, type CardioEffort, type CurrentActivity, type SessionType } from '@/core/nutrition/forgeEstimate';
import { normalizeGoals, type GoalSelection } from '@/core/nutrition/goals';
import { targetWeightIssue } from '@/core/nutrition/safety';
import { requiredRate, strategyForAdjustment, weeklyChange } from '@/core/nutrition/targetEditor';
import { defaultStrategyForGoal, defaultStrategyForGoals, STRATEGY_ADJUST, type CalorieStrategy } from '@/core/nutrition/targets';
import { MAX_GOALS, type ActivityLevel, type AvatarConfig, type FitnessGoal, type OccupationType, type Sex, type StandardActivity, type TdeeMethod, type TrainingIntensity } from '@/core/types';
import type { DistanceUnit, FluidUnit, LengthUnit, WeightUnit } from '@/core/units';
import type { Goal, Preferences, Profile } from '@/db/repos/settings';
import type { PlanInput, TargetRow } from '@/features/nutrition/plan';
import { deviceLocale, localeDefaults } from '@/features/profile/locale';

export const ONBOARDING_STEPS = ['Welcome', 'About you', 'Body', 'Goals', 'Daily activity', 'Appearance'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/**
 * Steps that can be skipped as a whole. Body and Daily activity only feed the calorie target, so
 * skipping either one sets nutrition up later (no targets until then, audit HH-6); Appearance
 * keeps the look as it was when the step opened.
 */
export const OPTIONAL_STEPS: readonly OnboardingStep[] = ['Body', 'Daily activity', 'Appearance'];

/** Steps whose answers only the calorie and macro targets read. */
export const NUTRITION_STEPS: readonly OnboardingStep[] = ['Body', 'Daily activity'];

/** The steps shown for these answers: once nutrition is set up later, Daily activity is left out. */
export function stepsFor(f: Pick<OnboardingForm, 'nutritionLater'>): readonly OnboardingStep[] {
  return f.nutritionLater ? ONBOARDING_STEPS.filter((s) => s !== 'Daily activity') : ONBOARDING_STEPS;
}

/** "Step 2 of 5": the welcome screen is not counted. `total` is the number of steps shown. */
export function stepProgress(index: number, steps: number = ONBOARDING_STEPS.length): { current: number; total: number } | null {
  if (index <= 0) return null;
  return { current: index, total: steps - 1 };
}

/** Session lengths offered on the Daily activity step (minutes). */
export const SESSION_MINUTE_CHOICES = [30, 45, 60, 75, 90, 120] as const;

/** Sessions a week offered as chips; "7 or more" opens a stepper up to 14 (two a day). */
export const SESSION_CHOICES = [0, 1, 2, 3, 4, 5, 6] as const;
export const MAX_SESSIONS = 14;

export interface OnboardingForm {
  /** No setup was finished before. A redo accepts activity answers older versions left empty. */
  firstRun: boolean;
  name: string;
  /** Profile picture (null: initials from the name on the accent colour). */
  avatar: AvatarConfig | null;
  unitWeight: WeightUnit;
  unitLength: LengthUnit;
  unitDistance: DistanceUnit;
  unitFluid: FluidUnit;
  /** First day of the week, as an ISO weekday (0 = Monday, 6 = Sunday). Device default on a first run. */
  weekStart: number;
  sex: Sex | null;
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  bodyFat: number | null;
  /** A goal has been picked (first run starts with none; redoing setup starts from the saved ones). */
  goalsChosen: boolean;
  /** Main goal: the first one picked. Leads training style; stored as the active goal. */
  goal: FitnessGoal;
  /** Up to two more goals. Calories follow the body-composition goals; macros consider all of them. */
  secondaryGoals: FitnessGoal[];
  targetWeightKg: number | null;
  /** Optional date to reach the target weight by. */
  targetDate: DayKey | null;
  /** Preferred pace, % of body weight a week (negative = loss); null = the approach's default. */
  ratePct: number | null;
  /** Sessions a week right now; 0 = "I don't train yet"; null = not answered yet. */
  currentSessions: number | null;
  /** Typical length of those sessions in minutes (asked when training now); null = not answered. */
  sessionMinutes: number | null;
  /** Typical session effort (asked for cardio only, audit NC-3); null = not answered. */
  intensity: TrainingIntensity | null;
  /** Main kind of training now (weights unless the person picks another). */
  sessionType: SessionType;
  /** Older non-training activity answer; follows the work day. */
  activity: ActivityLevel;
  /** Kind of work or study day (null = not answered). */
  occupation: OccupationType | null;
  /** Average daily steps now (null = not given). */
  avgSteps: number | null;
  /** "Not sure" about steps: the person picks an activity level instead (`standardActivity`). */
  stepsUnsure: boolean;
  /** Calorie approach: the default for the chosen goals (changed later in Nutrition › Targets). */
  strategy: CalorieStrategy;
  customAdjust: number | null;
  /** Maintenance estimate method (null = standard). Not asked here; kept as saved. */
  method: TdeeMethod | null;
  /** Activity level the person picked (null = Forge's suggestion). Asked when steps are "not sure". */
  standardActivity: StandardActivity | null;
  /**
   * Whether saving replaces the nutrition targets: null = automatic (first run, no saved
   * targets, or an answer changed the plan), else the person's choice (redo only).
   */
  applyTargets: boolean | null;
  /**
   * "Set up nutrition later": Body or Daily activity was skipped. No targets are calculated or
   * saved (saved ones are kept); Nutrition offers to set them up when the person is ready.
   */
  nutritionLater: boolean;
}

/** The saved state onboarding starts from. */
export interface OnboardingStart {
  profile: Profile;
  prefs: Preferences;
  goal: Goal | null;
  latestKg: number | null;
  latestBf: number | null;
  /** The all-days nutrition target in effect now (null: none saved yet). */
  targets?: TargetRow | null;
}

export const selectionOf = (f: Pick<OnboardingForm, 'goal' | 'secondaryGoals'>): GoalSelection => normalizeGoals(f.goal, f.secondaryGoals);

/** Every selected goal, main goal first (none until one is picked). */
export const chosenGoals = (f: Pick<OnboardingForm, 'goal' | 'secondaryGoals' | 'goalsChosen'>): FitnessGoal[] => (f.goalsChosen ? [selectionOf(f).primary, ...selectionOf(f).secondary] : []);

/** Trains now, so the session length and effort count. */
export const trainsNow = (f: Pick<OnboardingForm, 'currentSessions'>): boolean => (f.currentSessions ?? 0) > 0;

/**
 * First run: units and week start from the device locale; every activity answer is empty until
 * the person gives it. Redoing setup: every answer starts from what is saved (units, goals, latest
 * weigh-in, even an empty list). Activity answers an older version left empty show what the
 * calculation already uses (sessions follow the planned days, effort is moderate), and saving
 * keeps them as they were unless they are changed.
 */
export function initialForm(s: OnboardingStart, locale = deviceLocale()): OnboardingForm {
  const { profile: p, prefs, goal } = s;
  const loc = localeDefaults(locale);
  const redo = !!p.onboarded_at;
  const goalType: FitnessGoal = goal?.type ?? 'muscle_building';
  const selection = normalizeGoals(goalType, p.secondary_goals ?? []);
  return {
    firstRun: !redo,
    name: p.display_name ?? '',
    avatar: p.avatar ?? null,
    unitWeight: redo ? prefs.unit_weight : loc.unitWeight,
    unitLength: redo ? prefs.unit_length : loc.unitLength,
    unitDistance: redo ? prefs.unit_distance : loc.unitDistance,
    unitFluid: redo ? prefs.unit_fluid : loc.unitFluid,
    weekStart: redo ? prefs.week_start : loc.weekStart,
    sex: p.sex,
    age: p.birth_date ? ageFromBirthDate(p.birth_date) : null,
    heightCm: p.height_cm,
    weightKg: s.latestKg,
    bodyFat: s.latestBf,
    // A goal saved earlier (a redo, or a restore before setup) counts as picked.
    goalsChosen: !!goal,
    goal: selection.primary,
    secondaryGoals: selection.secondary,
    targetWeightKg: goal?.target_weight_kg ?? null,
    targetDate: goal?.target_date ?? null,
    ratePct: goal?.rate_pct_per_week ?? null,
    // What the person does now; never the planned days (audit NC-2). Unknown stays unknown and is asked.
    currentSessions: p.current_sessions_per_week ?? (p.current_activity ? totalSessions(p.current_activity) : null),
    sessionType: p.current_activity?.sessions[0]?.type ?? 'resistance',
    // The column always holds a number (60 by default), so a first run asks for it.
    sessionMinutes: redo ? p.session_minutes || 60 : null,
    intensity: p.training_intensity ?? (redo ? 'moderate' : null),
    activity: p.activity_level,
    occupation: p.occupation ?? null,
    avgSteps: p.avg_steps,
    stepsUnsure: p.avg_steps == null && p.standard_activity != null,
    strategy: goal?.calorie_strategy ?? defaultStrategyForGoal(goalType),
    customAdjust: goal?.custom_adjust_kcal ?? null,
    method: p.tdee_method ?? null,
    standardActivity: p.standard_activity ?? null,
    applyTargets: null,
    nutritionLater: false,
  };
}

const BODY_FIELDS = ['sex', 'age', 'heightCm', 'weightKg', 'bodyFat'] as const satisfies readonly (keyof OnboardingForm)[];
const ACTIVITY_FIELDS = [
  'currentSessions',
  'sessionMinutes',
  'intensity',
  'sessionType',
  'activity',
  'occupation',
  'avgSteps',
  'stepsUnsure',
  'standardActivity',
] as const satisfies readonly (keyof OnboardingForm)[];

const restored = <F extends OnboardingForm>(f: F, initial: OnboardingForm, keys: readonly (keyof OnboardingForm)[]): F => {
  const out = { ...f } as Record<string, unknown>;
  for (const k of keys) out[k] = initial[k];
  return out as F;
};

/**
 * "Set up nutrition later" on the Body or Daily activity step: that step's answers go back to
 * what they were when setup opened (nothing half-typed is saved; a redo keeps what is saved),
 * and no targets are worked out. The other steps' answers are kept.
 */
export function withNutritionLater<F extends OnboardingForm>(f: F, step: OnboardingStep, initial: OnboardingForm): F {
  const keys = step === 'Body' ? BODY_FIELDS : step === 'Daily activity' ? ACTIVITY_FIELDS : [];
  return { ...restored(f, initial, keys), nutritionLater: true, applyTargets: null };
}

/** Continuing from Body (its answers given): nutrition is being set up now after all. */
export const withNutritionNow = <F extends OnboardingForm>(f: F): F => (f.nutritionLater ? { ...f, nutritionLater: false } : f);

/**
 * The profile as it would be saved (the plan is computed from it, and save.ts writes it).
 * Training settings (experience, days, equipment, injuries, preferences) are never part of it.
 */
export function profileDraft(existing: Profile, f: OnboardingForm): Profile {
  const trains = trainsNow(f);
  return {
    ...existing,
    display_name: f.name.trim() || null,
    sex: f.sex,
    // Keep an exact birth date when the age didn't change.
    birth_date: f.age ? (existing.birth_date && ageFromBirthDate(existing.birth_date) === f.age ? existing.birth_date : birthDateFromAge(f.age)) : null,
    height_cm: f.heightCm,
    activity_level: f.activity,
    occupation: f.occupation,
    avg_steps: f.stepsUnsure ? null : f.avgSteps,
    current_sessions_per_week: f.currentSessions ?? existing.current_sessions_per_week,
    current_activity: currentActivityDraft(existing, f),
    session_minutes: trains && f.sessionMinutes != null ? f.sessionMinutes : existing.session_minutes,
    training_intensity: trains && f.intensity != null ? f.intensity : existing.training_intensity,
    tdee_method: f.method,
    standard_activity: f.standardActivity,
    secondary_goals: selectionOf(f).secondary,
  };
}

const EFFORT_OF: Record<TrainingIntensity, CardioEffort> = { light: 'easy', moderate: 'moderate', hard: 'hard' };

/**
 * Current activity from the answers: one kind of training (weights unless another was picked).
 * A saved activity with several kinds is kept when the answers still match it, so redoing setup
 * never flattens what was entered on the targets screen.
 */
export function currentActivityDraft(existing: Pick<Profile, 'current_activity'>, f: Pick<OnboardingForm, 'currentSessions' | 'sessionMinutes' | 'sessionType' | 'intensity'>): CurrentActivity | null {
  const saved = existing.current_activity ?? null;
  if (f.currentSessions == null) return saved;
  if (saved && totalSessions(saved) === f.currentSessions && saved.sessions[0]?.type === f.sessionType && (f.currentSessions === 0 || saved.sessions[0]?.minutes === f.sessionMinutes)) return saved;
  if (f.currentSessions === 0) return { sessions: [], stepsIncludeWorkouts: saved?.stepsIncludeWorkouts ?? null, source: 'answer', updatedAt: Date.now() };
  return {
    sessions: [{ type: f.sessionType, perWeek: f.currentSessions, minutes: f.sessionMinutes ?? 60, effort: usesEffort(f.sessionType) ? EFFORT_OF[f.intensity ?? 'moderate'] : null }],
    stepsIncludeWorkouts: saved?.stepsIncludeWorkouts ?? null,
    source: 'answer',
    updatedAt: Date.now(),
  };
}

/** The plan input onboarding saves: all goals, their default approach, the activity answers. */
export function planInputFor(f: OnboardingForm, profile: Profile, maintenanceOverride: number | null = null): PlanInput | null {
  if (f.nutritionLater || !f.weightKg) return null;
  return {
    profile,
    weightKg: f.weightKg,
    bodyFatPct: f.bodyFat,
    goal: f.goal,
    secondaryGoals: selectionOf(f).secondary,
    strategy: f.strategy,
    customAdjust: f.strategy === 'custom' ? f.customAdjust : null,
    maintenanceOverride,
    method: f.method,
    standardActivity: f.standardActivity,
  };
}

// ───────────────────────── Edits (pure, so the screen and tests share them) ─────────────────────────

/** Daily adjustment the calorie approach stands for (kcal; negative = deficit). */
export const adjustmentOf = (f: Pick<OnboardingForm, 'strategy' | 'customAdjust'>): number => (f.strategy === 'custom' ? (f.customAdjust ?? 0) : STRATEGY_ADJUST[f.strategy]);

/**
 * A target option: a named approach when it matches, else a custom adjustment with its weekly
 * rate (% of body weight).
 */
export function withAdjustment<F extends OnboardingForm>(f: F, adjustment: number, ratePct?: number | null): F {
  const s = strategyForAdjustment(adjustment, f.strategy);
  const rate = s.strategy === 'custom' ? (ratePct !== undefined ? ratePct : f.weightKg ? Math.round(weeklyChange(s.customAdjust ?? 0, f.weightKg).pctPerWeek * 100) / 100 : null) : null;
  return { ...f, strategy: s.strategy, customAdjust: s.customAdjust, ratePct: rate };
}

/**
 * New goals from the picker. The calorie approach follows the goals when they now imply a
 * different one (a hand-picked adjustment stays otherwise); a target weight goes when the main
 * goal no longer has one.
 */
export function withGoals<F extends OnboardingForm>(f: F, s: GoalSelection, strategy?: CalorieStrategy): F {
  const before = f.goalsChosen ? defaultStrategyForGoals([f.goal, ...f.secondaryGoals]).strategy : null;
  const after = defaultStrategyForGoals([s.primary, ...s.secondary]).strategy;
  const approach = strategy ? { strategy, customAdjust: null, ratePct: null } : before !== after ? { strategy: after, customAdjust: null, ratePct: null } : null;
  return {
    ...f,
    goalsChosen: true,
    goal: s.primary,
    secondaryGoals: s.secondary,
    ...approach,
    ...(!WEIGHT_TARGET_GOALS.includes(s.primary) ? { targetWeightKg: null, targetDate: null } : null),
  };
}

/**
 * One tap on a goal tile. The first goal picked is the main goal; removing the main goal makes
 * the next one main; removing the last leaves none (null). Adding a fourth is refused.
 */
export function toggleGoal(s: GoalSelection | null, goal: FitnessGoal): { selection: GoalSelection | null; limited: boolean } {
  if (!s) return { selection: { primary: goal, secondary: [] }, limited: false };
  if (goal === s.primary) return { selection: s.secondary.length ? normalizeGoals(s.secondary[0]!, s.secondary.slice(1)) : null, limited: false };
  if (s.secondary.includes(goal)) return { selection: { ...s, secondary: s.secondary.filter((g) => g !== goal) }, limited: false };
  if (1 + s.secondary.length >= MAX_GOALS) return { selection: s, limited: true };
  return { selection: { ...s, secondary: [...s.secondary, goal] }, limited: false };
}

/** No goal picked any more (the last one was removed). */
export const withoutGoals = <F extends OnboardingForm>(f: F): F => ({ ...f, goalsChosen: false, secondaryGoals: [], targetWeightKg: null, targetDate: null });

/** The work day answered: the older activity answer follows it (both estimates read one answer). */
export const withOccupation = <F extends OnboardingForm>(f: F, o: OccupationType): F => ({ ...f, occupation: o, activity: OCCUPATION_ACTIVITY_LEVEL[o] });

/** Sessions a week now (0 = "I don't train yet"), within 0–14. */
export const withSessions = <F extends OnboardingForm>(f: F, n: number): F => ({ ...f, currentSessions: Math.max(0, Math.min(MAX_SESSIONS, Math.round(n))) });

/**
 * Steps typed (or cleared): they count again, and a level picked under "not sure" goes back to
 * `level` (what was saved before setup opened; null = Forge's suggestion).
 */
export const withSteps = <F extends OnboardingForm>(f: F, steps: number | null, level: StandardActivity | null): F => ({ ...f, avgSteps: steps, stepsUnsure: false, standardActivity: f.stepsUnsure ? level : f.standardActivity });

/** "Not sure" about steps: steps are not counted and the person picks a level (none until they do). */
export const withStepsUnsure = <F extends OnboardingForm>(f: F, level: StandardActivity | null = null): F => ({ ...f, avgSteps: null, stepsUnsure: true, standardActivity: level });

/** Goals where a target weight makes sense. */
export const WEIGHT_TARGET_GOALS: readonly FitnessGoal[] = ['fat_loss', 'muscle_building', 'recomposition'];

/** Target-date shortcuts (weeks from today). */
export const TARGET_WEEKS = [8, 12, 16, 24] as const;
export const targetDateIn = (weeks: number, from: DayKey = today()): DayKey => addDays(from, weeks * 7);

export type PaceLevel = 'gentle' | 'steady' | 'fast' | 'too_fast';

/**
 * The pace a target weight and date ask for. Loss: up to 0.5 %/wk steady, up to 1 % fast, more
 * is too fast. Gain: up to 0.25 %/wk steady, up to 0.5 % fast (lean gain is slow).
 */
export function targetPace(currentKg: number | null, targetKg: number | null, date: DayKey | null, from: DayKey = today()): (NonNullable<ReturnType<typeof requiredRate>> & { level: PaceLevel; days: number }) | null {
  if (!currentKg || !targetKg || !date) return null;
  const days = diffDays(from, date);
  const r = requiredRate(currentKg, targetKg, days);
  if (!r || Math.abs(targetKg - currentKg) < 0.1) return null;
  const pct = Math.abs(r.pctPerWeek);
  const loss = r.pctPerWeek < 0;
  const level: PaceLevel = loss ? (pct <= 0.25 ? 'gentle' : pct <= 0.5 ? 'steady' : pct <= 1 ? 'fast' : 'too_fast') : pct <= 0.1 ? 'gentle' : pct <= 0.25 ? 'steady' : pct <= 0.5 ? 'fast' : 'too_fast';
  return { ...r, level, days };
}

/**
 * Which Daily activity answers are still missing (none: the step can continue). A first run
 * needs every answer the calorie target reads; a redo accepts the empty work day and steps an
 * older version allowed (the calculation already handles those the documented way).
 */
export function missingActivity(f: OnboardingForm): ('sessions' | 'minutes' | 'intensity' | 'work' | 'steps' | 'level')[] {
  const out: ('sessions' | 'minutes' | 'intensity' | 'work' | 'steps' | 'level')[] = [];
  const s = f.currentSessions;
  if (s == null || s < 0 || s > MAX_SESSIONS) out.push('sessions');
  if (trainsNow(f)) {
    if (f.sessionMinutes == null || f.sessionMinutes < 10 || f.sessionMinutes > 300) out.push('minutes');
    if (f.intensity == null && usesEffort(f.sessionType)) out.push('intensity');
  }
  if (f.occupation == null && f.firstRun) out.push('work');
  if (f.stepsUnsure) {
    if (f.standardActivity == null) out.push('level');
  } else if (f.avgSteps != null ? f.avgSteps < 0 || f.avgSteps > 60000 : f.firstRun) out.push('steps');
  return out;
}

/** Why the target weight can't be used (underweight for the height, or weight loss under 18). */
export function goalTargetIssue(f: Pick<OnboardingForm, 'goal' | 'targetWeightKg' | 'heightCm' | 'age' | 'weightKg'>): string | null {
  if (!WEIGHT_TARGET_GOALS.includes(f.goal)) return null;
  return targetWeightIssue({ targetKg: f.targetWeightKg, heightCm: f.heightCm, age: f.age, currentKg: f.weightKg });
}

export function canContinue(step: OnboardingStep, f: OnboardingForm): boolean {
  switch (step) {
    case 'Body':
      return (
        !!f.sex &&
        !!f.age &&
        f.age >= 13 &&
        f.age <= 100 &&
        !!f.heightCm &&
        f.heightCm > 100 &&
        f.heightCm < 250 &&
        !!f.weightKg &&
        f.weightKg > 30 &&
        f.weightKg < 350 &&
        (f.bodyFat == null || (f.bodyFat >= 3 && f.bodyFat <= 60))
      );
    case 'Goals':
      // 1.6 (NC-15): no target in the underweight range, and no weight-loss target under 18.
      return f.goalsChosen && (f.targetWeightKg == null || (f.targetWeightKg > 30 && f.targetWeightKg < 350 && goalTargetIssue(f) == null));
    case 'Daily activity':
      return missingActivity(f).length === 0;
    default:
      return true;
  }
}
