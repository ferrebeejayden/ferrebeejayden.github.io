/** Target editor maths: maintenance range and source, quick adjustments, safety limits, macro rebalancing. */
import { describe, expect, it } from 'vitest';

import {
  adjustmentForRate,
  adjustmentForTarget,
  evaluateAdjustment,
  fiberFor,
  macroEnergy,
  macroIssues,
  maintenanceRange,
  QUICK_ADJUSTMENTS,
  rebalanceMacros,
  requiredRate,
  resolveMaintenance,
  safeAdjustmentRange,
  strategyForAdjustment,
  weeklyChange,
  type EnergyContext,
  type MacroKey,
  type MacroSet,
  type RebalanceResult,
} from '@/core/nutrition/targetEditor';

const MAN: EnergyContext = { maintenance: 2885, bmr: 1895.5, sex: 'male', weightKg: 88.3, goal: 'recomposition' };
const SMALL: EnergyContext = { maintenance: 1800, bmr: 1250, sex: 'female', weightKg: 55, goal: 'fat_loss' };

describe('maintenance', () => {
  it('formula range is ±10 %, check-ins narrow with confidence, your own number is exact', () => {
    expect(maintenanceRange(2885)).toEqual({ low: 2600, mid: 2890, high: 3170, spread: 0.1 });
    expect(maintenanceRange(2500, 'adaptive', 1).spread).toBeCloseTo(0.04, 9);
    expect(maintenanceRange(2500, 'adaptive', 0).spread).toBeCloseTo(0.1, 9);
    expect(maintenanceRange(2500, 'custom')).toEqual({ low: 2500, mid: 2500, high: 2500, spread: 0 });
  });
  it('your number wins, then check-ins, then the formula; an explicit choice is honoured when available', () => {
    expect(resolveMaintenance({ formula: 2885, adaptive: 2700, override: 3000 })).toEqual({ kcal: 3000, source: 'custom' });
    expect(resolveMaintenance({ formula: 2885, adaptive: 2700 })).toEqual({ kcal: 2700, source: 'adaptive' });
    expect(resolveMaintenance({ formula: 2885 })).toEqual({ kcal: 2885, source: 'formula' });
    expect(resolveMaintenance({ formula: 2885, adaptive: 2700, override: 3000, prefer: 'formula' })).toEqual({ kcal: 2885, source: 'formula' });
    expect(resolveMaintenance({ formula: 2885, prefer: 'adaptive' })).toEqual({ kcal: 2885, source: 'formula' });
    expect(resolveMaintenance({ formula: null })).toBeNull();
  });
});

