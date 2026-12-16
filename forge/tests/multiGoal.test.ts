/**
 * Several goals at once: the calorie direction comes from the body-composition goals, protein
 * from the highest need of all goals, fat stays within 20–35 % of calories (≥ 0.5 g/kg), carbs
 * fill the rest within a goal-appropriate g/kg range, fiber is 14 g per 1,000 kcal. A health or
 * consistency goal never lowers what a lifter gets, and conflicts are explained, never blocked.
 *
 * Person: male, 21, 177.8 cm, 88.45 kg (195 lb), six 60-min lifting sessions, 6,000 steps:
 * standard maintenance 1,895.76 × 1.55 = 2,938.4 kcal.
 */
import { describe, expect, it } from 'vitest';

import { estimateMaintenance, type MaintenanceInput } from '@/core/nutrition/energy';
import { detectGoalConflicts, normalizeGoals, nutritionStrategyFor } from '@/core/nutrition/goals';
import { calorieTarget, defaultStrategyForGoals, FAT_MAX_PCT, FAT_MIN_PCT, macroTargets, type CalorieStrategy } from '@/core/nutrition/targets';
import type { FitnessGoal } from '@/core/types';
import { toCm, toKg } from '@/core/units';

const KG = toKg(195, 'lb');
const CM = toCm(70, 'in');
// 1.6: the Forge estimate is the default. These goal combinations were hand-checked on the classic
// multiplier's maintenance, and they test goals, not maintenance, so they keep that method.
const PERSON: MaintenanceInput = { sex: 'male', weightKg: KG, heightCm: CM, age: 21, activity: 'light', avgSteps: 6000, trainingDaysPerWeek: 6, sessionMinutes: 60, method: 'standard' };
const E = estimateMaintenance(PERSON);

function planFor(goals: FitnessGoal[], resistanceTraining = true) {
  const { strategy } = defaultStrategyForGoals(goals);
  const calories = calorieTarget({ tdee: E.tdee, bmr: E.bmr, sex: 'male', weightKg: KG, strategy });
  const macros = macroTargets({ kcal: calories.kcal, weightKg: KG, heightCm: CM, goal: goals[0], goals, resistanceTraining, adjustment: calories.kcal - E.tdee });
  return { strategy, calories, macros };
}

describe('five goal combinations (hand-checked)', () => {
  const cases: [string, FitnessGoal[], CalorieStrategy, number, [number, number, number, number], FitnessGoal][] = [
    // fat loss + muscle building → recomposition-style −100; protein 2.0 × 88.45 = 177; fat 25 % = 79; carbs (2,840 − 708 − 711) ÷ 4 = 355
    ['consistency + fat loss + muscle building', ['habits', 'fat_loss', 'muscle_building'], 'recomp', 2840, [177, 79, 355, 40], 'fat_loss'],
    // fat loss sets −500 (0.5 % of body weight a week); protein 2.0 g/kg; carbs (2,440 − 708 − 612) ÷ 4 = 280 (3.2 g/kg)
    ['strength + fat loss', ['strength', 'fat_loss'], 'moderate_deficit', 2440, [177, 68, 280, 34], 'fat_loss'],
    // lean bulk +250; protein 1.8 × 88.45 = 159; endurance carbs ≥ 5 g/kg = 442 g, so fat goes from 25 % to 87 g (24.5 %)
    ['muscle building + endurance', ['muscle_building', 'endurance'], 'lean_bulk', 3190, [159, 87, 443, 45], 'muscle_building'],
    // recomposition −100; protein 2.0 g/kg (recomposition); health goal changes nothing
    ['recomposition + general health', ['recomposition', 'general_health'], 'recomp', 2840, [177, 79, 355, 40], 'recomposition'],
    // maintenance; protein 1.6 g/kg (strength); carbs (2,940 − 568 − 735) ÷ 4 = 409 (4.6 g/kg)
    ['maintenance + strength', ['maintenance', 'strength'], 'maintenance', 2940, [142, 82, 409, 41], 'strength'],
  ];

  it.each(cases)('%s', (_name, goals, strategy, kcal, [protein, fat, carbs, fiber], proteinGoal) => {
    const p = planFor(goals);
    expect(p.strategy).toBe(strategy);
    expect(p.calories.kcal).toBe(kcal);
    expect([p.macros.protein, p.macros.fat, p.macros.carbs, p.macros.fiber]).toEqual([protein, fat, carbs, fiber]);
    expect(p.macros.basis?.proteinGoal).toBe(proteinGoal);
    // Invariants for every combination.
    const energy = p.macros.protein * 4 + p.macros.carbs * 4 + p.macros.fat * 9;
    expect(Math.abs(energy - kcal)).toBeLessThan(10);
    expect((p.macros.fat * 9) / energy).toBeGreaterThanOrEqual(FAT_MIN_PCT - 0.01);
    expect((p.macros.fat * 9) / energy).toBeLessThanOrEqual(FAT_MAX_PCT + 0.01);
    expect(p.macros.fat / KG).toBeGreaterThanOrEqual(0.5);
    expect(p.macros.protein / KG).toBeGreaterThanOrEqual(1.6 - 0.01);
    expect(p.macros.fiber).toBe(Math.round((kcal / 1000) * 14));
    expect(p.macros.basis?.carbsOutOfRange).toBeNull();
  });

  it('conflicts are explained, never blocking', () => {
    for (const [, goals] of cases) {
      const s = normalizeGoals(goals[0], goals.slice(1));
      for (const c of detectGoalConflicts(s)) {
        expect(['tradeoff', 'overlap']).toContain(c.kind);
        expect(c.message.length).toBeGreaterThan(20);
      }
      // A plan is always produced.
      expect(planFor(goals).calories.kcal).toBeGreaterThan(0);
    }
    expect(detectGoalConflicts(normalizeGoals('habits', ['fat_loss', 'muscle_building'])).map((c) => c.id)).toContain('fat_loss+muscle_building');
  });
});

