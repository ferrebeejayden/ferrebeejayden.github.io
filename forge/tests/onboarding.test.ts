/**
 * Onboarding with several goals: what is saved, that only the primary goal sets nutrition, and
 * that people who finished setup before multi-goal onboarding keep everything and are never
 * sent back to it.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, birthDateFromAge, today } from '@/core/dates';
import { roundKcal } from '@/core/nutrition/energy';
import { toCm, toKg } from '@/core/units';
import { listMeasurements, logMeasurement } from '@/db/repos/body';
import { getActiveGoal, getPreferences, getProfile, setGoal, updateGoal, updatePreferences, updateProfile } from '@/db/repos/settings';
import { currentTargetSet, saveTargets } from '@/features/nutrition/plan';
import {
  canContinue,
  initialForm,
  ONBOARDING_STEPS,
  OPTIONAL_STEPS,
  sessionsNowFor,
  STEP_FIELDS,
  stepProgress,
  targetPace,
  toggleDay,
  toggleGoal,
  withAdjustment,
  withGoals,
  withOccupation,
  withoutGoals,
  type OnboardingForm,
} from '@/features/onboarding/form';
import { loadOnboardingStart, needsOnboarding, onboardingPlan, saveOnboarding, targetsWillUpdate } from '@/features/onboarding/save';

import { freshDb } from './helpers/db';

/** A first-run form filled in like the e2e journey (US locale, 5 ft 10 in, 185 lb). */
function firstRun(patch: Partial<OnboardingForm> = {}): OnboardingForm {
  const f = initialForm(loadOnboardingStart(), 'en-US');
  return { ...f, name: 'Sam', sex: 'male', age: 29, heightCm: 177.8, weightKg: 83.9, activity: 'light', experience: 'intermediate', trainingDays: [0, 2, 4], goalsChosen: true, ...patch };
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
  it('a goal must be picked and a target weight must be plausible', async () => {
    await freshDb();
    const f = firstRun();
    expect(canContinue('Goals', { ...f, goalsChosen: false })).toBe(false);
    expect(canContinue('Goals', { ...f, targetWeightKg: null })).toBe(true);
    expect(canContinue('Goals', { ...f, targetWeightKg: 5 })).toBe(false);
  });

  it('checks the body basics, session length, current activity and sleep times', async () => {
    await freshDb();
    const f = firstRun();
    expect(canContinue('Welcome', f)).toBe(true);
    expect(canContinue('About you', { ...f, name: '' })).toBe(true);
    expect(canContinue('Body', f)).toBe(true);
    expect(canContinue('Body', { ...f, sex: null })).toBe(false);
    expect(canContinue('Body', { ...f, age: 12 })).toBe(false);
    expect(canContinue('Body', { ...f, bodyFat: 80 })).toBe(false);
    expect(canContinue('Training', { ...f, sessionMinutes: 5 })).toBe(false);
    expect(canContinue('Training', { ...f, trainingDays: [] })).toBe(true);
    expect(canContinue('Right now', { ...f, currentSessions: 20 })).toBe(false);
    expect(canContinue('Right now', { ...f, currentSessions: 0, avgSteps: null })).toBe(true);
    expect(canContinue('Right now', { ...f, avgSteps: 90000 })).toBe(false);
    expect(canContinue('Food & sleep', { ...f, bedtime: '25:00' })).toBe(false);
    expect(canContinue('Food & sleep', { ...f, bedtime: '', wake: '' })).toBe(true);
    expect(canContinue('Appearance', f)).toBe(true);
    expect(canContinue('Your plan', f)).toBe(true);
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

describe('steps', () => {
  it('Welcome, then eight steps with progress; food & sleep and appearance can be skipped', () => {
    expect(ONBOARDING_STEPS).toEqual(['Welcome', 'About you', 'Body', 'Goals', 'Training', 'Right now', 'Food & sleep', 'Appearance', 'Your plan']);
    expect(stepProgress(0)).toBeNull();
    expect(stepProgress(1)).toEqual({ current: 1, total: 8 });
    expect(stepProgress(ONBOARDING_STEPS.length - 1)).toEqual({ current: 8, total: 8 });
    expect(OPTIONAL_STEPS).toEqual(['Food & sleep', 'Appearance']);
    expect(STEP_FIELDS['Food & sleep']).toEqual(['diet', 'allergies', 'bedtime', 'wake']);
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

  it('calories follow the body-composition goals; a hand-picked target stays while they imply the same', () => {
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

  it('the owner example: 195 lb, 5 ft 10 in, 21, six 60-minute sessions, desk day, 6,000 steps', () => {
    let f = firstRun({ age: 21, heightCm: toCm(70, 'in'), weightKg: toKg(195, 'lb'), activity: 'light', avgSteps: 6000, trainingDays: [0, 1, 2, 3, 4, 5], sessionMinutes: 60, currentSessions: null, goalsChosen: false });
    // Habits first (the main goal), then fat loss and muscle building.
    f = withGoals(f, toggleGoal(null, 'habits').selection!);
    f = withGoals(f, toggleGoal({ primary: 'habits', secondary: [] }, 'fat_loss').selection!);
    f = withGoals(f, toggleGoal({ primary: 'habits', secondary: ['fat_loss'] }, 'muscle_building').selection!);
    const plan = onboardingPlan(loadOnboardingStart(), f)!;
    expect(plan.method).toBe('standard');
    // Moderately active (× 1.55), not "very active" for lifting alone.
    expect(plan.estimate.standard.level).toBe('moderately');
    expect(roundKcal(plan.maintenance)).toBe(2940);
    expect(plan.range).toMatchObject({ low: 2640, high: 3230 });
    expect(plan.strategy).toBe('recomp');
    expect(plan.calories.kcal).toBe(2840);
    // Choosing the level by hand overrides the suggestion.
    const light = onboardingPlan(loadOnboardingStart(), { ...f, standardActivity: 'lightly' })!;
    expect(roundKcal(light.maintenance)).toBe(2610);
  });

  it('the work day sets the older activity answer too', () => {
    const f = withOccupation(firstRun(), 'standing');
    expect(f.occupation).toBe('standing');
    expect(f.activity).toBe('moderate');
  });
});

describe('training days and week start', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('the week start follows the device on a first run and is saved', () => {
    expect(initialForm(loadOnboardingStart(), 'en-US').weekStart).toBe(6);
    expect(initialForm(loadOnboardingStart(), 'en-GB').weekStart).toBe(0);
    saveOnboarding(loadOnboardingStart(), firstRun({ weekStart: 6 }));
    expect(getPreferences().week_start).toBe(6);
    // Redoing setup keeps the saved week start whatever the device says.
    expect(initialForm(loadOnboardingStart(), 'en-GB').weekStart).toBe(6);
  });

  it('days are stored Monday-first whatever the week start; sessions now follow the plan until changed', () => {
    expect(toggleDay([6, 0], 2)).toEqual([0, 2, 6]);
    expect(toggleDay([0, 2, 6], 6)).toEqual([0, 2]);
    expect(sessionsNowFor(3, 3)).toBeNull();
    expect(sessionsNowFor(1, 3)).toBe(1);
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
    saveOnboarding(loadOnboardingStart(), firstRun({ goal: 'fat_loss', strategy: 'mild_deficit', bedtime: '23:00', wake: '07:00', equipment: [], trainingDays: [0, 2, 4] }));
  });

  it('keeps nutrition targets set by hand when nothing that changes the plan changed', () => {
    saveTargets({ kcal: 2222, protein: 180, carbs: 200, fat: 70, fiber: 30, source: 'manual', tdee_estimate: null, notes: null });
    const start = loadOnboardingStart();
    const f = { ...initialForm(start), name: 'Sam K', diet: ['Vegetarian'] };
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
    const lighter = { ...initialForm(start), weightKg: 80 };
    expect(targetsWillUpdate(start, lighter)).toBe(true);
    const { plan } = saveOnboarding(start, lighter);
    expect(currentTargetSet().all!.kcal).toBe(plan!.calories.kcal);
  });

  it('keeps the sleep goal, an empty equipment list and the training days', () => {
    updatePreferences({ sleep_goal_min: 450 });
    const start = loadOnboardingStart();
    const f = initialForm(start);
    expect(f.equipment).toEqual([]);
    expect(f.bedtime).toBe('23:00');
    saveOnboarding(start, { ...f, name: 'Sam K' });
    expect(getPreferences().sleep_goal_min).toBe(450);
    expect(getProfile().equipment_access).toEqual([]);
    expect(getProfile().training_days).toEqual([0, 2, 4]);
    // Changing the sleep times does update the goal.
    saveOnboarding(loadOnboardingStart(), { ...initialForm(loadOnboardingStart()), bedtime: '22:00', wake: '06:30' });
    expect(getPreferences().sleep_goal_min).toBe(510);
  });
});
