/**
 * The maintenance audit (docs/nutrition-calculations.md): the worked example before and after,
 * current vs target steps, current vs planned training, what-ifs that never change targets, and
 * no double counting.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { birthDateFromAge } from '@/core/dates';
import { estimateTdee, estimateTdeeV1, KCAL_PER_STEP_PER_KG, physicalActivityLevel, stepEnergy, TEF_FRACTION, whatIf, type TdeeInput } from '@/core/nutrition/energy';
import { explainPlan, explanationText } from '@/core/nutrition/explain';
import { maintenanceRange } from '@/core/nutrition/targetEditor';
import { calorieTarget, macroTargets } from '@/core/nutrition/targets';
import { logMeasurement } from '@/db/repos/body';
import { getProfile, setGoal, updateProfile } from '@/db/repos/settings';
import { computePlan, currentPlan, currentSessionsPerWeek, planWhatIfs } from '@/features/nutrition/plan';

import { freshDb } from './helpers/db';

/** The person in the audit: 21 y, 178 cm, 88.3 kg (shown as 195 lb), ~4,000 steps, six 60-min sessions. */
const EXAMPLE: TdeeInput = { sex: 'male', weightKg: 88.3, heightCm: 178, age: 21, activity: 'sedentary', avgSteps: 4000, trainingDaysPerWeek: 6, sessionMinutes: 60 };

describe('worked example (docs/nutrition-calculations.md)', () => {
  it('reproduces what Forge showed before the audit: BMR 1,896, maintenance 2,489, recomposition 2,390', () => {
    const v1 = estimateTdeeV1(EXAMPLE);
    expect(v1.bmr).toBeCloseTo(1895.5, 6); // 10 × 88.3 + 6.25 × 178 − 5 × 21 + 5
    expect(Math.round(v1.bmr)).toBe(1896);
    expect(v1.lifestyle).toBeCloseTo(379.1, 6); // 1,895.5 × 0.2
    expect(v1.steps).toBeCloseTo(15.45, 2); // (4,000 − 3,500) × 0.00035 × 88.3
    expect(v1.training).toBeCloseTo(198.675, 3); // 6 × 231.79 ÷ 7
    expect(Math.round(v1.tdee)).toBe(2489);
    expect(calorieTarget({ tdee: v1.tdee, bmr: v1.bmr, sex: 'male', weightKg: 88.3, strategy: 'recomp' }).kcal).toBe(2390);
    expect(physicalActivityLevel(v1)).toBeCloseTo(1.31, 2);
  });

  it('after the audit: every term counted once, maintenance 2,885 (2,600–3,170), recomposition 2,790', () => {
    const t = estimateTdee(EXAMPLE);
    expect(t.bmr).toBeCloseTo(1895.5, 6);
    expect(t.lifestyle).toBeCloseTo(379.1, 6);
    expect(t.steps).toBeCloseTo(4000 * 0.00035 * 88.3, 6); // 123.62
    expect(t.training).toBeCloseTo(198.675, 3);
    expect(t.tef).toBeCloseTo(288.54, 2); // 10 % of maintenance
    expect(Math.round(t.tdee)).toBe(2885);
    expect(t.bmr + t.lifestyle + t.steps + t.training + t.tef).toBeCloseTo(t.tdee, 9);
    expect(maintenanceRange(t.tdee)).toEqual({ low: 2600, mid: 2890, high: 3170, spread: 0.1 });
    const target = calorieTarget({ tdee: t.tdee, bmr: t.bmr, sex: 'male', weightKg: 88.3, strategy: 'recomp' });
    expect(target.kcal).toBe(2790);
    const m = macroTargets({ kcal: target.kcal, weightKg: 88.3, heightCm: 178, goal: 'recomposition' });
    expect(m).toMatchObject({ protein: 177, carbs: 361, fat: 71, fiber: 39 });
    // PAL 1.52: between the IOM "sedentary" (≈2,830) and "low active" (≈3,090) estimates for this person.
    expect(physicalActivityLevel(t)).toBeCloseTo(1.52, 2);
  });

  it('what-ifs from the document: 8,000 steps → +137 kcal, 4 sessions → −74 kcal', () => {
    expect(Math.round(whatIf(EXAMPLE, { avgSteps: 8000 }).delta)).toBe(137);
    expect(Math.round(whatIf(EXAMPLE, { trainingDaysPerWeek: 4 }).delta)).toBe(-74);
  });

  it('a sedentary desk day with 3,500 steps lands at PAL ≈ 1.4 (FAO/WHO/UNU lower bound), not 1.2', () => {
    const t = estimateTdee({ sex: 'female', weightKg: 60, heightCm: 165, age: 30, activity: 'sedentary', avgSteps: 3500, trainingDaysPerWeek: 0, sessionMinutes: 60 });
    expect(physicalActivityLevel(t)).toBeGreaterThan(1.38);
    expect(physicalActivityLevel(t)).toBeLessThan(1.45);
  });
});

