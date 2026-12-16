/**
 * 1.6 nutrition planning rules (audit NC-10 to NC-16, NU-4, NU-14). Expected values are worked by
 * hand in the comments, never read back from the code under test.
 */
import { describe, expect, it } from 'vitest';

import { insightDays, lowIntakeSplit, type DayIntake } from '@/core/nutrition/adherence';
import { autoAdjust, decideCheckin, parseAnswers, strainSignals, type CheckinDecision } from '@/core/nutrition/checkinDecision';
import { completeness, dayKind, referenceDayKcal, type DayKind, type LoggedDay } from '@/core/nutrition/days';
import type { AdaptiveEstimate } from '@/core/nutrition/expenditure';
import { checkTargetEnergy, evaluateExtras, explainLoggedEnergy, followBodyWeight, gramsFrom, macrosFromEntries, valueIn } from '@/core/nutrition/macroFormats';
import { minTargetWeightKg, nutritionSafety, projectGoalFromEstimate, projectWeight, targetWeightIssue } from '@/core/nutrition/safety';
import { calorieTarget, fiberForKcal, trainingRestSplit } from '@/core/nutrition/targets';
import { actualTrainingDays, distributeWeek, macrosForDayKcal } from '@/core/nutrition/weekly';

const LB = 0.45359237;

describe('macro formats (g/day, g/kg, g/lb, % of calories)', () => {
  const ctx = { weightKg: 80, kcal: 2500 };

  it('converts each format to grams and back', () => {
    expect(gramsFrom('protein', { unit: 'g_per_kg', value: 2 }, ctx)).toBe(160);
    expect(gramsFrom('protein', { unit: 'g_per_lb', value: 1 }, ctx)).toBeCloseTo(80 / LB, 6); // 176.37 g
    expect(gramsFrom('protein', { unit: 'pct', value: 30 }, ctx)).toBeCloseTo(187.5, 6); // 750 kcal ÷ 4
    expect(gramsFrom('fat', { unit: 'pct', value: 25 }, ctx)).toBeCloseTo(625 / 9, 6); // 69.44 g
    expect(valueIn('protein', 160, 'g_per_kg', ctx)).toBe(2);
    expect(valueIn('protein', 160, 'g_per_lb', ctx)).toBeCloseTo(160 * (LB / 80) * 1, 6); // 0.907
    expect(valueIn('protein', 160, 'pct', ctx)).toBeCloseTo(25.6, 6); // 640 ÷ 2,500
  });

  it('builds protein → fat → carbs as the remainder → fiber', () => {
    // 160 g protein (640) + 25 % fat = 69 g (621) → carbs (2,500 − 1,261) ÷ 4 = 309.75 → 310.
    const m = macrosFromEntries({ kcal: 2500, weightKg: 80, protein: { unit: 'g_per_kg', value: 2 }, fat: { unit: 'pct', value: 25 } });
    expect(m).toMatchObject({ protein: 160, fat: 69, carbs: 310, fiber: 35, carbsShort: false });
    // 4 × 160 + 4 × 310 + 9 × 69 = 2,501: within ± 10 kcal.
    expect(checkTargetEnergy(m)).toMatchObject({ macroKcal: 2501, diff: 1, ok: true });
  });

  it('flags carbs that cannot fit and caps fiber at a quarter of carbs', () => {
    // 1,200 kcal with 160 g protein (640) and 64 g fat (576): −16 kcal left → no carbs, no fiber.
    const m = macrosFromEntries({ kcal: 1200, weightKg: 80, protein: { unit: 'g_per_kg', value: 2 }, fat: { unit: 'g_per_kg', value: 0.8 } });
    expect(m).toMatchObject({ carbs: 0, fiber: 0, carbsShort: true });
    // 14 g per 1,000 kcal = 35 g, but 100 g carbs allow only 25 g.
    expect(fiberForKcal(2500, 100)).toBe(25);
    expect(fiberForKcal(2500, 310)).toBe(35);
  });

  it('says when macros do not add up to the calories', () => {
    const c = checkTargetEnergy({ kcal: 2500, protein: 160, carbs: 250, fat: 69 });
    // 640 + 1,000 + 621 = 2,261 → 239 less.
    expect(c).toMatchObject({ macroKcal: 2261, diff: -239, ok: false });
    expect(c.notes[0]).toMatch(/239 less/);
  });

  it('per-kg macros follow body weight; carbs refill the same calories', () => {
    const basis = { macros: { protein: { unit: 'g_per_kg' as const, value: 2 }, fat: { unit: 'pct' as const, value: 25 } }, carbsRemainder: true };
    // At 85 kg: protein 170; fat stays 69; carbs (2,500 − 680 − 621) ÷ 4 = 299.75 → 300.
    expect(followBodyWeight({ kcal: 2500, protein: 160, carbs: 310, fat: 69, fiber: 35 }, basis, 85)).toEqual({ kcal: 2500, protein: 170, carbs: 300, fat: 69, fiber: 35 });
    expect(followBodyWeight({ kcal: 2500, protein: 160, carbs: 310, fat: 69, fiber: 35 }, { macros: { protein: { unit: 'g', value: 160 } } }, 85)).toBeNull();
  });

  it('explains logged calories that differ from the macros (alcohol, fiber, rounding)', () => {
    // 4 × 100 + 4 × 200 + 9 × 60 = 1,740.
    expect(explainLoggedEnergy({ kcal: 2000, protein: 100, carbs: 200, fat: 60 }).notes[0]).toMatch(/Alcohol/);
    expect(explainLoggedEnergy({ kcal: 1700, protein: 100, carbs: 200, fat: 60 }).notes).toEqual([]);
    expect(explainLoggedEnergy({ kcal: 1600, protein: 100, carbs: 200, fat: 60 }).notes[0]).toMatch(/fiber/);
  });

  it('optional limits never praise going lower', () => {
    const extras = { sodium: { min: 1500, max: 2300 }, sugar: { max: 50 }, satFat: { maxPct: 10 } };
    const above = evaluateExtras(extras, { kcal: 2000, sodium: 2600, sugar: 60, satFat: 25 });
    expect(above.map((r) => r.status)).toEqual(['above', 'above', 'above']); // sat fat limit 10 % of 2,000 ÷ 9 = 22.2 g
    expect(above[1].text).toMatch(/total sugar/);
    const below = evaluateExtras(extras, { kcal: 2000, sodium: 1200, sugar: 20, satFat: null });
    expect(below[0]).toMatchObject({ status: 'below' });
    expect(below[0].text).toMatch(/may be low/);
    expect(below[2].status).toBe('no_data');
  });
});

