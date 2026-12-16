/**
 * Saves onboarding answers in one transaction: preferences (units), profile (name, picture, body,
 * secondary goals and the activity answers the calorie target reads), a weigh-in when it changed,
 * the main goal and the starting targets. A first run also creates a default gym (set active) and
 * leaves the app tour pending, so it starts on the first visit to Home. Home starts with the
 * main goal's layout while it is untouched (onboardingHome). "Set up nutrition later" saves no
 * targets at all (nothing is invented; saved targets are kept).
 *
 * Setup never writes training settings (experience, training days, equipment, injuries, training
 * preferences), food or sleep: the plan builder and Profile › Goals own them. Redoing setup never
 * overwrites what the person didn't touch: it keeps `onboarded_at`, the goal's start date and
 * weight, any maintenance they set themselves, activity answers an older version left empty,
 * their picture (unless it changed) and their nutrition targets (unless the plan changed or they
 * chose to update them). Appearance is saved by the picker as it is tapped, never here.
 */
import { today } from '@/core/dates';
import { batch } from '@/db/bus';
import { db } from '@/db/driver';
import { latestBodyFat, latestWeightKg, logMeasurement } from '@/db/repos/body';
import { listGyms, saveGym } from '@/db/repos/gyms';
import { getActiveGoal, getPreferences, getProfile, setGoal, updateGoal, updatePreferences, updateProfile, type Profile, type WidgetConfig } from '@/db/repos/settings';
import { homeForGoal, layoutForGoal, type LayoutKey } from '@/features/home/layout';
import { applyPlan, computePlan, currentTargetSet, type Plan } from '@/features/nutrition/plan';
import { normalizeAvatar, sameAvatar } from '@/features/profile/avatar';
import { DEFAULT_WATER_ML } from '@/features/profile/locale';
import { markTutorialPending } from '@/features/tutorial/state';

import { initialForm, planInputFor, profileDraft, selectionOf, WEIGHT_TARGET_GOALS, type OnboardingForm, type OnboardingStart } from './form';

/** First run only: profiles that finished setup once are never sent back to it. */
export const needsOnboarding = (p: Pick<Profile, 'onboarded_at'>): boolean => !p.onboarded_at;

/** What onboarding starts from (read once when the screen opens). */
export function loadOnboardingStart(): OnboardingStart {
  return { profile: getProfile(), prefs: getPreferences(), goal: getActiveGoal(), latestKg: latestWeightKg(), latestBf: latestBodyFat(), targets: currentTargetSet().all };
}

/** The plan onboarding saves (computed from the answers given, nothing else). */
export function onboardingPlan(start: OnboardingStart, f: OnboardingForm): Plan | null {
  if (!f.goalsChosen) return null;
  const input = planInputFor(f, profileDraft(start.profile, f), start.goal?.maintenance_override_kcal ?? null);
  return input ? computePlan(input) : null;
}

/** Same calorie target, macros and maintenance (what would be saved as targets). */
export function samePlan(a: Plan | null, b: Plan | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.calories.kcal === b.calories.kcal &&
    a.macros.protein === b.macros.protein &&
    a.macros.carbs === b.macros.carbs &&
    a.macros.fat === b.macros.fat &&
    a.macros.fiber === b.macros.fiber &&
    Math.round(a.maintenance) === Math.round(b.maintenance)
  );
}

/**
 * Whether saving replaces the nutrition targets with the plan: the person's choice when they
 * made one (never after "Set up nutrition later"); otherwise on a first run, when no targets are saved yet, or when an answer changed
 * the plan. Redoing setup without changing anything that affects it keeps the saved targets
 * (their own numbers, a coach's or a check-in's).
 */
export function targetsWillUpdate(start: OnboardingStart, f: OnboardingForm, initial: OnboardingForm = initialForm(start)): boolean {
  // "Set up nutrition later": nothing is worked out, saved targets stay.
  if (f.nutritionLater) return false;
  if (f.applyTargets != null) return f.applyTargets;
  if (!start.profile.onboarded_at) return true;
  if (!start.targets) return true;
  return !samePlan(onboardingPlan(start, initial), onboardingPlan(start, f));
}

/** An answer shown from a value an older version left empty stays empty unless it was changed. */
const keptUnlessChanged = <T>(now: T, shown: T, saved: T): T => (now === shown ? saved : now);

/**
 * The Home setup leaves for these answers (audit HH-5): the main goal's layout, on a first run or
 * when the main goal changed, and only while Home is untouched (the default, or still exactly the
 * previous goal's layout). An arranged Home is never changed. Null: Home stays as it is.
 */
export function onboardingHome(start: OnboardingStart, f: OnboardingForm): { layout: LayoutKey; dashboard: WidgetConfig[] } | null {
  if (!f.goalsChosen) return null;
  const goal = selectionOf(f).primary;
  const before = start.goal?.type ?? null;
  if (start.profile.onboarded_at && before === goal) return null;
  const dashboard = homeForGoal(start.prefs.dashboard, goal, before);
  return dashboard ? { layout: layoutForGoal(goal), dashboard } : null;
}