describe('no double counting', () => {
  it('each step adds the same energy, from the first step on (as Health counts walking)', () => {
    const a = estimateTdee({ ...EXAMPLE, avgSteps: 2000 });
    const b = estimateTdee({ ...EXAMPLE, avgSteps: 3000 });
    const c = estimateTdee({ ...EXAMPLE, avgSteps: 9000 });
    const per1000 = 1000 * KCAL_PER_STEP_PER_KG * 88.3;
    expect(b.steps - a.steps).toBeCloseTo(per1000, 6);
    expect(c.steps - b.steps).toBeCloseTo(6 * per1000, 6);
    expect(stepEnergy(4000, 88.3)).toBeCloseTo(a.steps * 2, 6);
  });
  it('daily life never includes walking, training or digestion; digestion is 10 % of the total', () => {
    const t = estimateTdee(EXAMPLE);
    expect(t.lifestyle).toBeCloseTo(t.bmr * 0.2, 9);
    expect(t.tef / t.tdee).toBeCloseTo(TEF_FRACTION, 9);
    const none = estimateTdee({ ...EXAMPLE, avgSteps: 0, trainingDaysPerWeek: 0 });
    expect(none.steps).toBe(0);
    expect(none.training).toBe(0);
    expect(none.tdee).toBeCloseTo((none.bmr + none.lifestyle) / 0.9, 9);
  });
});

describe('what-if never changes the input or targets', () => {
  it('returns a scenario next to the unchanged base', () => {
    const input = Object.freeze({ ...EXAMPLE });
    const change = Object.freeze({ avgSteps: 10000 });
    const r = whatIf(input, change);
    expect(input.avgSteps).toBe(4000);
    expect(r.base.tdee).toBeCloseTo(estimateTdee(EXAMPLE).tdee, 9);
    expect(r.scenario.stepsUsed).toBe(10000);
    expect(r.delta).toBeCloseTo((6000 * 0.00035 * 88.3) / 0.9, 6);
  });
});

describe('current vs planned, current vs target (stored profile)', () => {
  beforeEach(async () => {
    await freshDb();
    updateProfile({ sex: 'male', birth_date: birthDateFromAge(21), height_cm: 178, activity_level: 'sedentary', avg_steps: 4000, training_days: [0, 1, 2, 3, 4, 5], session_minutes: 60 });
    logMeasurement({ kind: 'weight', value: 88.3 });
    setGoal({ type: 'recomposition', started_on: '2026-12-01', start_weight_kg: 88.3, target_weight_kg: null, target_body_fat: null, calorie_strategy: 'recomp', custom_adjust_kcal: null, notes: null });
  });

  it('existing profiles (no current sessions saved) count their training days, as before', () => {
    expect(getProfile().current_sessions_per_week).toBeNull();
    expect(currentSessionsPerWeek(getProfile())).toBe(6);
    expect(Math.round(currentPlan()!.maintenance)).toBe(2885);
  });

  it('a plan the person has not started does not inflate maintenance', () => {
    updateProfile({ current_sessions_per_week: 3 });
    const plan = currentPlan()!;
    expect(plan.tdee.sessionsPerWeek).toBe(3);
    expect(plan.tdee.training).toBeCloseTo((3 * 231.7875) / 7, 3);
    const ifs = planWhatIfs(getProfile(), 88.3, null, 4000);
    const planned = ifs.find((w) => w.id === 'planned_training')!;
    expect(planned.delta).toBeCloseTo(((3 * 231.7875) / 7) / 0.9, 3);
    // The what-if leaves the stored plan alone.
    expect(currentPlan()!.maintenance).toBeCloseTo(plan.maintenance, 9);
  });

  it('a step goal is a what-if, never part of maintenance', () => {
    const before = currentPlan()!.maintenance;
    const ifs = planWhatIfs(getProfile(), 88.3, null, 10000);
    const steps = ifs.find((w) => w.id === 'step_goal')!;
    expect(steps.delta).toBeCloseTo((6000 * 0.00035 * 88.3) / 0.9, 6);
    expect(currentPlan()!.maintenance).toBe(before);
    expect(planWhatIfs(getProfile(), 88.3, null, 3000).some((w) => w.id === 'step_goal')).toBe(false);
  });

  it('a maintenance override replaces the estimate for the target and is explained', () => {
    const profile = getProfile();
    const plan = computePlan({ profile, weightKg: 88.3, goal: 'recomposition', strategy: 'recomp', maintenanceOverride: 3000 })!;
    expect(plan.maintenanceSource).toBe('custom');
    expect(plan.calories.kcal).toBe(2900);
    expect(Math.round(plan.tdee.tdee)).toBe(2885); // the estimate is still shown next to it
    const text = explanationText(
      explainPlan({ ...EXAMPLE, goal: 'recomposition', strategy: 'recomp', tdee: plan.tdee, maintenanceOverride: 3000, calories: plan.calories, macros: plan.macros }),
    );
    expect(text).toContain('Used instead: the maintenance you set yourself, 3,000 kcal.');
    expect(text).toContain('Target: 3,000 − 100 = 2,900 kcal.');
    // Out-of-range overrides are ignored.
    expect(computePlan({ profile, weightKg: 88.3, goal: 'recomposition', maintenanceOverride: 400 })!.maintenanceSource).toBe('formula');
  });
});
