/**
 * Table-driven checks of every calorie / macro / adaptive calculation against values worked
 * out by hand (the arithmetic is in the comments so a reviewer can redo it).
 */
import { describe, expect, it } from 'vitest';

import { addDays } from '@/core/dates';
import { dayTypeLabel, resolveDayType } from '@/core/nutrition/dayType';
import { estimateExpenditure, trendWeight, weeklyCheckin } from '@/core/nutrition/adaptive';
import { bmr, estimateTdee, katchMcArdle, mifflinStJeor, netMetKcal, stepEnergy } from '@/core/nutrition/energy';
import { explainGoal, explainPlan, explanationText } from '@/core/nutrition/explain';
import { calorieFloor, calorieTarget, macroKcal, macroTargets, maxDeficitFor, trainingRestSplit } from '@/core/nutrition/targets';

describe('resting energy (hand-computed)', () => {
  it.each([
    // 10·kg + 6.25·cm − 5·age + 5 (male) / −161 (female)
    ['male', 80, 180, 30, 800 + 1125 - 150 + 5], // 1,780
    ['female', 60, 165, 30, 600 + 1031.25 - 150 - 161], // 1,320.25
    ['female', 55, 160, 45, 550 + 1000 - 225 - 161], // 1,164
    ['male', 100, 190, 50, 1000 + 1187.5 - 250 + 5], // 1,942.5
  ] as const)('Mifflin-St Jeor %s %d kg %d cm %d y', (sex, kg, cm, age, expected) => {
    expect(mifflinStJeor(sex, kg, cm, age)).toBeCloseTo(expected, 6);
  });

  it.each([
    [80, 20, 370 + 21.6 * 64], // lean 64 kg → 1,752.4
    [60, 30, 370 + 21.6 * 42], // lean 42 kg → 1,277.2
  ])('Katch-McArdle %d kg at %d %% fat', (kg, bf, expected) => {
    expect(katchMcArdle(kg, bf)).toBeCloseTo(expected, 6);
  });

  it('ignores implausible body fat and falls back to Mifflin', () => {
    expect(bmr({ sex: 'male', weightKg: 80, heightCm: 180, age: 30, bodyFatPct: 2 }).method).toBe('mifflin_st_jeor');
    expect(bmr({ sex: 'male', weightKg: 80, heightCm: 180, age: 30, bodyFatPct: 65 }).method).toBe('mifflin_st_jeor');
  });
});

describe('maintenance estimate (hand-computed)', () => {
  it('male, lightly active, steps inferred, 4 × 60 min lifting', () => {
    const t = estimateTdee({ sex: 'male', weightKg: 80, heightCm: 180, age: 30, activity: 'light', avgSteps: null, trainingDaysPerWeek: 4, sessionMinutes: 60 });
    expect(t.bmr).toBeCloseTo(1780, 6);
    expect(t.lifestyle).toBeCloseTo(1780 * 0.25, 6); // 445
    expect(t.steps).toBeCloseTo(6000 * 0.00035 * 80, 6); // 168 (every step; 6,000 typical for "light")
    // (3.5 − 1) MET × 3.5 ml/kg/min × 80 kg × 60 min ÷ 200 = 210 kcal/session; × 4 ÷ 7 = 120
    expect(t.training).toBeCloseTo((4 * 210) / 7, 6);
    // Digestion ≈ 10 % of intake at maintenance: (1,780 + 445 + 168 + 120) ÷ 0.9 = 2,792.2
    expect(t.tdee).toBeCloseTo((1780 + 445 + 168 + 120) / 0.9, 6);
    expect(t.tef).toBeCloseTo(t.tdee * 0.1, 6); // 279.2
  });
  it('female, sedentary job, 10,000 steps, 3 × 45 min', () => {
    const t = estimateTdee({ sex: 'female', weightKg: 60, heightCm: 165, age: 30, activity: 'sedentary', avgSteps: 10000, trainingDaysPerWeek: 3, sessionMinutes: 45 });
    expect(t.lifestyle).toBeCloseTo(1320.25 * 0.2, 6); // 264.05
    expect(t.steps).toBeCloseTo(10000 * 0.00035 * 60, 6); // 210
    expect(t.training).toBeCloseTo((3 * ((2.5 * 3.5 * 60 * 45) / 200)) / 7, 6); // 50.625
    expect(t.tdee).toBeCloseTo((1320.25 + 264.05 + 210 + 50.625) / 0.9, 6); // 2,049.9
  });
  it('every step counts once; net MET energy excludes rest', () => {
    expect(stepEnergy(3000, 80)).toBeCloseTo(84, 6);
    expect(stepEnergy(0, 80)).toBe(0);
    expect(netMetKcal(1, 80, 60)).toBe(0);
    expect(netMetKcal(8, 70, 30)).toBeCloseTo((7 * 3.5 * 70 * 30) / 200, 6); // 257.25
  });
});