describe('weekly targets and training days (NC-10, NC-11)', () => {
  it('training days come from the actual calendar, then logged workouts, never the plan', () => {
    const from = '2026-03-02';
    const scheduled = ['2026-03-02', '2026-03-04', '2026-03-06', '2026-03-09', '2026-03-11', '2026-03-13', '2026-03-16', '2026-03-18', '2026-03-20', '2026-03-23', '2026-03-25', '2026-03-27', '2026-04-30'];
    // 12 inside the 28 days → 3 a week (the April date is outside).
    expect(actualTrainingDays({ from, scheduled, logged: [] })).toEqual({ perWeek: 3, source: 'schedule' });
    const logged = ['2026-02-03', '2026-02-05', '2026-02-10', '2026-02-12', '2026-02-17', '2026-02-19', '2026-02-24', '2026-02-26', '2026-02-27', '2026-03-01'];
    // 10 in the 28 days before → 2.5 a week.
    expect(actualTrainingDays({ from, scheduled: [], logged })).toEqual({ perWeek: 2.5, source: 'logged' });
    expect(actualTrainingDays({ from, scheduled: [], logged: [] })).toEqual({ perWeek: 0, source: 'none' });
  });

  it('weekday targets keep the weekly total, with locked days kept exactly', () => {
    expect(distributeWeek({ weeklyKcal: 17500, days: [], locked: [] })).toEqual({ days: [2500, 2500, 2500, 2500, 2500, 2500, 2500], total: 17500, infeasible: false });
    // Saturday locked at 3,200: 14,300 ÷ 6 = 2,383.3 → 2,380 each, +20 rounding on the first open day.
    const sat = distributeWeek({ weeklyKcal: 17500, days: [null, null, null, null, null, 3200, null], locked: [false, false, false, false, false, true, false] });
    expect(sat.days).toEqual([2400, 2380, 2380, 2380, 2380, 3200, 2380]);
    expect(sat.total).toBe(17500);
    // Proportional: 14,500 shared by weights 2,600/2,400/…/2,000 (sum 14,600).
    const prop = distributeWeek({ weeklyKcal: 17500, days: [2600, 2400, 2600, 2400, 2600, 3000, 2000], locked: [false, false, false, false, false, true, false] });
    expect(prop.days).toEqual([2590, 2380, 2580, 2380, 2580, 3000, 1990]);
    expect(prop.total).toBe(17500);
  });

  it('says when locked days leave too little for the rest', () => {
    const w = distributeWeek({ weeklyKcal: 17500, days: [4000, 4000, 4000, 4000, 4000, 4000, null], locked: [true, true, true, true, true, true, false], floorKcal: 1500 });
    expect(w.infeasible).toBe(true);
  });

  it('a day with fewer calories keeps protein and fat; carbs take the difference', () => {
    // 2,200 vs 2,500: carbs 310 − 75 = 235; fiber min(round(30.8), floor(58.75)) = 31.
    expect(macrosForDayKcal({ kcal: 2500, protein: 160, carbs: 310, fat: 69, fiber: 35 }, 2200)).toEqual({ kcal: 2200, protein: 160, carbs: 235, fat: 69, fiber: 31 });
  });

  it('training/rest split: the rest-day cut is capped at 15 % and the week is kept', () => {
    // 4 training days, asked to move 300 kcal: rest cut ≤ min(700 above floor, 1,240 of carbs, 375 = 15 %)
    // → training shift floor(375 × 3 ÷ 4 ÷ 10) × 10 = 280; rest −373.3 → 2,130 (rounded up).
    const s = trainingRestSplit({ kcal: 2500, protein: 160, carbs: 310, fat: 69, fiber: 35, notes: [] }, 4, 300, 1800);
    expect(s.shift).toBe(280);
    expect(s.training.kcal).toBe(2780);
    expect(s.rest.kcal).toBe(2130);
    expect((2500 - s.rest.kcal) / 2500).toBeLessThanOrEqual(0.15);
    expect(Math.abs(4 * s.training.kcal + 3 * s.rest.kcal - 7 * 2500)).toBeLessThanOrEqual(20);
    expect(s.training.carbs).toBe(380);
    expect(s.rest.carbs).toBe(218);
  });
});

