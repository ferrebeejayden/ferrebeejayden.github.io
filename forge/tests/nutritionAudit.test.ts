/**
 * The maintenance audit (docs/nutrition-calculations.md): the worked example with each formula
 * version, standard vs advanced, current vs target steps, current vs planned training, what-ifs
 * that never change targets, and no double counting.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { birthDateFromAge } from '@/core/dates';
import {
  estimateMaintenance,
  estimateTdee,
  estimateTdeeV1,
  estimateTdeeV2,
  KCAL_PER_STEP_PER_KG,
  physicalActivityLevel,
  stepEnergy,
  TEF_FRACTION,
  whatIf,
  type TdeeInput,
} from '@/core/nutrition/energy';
import { explainPlan, explanationText } from '@/core/nutrition/explain';
import { maintenanceRange } from '@/core/nutrition/targetEditor';
import { calorieTarget, macroTargets } from '@/core/nutrition/targets';
import { logMeasurement } from '@/db/repos/body';
import { getProfile, setGoal, updateProfile } from '@/db/repos/settings';
import { computePlan, currentPlan, currentSessionsPerWeek, planWhatIfs } from '@/features/nutrition/plan';

import { freshDb } from './helpers/db';

/** The person in the audit: 21 y, 178 cm, 88.3 kg (shown as 195 lb), ~4,000 steps, six 60-min sessions. */
const EXAMPLE: TdeeInput = { sex: 'male', weightKg: 88.3, heightCm: 178, age: 21, activity: 'sedentary', avgSteps: 4000, trainingDaysPerWeek: 6, sessionMinutes: 60 };
const BMR = 1895.5; // 10 × 88.3 + 6.25 × 178 − 5 × 21 + 5