describe('calorie targets and safety limits (hand-computed)', () => {
  it.each([
    // tdee, bmr, sex, kg, strategy, custom, expected kcal, limits
    [2500, 1780, 'male', 80, 'moderate_deficit', null, 2000, []], // cap min(625, 880) → −500 allowed
    [2500, 1780, 'male', 80, 'mild_deficit', null, 2300, []],
    [2500, 1780, 'male', 80, 'lean_bulk', null, 2750, []],
    [2500, 1700, 'male', 80, 'custom', 1200, 3000, ['surplus_cap']],
    // 25 % of 1,800 = 450 < 55 kg × 1 % × 7,700 ÷ 7 = 605 → −450 → 1,350 (≥ floor 1,300)
    [1800, 1300, 'female', 55, 'custom', -1000, 1350, ['deficit_cap']],
    // 1 %/week: 70 × 0.01 × 7,700 ÷ 7 = 770 < 25 % of 4,000 → −770 → 3,230
    [4000, 2200, 'male', 70, 'custom', -1500, 3230, ['deficit_cap']],
    // −500 capped at 350 → 1,050 → raised to the 1,200 floor (still below maintenance 1,400)
    [1400, 1150, 'female', 50, 'moderate_deficit', null, 1200, ['deficit_cap', 'floor']],
    // floor 1,500 is above maintenance 1,450 → a fat-loss goal stays AT maintenance, never a surplus
    [1450, 1250, 'male', 55, 'mild_deficit', null, 1450, ['no_deficit_room']],
    // floor = BMR 1,784 → rounded UP to 1,790 so rounding never dips below it
    [2000, 1784, 'male', 80, 'custom', -400, 1790, ['floor']],
  ] as const)('tdee %d, bmr %d, %s %d kg, %s %s → %d kcal', (tdee, b, sex, kg, strategy, custom, kcal, limits) => {
    const r = calorieTarget({ tdee, bmr: b, sex, weightKg: kg, strategy, customAdjust: custom });
    expect(r.kcal).toBe(kcal);
    expect(r.limits).toEqual(limits);
    if (strategy.includes('deficit') || (custom != null && custom < 0)) expect(r.kcal).toBeLessThanOrEqual(Math.round(tdee / 10) * 10);
  });

  it('floors and deficit caps', () => {
    expect(calorieFloor('female', 1100)).toBe(1200);
    expect(calorieFloor('male', 1400)).toBe(1500);
    expect(calorieFloor('male', 1784.4)).toBe(1784);
    expect(maxDeficitFor(2500, 80)).toBeCloseTo(625, 6);
    expect(maxDeficitFor(4000, 70)).toBeCloseTo(770, 6);
  });
});

describe('macro split (hand-computed)', () => {
  it.each([
    // kcal, kg, cm, bf, goal → protein, fat, carbs, fiber, reference
    // 2.0 × 80 = 160 g; fat max(0.8 × 80 = 64, 20 % = 48.9) = 64; carbs (2,200 − 640 − 576) ÷ 4 = 246
    [2200, 80, 180, null, 'fat_loss', 160, 64, 246, 31, 'body_weight'],
    // BMI 42 → reference 25 × 1.75² = 76.56 kg: protein 153, fat 61, carbs (2,200 − 612 − 549) ÷ 4 = 259.75
    [2200, 130, 175, null, 'fat_loss', 153, 61, 260, 31, 'bmi_25'],
    // 30 % fat: lean 70 kg ÷ 0.85 = 82.35 kg: protein 1.8 × 82.35 = 148, fat 0.8 × 82.35 = 66, carbs 353.5
    [2600, 100, 180, 30, 'muscle_building', 148, 66, 354, 36, 'lean_mass'],
    // carbs would be −4 g: fat trimmed 64 → max(0.5 × 80 = 40, 64 − ⌈54 × 4 ÷ 9⌉ = 40) = 40 → carbs 50
    [1200, 80, 180, null, 'fat_loss', 160, 40, 50, 17, 'body_weight'],
  ] as const)('%d kcal, %d kg, %d cm, bf %s, %s', (kcal, kg, cm, bf, goal, protein, fat, carbs, fiber, ref) => {
    const m = macroTargets({ kcal, weightKg: kg, heightCm: cm, goal, bodyFatPct: bf });
    expect([m.protein, m.fat, m.carbs, m.fiber]).toEqual([protein, fat, carbs, fiber]);
    expect(m.basis?.refReason).toBe(ref);
    expect(Math.abs(macroKcal(m.protein, m.carbs, m.fat) - kcal)).toBeLessThan(12);
    // Fat never below 20 % of calories.
    expect(m.fat * 9).toBeGreaterThanOrEqual(kcal * 0.2 - 9);
  });
});

