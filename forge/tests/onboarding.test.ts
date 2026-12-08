/**
 * Onboarding with several goals: what is saved, that only the primary goal sets nutrition, and
 * that people who finished setup before multi-goal onboarding keep everything and are never
 * sent back to it.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, birthDateFromAge, today } from '@/core/dates';
import { listMeasurements, logMeasurement } from '@/db/repos/body';
import { getActiveGoal, getPreferences, getProfile, setGoal, updateGoal, updateProfile } from '@/db/repos/settings';
import { currentTargetSet } from '@/features/nutrition/plan';
import { canContinue, initialForm, targetPace, type OnboardingForm } from '@/features/onboarding/form';
import { loadOnboardingStart, needsOnboarding, onboardingPlan, saveOnboarding } from '@/features/onboarding/save';

import { freshDb } from './helpers/db';

/** A first-run form filled in like the e2e journey (US locale, 5 ft 10 in, 185 lb). */
function firstRun(patch: Partial<OnboardingForm> = {}): OnboardingForm {
  const f = initialForm(loadOnboardingStart(), 'en-US');
  return { ...f, name: 'Sam', sex: 'male', age: 29, heightCm: 177.8, weightKg: 83.9, activity: 'light', experience: 'intermediate', trainingDays: [0, 2, 4], ...patch };
}

describe('first run with several goals', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('a fresh profile needs onboarding', () => {
    expect(needsOnboarding(getProfile())).toBe(true);
  });

  it('saves the primary goal, up to two secondary goals, training preferences and current activity', () => {
    const f = firstRun({
      goal: 'fat_loss',
      secondaryGoals: ['strength', 'mobility'],
      targetWeightKg: 79,
      targetDate: addDays(today(), 16 * 7),
      currentSessions: 1,
      stepGoal: 9000,
      strategy: 'mild_deficit',
    });
    const start = loadOnboardingStart();
    const shown = onboardingPlan(start, f)!;
    const { plan } = saveOnboarding(start, f);

    const p = getProfile();
    expect(needsOnboarding(p)).toBe(false);
    expect(p.onboarded_at).toBeGreaterThan(0);
    expect(p.secondary_goals).toEqual(['strength', 'mobility']);
    expect(p.current_sessions_per_week).toBe(1);
    expect(p.training_days).toEqual([0, 2, 4]);
    // Fat loss sets the style; a strength goal next to it makes it powerbuilding.
    expect(p.training_prefs.style).toBe('powerbuilding');
    expect(p.training_prefs.workingSets).toBe(3);
    expect(getPreferences().step_goal).toBe(9000);

    const g = getActiveGoal()!;
    expect(g.type).toBe('fat_loss');
    expect(g.target_weight_kg).toBe(79);
    expect(g.target_date).toBe(f.targetDate);
    expect(g.calorie_strategy).toBe('mild_deficit');

    // The plan shown on the last step is exactly what was saved.
    expect(plan!.calories.kcal).toBe(shown.calories.kcal);
    expect(currentTargetSet().all!.kcal).toBe(shown.calories.kcal);
    expect(currentTargetSet().all!.protein).toBe(shown.macros.protein);
    // Maintenance counts the one session a week done now, not the three planned.
    expect(plan!.tdee.sessionsPerWeek).toBe(1);
  });

  it('every selected goal shapes protein and carbs; calories follow the chosen approach', () => {
    const start = loadOnboardingStart();
    const a = onboardingPlan(start, firstRun({ goal: 'muscle_building', secondaryGoals: [] }))!;
    const b = onboardingPlan(start, firstRun({ goal: 'muscle_building', secondaryGoals: ['endurance', 'fat_loss'] }))!;
    expect(b.calories.kcal).toBe(a.calories.kcal);
    expect(b.macros.protein).toBeGreaterThanOrEqual(a.macros.protein);
    expect(b.macros.basis?.carbRange.basis).toBe('endurance');
    const c = onboardingPlan(start, firstRun({ goal: 'fat_loss', secondaryGoals: ['muscle_building'], strategy: 'moderate_deficit' }))!;
    expect(c.calories.kcal).toBeLessThan(a.calories.kcal);
  });

  it('never stores the primary goal as a secondary one, nor more than two', () => {
    saveOnboarding(loadOnboardingStart(), firstRun({ goal: 'strength', secondaryGoals: ['strength', 'athletic', 'mobility', 'habits'] }));
    expect(getProfile().secondary_goals).toEqual(['athletic', 'mobility']);
  });

  it('a pace or "match my target date" is saved as a custom adjustment with its rate', () => {
    saveOnboarding(loadOnboardingStart(), firstRun({ goal: 'fat_loss', strategy: 'custom', customAdjust: -420, ratePct: -0.5 }));
    const g = getActiveGoal()!;
    expect(g.calorie_strategy).toBe('custom');
    expect(g.custom_adjust_kcal).toBe(-420);
    expect(g.rate_pct_per_week).toBe(-0.5);
  });

  it('drops a target weight for goals without one', () => {
    saveOnboarding(loadOnboardingStart(), firstRun({ goal: 'endurance', targetWeightKg: 70, targetDate: addDays(today(), 56) }));
    expect(getActiveGoal()!.target_weight_kg).toBeNull();
    expect(getActiveGoal()!.target_date).toBeNull();
  });
});

