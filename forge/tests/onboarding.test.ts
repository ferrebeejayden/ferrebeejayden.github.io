/**
 * Onboarding: the short flow (Welcome, About you, Body, Goals, Daily activity, Appearance), what
 * is saved, that nutrition targets come only from answers the person gave, that setup never
 * touches training settings, food or sleep, and that people who finished setup before keep
 * everything and are never sent back to it.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, birthDateFromAge, today } from '@/core/dates';
import { roundKcal } from '@/core/nutrition/energy';
import { toCm, toKg } from '@/core/units';
import { listGyms } from '@/db/repos/gyms';
import { listMeasurements, logMeasurement } from '@/db/repos/body';
import { getActiveGoal, getPreferences, getProfile, setGoal, updateGoal, updatePreferences, updateProfile } from '@/db/repos/settings';
import { computePlan, currentTargetSet, saveTargets } from '@/features/nutrition/plan';
import {
  canContinue,
  initialForm,
  missingActivity,
  NUTRITION_STEPS,
  ONBOARDING_STEPS,
  OPTIONAL_STEPS,
  planInputFor,
  profileDraft,
  stepProgress,
  stepsFor,
  targetPace,
  toggleGoal,
  withAdjustment,
  withGoals,
  withNutritionLater,
  withNutritionNow,
  withOccupation,
  withoutGoals,
  withSessions,
  withSteps,
  withStepsUnsure,
  type OnboardingForm,
} from '@/features/onboarding/form';
import { applyLayout, matchesLayout, moveWidget } from '@/features/home/layout';
import { loadOnboardingStart, needsOnboarding, onboardingHome, onboardingPlan, saveOnboarding, targetsWillUpdate } from '@/features/onboarding/save';
import { readTutorial } from '@/features/tutorial/state';

import { freshDb } from './helpers/db';

/** A first-run form filled in like the e2e journey (US locale, 5 ft 10 in, 185 lb, three sessions). */
function firstRun(patch: Partial<OnboardingForm> = {}): OnboardingForm {
  const f = withOccupation(initialForm(loadOnboardingStart(), 'en-US'), 'desk');
  return { ...f, name: 'Sam', sex: 'male', age: 29, heightCm: 177.8, weightKg: 83.9, goalsChosen: true, currentSessions: 3, sessionMinutes: 60, intensity: 'moderate', avgSteps: 6000, ...patch };
}

describe('steps', () => {
  // 1.6 (audit HH-6): Body and Daily activity can be skipped too ("Set up nutrition later"),
  // not only the look; skipping drops Daily activity, so the progress counts four steps.
  it('Welcome, then five steps with progress; body, activity and the look can be skipped', () => {
    expect(ONBOARDING_STEPS).toEqual(['Welcome', 'About you', 'Body', 'Goals', 'Daily activity', 'Appearance']);
    expect(stepProgress(0)).toBeNull();
    expect(stepProgress(1)).toEqual({ current: 1, total: 5 });
    expect(stepProgress(ONBOARDING_STEPS.length - 1)).toEqual({ current: 5, total: 5 });
    expect(OPTIONAL_STEPS).toEqual(['Body', 'Daily activity', 'Appearance']);
    expect(NUTRITION_STEPS).toEqual(['Body', 'Daily activity']);
    expect(stepsFor({ nutritionLater: false })).toEqual(ONBOARDING_STEPS);
    expect(stepsFor({ nutritionLater: true })).toEqual(['Welcome', 'About you', 'Body', 'Goals', 'Appearance']);
    expect(stepProgress(4, stepsFor({ nutritionLater: true }).length)).toEqual({ current: 4, total: 4 });
  });
});