describe('training / rest split (hand-computed)', () => {
  const base = { kcal: 2400, protein: 150, carbs: 300, fat: 70, fiber: 34, notes: [] };
  it('moves the shift to training days and keeps the weekly average', () => {
    // rest cut = 200 × 4 ÷ 3 = 266.7 → rest ⌈2,133.3 ÷ 10⌉ × 10 = 2,140; carbs 300 − 260 ÷ 4 = 235
    const s = trainingRestSplit(base, 4, 200);
    expect([s.training.kcal, s.training.carbs, s.rest.kcal, s.rest.carbs, s.shift]).toEqual([2600, 350, 2140, 235, 200]);
    expect(Math.abs((4 * s.training.kcal + 3 * s.rest.kcal) / 7 - 2400)).toBeLessThan(5);
    expect(s.training.protein).toBe(150);
    expect(s.rest.fat).toBe(70);
  });
  it('shrinks the shift so rest days stay at the floor', () => {
    // rest may drop 200 kcal (to 2,200) → shift ≤ 200 × 3 ÷ 4 = 150 → training 2,550, rest 2,200
    const s = trainingRestSplit(base, 4, 200, 2200);
    expect([s.training.kcal, s.rest.kcal, s.shift]).toEqual([2550, 2200, 150]);
  });
  it('no split when the base is already at the floor or every day is a training day', () => {
    expect(trainingRestSplit(base, 4, 200, 2400).shift).toBe(0);
    expect(trainingRestSplit(base, 7, 200).rest.kcal).toBe(2400);
    expect(trainingRestSplit(base, 0, 200).training.kcal).toBe(2400);
  });
});

