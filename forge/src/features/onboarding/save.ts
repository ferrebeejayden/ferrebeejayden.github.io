/**
 * Saves onboarding answers in one transaction: preferences, profile (with secondary goals,
 * training preferences, current activity, maintenance method and picture), a weigh-in when it
 * changed, the main goal and the starting targets.
 *
 * Redoing setup never overwrites what the person didn't touch: it keeps `onboarded_at`, the
 * goal's start date and weight, any maintenance they set themselves, their sleep goal (unless
 * the sleep times changed), their picture (unless it changed) and their nutrition targets
 * (unless the plan changed or they chose to update them). Appearance is saved by the picker as
 * it is tapped, never here.
 */
import { hmToMinutes, today } from '@/core/dates';
import { batch } from '@/db/bus';
import { db } from '@/db/driver';
import { latestBodyFat, latestWeightKg, logMeasurement } from '@/db/repos/body';
import { listGyms, saveGym } from '@/db/repos/gyms';
import { getActiveGoal, getPreferences, getProfile, setGoal, updateGoal, updatePreferences, updateProfile, type Profile } from '@/db/repos/settings';
import { applyPlan, computePlan, currentTargetSet, type Plan } from '@/features/nutrition/plan';
import { normalizeAvatar, sameAvatar } from '@/features/profile/avatar';
import { DEFAULT_WATER_ML } from '@/features/profile/locale';

import { initialForm, planInputFor, profileDraft, selectionOf, validTime, WEIGHT_TARGET_GOALS, type OnboardingForm, type OnboardingStart } from './form';

/** First run only: profiles that finished setup once are never sent back to it. */
export const needsOnboarding = (p: Pick<Profile, 'onboarded_at'>): boolean => !p.onboarded_at;

/** What onboarding starts from (read once when the screen opens). */
export function loadOnboardingStart(): OnboardingStart {
  return { profile: getProfile(), prefs: getPreferences(), goal: getActiveGoal(), latestKg: latestWeightKg(), latestBf: latestBodyFat(), targets: currentTargetSet().all };
}

/** The plan onboarding shows and saves (the same inputs, so the numbers always match). */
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
 * made one; otherwise on a first run, when no targets are saved yet, or when an answer changed
 * the plan. Redoing setup without changing anything that affects it keeps the saved targets
 * (their own numbers, a coach's or a check-in's).
 */
export function targetsWillUpdate(start: OnboardingStart, f: OnboardingForm, initial: OnboardingForm = initialForm(start)): boolean {
  if (f.applyTargets != null) return f.applyTargets;
  if (!start.profile.onboarded_at) return true;
  if (!start.targets) return true;
  return !samePlan(onboardingPlan(start, initial), onboardingPlan(start, f));
}

export function saveOnboarding(start: OnboardingStart, f: OnboardingForm, initial: OnboardingForm = initialForm(start)): { plan: Plan | null; targetsUpdated: boolean } {
  const redo = !!start.profile.onboarded_at;
  const prev = start.prefs;
  const draft = profileDraft(start.profile, f);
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
  const sleepChanged = !redo || f.bedtime.trim() !== initial.bedtime.trim() || f.wake.trim() !== initial.wake.trim();
  const avatarChanged = !sameAvatar(f.avatar, start.profile.avatar);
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
        step_goal: Math.max(1000, Math.round(f.stepGoal || prev.step_goal || 10000)),
        // Only reset the bar and plates when the weight unit actually changes (keeps a custom bar on redo).
        ...(unitChanged ? { bar_weight_kg: f.unitWeight === 'kg' ? 20 : 20.411656, plates: [] } : {}),
        // Swap an untouched default water goal to the round number of the new unit (2.5 L / 100 fl oz).
        ...(fluidChanged && prev.water_goal_ml === DEFAULT_WATER_ML[prev.unit_fluid] ? { water_goal_ml: DEFAULT_WATER_ML[f.unitFluid] } : {}),
      });
      updateProfile({
        display_name: draft.display_name,
        sex: f.sex,
        birth_date: draft.birth_date,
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
        secondary_goals: selection.secondary,
        training_prefs: draft.training_prefs,
        equipment_access: f.equipment,
        diet_prefs: f.diet.filter((d) => d !== 'No preference'),
        allergies: f.allergies,
        sleep_bedtime: f.bedtime.trim() || null,
        sleep_wake: f.wake.trim() || null,
        injuries: f.injuries.trim() || null,
        // Skipping the picture keeps initials (null); an untouched picture is not rewritten.
        ...(avatarChanged ? { avatar: normalizeAvatar(f.avatar) } : {}),
        onboarded_at: start.profile.onboarded_at ?? Date.now(),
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
      if ((f.equipment.includes('commercial_gym') || f.equipment.includes('home_gym')) && listGyms().length === 0) {
        const id = saveGym({ name: f.equipment.includes('commercial_gym') ? 'My Gym' : 'Home Gym', is_default: true });
        updatePreferences({ active_gym_id: id });
      }
      // The sleep goal follows the sleep window only when the times were set or changed here.
      if (sleepChanged && f.bedtime && f.wake && validTime(f.bedtime) && validTime(f.wake)) {
        const min = (hmToMinutes(f.wake) - hmToMinutes(f.bedtime) + 1440) % 1440;
        if (min >= 300) updatePreferences({ sleep_goal_min: Math.round(min / 15) * 15 });
      }
    }),
  );
  return { plan, targetsUpdated: updateTargets };
}