describe('set up nutrition later (audit HH-6)', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('skipping Body saves no body answers, no weigh-in and no targets', () => {
    const start = loadOnboardingStart();
    const initial = initialForm(start, 'en-US');
    // Half-typed body answers are dropped when the step is skipped.
    const typed = { ...initial, name: 'Sam', sex: 'male' as const, age: 29, heightCm: 177.8, weightKg: 83.9 };
    const f = { ...withNutritionLater(typed, 'Body', initial), goal: 'general_health' as const, goalsChosen: true };
    expect([f.sex, f.age, f.heightCm, f.weightKg, f.nutritionLater]).toEqual([initial.sex, initial.age, initial.heightCm, initial.weightKg, true]);
    expect(onboardingPlan(start, f)).toBeNull();
    const { plan, targetsUpdated } = saveOnboarding(start, f, initial);
    expect(plan).toBeNull();
    expect(targetsUpdated).toBe(false);
    expect(currentTargetSet().all).toBeNull();
    expect(listMeasurements('weight')).toHaveLength(0);
    const p = getProfile();
    expect(p.display_name).toBe('Sam');
    expect([p.sex, p.height_cm, p.birth_date]).toEqual([null, null, null]);
    expect(p.onboarded_at).toBeGreaterThan(0);
    expect(getActiveGoal()!.type).toBe('general_health');
    expect(needsOnboarding(p)).toBe(false);
  });

  it('skipping Daily activity keeps the body answers and weigh-in, but saves no activity answers or targets', () => {
    const start = loadOnboardingStart();
    const initial = initialForm(start, 'en-US');
    const answered = firstRun({ goal: 'fat_loss' });
    const f = withNutritionLater(answered, 'Daily activity', initial);
    expect([f.currentSessions, f.sessionMinutes, f.occupation, f.avgSteps]).toEqual([initial.currentSessions, initial.sessionMinutes, initial.occupation, initial.avgSteps]);
    const { plan } = saveOnboarding(start, f, initial);
    expect(plan).toBeNull();
    expect(currentTargetSet().all).toBeNull();
    expect(listMeasurements('weight')).toHaveLength(1);
    const p = getProfile();
    expect(p.height_cm).toBeCloseTo(177.8, 1);
    expect(p.current_sessions_per_week).toBeNull();
  });

  it('answering Body after all sets nutrition up now', () => {
    const initial = initialForm(loadOnboardingStart(), 'en-US');
    const later = withNutritionLater(firstRun(), 'Body', initial);
    expect(withNutritionNow(later).nutritionLater).toBe(false);
    const now = firstRun();
    expect(withNutritionNow(now)).toBe(now);
  });

  it('a redo that skips Body keeps saved targets and body answers exactly', () => {
    saveOnboarding(loadOnboardingStart(), firstRun({ goal: 'fat_loss', strategy: 'mild_deficit' }));
    saveTargets({ kcal: 2222, protein: 180, carbs: 200, fat: 70, fiber: 30, source: 'manual', tdee_estimate: null, notes: null });
    const before = getProfile();
    const start = loadOnboardingStart();
    const initial = initialForm(start);
    const f = withNutritionLater({ ...initial, weightKg: 70, heightCm: 150 }, 'Body', initial);
    expect(targetsWillUpdate(start, f, initial)).toBe(false);
    expect(saveOnboarding(start, f, initial).targetsUpdated).toBe(false);
    expect(currentTargetSet().all!.kcal).toBe(2222);
    expect(getProfile().height_cm).toBe(before.height_cm);
    expect(listMeasurements('weight')).toHaveLength(1);
  });
});