describe('a health or consistency goal never takes nutrition away from a lifter', () => {
  it.each(['habits', 'general_health', 'mobility', 'recovery'] as FitnessGoal[])('%s first, fat loss second', (health) => {
    const withHealth = planFor([health, 'fat_loss']);
    const alone = planFor(['fat_loss']);
    expect(withHealth.calories.kcal).toBe(alone.calories.kcal);
    expect(withHealth.macros.protein).toBe(alone.macros.protein);
  });
  it('a health goal alone still gives lifting protein when the person lifts', () => {
    expect(planFor(['habits']).macros.basis?.proteinPerKg).toBe(1.6);
    expect(planFor(['habits'], false).macros.basis?.proteinPerKg).toBe(1.2);
  });
  it('the same macros whichever order two body goals are ranked in (fat loss + muscle building)', () => {
    expect(planFor(['muscle_building', 'fat_loss']).macros).toEqual(planFor(['fat_loss', 'muscle_building']).macros);
  });
});

describe('protein at high body weight', () => {
  it('BMI ≥ 30 uses adjusted body weight and shows the basis', () => {
    const m = macroTargets({ kcal: 2600, weightKg: 140, heightCm: 178, goal: 'fat_loss', adjustment: -500 });
    // ideal at BMI 25: 25 × 1.78² = 79.21 kg; adjusted 79.21 + 0.25 × (140 − 79.21) = 94.41 kg → 2.0 × 94.41 = 189 g
    expect(m.basis?.refReason).toBe('adjusted_weight');
    expect(m.basis?.refKg).toBeCloseTo(79.21 + 0.25 * (140 - 79.21), 6);
    expect(m.protein).toBe(189);
    expect(m.protein / 140).toBeLessThan(1.4);
  });
  it('a known body-fat percentage uses lean mass when that is lower', () => {
    const m = macroTargets({ kcal: 2600, weightKg: 100, heightCm: 180, goal: 'muscle_building', bodyFatPct: 30 });
    expect(m.basis?.refReason).toBe('lean_mass');
    expect(m.basis?.refKg).toBeCloseTo(70 / 0.85, 6);
  });
});

describe('carbs within goal ranges, surplus moved to fat', () => {
  it('a big target caps carbs at 5 g/kg for lifting and moves the rest to fat (≤ 35 %)', () => {
    // protein 1.8 × 80 = 144; carbs at 25 % fat would be 475 g > 5 × 80 = 400 → fat (3,300 − 576 − 1,600) ÷ 9 = 125 g (34 %)
    const m = macroTargets({ kcal: 3300, weightKg: 80, heightCm: 180, goal: 'muscle_building' });
    expect(m.basis?.rebalanced).toBe('carbs_to_fat');
    expect([m.protein, m.carbs, m.fat]).toEqual([144, 400, 125]);
    // Even higher: fat stops at 35 % and the remaining carbs are flagged, not hidden.
    const big = macroTargets({ kcal: 4200, weightKg: 80, heightCm: 180, goal: 'muscle_building' });
    expect((big.fat * 9) / 4200).toBeLessThanOrEqual(0.35 + 0.005);
    expect(big.basis?.carbsOutOfRange).toBe('above');
  });
  it('endurance raises the range to 5–7 g/kg', () => {
    const s = nutritionStrategyFor(normalizeGoals('endurance'));
    expect(s.carbs).toBe('endurance');
    const m = macroTargets({ kcal: 3200, weightKg: 70, heightCm: 178, goal: 'endurance' });
    expect(m.basis?.carbRange.perKg).toEqual([5, 7]);
    expect(m.carbs / 70).toBeGreaterThanOrEqual(5 - 0.01);
  });
});