describe('adaptive expenditure (hand-built scenarios)', () => {
  const day = (i: number) => addDays('2026-10-01', i);
  const RATE = -550 / 7700; // kg/day: a 550 kcal/day deficit
  const TRUE_TDEE = 2550; // eating 2,000
  const linear = (n: number, every = 1, start = 90) =>
    Array.from({ length: n }, (_, i) => i)
      .filter((i) => i % every === 0)
      .map((i) => ({ date: day(i), kg: start + RATE * i }));
  const intake = (n: number, kcal = 2000, skip: (i: number) => boolean = () => false) => Array.from({ length: n }, (_, i) => ({ date: day(i), kcal: skip(i) ? 0 : kcal, complete: !skip(i) }));

  it('first check-in (trend starts at the window start) still recovers expenditure', () => {
    // An EWMA started at the first weigh-in catches only ~half of a 14-day change; the
    // lag correction divides by the filter's own response to a steady ramp.
    const e = estimateExpenditure({ from: day(0), to: day(13), intake: intake(14), weighIns: linear(14), targetKcal: 2000 });
    expect(e.trendResponse!).toBeLessThan(0.6);
    expect(e.tdee!).toBeCloseTo(TRUE_TDEE, 0);
    expect(e.kgPerWeek!).toBeCloseTo(RATE * 7, 6);
  });

  it('settled trend (weigh-ins before the window) gives the same answer', () => {
    const e = estimateExpenditure({ from: day(28), to: day(41), intake: intake(42), weighIns: linear(42), targetKcal: 2000 });
    expect(e.trendResponse!).toBeGreaterThan(0.95);
    expect(e.tdee!).toBeCloseTo(TRUE_TDEE, 0);
  });

  it('weigh-ins three times a week (gap-aware trend) recover the same rate', () => {
    const e = estimateExpenditure({ from: day(0), to: day(20), intake: intake(21), weighIns: linear(21, 2), targetKcal: 2000 });
    expect(e.tdee!).toBeCloseTo(TRUE_TDEE, 0);
  });

  it('unlogged days are skipped, not counted as zero intake', () => {
    // 5 of 14 days not logged (0 kcal, not complete): average stays 2,000, not 2,000 × 9 ÷ 14 = 1,286.
    const e = estimateExpenditure({ from: day(0), to: day(13), intake: intake(14, 2000, (i) => i % 3 === 1), weighIns: linear(14), targetKcal: 2000 });
    expect(e.loggedDays).toBe(9);
    expect(e.avgIntake).toBe(2000);
    expect(e.tdee!).toBeCloseTo(TRUE_TDEE, 0);
  });

  it('half-logged days (< 50 % of target, not marked complete) are skipped too', () => {
    const days = intake(14).map((d, i) => (i === 5 ? { date: d.date, kcal: 600, complete: false } : d));
    const e = estimateExpenditure({ from: day(0), to: day(13), intake: days, weighIns: linear(14), targetKcal: 2000 });
    expect(e.loggedDays).toBe(13);
    expect(e.avgIntake).toBe(2000);
  });

  it('history that starts inside the window uses the first weigh-in as the start', () => {
    const w = linear(14).filter((x) => x.date >= day(3));
    const e = estimateExpenditure({ from: day(0), to: day(13), intake: intake(14), weighIns: w, targetKcal: 2000 });
    expect(e.spanDays).toBe(10);
    expect(e.tdee!).toBeCloseTo(TRUE_TDEE, 0);
  });

  it('day-to-day noise is damped (±0.6 kg alternating)', () => {
    const w = linear(42).map((x, i) => ({ ...x, kg: x.kg + (i % 2 ? 0.6 : -0.6) }));
    const e = estimateExpenditure({ from: day(28), to: day(41), intake: intake(42), weighIns: w, targetKcal: 2000 });
    expect(Math.abs(e.tdee! - TRUE_TDEE)).toBeLessThan(150);
  });

  it('too little data → no estimate and zero confidence', () => {
    const e = estimateExpenditure({ from: day(0), to: day(13), intake: intake(14), weighIns: [{ date: day(13), kg: 80 }], targetKcal: 2000 });
    expect(e.tdee).toBeNull();
    expect(e.confidence).toBe(0);
    expect(estimateExpenditure({ from: day(0), to: day(4), intake: intake(5), weighIns: linear(5) }).tdee).toBeNull();
  });

  it('gap-aware trend: one weigh-in after a 3-day gap counts like three daily updates', () => {
    const t = trendWeight(
      [
        { date: day(0), kg: 80 },
        { date: day(3), kg: 81 },
      ],
      0.1,
      day(3),
      { gapAware: true },
    );
    expect(t[3].trend).toBeCloseTo(80 + (1 - 0.9 ** 3) * 1, 9); // 80.271
    // Default (charts) behaviour is unchanged: a single α step.
    expect(
      trendWeight(
        [
          { date: day(0), kg: 80 },
          { date: day(3), kg: 81 },
        ],
        0.1,
        day(3),
      )[3].trend,
    ).toBeCloseTo(80.1, 9);
  });
});

