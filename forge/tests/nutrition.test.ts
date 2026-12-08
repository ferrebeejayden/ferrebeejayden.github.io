import { describe, expect, it } from 'vitest';
import { addDays } from '@/core/dates';
import { estimateExpenditure, projectGoal, trendWeight, weeklyCheckin } from '@/core/nutrition/adaptive';
import { bmr, estimateTdee, katchMcArdle, mifflinStJeor } from '@/core/nutrition/energy';
import { calorieTarget, macroKcal, macroTargets, trainingRestSplit } from '@/core/nutrition/targets';

describe('BMR', () => {
  it('Mifflin-St Jeor reference values', () => {
    expect(mifflinStJeor('male', 80, 180, 30)).toBe(1780);
    expect(mifflinStJeor('female', 60, 165, 30)).toBeCloseTo(1320.25, 2);
  });
  it('Katch-McArdle when body fat known', () => {
    expect(katchMcArdle(80, 15)).toBeCloseTo(370 + 21.6 * 68, 6);
    expect(bmr({ sex: 'male', weightKg: 80, heightCm: 180, age: 30, bodyFatPct: 15 }).method).toBe('katch_mcardle');
    expect(bmr({ sex: 'male', weightKg: 80, heightCm: 180, age: 30 }).method).toBe('mifflin_st_jeor');
  });
  it('TDEE sums components without double counting', () => {
    const t = estimateTdee({ sex: 'male', weightKg: 80, heightCm: 180, age: 30, activity: 'sedentary', avgSteps: 3500, trainingDaysPerWeek: 0, sessionMinutes: 60 });
    // Resting × 1.28 (everyday movement, FAO/WHO/UNU desk day without walking), every step once, digestion as 10 % of the total.
    expect(t.tdee).toBeCloseTo((1780 * 1.28 + 3500 * 0.00035 * 80) / 0.9, 6);
    expect(t.bmr + t.lifestyle + t.steps + t.training + t.tef).toBeCloseTo(t.tdee, 6);
    const t2 = estimateTdee({ sex: 'male', weightKg: 80, heightCm: 180, age: 30, activity: 'sedentary', avgSteps: 10000, trainingDaysPerWeek: 4, sessionMinutes: 60 });
    expect(t2.steps).toBeGreaterThan(150);
    expect(t2.training).toBeGreaterThan(100);
    expect(t2.tdee).toBeLessThan(3000);
  });
});

describe('calorie targets', () => {
  it('applies strategy adjustments', () => {
    expect(calorieTarget({ tdee: 2500, bmr: 1780, sex: 'male', weightKg: 80, strategy: 'moderate_deficit' }).kcal).toBe(2000);
    expect(calorieTarget({ tdee: 2500, bmr: 1780, sex: 'male', weightKg: 80, strategy: 'mild_deficit' }).kcal).toBe(2300);
    expect(calorieTarget({ tdee: 2500, bmr: 1780, sex: 'male', weightKg: 80, strategy: 'lean_bulk' }).kcal).toBe(2750);
    expect(calorieTarget({ tdee: 2500, bmr: 1780, sex: 'male', weightKg: 80, strategy: 'maintenance' }).kcal).toBe(2500);
  });
  it('enforces safety limits on aggressive deficits', () => {
    const r = calorieTarget({ tdee: 1800, bmr: 1300, sex: 'female', weightKg: 55, strategy: 'custom', customAdjust: -1000 });
    expect(r.kcal).toBeGreaterThanOrEqual(1300);
    expect(r.warnings.length).toBeGreaterThan(0);
    // 1 % bodyweight/week cap
    const big = calorieTarget({ tdee: 4000, bmr: 2200, sex: 'male', weightKg: 70, strategy: 'custom', customAdjust: -1500 });
    expect(-big.adjustment).toBeLessThanOrEqual(Math.ceil((70 * 0.01 * 7700) / 7));
  });
  it('caps surplus', () => {
    expect(calorieTarget({ tdee: 2500, bmr: 1700, sex: 'male', weightKg: 80, strategy: 'custom', customAdjust: 1200 }).kcal).toBe(3000);
  });
});

