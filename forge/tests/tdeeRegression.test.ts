/**
 * Regression for the reported example: male, 21, 5 ft 10 in, 195 lb, six 60-minute lifting
 * sessions a week, 6,000 steps a day; goals consistent habits (primary), fat loss, muscle building.
 *
 * Forge 1.2 showed: resting 1,896 · everyday movement 474 · walking 186 · training 199 ·
 * digestion 306 · maintenance 3,061 · target 2,960 · protein 124 g · carbs 456 g · fat 71 g.
 * The standard method now gives ≈ 2,940 (1,896 × 1.55, moderately active); the advanced
 * breakdown is shown only when chosen; saved targets are never rewritten.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { birthDateFromAge } from '@/core/dates';
import {
  estimateMaintenance,
  estimateTdeeV2,
  mifflinStJeor,
  roundKcal,
  STANDARD_MULTIPLIER,
  suggestActivity,
  whatIfMaintenance,
  type MaintenanceInput,
} from '@/core/nutrition/energy';
import { explainPlan, explanationText } from '@/core/nutrition/explain';
import { maintenanceRange, rateText, TARGET_OPTIONS } from '@/core/nutrition/targetEditor';
import { calorieTarget, macroTargets } from '@/core/nutrition/targets';
import type { FitnessGoal } from '@/core/types';
import { displayWeight, fromCm, fromKg, toCm, toKg } from '@/core/units';
import { db } from '@/db/driver';
import { logMeasurement } from '@/db/repos/body';
import { getProfile, setGoal, updateProfile } from '@/db/repos/settings';
import { acceptTargetsReview, currentPlan, dismissTargetsReview, saveTargets, targetsFor, targetsReview } from '@/features/nutrition/plan';

import { freshDb } from './helpers/db';

const KG = toKg(195, 'lb');
const CM = toCm(5 * 12 + 10, 'in');
// 1.6: the Forge estimate is the default (tests/forgeEstimate.test.ts covers it for this person). The
// tests below check the classic multiplier and the 1.5 detailed method, so OWNER asks for the multiplier.
const OWNER: MaintenanceInput = { sex: 'male', weightKg: KG, heightCm: CM, age: 21, activity: 'light', avgSteps: 6000, trainingDaysPerWeek: 6, sessionMinutes: 60, method: 'standard' };
const GOALS: FitnessGoal[] = ['habits', 'fat_loss', 'muscle_building'];
const RESTING = 1895.7551215; // 10 × 88.45051215 + 6.25 × 177.8 − 5 × 21 + 5

describe('unit conversions are exact; rounding is for display only', () => {
  it('195 lb and 5 ft 10 in convert exactly', () => {
    expect(KG).toBeCloseTo(88.45051215, 12); // 195 × 0.45359237
    expect(CM).toBeCloseTo(177.8, 12); // 70 × 2.54
    expect(fromKg(KG, 'lb')).toBeCloseTo(195, 9);
    expect(fromCm(CM, 'in')).toBeCloseTo(70, 9);
    expect(displayWeight(KG, 'lb')).toMatch(/^195(\.0+)?/);
  });
  it('resting energy uses the exact values', () => {
    expect(mifflinStJeor('male', KG, CM, 21)).toBeCloseTo(RESTING, 9);
    // Rounding the inputs first (88 kg, 178 cm) would move it by ≈ 3 kcal: never done in calculations.
    expect(Math.abs(mifflinStJeor('male', 88, 178, 21) - RESTING)).toBeGreaterThan(3);
  });
});

describe('Forge 1.2 (formula version 2) is reproduced exactly', () => {
  it('BMR 1,896 · everyday 474 · walking 186 · training 199 · digestion 306 · maintenance 3,061 · target 2,960', () => {
    const v2 = estimateTdeeV2(OWNER);
    expect([v2.bmr, v2.lifestyle, v2.steps, v2.training, v2.tef, v2.tdee].map(Math.round)).toEqual([1896, 474, 186, 199, 306, 3061]);
    expect(calorieTarget({ tdee: v2.tdee, bmr: v2.bmr, sex: 'male', weightKg: KG, strategy: 'recomp' }).kcal).toBe(2960);
  });
});

describe('classic multiplier (standard; the default until 1.6)', () => {
  it('suggests moderately active, not very active, for six moderate lifting sessions and a desk day', () => {
    const s = suggestActivity({ sessionsPerWeek: 6, sessionMinutes: 60, activityLevel: 'light', avgSteps: 6000 });
    expect(s.hardHours).toBeCloseTo(4.2, 9); // 6 × 1 h × 0.7
    expect(s.exercisePoints).toBe(2);
    expect(s.lifePoints).toBe(0); // desk 0, 6,000 steps 0
    expect(s.level).toBe('moderately');
    expect(s.reasons.join(' ')).toContain('Frequent lifting alone doesn’t make a day very active');
  });
  it('maintenance ≈ 2,940 (likely 2,640–3,230); lightly ≈ 2,610, very ≈ 3,270', () => {
    const e = estimateMaintenance(OWNER);
    expect(e.method).toBe('standard');
    expect(e.tdee).toBeCloseTo(RESTING * 1.55, 9); // 2,938.4
    expect(roundKcal(e.tdee)).toBe(2940);
    expect(maintenanceRange(e.tdee)).toMatchObject({ low: 2640, high: 3230 });
    expect(roundKcal(RESTING * STANDARD_MULTIPLIER.lightly)).toBe(2610); // 2,606.7
    expect(roundKcal(RESTING * STANDARD_MULTIPLIER.very)).toBe(3270); // 3,270.2
    expect(estimateMaintenance({ ...OWNER, standardActivity: 'very' }).tdee).toBeCloseTo(RESTING * 1.725, 9);
  });
  it('planned activity is a what-if only', () => {
    const r = whatIfMaintenance(OWNER, { avgSteps: 12500 });
    expect(r.scenario.standard.level).toBe('extremely'); // 2 + 2
    expect(estimateMaintenance(OWNER).standard.level).toBe('moderately');
  });
  it('target options and rates (7,700 kcal per kg, short-term)', () => {
    const e = estimateMaintenance(OWNER);
    const rows = TARGET_OPTIONS.filter((o) => o.kcal != null).map((o) => {
      const c = calorieTarget({ tdee: e.tdee, bmr: e.bmr, sex: 'male', weightKg: KG, strategy: 'custom', customAdjust: o.kcal });
      return [o.id, c.kcal, rateText(c.projectedKgPerWeek)];
    });
    expect(rows).toEqual([
      ['maintenance', 2940, 'about stable'],
      ['minus100', 2840, 'about 0.1 kg (0.2 lb) a week'],
      ['minus200', 2740, 'about 0.2 kg (0.4 lb) a week'],
      ['minus300', 2640, 'about 0.3 kg (0.6 lb) a week'],
      ['minus500', 2440, 'about 0.5 kg (1.0 lb) a week'],
      ['small_surplus', 3190, 'about 0.2 kg (0.5 lb) a week'],
    ]);
  });
  it('macros for the three goals at 2,840 kcal: protein 2.0 g/kg, fat 25 %, carbs 4.0 g/kg, fiber 40 g', () => {
    const e = estimateMaintenance(OWNER);
    const c = calorieTarget({ tdee: e.tdee, bmr: e.bmr, sex: 'male', weightKg: KG, strategy: 'recomp' });
    const m = macroTargets({ kcal: c.kcal, weightKg: KG, heightCm: CM, goal: 'habits', goals: GOALS, resistanceTraining: true, adjustment: c.kcal - e.tdee });
    expect(c.kcal).toBe(2840);
    expect([m.protein, m.fat, m.carbs, m.fiber]).toEqual([177, 79, 355, 40]);
    expect(m.basis).toMatchObject({ proteinPerKg: 2, proteinGoal: 'fat_loss', refReason: 'body_weight' });
    expect(m.protein / KG).toBeCloseTo(2.0, 2);
    expect(m.carbs / KG).toBeCloseTo(4.0, 1);
    const kcal = m.protein * 4 + m.carbs * 4 + m.fat * 9; // 2,839
    expect(Math.abs(kcal - c.kcal)).toBeLessThan(10);
    expect((m.fat * 9) / kcal).toBeCloseTo(0.25, 2);
    // Forge 1.2 gave 124 g protein (1.4 g/kg) because the habits goal set it.
    expect(m.protein).toBeGreaterThan(124);
  });
});

describe('advanced method (optional)', () => {
  it('desk day: resting 1,900 + everyday 530 + walking 190 + training 200 + digestion 310 ≈ 3,120 (PAL 1.65)', () => {
    const a = estimateMaintenance({ ...OWNER, method: 'advanced', occupation: 'desk' });
    const t = a.advanced;
    expect(a.method).toBe('advanced');
    expect(t.activity).toBe('sedentary');
    expect(t.lifestyle).toBeCloseTo(RESTING * 0.28, 9); // 530.8
    expect(t.steps).toBeCloseTo(6000 * 0.00035 * KG, 9); // 185.7
    expect(t.training).toBeCloseTo((6 * (2.5 * 3.5 * KG * 60)) / 200 / 7, 9); // 199.0
    expect(t.tdee).toBeCloseTo((RESTING + t.lifestyle + t.steps + t.training) / 0.9, 9); // 3,123.7
    expect([t.bmr, t.lifestyle, t.steps, t.training, t.tef, t.tdee].map((v) => roundKcal(v))).toEqual([1900, 530, 190, 200, 310, 3120]);
    expect(a.pal).toBeCloseTo(1.65, 2);
  });
  it('the older “lightly active” answer (no work day saved) reads 0.35 × resting', () => {
    const t = estimateMaintenance({ ...OWNER, method: 'advanced' }).advanced;
    expect(t.lifestyle).toBeCloseTo(RESTING * 0.35, 9);
    expect(roundKcal(t.tdee)).toBe(3270);
  });
  it('explanations round to 10 kcal and never show a component to the unit', () => {
    const e = estimateMaintenance({ ...OWNER, method: 'advanced', occupation: 'desk' });
    const c = calorieTarget({ tdee: e.tdee, bmr: e.bmr, sex: 'male', weightKg: KG, strategy: 'recomp' });
    const m = macroTargets({ kcal: c.kcal, weightKg: KG, heightCm: CM, goal: 'habits', goals: GOALS, adjustment: c.kcal - e.tdee });
    const text = explanationText(explainPlan({ ...OWNER, goal: 'habits', goals: GOALS, strategy: 'recomp', method: 'advanced', estimate: e, tdee: e.advanced, calories: c, macros: m, weightUnit: 'lb' }));
    expect(text).toContain('≈ +530 kcal');
    expect(text).toContain('Maintenance ≈ 3,120 kcal a day');
    expect(text).not.toMatch(/3,124|1,896 kcal|531/);
    expect(text).toContain('88.5 kg (195 lb)');
  });
});

describe('existing users: saved targets are never rewritten', () => {
  beforeEach(async () => {
    await freshDb();
    // Revised in 1.6: a review is only offered once Forge knows how the person trains NOW (an
    // unknown count is never read as the planned days, audit NC-2), so this profile has answered
    // "6 sessions now". Expected numbers are independent (scratch ref.py): Forge estimate
    // 2,756.74 base + 139.01 steps + 6 × 315.69 ÷ 7 lifting = 3,166.35 → recomp −100 → 3,070.
    updateProfile({ sex: 'male', birth_date: birthDateFromAge(21), height_cm: CM, activity_level: 'light', avg_steps: 6000, training_days: [0, 1, 2, 3, 4, 5], session_minutes: 60, current_sessions_per_week: 6, secondary_goals: ['fat_loss', 'muscle_building'] });
    logMeasurement({ kind: 'weight', value: KG });
    setGoal({ type: 'habits', started_on: '2026-11-01', start_weight_kg: KG, target_weight_kg: null, target_body_fat: null, calorie_strategy: 'recomp', custom_adjust_kcal: null, notes: null });
    // What Forge 1.2 saved.
    saveTargets({ kcal: 2960, protein: 124, carbs: 456, fat: 71, fiber: 41, source: 'calculated', tdee_estimate: 3061, notes: null, effective_from: '2026-11-01' });
  });

  const count = () => db().get<{ n: number }>('SELECT COUNT(*) AS n FROM nutrition_targets')!.n;

  it('reading the new plan and the review never writes', () => {
    const before = count();
    expect(currentPlan()!.calories.kcal).toBe(3070);
    expect(targetsReview()).not.toBeNull();
    expect(count()).toBe(before);
    expect(targetsFor()).toMatchObject({ kcal: 2960, protein: 124, carbs: 456, fat: 71 });
  });

  it('offers old vs new; dismissing keeps the saved targets and hides the notice', () => {
    const r = targetsReview()!;
    expect(r.saved.kcal).toBe(2960);
    expect(r.next.kcal).toBe(3070);
    expect(r.diff).toMatchObject({ noticeable: true, kcal: 110 });
    expect(r.reasons.join(' ')).toContain('Nothing changes unless you choose');
    dismissTargetsReview(r);
    expect(targetsReview()).toBeNull();
    expect(targetsFor()).toMatchObject({ kcal: 2960, protein: 124 });
  });

  it('a dismissed review comes back only when the offered numbers change', () => {
    dismissTargetsReview(targetsReview()!);
    expect(targetsReview()).toBeNull();
    updateProfile({ avg_steps: 8000 }); // + 2,000 steps × 0.0397 ≈ +79 kcal → 3,245.8 − 100 → 3,150
    expect(targetsReview()!.next.kcal).toBe(3150);
  });

  it('accepting saves a new calculated target and keeps the old one in history', () => {
    const before = count();
    const r = targetsReview()!;
    acceptTargetsReview(r);
    expect(count()).toBe(before + 1);
    expect(targetsFor()).toMatchObject({ kcal: 3070, protein: r.next.protein, source: 'calculated' });
    expect(targetsFor('2026-11-15')).toMatchObject({ kcal: 2960 });
    expect(targetsReview()).toBeNull();
  });

  it('no review while current training is unknown (a lower number could just be missing training)', () => {
    updateProfile({ current_sessions_per_week: null });
    expect(currentPlan()!.trainingUnknown).toBe(true);
    expect(targetsReview()).toBeNull();
    expect(targetsFor()).toMatchObject({ kcal: 2960 });
  });

  it('targets the person set themselves are never reviewed', () => {
    saveTargets({ kcal: 3000, protein: 180, carbs: 380, fat: 80, fiber: 40, source: 'manual', tdee_estimate: null, notes: null });
    expect(targetsReview()).toBeNull();
    expect(getProfile().tdee_method).toBeNull();
  });
});
