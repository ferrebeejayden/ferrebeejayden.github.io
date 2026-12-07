/**
 * Onboarding answers, their starting values (first run from the device locale, redo from what is
 * saved) and per-step validation. No React and no database writes here (see save.ts).
 */
import { addDays, ageFromBirthDate, birthDateFromAge, diffDays, today, type DayKey } from '@/core/dates';
import { normalizeGoals, suggestedTrainingPrefs, type GoalSelection } from '@/core/nutrition/goals';
import { requiredRate } from '@/core/nutrition/targetEditor';
import { defaultStrategyForGoal, type CalorieStrategy } from '@/core/nutrition/targets';
import type { ActivityLevel, Experience, FitnessGoal, Sex, TrainingPrefs } from '@/core/types';
import type { DistanceUnit, FluidUnit, LengthUnit, WeightUnit } from '@/core/units';
import type { Goal, Preferences, Profile } from '@/db/repos/settings';
import type { PlanInput } from '@/features/nutrition/plan';
import { deviceLocale, localeDefaults } from '@/features/profile/locale';

export const ONBOARDING_STEPS = ['Welcome', 'About you', 'Body', 'Goal', 'Training', 'Lifestyle', 'Food', 'Sleep', 'Your plan'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export interface OnboardingForm {
  name: string;
  unitWeight: WeightUnit;
  unitLength: LengthUnit;
  unitDistance: DistanceUnit;
  unitFluid: FluidUnit;
  weekStart: number;
  sex: Sex | null;
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  bodyFat: number | null;
  /** Primary goal: sets calories and protein. */
  goal: FitnessGoal;
  /** Up to two more goals: training and health only. */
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
  equipment: string[];
  prefs: TrainingPrefs;
  activity: ActivityLevel;
  avgSteps: number | null;
  stepGoal: number;
  diet: string[];
  allergies: string[];
  strategy: CalorieStrategy;
  customAdjust: number | null;
  bedtime: string;
  wake: string;
  injuries: string;
}

/** The saved state onboarding starts from. */
export interface OnboardingStart {
  profile: Profile;
  prefs: Preferences;
  goal: Goal | null;
  latestKg: number | null;
  latestBf: number | null;
}

export const selectionOf = (f: Pick<OnboardingForm, 'goal' | 'secondaryGoals'>): GoalSelection => normalizeGoals(f.goal, f.secondaryGoals);

/**
 * First run: units and week start from the device locale. Redoing setup: every answer starts
 * from what is saved (units, goals, latest weigh-in), so nothing silently resets.
 */
export function initialForm(s: OnboardingStart, locale = deviceLocale()): OnboardingForm {
  const { profile: p, prefs, goal } = s;
  const loc = localeDefaults(locale);
  const redo = !!p.onboarded_at;
  const goalType: FitnessGoal = goal?.type ?? 'muscle_building';
  const selection = normalizeGoals(goalType, p.secondary_goals ?? []);
  return {
    name: p.display_name ?? '',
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
    goal: selection.primary,
    secondaryGoals: selection.secondary,
    targetWeightKg: goal?.target_weight_kg ?? null,
    targetDate: goal?.target_date ?? null,
    ratePct: goal?.rate_pct_per_week ?? null,
    experience: p.experience,
    trainingDays: p.training_days.length ? p.training_days : [0, 1, 3, 4],
    currentSessions: p.current_sessions_per_week ?? null,
    sessionMinutes: p.session_minutes || 60,
    equipment: p.equipment_access.length ? p.equipment_access : ['commercial_gym'],
    prefs: p.training_prefs ?? {},
    activity: p.activity_level,
    avgSteps: p.avg_steps,
    stepGoal: prefs.step_goal || 10000,
    diet: p.diet_prefs,
    allergies: p.allergies,
    strategy: goal?.calorie_strategy ?? defaultStrategyForGoal(goalType),
    customAdjust: goal?.custom_adjust_kcal ?? null,
    bedtime: p.sleep_bedtime ?? '',
    wake: p.sleep_wake ?? '',
    injuries: p.injuries ?? '',
  };
}

/** The profile as it would be saved (used for the live plan preview). */
export function profileDraft(existing: Profile, f: OnboardingForm): Profile {
  return {
    ...existing,
    display_name: f.name.trim() || null,
    sex: f.sex,
    // Keep an exact birth date when the age didn't change.
    birth_date: f.age ? (existing.birth_date && ageFromBirthDate(existing.birth_date) === f.age ? existing.birth_date : birthDateFromAge(f.age)) : null,
    height_cm: f.heightCm,
    activity_level: f.activity,
    avg_steps: f.avgSteps,
    experience: f.experience,
    training_days: f.trainingDays,
    session_minutes: f.sessionMinutes,
    current_sessions_per_week: f.currentSessions,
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

export function planInputFor(f: OnboardingForm, profile: Profile, maintenanceOverride: number | null = null): PlanInput | null {
  if (!f.weightKg) return null;
  return {
    profile,
    weightKg: f.weightKg,
    bodyFatPct: f.bodyFat,
    goal: f.goal,
    strategy: f.strategy,
    customAdjust: f.strategy === 'custom' ? f.customAdjust : null,
    maintenanceOverride,
  };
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

/** Preferred-pace shortcuts, % of body weight a week. */
export const LOSS_PACES = [-0.25, -0.5, -0.75, -1] as const;
export const GAIN_PACES = [0.1, 0.25, 0.5] as const;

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
    case 'Goal':
      return f.targetWeightKg == null || (f.targetWeightKg > 30 && f.targetWeightKg < 350);
    case 'Training':
      return f.sessionMinutes >= 10 && (f.currentSessions == null || (f.currentSessions >= 0 && f.currentSessions <= 14));
    case 'Lifestyle':
      return f.avgSteps == null || (f.avgSteps >= 0 && f.avgSteps <= 60000);
    case 'Sleep':
      return (!f.bedtime || validTime(f.bedtime)) && (!f.wake || validTime(f.wake));
    default:
      return true;
  }
}
