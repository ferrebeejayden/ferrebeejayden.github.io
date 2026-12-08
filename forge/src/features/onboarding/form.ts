/**
 * Onboarding answers, their starting values (first run from the device locale, redo from what is
 * saved) and per-step validation. No React and no database writes here (see save.ts).
 *
 * Steps: Welcome · About you (name, optional picture, units) · Body · Goals (up to three) ·
 * Training (plan) · Right now (what drives maintenance today) · Food & sleep (optional) ·
 * Appearance (optional, saved as you tap) · Your plan.
 */
import { addDays, ageFromBirthDate, birthDateFromAge, diffDays, sortWeekdays, today, type DayKey } from '@/core/dates';
import { OCCUPATION_ACTIVITY_LEVEL } from '@/core/nutrition/energy';
import { normalizeGoals, suggestedTrainingPrefs, type GoalSelection } from '@/core/nutrition/goals';
import { requiredRate, strategyForAdjustment, weeklyChange } from '@/core/nutrition/targetEditor';
import { defaultStrategyForGoal, defaultStrategyForGoals, STRATEGY_ADJUST, type CalorieStrategy } from '@/core/nutrition/targets';
import {
  MAX_GOALS,
  type ActivityLevel,
  type AvatarConfig,
  type Experience,
  type FitnessGoal,
  type OccupationType,
  type Sex,
  type StandardActivity,
  type TdeeMethod,
  type TrainingIntensity,
  type TrainingPrefs,
} from '@/core/types';
import type { DistanceUnit, FluidUnit, LengthUnit, WeightUnit } from '@/core/units';
import type { Goal, Preferences, Profile } from '@/db/repos/settings';
import type { PlanInput, TargetRow } from '@/features/nutrition/plan';
import { deviceLocale, localeDefaults } from '@/features/profile/locale';