describe('quick adjustments and safety limits', () => {
  it('offers maintenance, −100, −200, −300, −500, +150, +200, +300 and custom', () => {
    expect(QUICK_ADJUSTMENTS.map((q) => q.kcal)).toEqual([0, -100, -200, -300, -500, 150, 200, 300, null]);
  });
  it('computes the target and the expected weekly change', () => {
    const e = evaluateAdjustment(MAN, -300);
    expect(e.kcal).toBe(2590); // 2,885 − 300 = 2,585 → nearest 10
    expect(e.kgPerWeek).toBeCloseTo((-295 * 7) / 7700, 9);
    expect(e.pctPerWeek).toBeCloseTo(((-295 * 7) / 7700 / 88.3) * 100, 9);
    expect(e.status).toBe('ok');
    expect(weeklyChange(-500, 80)).toEqual({ kgPerWeek: -500 * 7 / 7700, pctPerWeek: ((-500 * 7) / 7700 / 80) * 100 });
  });
  it('a deficit for a muscle goal or a surplus for fat loss is a caution, not a block', () => {
    expect(evaluateAdjustment({ ...MAN, goal: 'muscle_building' }, -200).issues.map((i) => i.code)).toEqual(['against_goal']);
    const s = evaluateAdjustment({ ...MAN, goal: 'fat_loss' }, 150);
    expect(s.status).toBe('caution');
  });
  it('flags a deficit that is too fast or too large, and targets below the floor, as unsuitable', () => {
    const e = evaluateAdjustment(SMALL, -500);
    // 25 % of 1,800 = 450 < 500; 1 % of 55 kg a week = 605 kcal/day.
    expect(e.status).toBe('unsuitable');
    expect(e.issues.map((i) => i.code)).toContain('deficit_too_large');
    expect(e.issues.map((i) => i.code)).not.toContain('rate_too_fast');
    const tiny: EnergyContext = { maintenance: 1500, bmr: 1180, sex: 'female', weightKg: 48, goal: 'fat_loss' };
    const f = evaluateAdjustment(tiny, -300);
    expect(f.kcal).toBe(1200);
    expect(f.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['near_floor']));
    const g = evaluateAdjustment(tiny, -600); // 0.55 kg a week = 1.1 % of 48 kg
    expect(g.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['below_floor', 'rate_too_fast', 'deficit_too_large']));
    expect(g.issues.every((i) => i.message.length > 20)).toBe(true);
  });
  it('flags surpluses above +300 as caution and above +500 as unsuitable', () => {
    expect(evaluateAdjustment(MAN, 300).status).toBe('caution'); // goal recomposition: against_goal
    expect(evaluateAdjustment({ ...MAN, goal: 'muscle_building' }, 300).status).toBe('ok');
    expect(evaluateAdjustment({ ...MAN, goal: 'muscle_building' }, 400).issues.map((i) => i.code)).toEqual(['surplus_large']);
    expect(evaluateAdjustment({ ...MAN, goal: 'muscle_building' }, 600).status).toBe('unsuitable');
  });
  it('the custom range stays inside every limit', () => {
    const r = safeAdjustmentRange(SMALL);
    expect(r.max).toBe(500);
    expect(r.min).toBe(-450); // 25 % of maintenance is the tightest
    expect(evaluateAdjustment(SMALL, r.min).status).not.toBe('unsuitable');
    const rMan = safeAdjustmentRange(MAN);
    expect(evaluateAdjustment(MAN, rMan.min).status).not.toBe('unsuitable');
    expect(evaluateAdjustment(MAN, rMan.min - 50).status).toBe('unsuitable');
  });
  it('rates and dates convert to daily adjustments', () => {
    expect(adjustmentForRate(-0.5, 88.3)).toBe(-490); // 0.4415 kg × 7,700 ÷ 7 = 485.7 → 490
    const r = requiredRate(88.3, 84.3, 70)!;
    expect(r.weeks).toBe(10);
    expect(r.kgPerWeek).toBeCloseTo(-0.4, 9);
    expect(r.adjustment).toBe(-440);
    expect(requiredRate(88.3, 84.3, 0)).toBeNull();
  });
});

describe('macro rebalancing keeps calories consistent', () => {
  const base: MacroSet = { kcal: 2790, protein: 177, carbs: 361, fat: 71, fiber: 39 };
  const ok = (m: MacroSet) => expect(Math.abs(macroEnergy(m) - m.kcal)).toBeLessThanOrEqual(5);

  it('protein or fat changes move carbs; carbs changes move fat', () => {
    const p = rebalanceMacros(base, 'protein', 200);
    expect(p).toMatchObject({ protein: 200, fat: 71, kcal: 2790 });
    expect(p.moved).toEqual(['carbs']);
    ok(p);
    const f = rebalanceMacros(base, 'fat', 90);
    expect(f).toMatchObject({ protein: 177, fat: 90 });
    expect(f.carbs).toBe(Math.round((2790 - 177 * 4 - 90 * 9) / 4));
    ok(f);
    const c = rebalanceMacros(base, 'carbs', 300);
    expect(c).toMatchObject({ protein: 177, carbs: 300 });
    expect(c.moved).toEqual(['fat']);
    ok(c);
  });
  it('calorie changes move carbs and keep protein; fiber follows the guideline unless customised', () => {
    const k = rebalanceMacros(base, 'kcal', 2490);
    expect(k).toMatchObject({ kcal: 2490, protein: 177, fat: 71, fiber: fiberFor(2490) });
    ok(k);
    const custom = rebalanceMacros({ ...base, fiber: 45 }, 'kcal', 2490);
    expect(custom.fiber).toBe(45);
  });
  it('respects minimums and never goes negative', () => {
    const p = rebalanceMacros(base, 'protein', 600, { minCarbs: 50, minFat: 40 });
    expect(p.carbs).toBeGreaterThanOrEqual(50);
    expect(p.fat).toBeGreaterThanOrEqual(40);
    expect(p.limited).toBe(true);
    ok(p);
    const c = rebalanceMacros(base, 'carbs', 600, { minFat: 50 });
    expect(c.fat).toBe(50);
    expect(c.limited).toBe(true);
    ok(c);
    const k = rebalanceMacros(base, 'kcal', 1300, { minCarbs: 50, minFat: 40 });
    expect(k.carbs).toBeGreaterThanOrEqual(0);
    ok(k);
  });
  it('holds 4P + 4C + 9F ≈ kcal across many edits', () => {
    const keys: MacroKey[] = ['protein', 'carbs', 'fat', 'kcal'];
    let m: RebalanceResult = { ...base, moved: [], limited: false };
    for (let i = 0; i < 200; i++) {
      const key = keys[i % 4];
      const v = key === 'kcal' ? 1600 + ((i * 137) % 2400) : key === 'protein' ? 90 + ((i * 31) % 170) : key === 'carbs' ? 60 + ((i * 53) % 400) : 45 + ((i * 17) % 90);
      m = rebalanceMacros(m, key, v, { minCarbs: 30, minFat: 40 });
      expect(m.protein).toBeGreaterThanOrEqual(0);
      expect(m.carbs).toBeGreaterThanOrEqual(0);
      expect(m.fat).toBeGreaterThanOrEqual(0);
      if (!m.limited) ok(m);
    }
  });
});