describe('worked example (docs/nutrition-calculations.md)', () => {
  it('formula version 1 (before the first audit): BMR 1,896, maintenance 2,489, recomposition 2,390', () => {
    const v1 = estimateTdeeV1(EXAMPLE);
    expect(v1.bmr).toBeCloseTo(BMR, 6);
    expect(Math.round(v1.bmr)).toBe(1896);
    expect(v1.lifestyle).toBeCloseTo(379.1, 6); // 1,895.5 × 0.2
    expect(v1.steps).toBeCloseTo(15.45, 2); // (4,000 − 3,500) × 0.00035 × 88.3
    expect(v1.training).toBeCloseTo(198.675, 3); // 6 × 231.79 ÷ 7
    expect(Math.round(v1.tdee)).toBe(2489);
    expect(calorieTarget({ tdee: v1.tdee, bmr: v1.bmr, sex: 'male', weightKg: 88.3, strategy: 'recomp' }).kcal).toBe(2390);
    expect(physicalActivityLevel(v1)).toBeCloseTo(1.31, 2);
  });

  it('formula version 2 (Forge 1.2): everyday movement 1.2 × resting, maintenance 2,885', () => {
    const v2 = estimateTdeeV2(EXAMPLE);
    expect(v2.lifestyle).toBeCloseTo(379.1, 6);
    expect(v2.steps).toBeCloseTo(4000 * 0.00035 * 88.3, 6); // 123.62
    expect(v2.tef).toBeCloseTo(288.54, 2);
    expect(Math.round(v2.tdee)).toBe(2885);
  });

  it('standard method (default until 1.6): resting × 1.55 (moderately active) ≈ 2,940, recomposition 2,840', () => {
    // 1.6: the Forge estimate is the default; this test covers the classic multiplier, so it asks for it.
    const e = estimateMaintenance({ ...EXAMPLE, method: 'standard' });
    expect(e.method).toBe('standard');
    // 6 × 60 min × 0.7 = 4.2 h → 2 points; desk 0, 4,000 steps 0 → moderately active
    expect(e.standard.level).toBe('moderately');
    expect(e.tdee).toBeCloseTo(BMR * 1.55, 9); // 2,938.0
    expect(maintenanceRange(e.tdee)).toEqual({ low: 2640, mid: 2940, high: 3230, spread: 0.1 });
    const target = calorieTarget({ tdee: e.tdee, bmr: e.bmr, sex: 'male', weightKg: 88.3, strategy: 'recomp' });
    expect(target.kcal).toBe(2840);
    const m = macroTargets({ kcal: target.kcal, weightKg: 88.3, heightCm: 178, goal: 'recomposition', adjustment: target.kcal - e.tdee });
    // 2.0 × 88.3 = 177 g; 25 % fat = 79 g; carbs (2,840 − 708 − 711) ÷ 4 = 355 g (4.0 g/kg); fiber 14 × 2.84 = 40 g
    expect(m).toMatchObject({ protein: 177, fat: 79, carbs: 355, fiber: 40 });
  });

  it('advanced method: five parts, each counted once, maintenance ≈ 3,050 (PAL 1.61)', () => {
    const t = estimateTdee(EXAMPLE);
    expect(t.bmr).toBeCloseTo(BMR, 6);
    expect(t.lifestyle).toBeCloseTo(BMR * 0.28, 6); // 530.74
    expect(t.steps).toBeCloseTo(4000 * 0.00035 * 88.3, 6); // 123.62
    expect(t.training).toBeCloseTo(198.675, 3);
    expect(t.tef).toBeCloseTo(t.tdee * 0.1, 9); // 305.4
    expect(t.tdee).toBeCloseTo((BMR + BMR * 0.28 + 123.62 + 198.675) / 0.9, 6); // 3,053.9
    expect(t.bmr + t.lifestyle + t.steps + t.training + t.tef).toBeCloseTo(t.tdee, 9);
    expect(maintenanceRange(t.tdee)).toEqual({ low: 2750, mid: 3050, high: 3360, spread: 0.1 });
    expect(calorieTarget({ tdee: t.tdee, bmr: t.bmr, sex: 'male', weightKg: 88.3, strategy: 'recomp' }).kcal).toBe(2950);
    // Inside the FAO/WHO/UNU sedentary/light band (1.40–1.69) and NASEM 2023 "low active" (1.53–1.68).
    expect(physicalActivityLevel(t)).toBeCloseTo(1.61, 2);
  });

  it('the two methods agree within the ±10 % uncertainty of either', () => {
    const s = estimateMaintenance(EXAMPLE).standard.tdee;
    const a = estimateTdee(EXAMPLE).tdee;
    expect(Math.abs(a - s) / s).toBeLessThan(0.1);
  });

  it('what-ifs from the document (advanced): 8,000 steps → +137 kcal, 4 sessions → −74 kcal', () => {
    expect(Math.round(whatIf(EXAMPLE, { avgSteps: 8000 }).delta)).toBe(137);
    expect(Math.round(whatIf(EXAMPLE, { trainingDaysPerWeek: 4 }).delta)).toBe(-74);
  });

  it('a desk day with 3,500 steps and no exercise lands inside the FAO/WHO/UNU sedentary band, below the office example (1.53)', () => {
    const t = estimateTdee({ sex: 'female', weightKg: 60, heightCm: 165, age: 30, activity: 'sedentary', avgSteps: 3500, trainingDaysPerWeek: 0, sessionMinutes: 60 });
    expect(physicalActivityLevel(t)).toBeGreaterThan(1.4);
    expect(physicalActivityLevel(t)).toBeLessThan(1.53);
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
    expect(t.lifestyle).toBeCloseTo(t.bmr * 0.28, 9);
    expect(t.tef / t.tdee).toBeCloseTo(TEF_FRACTION, 9);
    const none = estimateTdee({ ...EXAMPLE, avgSteps: 0, trainingDaysPerWeek: 0 });
    expect(none.steps).toBe(0);
    expect(none.training).toBe(0);
    expect(none.tdee).toBeCloseTo((none.bmr + none.lifestyle) / 0.9, 9);
  });
  it('the standard method never adds walking, training or digestion to the multiplier', () => {
    // 1.6: the Forge estimate is the default; this test covers the classic multiplier, so it asks for it.
    const base = estimateMaintenance({ ...EXAMPLE, method: 'standard' });
    // More steps inside the same step band change nothing: they are already in the multiplier.
    expect(estimateMaintenance({ ...EXAMPLE, method: 'standard', avgSteps: 7000 }).tdee).toBe(base.tdee);
    expect(base.tdee).toBe(base.bmr * base.standard.multiplier);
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

  it('existing profiles (no method or current sessions saved) use the standard method and their training days', () => {
    const p = getProfile();
    expect(p.current_sessions_per_week).toBeNull();
    expect(p.tdee_method).toBeNull();
    expect(currentSessionsPerWeek(p)).toBe(6);
    const plan = currentPlan()!;
    expect(plan.method).toBe('standard');
    expect(plan.maintenance).toBeCloseTo(BMR * 1.55, 6);
    expect(plan.calories.kcal).toBe(2840);
  });

  it('the advanced method is used only when chosen', () => {
    updateProfile({ tdee_method: 'advanced' });
    const plan = currentPlan()!;
    expect(plan.method).toBe('advanced');
    expect(plan.maintenance).toBeCloseTo(estimateTdee(EXAMPLE).tdee, 6);
  });

  it('a hand-picked activity level wins over the suggestion', () => {
    updateProfile({ standard_activity: 'lightly' });
    const plan = currentPlan()!;
    expect(plan.estimate.standard.levelSource).toBe('manual');
    expect(plan.maintenance).toBeCloseTo(BMR * 1.375, 6);
    expect(plan.activity.level).toBe('moderately'); // the suggestion is still shown next to it
  });

  it('a plan the person has not started does not inflate maintenance', () => {
    updateProfile({ current_sessions_per_week: 3 });
    const plan = currentPlan()!;
    // 3 × 60 × 0.7 = 2.1 h → 1 point → lightly active
    expect(plan.estimate.standard.level).toBe('lightly');
    expect(plan.tdee.sessionsPerWeek).toBe(3);
    expect(plan.tdee.training).toBeCloseTo((3 * 231.7875) / 7, 3);
    const std = planWhatIfs(getProfile(), 88.3, null, 4000).find((w) => w.id === 'planned_training')!;
    expect(std.delta).toBeCloseTo(BMR * (1.55 - 1.375), 6);
    const adv = planWhatIfs(getProfile(), 88.3, null, 4000, 'advanced').find((w) => w.id === 'planned_training')!;
    expect(adv.delta).toBeCloseTo((3 * 231.7875) / 7 / 0.9, 3);
    // The what-if leaves the stored plan alone.
    expect(currentPlan()!.maintenance).toBeCloseTo(plan.maintenance, 9);
  });

  it('a step goal is a what-if, never part of maintenance', () => {
    const before = currentPlan()!.maintenance;
    // Standard: 10,000 steps → 1 step point → very active (one level up)
    expect(planWhatIfs(getProfile(), 88.3, null, 10000).find((w) => w.id === 'step_goal')!.delta).toBeCloseTo(BMR * (1.725 - 1.55), 6);
    expect(planWhatIfs(getProfile(), 88.3, null, 10000, 'advanced').find((w) => w.id === 'step_goal')!.delta).toBeCloseTo((6000 * 0.00035 * 88.3) / 0.9, 6);
    expect(currentPlan()!.maintenance).toBe(before);
    expect(planWhatIfs(getProfile(), 88.3, null, 3000).some((w) => w.id === 'step_goal')).toBe(false);
  });

  it('a maintenance override replaces the estimate for the target and is explained', () => {
    const profile = getProfile();
    const plan = computePlan({ profile, weightKg: 88.3, goal: 'recomposition', strategy: 'recomp', maintenanceOverride: 3000 })!;
    expect(plan.maintenanceSource).toBe('custom');
    expect(plan.calories.kcal).toBe(2900);
    expect(Math.round(plan.estimate.standard.tdee)).toBe(2938); // the estimate is still shown next to it
    const text = explanationText(
      explainPlan({ ...EXAMPLE, goal: 'recomposition', strategy: 'recomp', estimate: plan.estimate, tdee: plan.tdee, maintenanceOverride: 3000, calories: plan.calories, macros: plan.macros }),
    );
    expect(text).toContain('Used instead: the maintenance you set yourself, 3,000 kcal.');
    expect(text).toContain('Target: maintenance − 100 ≈ 2,900 kcal.');
    // Out-of-range overrides are ignored.
    expect(computePlan({ profile, weightKg: 88.3, goal: 'recomposition', maintenanceOverride: 400 })!.maintenanceSource).toBe('formula');
  });
});