describe('safety (NC-15, NC-16, NC-20)', () => {
  it('under 18: maintenance only, with a supportive note', () => {
    expect(nutritionSafety({ age: 16, weightKg: 70, heightCm: 175 })).toMatchObject({ allowDeficit: false, reason: 'under_18' });
    const t = calorieTarget({ tdee: 2800, bmr: 1700, sex: 'male', weightKg: 70, strategy: 'moderate_deficit', age: 16, heightCm: 175 });
    expect(t.kcal).toBe(2800);
    expect(t.limits).toContain('under_18');
  });

  it('adult BMI under 18.5: no deficit; at 22.9 a deficit is fine', () => {
    // 50 kg at 170 cm = BMI 17.3.
    expect(nutritionSafety({ age: 30, weightKg: 50, heightCm: 170 })).toMatchObject({ allowDeficit: false, reason: 'underweight' });
    const t = calorieTarget({ tdee: 2000, bmr: 1300, sex: 'female', weightKg: 50, strategy: 'moderate_deficit', age: 30, heightCm: 170 });
    expect(t.kcal).toBe(2000);
    expect(t.limits).toContain('underweight');
    expect(nutritionSafety({ age: 30, weightKg: 70, heightCm: 175 })).toMatchObject({ allowDeficit: true, reason: null });
  });

  it('refuses a target weight in the underweight range or a loss target under 18', () => {
    // 18.5 × 1.8² = 59.94 kg.
    expect(minTargetWeightKg(180)).toBeCloseTo(59.94, 6);
    expect(targetWeightIssue({ targetKg: 59, heightCm: 180 })).toMatch(/underweight range/);
    expect(targetWeightIssue({ targetKg: 61, heightCm: 180 })).toBeNull();
    expect(targetWeightIssue({ targetKg: 65, heightCm: 175, age: 16, currentKg: 70 })).toMatch(/Under 18/);
    expect(targetWeightIssue({ targetKg: 75, heightCm: 175, age: 16, currentKg: 70 })).toBeNull();
  });

  it('maintenance under the floor asks for a professional instead of a target', () => {
    const t = calorieTarget({ tdee: 1400, bmr: 1300, sex: 'male', weightKg: 60, strategy: 'moderate_deficit', age: 40, heightCm: 175 });
    expect(t.needsProfessional).toBe(true);
    expect(t.warnings.join(' ')).toMatch(/doctor or dietitian/);
  });

  it('projections widen with the horizon', () => {
    // rate = −500 × 7 ÷ 7,700 = −0.4545 kg a week; week 4: 88.18 kg,
    // SD √((0.0909 × 4)² + 0.4² + (0.02 × 0.4545 × 16)²) = 0.5598 → ± 0.7175.
    const p = projectWeight({ from: '2026-03-02', startKg: 90, targetKcal: 2400, expenditure: 2900, expenditureSd: 100, weeks: 12 });
    expect(p[4].kg).toBeCloseTo(88.1818, 3);
    expect(p[4].high - p[4].kg).toBeCloseTo(0.7175, 3);
    for (let w = 2; w < p.length; w++) expect(p[w].high - p[w].low).toBeGreaterThan(p[w - 1].high - p[w - 1].low);
  });

  it('goal dates come from the estimate and its 80 % range', () => {
    // 5 kg at 0.4545 a week = 11 weeks; fast end 3,028.2 kcal → 8.76 weeks (61 days), slow end 2,771.8 → 14.79 weeks (104 days).
    const g = projectGoalFromEstimate({ from: '2026-03-02', currentKg: 90, goalKg: 85, targetKcal: 2400, expenditure: 2900, expenditureSd: 100 })!;
    expect(g.weeks).toBeCloseTo(11, 6);
    expect(g.earliest).toBe('2026-05-02');
    expect(g.latest).toBe('2026-06-14');
  });
});