export const ONBOARDING_STEPS = ['Welcome', 'About you', 'Body', 'Goals', 'Training', 'Right now', 'Food & sleep', 'Appearance', 'Your plan'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** Steps that can be skipped as a whole (Skip leaves them as they were when the step opened). */
export const OPTIONAL_STEPS: readonly OnboardingStep[] = ['Food & sleep', 'Appearance'];

/** Form fields each step edits (Skip restores these). */
export const STEP_FIELDS: Partial<Record<OnboardingStep, readonly (keyof OnboardingForm)[]>> = {
  'Food & sleep': ['diet', 'allergies', 'bedtime', 'wake'],
};

/** "Step 2 of 8": the welcome screen is not counted. */
export function stepProgress(index: number): { current: number; total: number } | null {
  if (index <= 0) return null;
  return { current: index, total: ONBOARDING_STEPS.length - 1 };
}

export interface OnboardingForm {
  name: string;
  /** Profile picture (null: initials from the name on the accent colour). */
  avatar: AvatarConfig | null;
  unitWeight: WeightUnit;
  unitLength: LengthUnit;
  unitDistance: DistanceUnit;
  unitFluid: FluidUnit;
  /** First day of the week, as an ISO weekday (0 = Monday, 6 = Sunday). */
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
  experience: Experience;
  trainingDays: number[];
  /** Sessions a week right now (null = same as the planned days). */
  currentSessions: number | null;
  sessionMinutes: number;
  /** Typical session effort (null = moderate). */
  intensity: TrainingIntensity | null;
  equipment: string[];
  prefs: TrainingPrefs;
  /** Older non-training activity answer; follows the work day when that is answered. */
  activity: ActivityLevel;
  /** Kind of work or study day (null = not answered: the older activity answer is used). */
  occupation: OccupationType | null;
  avgSteps: number | null;
  stepGoal: number;
  diet: string[];
  allergies: string[];
  strategy: CalorieStrategy;
  customAdjust: number | null;
  /** Maintenance estimate method (null = standard). */
  method: TdeeMethod | null;
  /** Activity level chosen by hand for the standard method (null = Forge's suggestion). */
  standardActivity: StandardActivity | null;
  bedtime: string;
  wake: string;
  injuries: string;
  /**
   * Whether saving replaces the nutrition targets with this plan: null = automatic (first run,
   * no saved targets, or anything that changes the plan was changed), else the person's choice.
   */
  applyTargets: boolean | null;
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

/** Default planned training days on a first run: Mon, Tue, Thu, Fri. */
export const DEFAULT_TRAINING_DAYS = [0, 1, 3, 4];

/**
 * First run: units and week start from the device locale. Redoing setup: every answer starts
 * from what is saved (units, goals, latest weigh-in, even an empty list), so nothing silently
 * resets.
 */
export function initialForm(s: OnboardingStart, locale = deviceLocale()): OnboardingForm {
  const { profile: p, prefs, goal } = s;
  const loc = localeDefaults(locale);
  const redo = !!p.onboarded_at;
  const goalType: FitnessGoal = goal?.type ?? 'muscle_building';
  const selection = normalizeGoals(goalType, p.secondary_goals ?? []);
  return {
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
    experience: p.experience,
    trainingDays: redo ? [...p.training_days] : p.training_days.length ? [...p.training_days] : DEFAULT_TRAINING_DAYS,
    currentSessions: p.current_sessions_per_week ?? null,
    sessionMinutes: p.session_minutes || 60,
    intensity: p.training_intensity ?? null,
    equipment: redo ? [...p.equipment_access] : p.equipment_access.length ? [...p.equipment_access] : ['commercial_gym'],
    prefs: p.training_prefs ?? {},
    activity: p.activity_level,
    occupation: p.occupation ?? null,
    avgSteps: p.avg_steps,
    stepGoal: prefs.step_goal || 10000,
    diet: p.diet_prefs,
    allergies: p.allergies,
    strategy: goal?.calorie_strategy ?? defaultStrategyForGoal(goalType),
    customAdjust: goal?.custom_adjust_kcal ?? null,
    method: p.tdee_method ?? null,
    standardActivity: p.standard_activity ?? null,
    bedtime: p.sleep_bedtime ?? '',
    wake: p.sleep_wake ?? '',
    injuries: p.injuries ?? '',
    applyTargets: null,
  };
}

/** The profile as it would be saved (used for the live plan preview and by save.ts). */
export function profileDraft(existing: Profile, f: OnboardingForm): Profile {
  return {
    ...existing,
    display_name: f.name.trim() || null,
    sex: f.sex,
    // Keep an exact birth date when the age didn't change.
    birth_date: f.age ? (existing.birth_date && ageFromBirthDate(existing.birth_date) === f.age ? existing.birth_date : birthDateFromAge(f.age)) : null,
    height_cm: f.heightCm,
    activity_level: f.activity,
    occupation: f.occupation,
    avg_steps: f.avgSteps,
    experience: f.experience,
    training_days: f.trainingDays,
    session_minutes: f.sessionMinutes,
    current_sessions_per_week: f.currentSessions,
    training_intensity: f.intensity,
    tdee_method: f.method,
    standard_activity: f.standardActivity,
    secondary_goals: selectionOf(f).secondary,
    training_prefs: trainingPrefsFor(f),
  };
}

/** Saved training preferences: what the person chose, else the suggestion for their goals. */
export function trainingPrefsFor(f: Pick<OnboardingForm, 'goal' | 'secondaryGoals' | 'experience' | 'prefs'>): TrainingPrefs {
  const suggested = suggestedTrainingPrefs(selectionOf(f), f.experience);
  return {
    ...f.prefs,
    style: f.prefs.style ?? suggested.style,
    workingSets: f.prefs.workingSets ?? suggested.workingSets,
    repRange: f.prefs.repRange ?? suggested.repRange,
  };
}

/** The plan input onboarding shows and saves: all goals, the chosen method and activity level. */
export function planInputFor(f: OnboardingForm, profile: Profile, maintenanceOverride: number | null = null): PlanInput | null {
  if (!f.weightKg) return null;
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
 * A target option chosen on the plan step: a named approach when it matches, else a custom
 * adjustment with its weekly rate (% of body weight).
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

/** Toggles a planned training day, keeping the list in Monday-first order (as stored). */
export function toggleDay(days: readonly number[], day: number): number[] {
  return sortWeekdays(days.includes(day) ? days.filter((d) => d !== day) : [...days, day], 0);
}

/** Sessions a week now: null when it equals the planned days (follows the plan if that changes). */
export const sessionsNowFor = (n: number, plannedDays: number): number | null => (n === plannedDays ? null : n);

/** The work day answered: the older activity answer follows it (both estimates read one answer). */
export const withOccupation = <F extends OnboardingForm>(f: F, o: OccupationType): F => ({ ...f, occupation: o, activity: OCCUPATION_ACTIVITY_LEVEL[o] });

/** A diet chip: "No preference" clears the others; any other diet clears "No preference". */
export function toggleDiet(diet: readonly string[], d: string): string[] {
  if (d === 'No preference') return ['No preference'];
  return diet.includes(d) ? diet.filter((x) => x !== d) : [...diet.filter((x) => x !== 'No preference'), d];
}

export const validTime = (t: string) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t.trim());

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
      return f.goalsChosen && (f.targetWeightKg == null || (f.targetWeightKg > 30 && f.targetWeightKg < 350));
    case 'Training':
      return f.sessionMinutes >= 10 && f.sessionMinutes <= 300;
    case 'Right now':
      return (f.currentSessions == null || (f.currentSessions >= 0 && f.currentSessions <= 14)) && (f.avgSteps == null || (f.avgSteps >= 0 && f.avgSteps <= 60000));
    case 'Food & sleep':
      return (!f.bedtime || validTime(f.bedtime)) && (!f.wake || validTime(f.wake));
    default:
      return true;
  }
}