describe('weekly check-in decision (hand-computed)', () => {
  const est = (tdee: number, confidence = 1) => ({ tdee, avgIntake: 2000, loggedDays: 14, weighIns: 10, trendStart: 80, trendEnd: 79.5, kgPerWeek: -0.25, confidence, days: 14 });
  const moderate = (tdee: number) => calorieTarget({ tdee, bmr: 1780, sex: 'male', weightKg: 80, strategy: 'moderate_deficit' });

  it('blends, applies the goal to the NEW estimate and stays within the weekly cap', () => {
    // new = 2,500 + 0.6 × (2,300 − 2,500) = 2,380 → −500 → 1,880 → change −120 (under the cap)
    const r = weeklyCheckin({ priorTdee: 2500, currentTargetKcal: 2000, goalAdjustment: -500, estimate: est(2300), floorKcal: 1780, targetFor: moderate, goalLabel: 'Moderate fat loss' });
    expect(r.newTdee).toBeCloseTo(2380, 6);
    expect(r.recommendedKcal).toBe(1880);
    expect(r.capped).toBe(false);
    expect(r.explanation.join(' ')).toContain('Moderate fat loss: −500 kcal vs maintenance → 1,880 kcal');
  });

  it('caps large swings at 150 kcal a week', () => {
    // new = 2,500 + 0.6 × 500 = 2,800 → 2,300 ideal → +300 → capped at +150
    const r = weeklyCheckin({ priorTdee: 2500, currentTargetKcal: 2000, goalAdjustment: -500, estimate: est(3000), floorKcal: 1780, targetFor: moderate });
    expect(r.recommendedKcal).toBe(2150);
    expect(r.capped).toBe(true);
  });

  it('applies the deficit cap to the new estimate (25 % of a lower maintenance)', () => {
    // female 55 kg: new = 1,900 → max deficit min(475, 605) → −470 → 1,430 (current 1,550 → −120)
    const target = (tdee: number) => calorieTarget({ tdee, bmr: 1250, sex: 'female', weightKg: 55, strategy: 'moderate_deficit' });
    const r = weeklyCheckin({ priorTdee: 1900, currentTargetKcal: 1550, goalAdjustment: -500, estimate: est(1900), floorKcal: 1250, targetFor: target });
    expect(r.idealKcal).toBe(1430);
    expect(r.recommendedKcal).toBe(1430);
  });

  it('explains the whole decision with the real numbers', () => {
    const e = { ...est(2300), avgIntake: 2000, trendChangeKg: -0.4, trendResponse: 0.5, storedKcalPerDay: -300, kgPerWeek: -0.27 };
    const r = weeklyCheckin({ priorTdee: 2500, currentTargetKcal: 2000, goalAdjustment: -500, estimate: e, floorKcal: 1780, targetFor: moderate, goalLabel: 'Moderate fat loss' });
    const text = r.explanation.join(' ');
    expect(text).toContain('Average logged intake: 2,000 kcal over 14 of 14 days');
    expect(text).toContain('not counted as zero');
    expect(text).toContain('expenditure ≈ 2,000 + 300 = 2,300 kcal/day');
    expect(text).toContain('moves 60% of the way from 2,500 toward 2,300: now 2,380 kcal');
    expect(text).toContain('2,000 → 1,880 kcal');
    expect(text).toContain('Trend weight changed −0.27 kg a week');
    expect(text).toContain('7,700 kcal per kg');
  });

  it('writes weights in the person’s unit (lb), matching the rest of the check-in screen', () => {
    const e = { ...est(2300), avgIntake: 2000, trendChangeKg: -0.4, trendResponse: 0.5, storedKcalPerDay: -300, kgPerWeek: -0.27 };
    const r = weeklyCheckin({ priorTdee: 2500, currentTargetKcal: 2000, goalAdjustment: -500, estimate: e, floorKcal: 1780, targetFor: moderate, weightUnit: 'lb' });
    const text = r.explanation.join(' ');
    // −0.27 kg = −0.595 lb; −0.4 kg = −0.882 lb
    expect(text).toContain('Trend weight changed −0.60 lb a week (10 weigh-ins).');
    expect(text).toContain('The smoothed trend itself moved −0.88 lb;');
    expect(text).toContain('about 3,500 kcal per lb');
    expect(text).not.toMatch(/\bkg\b/);
  });

  it('never recommends below the floor and ignores changes under 30 kcal', () => {
    const r = weeklyCheckin({ priorTdee: 1700, currentTargetKcal: 1500, goalAdjustment: -500, estimate: est(1600), floorKcal: 1500 });
    expect(r.recommendedKcal).toBe(1500);
    const tiny = weeklyCheckin({ priorTdee: 2500, currentTargetKcal: 2000, goalAdjustment: -500, estimate: est(2540, 1), floorKcal: 1780, targetFor: moderate });
    expect(tiny.change).toBe(0);
  });
});