describe('macros', () => {
  it('macros add up to calories', () => {
    const m = macroTargets({ kcal: 2200, weightKg: 80, heightCm: 180, goal: 'fat_loss' });
    expect(m.protein).toBe(160);
    expect(Math.abs(macroKcal(m.protein, m.carbs, m.fat) - 2200)).toBeLessThan(12);
    expect(m.fiber).toBe(31);
  });
  it('uses reference weight at high BMI', () => {
    const m = macroTargets({ kcal: 2200, weightKg: 130, heightCm: 175, goal: 'fat_loss' });
    expect(m.protein).toBeLessThan(2 * 130);
    expect(m.basis?.refReason).toBe('adjusted_weight');
    expect(m.notes.some((n) => n.includes('adjusted body weight'))).toBe(true);
  });
  it('training/rest split preserves weekly average', () => {
    const m = macroTargets({ kcal: 2400, weightKg: 80, heightCm: 180, goal: 'muscle_building' });
    const { training, rest } = trainingRestSplit(m, 4, 200);
    expect(Math.abs((training.kcal * 4 + rest.kcal * 3) / 7 - 2400)).toBeLessThan(10);
  });
});

describe('adaptive TDEE', () => {
  const days = (n: number, start = '2026-10-01') => Array.from({ length: n }, (_, i) => addDays(start, i));
  it('trend weight damps noise', () => {
    const w = days(28).map((d, i) => ({ date: d, kg: 80 + (i % 2 ? 0.8 : -0.8) }));
    const t = trendWeight(w);
    const last = t[t.length - 1].trend;
    expect(Math.abs(last - 80)).toBeLessThan(0.3);
  });
  it('recovers true expenditure from intake + weight change', () => {
    // True TDEE 2600, eating 2100 → −500/day → −0.0649 kg/day.
    const ds = days(42);
    const weighIns = ds.map((d, i) => ({ date: d, kg: 85 - (500 / 7700) * i }));
    const intake = ds.map((d) => ({ date: d, kcal: 2100, complete: true }));
    const e = estimateExpenditure({ from: ds[14], to: ds[41], intake, weighIns });
    expect(e.tdee!).toBeGreaterThan(2450);
    expect(e.tdee!).toBeLessThan(2750);
    expect(e.confidence).toBeGreaterThan(0.7);
  });
  it('incomplete logging lowers confidence and barely moves the estimate', () => {
    const ds = days(21);
    const weighIns = [{ date: ds[0], kg: 80 }, { date: ds[20], kg: 79 }];
    const intake = ds.slice(0, 3).map((d) => ({ date: d, kcal: 1500, complete: true }));
    const e = estimateExpenditure({ from: ds[0], to: ds[20], intake, weighIns });
    const c = weeklyCheckin({ priorTdee: 2500, currentTargetKcal: 2000, goalAdjustment: -500, estimate: e, floorKcal: 1500 });
    expect(e.confidence).toBeLessThan(0.4);
    expect(Math.abs(c.newTdee - 2500)).toBeLessThan(250);
  });
  it('caps weekly change', () => {
    const c = weeklyCheckin({
      priorTdee: 2500,
      currentTargetKcal: 2000,
      goalAdjustment: -500,
      estimate: { tdee: 3200, avgIntake: 2000, loggedDays: 7, weighIns: 7, trendStart: 80, trendEnd: 79.9, kgPerWeek: -0.1, confidence: 1, days: 7 },
      floorKcal: 1500,
    });
    expect(c.change).toBe(150);
    expect(c.capped).toBe(true);
  });
  it('projects goal ranges', () => {
    const p = projectGoal(85, 80, -0.5, '2026-12-02');
    expect(p!.weeks).toBe(10);
    expect(p!.earliest < p!.latest).toBe(true);
    expect(projectGoal(85, 80, 0.5, '2026-12-02')).toBeNull();
  });
});