describe('macro checks', () => {
  it('flags protein and fat below minimums and totals that do not add up', () => {
    const codes = (m: MacroSet, goal = 'fat_loss' as const) => macroIssues(m, 80, goal).map((i) => i.code);
    expect(codes({ kcal: 2200, protein: 60, carbs: 330, fat: 60, fiber: 30 })).toContain('protein_low');
    expect(codes({ kcal: 2200, protein: 110, carbs: 320, fat: 60, fiber: 30 })).toContain('protein_below_goal');
    expect(codes({ kcal: 2200, protein: 160, carbs: 420, fat: 30, fiber: 30 })).toContain('fat_very_low');
    expect(codes({ kcal: 2200, protein: 160, carbs: 330, fat: 46, fiber: 30 })).toContain('fat_low');
    expect(codes({ kcal: 2200, protein: 160, carbs: 200, fat: 70, fiber: 30 })).toContain('macro_mismatch');
    expect(codes({ kcal: 2200, protein: 160, carbs: 247, fat: 70, fiber: 31 })).toEqual([]);
  });
});

describe('saved targets and calorie approaches', () => {
  it('recovers the adjustment behind a saved target (quick adjustment or the goal’s approach)', () => {
    // 2,885 − 300 = 2,585 → saved as 2,590 (rounded to 10): still the −300 quick adjustment.
    expect(adjustmentForTarget(2885, 2590)).toBe(-300);
    // Lean bulk (+250) is not a quick adjustment but is the goal's approach.
    expect(adjustmentForTarget(2885, 3140, [250])).toBe(250);
    // A target typed by hand keeps its exact difference.
    expect(adjustmentForTarget(2885, 2333)).toBe(-552);
  });

  it('names the approach when an adjustment matches one, else stores it as custom', () => {
    expect(strategyForAdjustment(0)).toEqual({ strategy: 'maintenance', customAdjust: null });
    expect(strategyForAdjustment(-200)).toEqual({ strategy: 'mild_deficit', customAdjust: null });
    expect(strategyForAdjustment(-500)).toEqual({ strategy: 'moderate_deficit', customAdjust: null });
    expect(strategyForAdjustment(250)).toEqual({ strategy: 'lean_bulk', customAdjust: null });
    // −100 alone isn't body recomposition, unless that is already the approach.
    expect(strategyForAdjustment(-100)).toEqual({ strategy: 'custom', customAdjust: -100 });
    expect(strategyForAdjustment(-100, 'recomp')).toEqual({ strategy: 'recomp', customAdjust: null });
    expect(strategyForAdjustment(150, 'lean_bulk')).toEqual({ strategy: 'custom', customAdjust: 150 });
  });
});