describe('plain-language explanations carry the real numbers', () => {
  it('onboarding-style plan (male 80 kg, 180 cm, 30 y, light, 4 × 60 min, lean bulk)', () => {
    const input = { sex: 'male' as const, weightKg: 80, heightCm: 180, age: 30, activity: 'light' as const, avgSteps: null, trainingDaysPerWeek: 4, sessionMinutes: 60 };
    const tdee = estimateTdee(input);
    const calories = calorieTarget({ tdee: tdee.tdee, bmr: tdee.bmr, sex: 'male', weightKg: 80, strategy: 'lean_bulk' });
    const macros = macroTargets({ kcal: calories.kcal, weightKg: 80, heightCm: 180, goal: 'muscle_building' });
    const text = explanationText(explainPlan({ ...input, goal: 'muscle_building', strategy: 'lean_bulk', tdee, calories, macros }));
    for (const s of [
      '10 × 80 kg + 6.25 × 180 cm − 5 × 30 years + 5 = 1,780 kcal',
      '1,780 × 0.25 = +445 kcal',
      'Walking: 6,000 a typical daily steps × 0.00035 kcal × 80 kg = +168 kcal',
      '= +120 kcal a day',
      'Digestion: about 10% of what you eat at maintenance — 2,513 ÷ 0.9 − 2,513 = +279 kcal',
      '1,780 + 445 + 168 + 120 + 279 = 2,792 kcal a day, likely between 2,510 and 3,070 kcal',
      'Lean bulk: +250 kcal a day',
      '2,792 + 250 = 3,042, rounded to 3,040 kcal',
      '1.8 g per kg × 80 kg (your body weight) = 144 g',
      'at least 20% of calories = 3,040 × 0.2 ÷ 9 = 68 g',
      '(3,040 − 144 × 4 − 68 × 9) ÷ 4 = 463 g',
      '14 g per 1,000 kcal = 43 g',
    ])
      expect(text).toContain(s);
  });
  it('explains a capped deficit and the floor', () => {
    const c = calorieTarget({ tdee: 1400, bmr: 1150, sex: 'female', weightKg: 50, strategy: 'moderate_deficit' });
    const text = explainGoal({ strategy: 'moderate_deficit', calories: c, weightKg: 50, maintenance: 1400 }).lines.join(' ');
    expect(text).toContain('25% of maintenance (350 kcal)');
    expect(text).toContain('raised to 1,200 kcal');
  });
});

describe('training vs rest day', () => {
  const cases: [string, Parameters<typeof resolveDayType>[0], ReturnType<typeof resolveDayType>][] = [
    ['logged workout on a rest weekday', { loggedWorkouts: 1, scheduled: [], plannedWeekday: false }, { type: 'training', reason: 'logged' }],
    ['logged workout beats a scheduled rest day', { loggedWorkouts: 1, scheduled: [{ kind: 'rest', status: 'planned' }], plannedWeekday: false }, { type: 'training', reason: 'logged' }],
    ['scheduled workout on a non-training weekday', { loggedWorkouts: 0, scheduled: [{ kind: 'workout', status: 'planned' }], plannedWeekday: false }, { type: 'training', reason: 'scheduled' }],
    ['scheduled cardio counts', { loggedWorkouts: 0, scheduled: [{ kind: 'cardio', status: 'planned' }], plannedWeekday: false }, { type: 'training', reason: 'scheduled' }],
    ['program rest day on a training weekday', { loggedWorkouts: 0, scheduled: [{ kind: 'rest', status: 'planned' }], plannedWeekday: true }, { type: 'rest', reason: 'scheduled' }],
    ['skipped workout → rest', { loggedWorkouts: 0, scheduled: [{ kind: 'workout', status: 'skipped' }], plannedWeekday: true }, { type: 'rest', reason: 'scheduled' }],
    ['active recovery → rest', { loggedWorkouts: 0, scheduled: [{ kind: 'active_recovery', status: 'planned' }], plannedWeekday: false }, { type: 'rest', reason: 'scheduled' }],
    ['no schedule: training weekday', { loggedWorkouts: 0, scheduled: [], plannedWeekday: true }, { type: 'training', reason: 'weekday' }],
    ['no schedule: other weekday', { loggedWorkouts: 0, scheduled: [], plannedWeekday: false }, { type: 'rest', reason: 'weekday' }],
  ];
  it.each(cases)('%s', (_name, input, expected) => expect(resolveDayType(input)).toEqual(expected));

  it('labels say why', () => {
    expect(dayTypeLabel({ type: 'training', reason: 'logged' })).toBe('Training day · workout logged');
    expect(dayTypeLabel({ type: 'rest', reason: 'scheduled' })).toBe('Rest day · from your schedule');
    expect(dayTypeLabel({ type: 'rest', reason: 'weekday' })).toBe('Rest day · not a training weekday');
  });
});