describe('Home for the main goal (audit HH-5)', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('a first run starts Home with the main goal’s layout', () => {
    const { homeLayout } = saveOnboarding(loadOnboardingStart(), firstRun({ goal: 'fat_loss', secondaryGoals: ['strength'] }));
    expect(homeLayout).toBe('food');
    expect(matchesLayout(getPreferences().dashboard, 'food')).toBe(true);
  });

  it('a Home arranged before setup finished is never changed', () => {
    const arranged = moveWidget(getPreferences().dashboard, 'nutrition', -1);
    updatePreferences({ dashboard: arranged });
    const { homeLayout } = saveOnboarding(loadOnboardingStart(), firstRun({ goal: 'muscle_building' }));
    expect(homeLayout).toBeNull();
    expect(getPreferences().dashboard).toEqual(arranged);
  });

  it('a redo changes Home only when the main goal changed and Home is still as setup left it', () => {
    saveOnboarding(loadOnboardingStart(), firstRun({ goal: 'fat_loss' }));
    // Same main goal: nothing to do.
    let start = loadOnboardingStart();
    expect(onboardingHome(start, { ...initialForm(start), name: 'Sam K' })).toBeNull();
    // A new main goal: Home follows it.
    start = loadOnboardingStart();
    const strength = withGoals(initialForm(start), { primary: 'strength', secondary: [] });
    expect(saveOnboarding(start, strength).homeLayout).toBe('strength');
    expect(matchesLayout(getPreferences().dashboard, 'strength')).toBe(true);
    // Arranged since: a new main goal leaves it alone.
    const arranged = moveWidget(getPreferences().dashboard, 'sleep', -1);
    updatePreferences({ dashboard: arranged });
    start = loadOnboardingStart();
    expect(saveOnboarding(start, withGoals(initialForm(start), { primary: 'endurance', secondary: [] })).homeLayout).toBeNull();
    expect(getPreferences().dashboard).toEqual(arranged);
  });

  it('people who set up before 1.6 keep their Home on a redo with the same goal', () => {
    updateProfile({ onboarded_at: 1_700_000_000_000 });
    setGoal({ type: 'muscle_building', started_on: '2026-09-01', start_weight_kg: 62, target_weight_kg: 66, target_body_fat: null, calorie_strategy: 'lean_bulk', custom_adjust_kcal: null, notes: null });
    const detailed = applyLayout(getPreferences().dashboard, 'detailed');
    updatePreferences({ dashboard: detailed });
    const start = loadOnboardingStart();
    expect(saveOnboarding(start, { ...initialForm(start), name: 'Jo' }).homeLayout).toBeNull();
    expect(getPreferences().dashboard).toEqual(detailed);
  });
});