export function saveOnboarding(
  start: OnboardingStart,
  f: OnboardingForm,
  initial: OnboardingForm = initialForm(start),
): { plan: Plan | null; targetsUpdated: boolean; homeLayout: LayoutKey | null } {
  const redo = !!start.profile.onboarded_at;
  const prev = start.prefs;
  const saved = start.profile;
  const draft = profileDraft(saved, f);
  const plan = onboardingPlan(start, f);
  const updateTargets = !!plan && targetsWillUpdate(start, f, initial);
  const selection = selectionOf(f);
  const weightGoal = WEIGHT_TARGET_GOALS.includes(selection.primary);
  const goalFields = {
    target_weight_kg: weightGoal ? f.targetWeightKg : null,
    target_date: weightGoal && f.targetWeightKg != null ? f.targetDate : null,
    rate_pct_per_week: f.strategy === 'custom' ? f.ratePct : null,
    calorie_strategy: f.strategy,
    custom_adjust_kcal: f.strategy === 'custom' ? f.customAdjust : null,
  };
  const avatarChanged = !sameAvatar(f.avatar, saved.avatar);
  const home = onboardingHome(start, f);
  batch(() =>
    db().tx(() => {
      const unitChanged = !redo || prev.unit_weight !== f.unitWeight;
      const fluidChanged = prev.unit_fluid !== f.unitFluid;
      updatePreferences({
        unit_weight: f.unitWeight,
        unit_length: f.unitLength,
        unit_distance: f.unitDistance,
        unit_fluid: f.unitFluid,
        week_start: f.weekStart,
        // Only reset the bar and plates when the weight unit actually changes (keeps a custom bar on redo).
        ...(unitChanged ? { bar_weight_kg: f.unitWeight === 'kg' ? 20 : 20.411656, plates: [] } : {}),
        // Swap an untouched default water goal to the round number of the new unit (2.5 L / 100 fl oz).
        ...(fluidChanged && prev.water_goal_ml === DEFAULT_WATER_ML[prev.unit_fluid] ? { water_goal_ml: DEFAULT_WATER_ML[f.unitFluid] } : {}),
        // Home for the main goal, only while Home is untouched.
        ...(home ? { dashboard: home.dashboard } : {}),
      });
      updateProfile({
        display_name: draft.display_name,
        sex: f.sex,
        birth_date: draft.birth_date,
        height_cm: f.heightCm,
        activity_level: f.activity,
        occupation: f.occupation,
        avg_steps: draft.avg_steps,
        current_sessions_per_week: keptUnlessChanged(f.currentSessions, initial.currentSessions, saved.current_sessions_per_week),
        current_activity: draft.current_activity ?? null,
        session_minutes: draft.session_minutes,
        training_intensity: keptUnlessChanged(draft.training_intensity, initial.intensity, saved.training_intensity),
        tdee_method: f.method,
        standard_activity: f.standardActivity,
        secondary_goals: selection.secondary,
        // Skipping the picture keeps initials (null); an untouched picture is not rewritten.
        ...(avatarChanged ? { avatar: normalizeAvatar(f.avatar) } : {}),
        onboarded_at: saved.onboarded_at ?? Date.now(),
      });
      // Log a weigh-in / body fat only when it is new or changed (redoing setup must not add duplicates).
      if (f.weightKg && (start.latestKg == null || Math.abs(f.weightKg - start.latestKg) >= 0.05)) logMeasurement({ kind: 'weight', value: f.weightKg });
      if (f.bodyFat && (start.latestBf == null || Math.abs(f.bodyFat - start.latestBf) >= 0.05)) logMeasurement({ kind: 'body_fat', value: f.bodyFat });
      // Same main goal: update it in place so its start date and start weight are kept.
      if (start.goal && start.goal.type === selection.primary) updateGoal(start.goal.id, goalFields);
      else
        setGoal({
          type: selection.primary,
          started_on: today(),
          start_weight_kg: f.weightKg,
          target_body_fat: null,
          notes: null,
          // Maintenance set by hand describes the person, not the goal: it carries over.
          maintenance_override_kcal: start.goal?.maintenance_override_kcal ?? null,
          ...goalFields,
        });
      if (plan && updateTargets) applyPlan(plan, 'calculated');
      if (!redo) {
        // Somewhere to keep machine settings and plates from the first workout on.
        if (listGyms().length === 0) {
          const id = saveGym({ name: 'My Gym', is_default: true });
          updatePreferences({ active_gym_id: id });
        }
        // The app tour starts on the first visit to Home.
        markTutorialPending();
      }
    }),
  );
  return { plan, targetsUpdated: updateTargets, homeLayout: home?.layout ?? null };
}