describe('weekly check-in decisions (NU-14) and bounded auto-adjust', () => {
  const adaptive = (p: Partial<AdaptiveEstimate>): AdaptiveEstimate => ({ used: true, missing: [], estimate: 2800, halfWidth80: 150, completeDays: 24, sd: 117, ...p }) as AdaptiveEstimate;
  const cut = (m: number) => ({ kcal: Math.round((m - 500) / 10) * 10, adjustment: -500 });
  const decide = (estimate: number, current: number, answers = {}, extra: Partial<AdaptiveEstimate> = {}, floorKcal = 1500): CheckinDecision =>
    decideCheckin({ adaptive: adaptive({ estimate, ...extra }), currentKcal: current, targetFor: cut, answers, floorKcal });

  it('moves toward the goal by at most 150 kcal and ignores changes under 50', () => {
    expect(decide(2900, 2300)).toMatchObject({ action: 'change', recommendedKcal: 2400, change: 100, capped: false });
    expect(decide(3200, 2300)).toMatchObject({ action: 'change', recommendedKcal: 2450, change: 150, capped: true, idealKcal: 2700 });
    expect(decide(2830, 2300)).toMatchObject({ action: 'keep', recommendedKcal: 2300, change: 0 });
    expect(decide(2500, 2300)).toMatchObject({ recommendedKcal: 2150, change: -150, capped: true });
  });

  it('answers hold back a cut; a hard-to-keep-up plan is eased by 100', () => {
    expect(decide(2500, 2300, { hunger: 5 })).toMatchObject({ action: 'hold', change: 0, heldByAnswers: true });
    // Sustainability 2: no cut, then ease by min(100, 2,500 − 2,300) = 100.
    expect(decide(2500, 2300, { sustainability: 2 })).toMatchObject({ action: 'change', recommendedKcal: 2400, eased: true });
    expect(decide(2500, 2300, { goalChanged: true })).toMatchObject({ action: 'hold', change: 0 });
    expect(strainSignals({ hunger: 3, energy: 3, performance: 3, recovery: 3, sustainability: 3 })).toEqual([]);
    expect(parseAnswers('{"hunger":7,"energy":2,"goalChanged":true}')).toEqual({ energy: 2, goalChanged: true });
  });

  it('keeps the target when the data was not used, and never goes under the floor', () => {
    expect(decide(2600, 2300, {}, { used: false, missing: ['3 more weigh-ins'] })).toMatchObject({ action: 'not_enough_data', recommendedKcal: 2300 });
    // Ideal 1,500 is under the 1,800 floor → 1,800; from 1,900 that is −100.
    expect(decide(2000, 1900, {}, {}, 1800)).toMatchObject({ recommendedKcal: 1800, change: -100 });
  });

  it('auto-adjust: off by default, at most 100 kcal, only with a precise estimate and 21+ complete days', () => {
    const d = decide(3200, 2300);
    const a = (enabled: boolean, extra: Partial<AdaptiveEstimate> = {}) => autoAdjust({ enabled, decision: d, adaptive: adaptive(extra), currentKcal: 2300, floorKcal: 1500 });
    expect(a(false).apply).toBe(false);
    expect(a(true)).toMatchObject({ apply: true, kcal: 2400, change: 100 });
    expect(a(true, { halfWidth80: 210 }).apply).toBe(false);
    expect(a(true, { completeDays: 20 }).apply).toBe(false);
    const held = decide(2500, 2300, { hunger: 5 });
    expect(autoAdjust({ enabled: true, decision: held, adaptive: adaptive({}), currentKcal: 2300, floorKcal: 1500 }).apply).toBe(false);
    // Down 150 from 1,850 with a 1,800 floor → only −50.
    const down = decide(2200, 1850, {}, {}, 1800);
    expect(autoAdjust({ enabled: true, decision: { ...down, action: 'change', change: -150 }, adaptive: adaptive({}), currentKcal: 1850, floorKcal: 1800 })).toMatchObject({ apply: true, kcal: 1800, change: -50 });
  });
});