describe('first run with several goals', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('a fresh profile needs onboarding', () => {
    expect(needsOnboarding(getProfile())).toBe(true);
  });

  it('saves the primary goal, up to two secondary goals and the activity answers', () => {
    const f = firstRun({
      goal: 'fat_loss',
      secondaryGoals: ['strength', 'mobility'],
      targetWeightKg: 79,
      targetDate: addDays(today(), 16 * 7),
      currentSessions: 1,
      sessionMinutes: 45,
      intensity: 'hard',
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
    expect(p.session_minutes).toBe(45);
    expect(p.training_intensity).toBe('hard');
    expect(p.occupation).toBe('desk');
    expect(p.avg_steps).toBe(6000);
    expect(p.standard_activity).toBeNull();

    const g = getActiveGoal()!;
    expect(g.type).toBe('fat_loss');
    expect(g.target_weight_kg).toBe(79);
    expect(g.target_date).toBe(f.targetDate);
    expect(g.calorie_strategy).toBe('mild_deficit');

    // The starting target shown on the Daily activity step is exactly what was saved.
    expect(plan!.calories.kcal).toBe(shown.calories.kcal);
    expect(currentTargetSet().all!.kcal).toBe(shown.calories.kcal);
    expect(currentTargetSet().all!.protein).toBe(shown.macros.protein);
    expect(plan!.tdee.sessionsPerWeek).toBe(1);
  });

  it('never asks for or writes training settings, food or sleep', () => {
    const before = getProfile();
    const prefsBefore = getPreferences();
    saveOnboarding(loadOnboardingStart(), firstRun({ goal: 'strength', secondaryGoals: ['fat_loss'] }));
    const p = getProfile();
    expect(p.experience).toBe(before.experience);
    expect(p.training_days).toEqual(before.training_days);
    expect(p.equipment_access).toEqual(before.equipment_access);
    expect(p.training_prefs).toEqual(before.training_prefs);
    expect(p.injuries).toBe(before.injuries);
    expect(p.diet_prefs).toEqual(before.diet_prefs);
    expect(p.allergies).toEqual(before.allergies);
    expect([p.sleep_bedtime, p.sleep_wake]).toEqual([before.sleep_bedtime, before.sleep_wake]);
    const prefs = getPreferences();
    expect(prefs.step_goal).toBe(prefsBefore.step_goal);
    expect(prefs.sleep_goal_min).toBe(prefsBefore.sleep_goal_min);
  });

  it('creates a default gym, sets it active and leaves the app tour pending', () => {
    expect(readTutorial()).toBeNull();
    saveOnboarding(loadOnboardingStart(), firstRun());
    const gyms = listGyms();
    expect(gyms).toHaveLength(1);
    expect(gyms[0]!.name).toBe('My Gym');
    expect(getPreferences().active_gym_id).toBe(gyms[0]!.id);
    expect(readTutorial()).toEqual({ status: 'pending', step: 0 });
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

  it('a custom adjustment is saved with its rate', () => {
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

describe('daily activity', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('a first run starts with every activity answer empty and cannot continue until each is given', () => {
    const f = initialForm(loadOnboardingStart(), 'en-US');
    expect([f.currentSessions, f.sessionMinutes, f.intensity, f.occupation, f.avgSteps, f.standardActivity]).toEqual([null, null, null, null, null, null]);
    expect(f.stepsUnsure).toBe(false);
    expect(missingActivity(f)).toEqual(['sessions', 'work', 'steps']);
    expect(canContinue('Daily activity', f)).toBe(false);
    // Training now: how long is asked too. Revised in 1.6 (audit NC-3): effort is asked for cardio
    // only, since a weight session's cost depends little on effort; weights are the default kind.
    const training = withSessions(f, 3);
    expect(missingActivity(training)).toEqual(['minutes', 'work', 'steps']);
    expect(missingActivity({ ...training, sessionType: 'run' })).toEqual(['minutes', 'intensity', 'work', 'steps']);
    // "I don't train yet" needs no session length or effort.
    const none = withSteps(withOccupation(withSessions(f, 0), 'standing'), 4000, null);
    expect(missingActivity(none)).toEqual([]);
    expect(canContinue('Daily activity', none)).toBe(true);
  });

  it('"Not sure" about steps needs an activity level picked by the person', () => {
    const f = withOccupation(withSessions(initialForm(loadOnboardingStart(), 'en-US'), 0), 'desk');
    const unsure = withStepsUnsure({ ...f, avgSteps: 5000 });
    expect(unsure.avgSteps).toBeNull();
    expect(missingActivity(unsure)).toEqual(['level']);
    const picked = { ...unsure, standardActivity: 'lightly' as const };
    expect(canContinue('Daily activity', picked)).toBe(true);
    // Typing steps again counts them and drops the picked level.
    const typed = withSteps(picked, 8000, null);
    expect([typed.stepsUnsure, typed.avgSteps, typed.standardActivity]).toEqual([false, 8000, null]);
  });

  it('rejects impossible answers', () => {
    const f = firstRun();
    expect(canContinue('Daily activity', f)).toBe(true);
    expect(canContinue('Daily activity', { ...f, currentSessions: 20 })).toBe(false);
    expect(canContinue('Daily activity', { ...f, sessionMinutes: 5 })).toBe(false);
    expect(canContinue('Daily activity', { ...f, avgSteps: 90000 })).toBe(false);
    expect(withSessions(f, 30).currentSessions).toBe(14);
  });

  it('nutrition targets come only from the answers given', () => {
    const start = loadOnboardingStart();
    // "I don't train yet" is 0 sessions, not the default planned days or a 60-minute guess.
    const none = firstRun({ currentSessions: 0, sessionMinutes: null, intensity: null });
    const plan = onboardingPlan(start, none)!;
    expect(plan.tdee.sessionsPerWeek).toBe(0);
    const draft = profileDraft(start.profile, none);
    expect(draft.current_sessions_per_week).toBe(0);
    expect(plan.calories.kcal).toBe(computePlan(planInputFor(none, draft)!)!.calories.kcal);
    // Each answer moves the target: longer or harder sessions burn more.
    const short = onboardingPlan(start, firstRun({ currentSessions: 5, sessionMinutes: 30, intensity: 'light' }))!;
    const long = onboardingPlan(start, firstRun({ currentSessions: 5, sessionMinutes: 90, intensity: 'hard' }))!;
    expect(long.maintenance).toBeGreaterThan(short.maintenance);
    // "Not sure" with a picked level: that level is what the estimate uses.
    const unsure = withStepsUnsure(firstRun(), 'very');
    const p = onboardingPlan(start, unsure)!;
    expect(p.estimate.standard.level).toBe('very');
    // The suggestion from the other answers is still worked out, to show next to the levels.
    expect(p.activity.level).toBe('lightly');
    saveOnboarding(start, unsure);
    expect(getProfile().avg_steps).toBeNull();
    expect(getProfile().standard_activity).toBe('very');
  });

  it('the work day sets the older activity answer too', () => {
    const f = withOccupation(firstRun(), 'standing');
    expect(f.occupation).toBe('standing');
    expect(f.activity).toBe('moderate');
  });

  it('the owner example: 195 lb, 5 ft 10 in, 21, six 60-minute sessions, desk day, 6,000 steps', () => {
    let f = firstRun({ age: 21, heightCm: toCm(70, 'in'), weightKg: toKg(195, 'lb'), avgSteps: 6000, currentSessions: 6, sessionMinutes: 60, intensity: 'moderate', goalsChosen: false });
    // Habits first (the main goal), then fat loss and muscle building.
    f = withGoals(f, toggleGoal(null, 'habits').selection!);
    f = withGoals(f, toggleGoal({ primary: 'habits', secondary: [] }, 'fat_loss').selection!);
    f = withGoals(f, toggleGoal({ primary: 'habits', secondary: ['fat_loss'] }, 'muscle_building').selection!);
    const plan = onboardingPlan(loadOnboardingStart(), f)!;
    // Revised in 1.6 (audit NC-1, NC-18): the Forge estimate is the default and its range comes
    // from its parts. Independent values (scratch ref.py): base 2,756.74 + steps 139.01 + six
    // 60-min sessions at 4.25 MET 270.60 = 3,166.35; 80% range 2,710–3,620 (self-reported
    // training widens it by 3%). The classic multiplier is still worked out alongside.
    expect(plan.method).toBe('forge');
    expect(roundKcal(plan.maintenance)).toBe(3170);
    expect(plan.range).toMatchObject({ low: 2710, high: 3620 });
    expect(plan.estimate.standard.level).toBe('moderately');
    expect(plan.strategy).toBe('recomp');
    expect(plan.calories.kcal).toBe(3070);
    // "Not sure" about steps: the level picked sets assumed steps (lightly → 6,500), not a multiplier.
    const light = onboardingPlan(loadOnboardingStart(), withStepsUnsure(f, 'lightly'))!;
    expect(roundKcal(light.maintenance)).toBe(3190);
  });
});

describe('people who finished setup before', () => {
  beforeEach(async () => {
    await freshDb();
    // What an older version saved: no secondary goals, current sessions, effort or work day.
    updateProfile({
      display_name: 'Jordan',
      sex: 'female',
      birth_date: birthDateFromAge(34),
      height_cm: 165,
      activity_level: 'moderate',
      avg_steps: 7000,
      experience: 'advanced',
      training_days: [1, 3, 5],
      session_minutes: 45,
      equipment_access: ['home_gym'],
      injuries: 'Left knee',
      diet_prefs: ['Vegetarian'],
      sleep_bedtime: '23:00',
      sleep_wake: '07:00',
      training_prefs: { style: 'strength' },
      onboarded_at: 1_700_000_000_000,
    });
    updatePreferences({ step_goal: 12000, sleep_goal_min: 480 });
    logMeasurement({ kind: 'weight', value: 64 });
    const id = setGoal({ type: 'muscle_building', started_on: '2026-09-01', start_weight_kg: 62, target_weight_kg: 66, target_body_fat: null, calorie_strategy: 'lean_bulk', custom_adjust_kcal: null, notes: null });
    updateGoal(id, { maintenance_override_kcal: 2300 });
  });

  it('are not sent to onboarding, and their saved data reads with safe defaults', () => {
    const p = getProfile();
    expect(needsOnboarding(p)).toBe(false);
    expect(p.secondary_goals).toEqual([]);
    expect(p.current_sessions_per_week).toBeNull();
    expect(p.training_intensity).toBeNull();
  });

  it('redoing setup starts from what is saved, showing what the calculation already uses', () => {
    const f = initialForm(loadOnboardingStart(), 'en-GB');
    expect(f.firstRun).toBe(false);
    expect(f.name).toBe('Jordan');
    expect(f.goal).toBe('muscle_building');
    expect(f.targetWeightKg).toBe(66);
    expect(f.strategy).toBe('lean_bulk');
    expect(f.weightKg).toBe(64);
    // Revised in 1.6 (audit NC-2): an older profile never said how often it trains NOW, so the
    // planned days are not used as the answer; the question is asked again.
    expect(f.currentSessions).toBeNull();
    expect(f.sessionMinutes).toBe(45);
    expect(f.intensity).toBe('moderate');
    expect(f.avgSteps).toBe(7000);
    // An empty work day from an older version doesn't block the step.
    expect(f.occupation).toBeNull();
    // Revised in 1.6 (NC-2): the only thing the step still needs is the current-sessions answer
    // that older versions never stored; once it is given, the step continues.
    expect(missingActivity(f)).toEqual(['sessions']);
    expect(canContinue('Daily activity', { ...f, currentSessions: 3 })).toBe(true);
    // Units come from what is saved, not from the device locale.
    expect(f.unitWeight).toBe(getPreferences().unit_weight);
  });

  it('saving a redo keeps training settings, food, sleep and activity answers left empty', () => {
    const before = getProfile();
    const start = loadOnboardingStart();
    const f = { ...initialForm(start, 'en-GB'), name: 'Jordan K', secondaryGoals: ['strength' as const] };
    saveOnboarding(start, f);
    const p = getProfile();
    expect(p.display_name).toBe('Jordan K');
    expect(p.secondary_goals).toEqual(['strength']);
    expect(p.experience).toBe('advanced');
    expect(p.training_days).toEqual([1, 3, 5]);
    expect(p.session_minutes).toBe(45);
    expect(p.equipment_access).toEqual(['home_gym']);
    expect(p.injuries).toBe('Left knee');
    expect(p.training_prefs).toEqual(before.training_prefs);
    expect(p.diet_prefs).toEqual(['Vegetarian']);
    expect([p.sleep_bedtime, p.sleep_wake]).toEqual(['23:00', '07:00']);
    expect(getPreferences().step_goal).toBe(12000);
    expect(getPreferences().sleep_goal_min).toBe(480);
    // Shown as 3 and moderate, but still empty: nothing was invented.
    expect(p.current_sessions_per_week).toBeNull();
    expect(p.training_intensity).toBeNull();
    // No new gym and no tour on a redo.
    expect(listGyms()).toHaveLength(0);
    expect(readTutorial()).toBeNull();
  });

  it('an activity answer changed on a redo is saved', () => {
    const start = loadOnboardingStart();
    saveOnboarding(start, { ...withSessions(initialForm(start, 'en-GB'), 2), intensity: 'hard', sessionMinutes: 75 });
    const p = getProfile();
    expect(p.current_sessions_per_week).toBe(2);
    expect(p.training_intensity).toBe('hard');
    expect(p.session_minutes).toBe(75);
    // "I don't train yet" keeps the saved session length for when they start.
    saveOnboarding(loadOnboardingStart(), withSessions(initialForm(loadOnboardingStart(), 'en-GB'), 0));
    expect(getProfile().current_sessions_per_week).toBe(0);
    expect(getProfile().session_minutes).toBe(75);
    expect(getProfile().training_days).toEqual([1, 3, 5]);
  });

  it('saving a redo keeps the first-setup date, the goal, its start and no duplicate weigh-in', () => {
    const before = getActiveGoal()!;
    const start = loadOnboardingStart();
    saveOnboarding(start, { ...initialForm(start, 'en-GB'), secondaryGoals: ['strength'] });
    expect(getProfile().onboarded_at).toBe(1_700_000_000_000);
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
  it('a goal must be picked and a target weight must be plausible', async () => {
    await freshDb();
    const f = firstRun();
    expect(canContinue('Goals', { ...f, goalsChosen: false })).toBe(false);
    expect(canContinue('Goals', { ...f, targetWeightKg: null })).toBe(true);
    expect(canContinue('Goals', { ...f, targetWeightKg: 5 })).toBe(false);
  });

  it('checks the body basics; the other steps are optional', async () => {
    await freshDb();
    const f = firstRun();
    expect(canContinue('Welcome', f)).toBe(true);
    expect(canContinue('About you', { ...f, name: '' })).toBe(true);
    expect(canContinue('Body', f)).toBe(true);
    expect(canContinue('Body', { ...f, sex: null })).toBe(false);
    expect(canContinue('Body', { ...f, age: 12 })).toBe(false);
    expect(canContinue('Body', { ...f, bodyFat: 80 })).toBe(false);
    expect(canContinue('Appearance', f)).toBe(true);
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

describe('goals', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('a first run starts with no goal; the first pick is the main goal, up to three', () => {
    expect(initialForm(loadOnboardingStart(), 'en-US').goalsChosen).toBe(false);
    expect(onboardingPlan(loadOnboardingStart(), { ...firstRun(), goalsChosen: false })).toBeNull();
    let s = toggleGoal(null, 'habits').selection!;
    expect(s).toEqual({ primary: 'habits', secondary: [] });
    s = toggleGoal(s, 'fat_loss').selection!;
    s = toggleGoal(s, 'muscle_building').selection!;
    expect(s).toEqual({ primary: 'habits', secondary: ['fat_loss', 'muscle_building'] });
    expect(toggleGoal(s, 'strength')).toEqual({ selection: s, limited: true });
    // Removing the main goal makes the next one main; removing the last leaves none.
    expect(toggleGoal(s, 'habits').selection).toEqual({ primary: 'fat_loss', secondary: ['muscle_building'] });
    expect(toggleGoal(s, 'fat_loss').selection).toEqual({ primary: 'habits', secondary: ['muscle_building'] });
    expect(toggleGoal({ primary: 'habits', secondary: [] }, 'habits').selection).toBeNull();
  });

  it('calories follow the body-composition goals with their default approach', () => {
    let f: OnboardingForm = { ...firstRun(), goalsChosen: false };
    f = withGoals(f, { primary: 'habits', secondary: [] });
    expect(f.goalsChosen).toBe(true);
    expect(f.strategy).toBe('maintenance');
    f = withGoals(f, { primary: 'habits', secondary: ['fat_loss'] });
    expect(f.strategy).toBe('moderate_deficit');
    f = withGoals(f, { primary: 'habits', secondary: ['fat_loss', 'muscle_building'] });
    expect(f.strategy).toBe('recomp');
    f = withAdjustment(f, -300);
    expect(f.strategy).toBe('custom');
    expect(f.customAdjust).toBe(-300);
    // Swapping the main goal between the same three changes nothing about calories.
    f = withGoals(f, { primary: 'fat_loss', secondary: ['habits', 'muscle_building'] });
    expect(f.customAdjust).toBe(-300);
    // A target weight goes when the main goal has none; clearing every goal clears it too.
    f = withGoals({ ...f, targetWeightKg: 80 }, { primary: 'strength', secondary: [] });
    expect(f.targetWeightKg).toBeNull();
    expect(withoutGoals(withGoals(f, { primary: 'fat_loss', secondary: [] })).goalsChosen).toBe(false);
  });
});

describe('week start', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('follows the device on a first run and is saved', () => {
    expect(initialForm(loadOnboardingStart(), 'en-US').weekStart).toBe(6);
    expect(initialForm(loadOnboardingStart(), 'en-GB').weekStart).toBe(0);
    saveOnboarding(loadOnboardingStart(), firstRun({ weekStart: 6 }));
    expect(getPreferences().week_start).toBe(6);
    // Redoing setup keeps the saved week start whatever the device says.
    expect(initialForm(loadOnboardingStart(), 'en-GB').weekStart).toBe(6);
  });
});

describe('profile picture and appearance', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('skipping the picture leaves initials (null); a picture is saved normalized', () => {
    saveOnboarding(loadOnboardingStart(), firstRun());
    expect(getProfile().avatar).toBeNull();
    saveOnboarding(loadOnboardingStart(), { ...initialForm(loadOnboardingStart()), avatar: { kind: 'initials', initials: 's k ', color: 'teal', photoUri: null } });
    expect(getProfile().avatar).toEqual({ kind: 'initials', initials: 'SK', color: 'teal' });
    // Back to the default: stored as null so the initials follow the name again.
    saveOnboarding(loadOnboardingStart(), { ...initialForm(loadOnboardingStart()), avatar: { kind: 'initials', initials: null, color: null, photoUri: null } });
    expect(getProfile().avatar).toBeNull();
  });

  it('a photo is saved; redoing setup without touching it keeps it', () => {
    const photo = { kind: 'photo' as const, photoUri: 'data:image/jpeg;base64,AAAA', color: null, initials: null };
    saveOnboarding(loadOnboardingStart(), firstRun({ avatar: photo }));
    expect(getProfile().avatar).toEqual(photo);
    saveOnboarding(loadOnboardingStart(), { ...initialForm(loadOnboardingStart()), name: 'Sam K' });
    expect(getProfile().avatar).toEqual(photo);
  });

  it('saving never changes the look (the appearance step saves as it is tapped, Skip puts it back)', () => {
    updatePreferences({ theme: 'royal', accent: 'violet' });
    const before = getPreferences();
    saveOnboarding(loadOnboardingStart(), firstRun());
    const after = getPreferences();
    expect([after.theme, after.accent, after.custom_accent, after.appearance]).toEqual([before.theme, before.accent, before.custom_accent, before.appearance]);
  });
});

describe('redoing setup never overwrites what was not touched', () => {
  beforeEach(async () => {
    await freshDb();
    saveOnboarding(loadOnboardingStart(), firstRun({ goal: 'fat_loss', strategy: 'mild_deficit' }));
  });

  it('a redo of a new-flow profile starts from every saved answer', () => {
    const f = initialForm(loadOnboardingStart());
    expect([f.currentSessions, f.sessionMinutes, f.intensity, f.occupation, f.avgSteps]).toEqual([3, 60, 'moderate', 'desk', 6000]);
    expect(missingActivity(f)).toEqual([]);
  });

  it('keeps nutrition targets set by hand when nothing that changes the plan changed', () => {
    saveTargets({ kcal: 2222, protein: 180, carbs: 200, fat: 70, fiber: 30, source: 'manual', tdee_estimate: null, notes: null });
    const start = loadOnboardingStart();
    const f = { ...initialForm(start), name: 'Sam K' };
    expect(targetsWillUpdate(start, f)).toBe(false);
    expect(saveOnboarding(start, f).targetsUpdated).toBe(false);
    expect(currentTargetSet().all!.kcal).toBe(2222);
    expect(currentTargetSet().all!.source).toBe('manual');
  });

  it('updates targets when an answer changes the plan, unless the person turns that off', () => {
    saveTargets({ kcal: 2222, protein: 180, carbs: 200, fat: 70, fiber: 30, source: 'manual', tdee_estimate: null, notes: null });
    let start = loadOnboardingStart();
    const heavier = { ...initialForm(start), weightKg: 90 };
    expect(targetsWillUpdate(start, { ...heavier, applyTargets: false })).toBe(false);
    saveOnboarding(start, { ...heavier, applyTargets: false });
    expect(currentTargetSet().all!.kcal).toBe(2222);
    start = loadOnboardingStart();
    const moreActive = withSessions(initialForm(start), 5);
    expect(targetsWillUpdate(start, moreActive)).toBe(true);
    const { plan } = saveOnboarding(start, moreActive);
    expect(currentTargetSet().all!.kcal).toBe(plan!.calories.kcal);
  });
});