describe('people who finished setup before multi-goal onboarding', () => {
  beforeEach(async () => {
    await freshDb();
    // What an older version saved: no secondary goals, training preferences or current sessions.
    updateProfile({
      display_name: 'Jordan',
      sex: 'female',
      birth_date: birthDateFromAge(34),
      height_cm: 165,
      activity_level: 'moderate',
      avg_steps: 7000,
      training_days: [1, 3, 5],
      session_minutes: 45,
      onboarded_at: 1_700_000_000_000,
    });
    logMeasurement({ kind: 'weight', value: 64 });
    const id = setGoal({ type: 'muscle_building', started_on: '2026-09-01', start_weight_kg: 62, target_weight_kg: 66, target_body_fat: null, calorie_strategy: 'lean_bulk', custom_adjust_kcal: null, notes: null });
    updateGoal(id, { maintenance_override_kcal: 2300 });
  });

  it('are not sent to onboarding, and their saved data reads with safe defaults', () => {
    const p = getProfile();
    expect(needsOnboarding(p)).toBe(false);
    expect(p.secondary_goals).toEqual([]);
    expect(p.training_prefs).toEqual({});
    expect(p.current_sessions_per_week).toBeNull();
  });

  it('redoing setup starts from what is saved', () => {
    const f = initialForm(loadOnboardingStart(), 'en-GB');
    expect(f.name).toBe('Jordan');
    expect(f.goal).toBe('muscle_building');
    expect(f.secondaryGoals).toEqual([]);
    expect(f.targetWeightKg).toBe(66);
    expect(f.strategy).toBe('lean_bulk');
    expect(f.weightKg).toBe(64);
    expect(f.trainingDays).toEqual([1, 3, 5]);
    // Units come from what is saved, not from the device locale.
    expect(f.unitWeight).toBe(getPreferences().unit_weight);
  });

  it('saving a redo keeps the first-setup date, the goal, its start and no duplicate weigh-in', () => {
    const before = getActiveGoal()!;
    const start = loadOnboardingStart();
    saveOnboarding(start, { ...initialForm(start, 'en-GB'), secondaryGoals: ['strength'] });
    const p = getProfile();
    expect(p.onboarded_at).toBe(1_700_000_000_000);
    expect(p.secondary_goals).toEqual(['strength']);
    const g = getActiveGoal()!;
    expect(g.id).toBe(before.id);
    expect(g.started_on).toBe('2026-09-01');
    expect(g.start_weight_kg).toBe(62);
    expect(g.maintenance_override_kcal).toBe(2300);
    expect(listMeasurements('weight')).toHaveLength(1);
    // Their own maintenance number is still what targets are built on.
    expect(currentTargetSet().all!.tdee_estimate).toBe(2300);
  });

  it('a new primary goal keeps the maintenance they set themselves', () => {
    const start = loadOnboardingStart();
    saveOnboarding(start, { ...initialForm(start, 'en-GB'), goal: 'recomposition', strategy: 'recomp' });
    expect(getActiveGoal()!.type).toBe('recomposition');
    expect(getActiveGoal()!.maintenance_override_kcal).toBe(2300);
  });
});

describe('step checks and target pace', () => {
  it('a target weight must be plausible; everything else on the goal step is optional', async () => {
    await freshDb();
    const f = firstRun();
    expect(canContinue('Goal', { ...f, targetWeightKg: null })).toBe(true);
    expect(canContinue('Goal', { ...f, targetWeightKg: 5 })).toBe(false);
    expect(canContinue('Training', { ...f, currentSessions: 20 })).toBe(false);
    expect(canContinue('Lifestyle', { ...f, avgSteps: null })).toBe(true);
  });

  it('rates a target date by the weekly pace it needs', () => {
    const from = '2026-12-07';
    // 100 → 95 kg in 20 weeks: 0.25 kg (0.25 %) a week.
    expect(targetPace(100, 95, addDays(from, 140), from)!.level).toBe('gentle');
    // 100 → 90 kg in 20 weeks: 0.5 % a week.
    expect(targetPace(100, 90, addDays(from, 140), from)!.level).toBe('steady');
    // 100 → 90 kg in 8 weeks: 1.25 % a week.
    expect(targetPace(100, 90, addDays(from, 56), from)!.level).toBe('too_fast');
    // Gaining 4 kg in 8 weeks at 80 kg: 0.625 % a week is too fast for lean gain.
    expect(targetPace(80, 84, addDays(from, 56), from)!.level).toBe('too_fast');
    expect(targetPace(80, 82, addDays(from, 112), from)!.level).toBe('steady'); // 0.16 % a week
    expect(targetPace(80, null, addDays(from, 56), from)).toBeNull();
  });
});