describe('complete days (NC-7) and Insights (NU-4)', () => {
  const day = (date: string, kcal: number, meals: number, status: LoggedDay['status'] = null): LoggedDay => ({ date, kcal, entries: kcal > 0 ? meals * 2 : 0, meals, status });
  const week: LoggedDay[] = [
    day('2026-03-02', 2500, 4),
    day('2026-03-03', 2400, 3),
    day('2026-03-04', 1200, 2),
    day('2026-03-05', 0, 0),
    day('2026-03-06', 2600, 4, 'incomplete'),
    day('2026-03-07', 300, 1, 'fasting'),
    day('2026-03-08', 2300, 3),
  ];

  it('a day counts automatically at ≥ 90 % of the usual day with 3+ meals', () => {
    // Usual day = median of 2,500 / 2,400 / 1,200 / 2,300 = 2,350 → threshold 2,115.
    expect(referenceDayKcal(week)).toBe(2350);
    const c = completeness(week);
    expect(c.days.map((d) => d.kind)).toEqual(['auto', 'auto', 'partial', 'unlogged', 'incomplete', 'fasting', 'auto']);
    expect(c).toMatchObject({ auto: 3, partial: 1, unlogged: 1, incomplete: 1, fasting: 1, counted: 4 });
    expect(c.share).toBeCloseTo(4 / 7, 9);
  });

  it('five or more marked days set the usual day; a marked day with nothing logged does not count', () => {
    const marked = [2000, 2100, 2200, 2300, 2400].map((k, i) => day(`2026-03-0${i + 1}`, k, 3, 'complete'));
    expect(referenceDayKcal([...marked, day('2026-03-09', 3000, 4)])).toBe(2200);
    expect(dayKind(day('2026-03-10', 0, 0, 'complete'), 2200)).toBe('unlogged');
  });

  it('Insights judge complete days only once any day is marked, and tell low intake from partial logging', () => {
    const intake = (date: string, kcal: number): DayIntake => ({ date, kcal, protein: 150, carbs: 200, fat: 60, fiber: 25, entries: kcal > 0 ? 5 : 0 });
    const days = [intake('2026-03-02', 2000), intake('2026-03-03', 2000), intake('2026-03-04', 2300), intake('2026-03-05', 0)];
    const kinds: Record<string, DayKind> = { '2026-03-02': 'complete', '2026-03-03': 'partial', '2026-03-04': 'auto', '2026-03-05': 'unlogged' };
    const pick = insightDays(days, (d) => kinds[d]);
    expect(pick.basis).toBe('complete');
    expect(pick.used.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-04']);
    expect(pick.leftOut).toBe(1);
    // Nothing marked → every day with food counts (the 1.5 rule).
    const none = insightDays(days, (d) => (kinds[d] === 'complete' ? 'auto' : kinds[d]));
    expect(none).toMatchObject({ basis: 'logged', leftOut: 0 });
    expect(none.used).toHaveLength(3);
    // Only "not fully logged" marks: that day is left out, the rest still count.
    const onlyIncomplete = insightDays(days, (d) => (d === '2026-03-03' ? 'incomplete' : kinds[d] === 'complete' ? 'partial' : kinds[d]));
    expect(onlyIncomplete).toMatchObject({ basis: 'logged', leftOut: 1 });
    expect(onlyIncomplete.used.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-04']);
    // Target 2,500: 2,000 is > 10 % under. Complete → low; partial → maybe incomplete; 2,300 is within 10 %.
    expect(lowIntakeSplit(days, () => ({ kcal: 2500, protein: 150 }), (d) => kinds[d])).toEqual({ low: 1, maybeIncomplete: 1 });
  });
});
