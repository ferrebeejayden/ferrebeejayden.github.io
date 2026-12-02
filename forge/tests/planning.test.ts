import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));

import { addDays } from '@/core/dates';
import { goalProjection } from '@/core/health/weight';
import { trendWeight } from '@/core/nutrition/adaptive';
import { checkableDiets, dietConflicts, dishConflicts } from '@/core/nutrition/diet';
import { EMPTY_NUTRIENTS, type Nutrients } from '@/core/types';
import { addPlanFood, createPlan, generateGroceryList, groceryCost, listGrocery, planItemDietConflicts, getPlan, saveFood, setGroceryCost, updatePlan } from '@/db/repos/nutrition';
import { sessionText } from '@/features/workout/format';

import { freshDb } from './helpers/db';

const n = (p: Partial<Nutrients>): Nutrients => ({ ...EMPTY_NUTRIENTS, ...p });

describe('weight goal projection', () => {
  const day0 = '2026-10-01';
  const series = (startKg: number, perWeek: number, days: number) => Array.from({ length: days }, (_, i) => ({ date: addDays(day0, i), kg: startKg + (perWeek / 7) * i }));
  const today = addDays(day0, 41);

  it('gives a date range, never a single date, when the trend moves toward the goal', () => {
    const pts = trendWeight(series(90, -0.5, 42), 0.1, today);
    const p = goalProjection(pts, 90, 80, today);
    expect(p.status).toBe('on_track');
    expect(p.progress).toBeGreaterThan(0.1);
    expect(p.progress).toBeLessThan(0.5);
    expect(p.etaFrom! < p.etaTo!).toBe(true);
    expect(p.etaFrom! > today).toBe(true);
  });
  it('reports flat, wrong-way and reached goals without inventing a date', () => {
    const flat = goalProjection(trendWeight(series(85, 0, 42), 0.1, today), 85, 80, today);
    expect(flat.status).toBe('not_moving');
    expect(flat.etaFrom).toBeNull();
    const away = goalProjection(trendWeight(series(85, 0.4, 42), 0.1, today), 85, 80, today);
    expect(away.status).toBe('wrong_way');
    const gain = goalProjection(trendWeight(series(70, 0.3, 42), 0.1, today), 70, 71, today);
    expect(gain.status).toBe('reached');
    expect(goalProjection([], 80, 75, today).status).toBe('no_data');
  });
});

describe('dietary checks', () => {
  it('flags foods by category and name, with plant-based exceptions', () => {
    expect(dietConflicts({ name: 'Chicken breast, grilled', category: 'meat_poultry' }, ['Vegetarian', 'Pescatarian'])).toEqual(['Vegetarian', 'Pescatarian']);
    expect(dietConflicts({ name: 'Salmon, Atlantic', category: 'fish_seafood' }, ['Vegetarian', 'Pescatarian'])).toEqual(['Vegetarian']);
    expect(dietConflicts({ name: 'Almond milk, unsweetened', category: 'dairy' }, ['Vegan', 'Dairy-free'])).toEqual([]);
    expect(dietConflicts({ name: 'Greek yogurt', category: 'dairy' }, ['Vegan', 'Dairy-free'])).toEqual(['Vegan', 'Dairy-free']);
    expect(dietConflicts({ name: 'Peanut butter', category: 'nuts_seeds' }, ['Vegan', 'Dairy-free'])).toEqual([]);
    expect(dietConflicts({ name: 'Eggplant, roasted', category: 'vegetables' }, ['Vegan'])).toEqual([]);
    expect(dietConflicts({ name: 'Whole wheat bread' }, ['Gluten-free'])).toEqual(['Gluten-free']);
    expect(dietConflicts({ name: 'Rice noodles' }, ['Gluten-free'])).toEqual([]);
    expect(dietConflicts({ name: 'Bacon' }, ['Halal', 'Kosher'])).toEqual(['Halal', 'Kosher']);
    expect(dietConflicts({ name: 'Shrimp' }, ['Halal', 'Kosher'])).toEqual(['Kosher']);
    expect(dietConflicts({ name: 'White rice', carbs: 28 }, ['Keto / low carb'])).toEqual(['Keto / low carb']);
    expect(dietConflicts({ name: 'Broccoli', category: 'vegetables', carbs: 7 }, ['Keto / low carb'])).toEqual([]);
  });
  it('ignores "No preference" and unknown values, and unions over a dish', () => {
    expect(checkableDiets(['No preference', 'Vegan', 'Paleo'])).toEqual(['Vegan']);
    expect(dishConflicts([{ name: 'Pasta' }, { name: 'Parmesan', category: 'dairy' }], ['Vegan', 'Gluten-free', 'Vegetarian'])).toEqual(['Vegan', 'Gluten-free']);
  });
});

describe('meal plan budget and diet', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('keeps grocery prices through a rebuild and compares them with the plan budget', () => {
    const oats = saveFood({ name: 'Rolled oats', servings: [], per100: n({ kcal: 380, carbs: 66 }) });
    const tuna = saveFood({ name: 'Tuna, canned', servings: [], per100: n({ kcal: 116, protein: 26 }) });
    const plan = createPlan({ name: 'Cut week', days: 7 });
    addPlanFood({ planId: plan, dayIndex: 0, meal: 'breakfast', foodId: oats, grams: 80 });
    addPlanFood({ planId: plan, dayIndex: 1, meal: 'lunch', foodId: tuna, grams: 150 });
    generateGroceryList(plan);
    const oatsLine = listGrocery().find((g) => g.foodId === oats)!;
    setGroceryCost(oatsLine.id, 2.494);
    expect(() => setGroceryCost(oatsLine.id, -1)).toThrow();
    updatePlan(plan, { budget: 2 });
    generateGroceryList(plan);
    const items = listGrocery();
    expect(items.find((g) => g.foodId === oats)?.estCost).toBe(2.49);
    const cost = groceryCost(items);
    expect(cost).toMatchObject({ priced: 1, items: 2, budget: 2, planId: plan });
    expect(cost.total).toBeCloseTo(2.49);

    const fish = getPlan(plan)!.items.find((i) => i.foodId === tuna)!;
    expect(planItemDietConflicts(fish, ['Vegetarian', 'Pescatarian'])).toEqual(['Vegetarian']);
    expect(planItemDietConflicts(fish, ['No preference'])).toEqual([]);
  });
});

describe('workout share text', () => {
  it('lists completed sets with types and skips empty exercises', () => {
    const text = sessionText(
      {
        session: { name: 'Push', date: '2026-11-26', duration_sec: 3000, notes: null },
        logs: [
          {
            exercise_name: 'Bench Press (Barbell)',
            metric: 'weight_reps',
            notes: null,
            sets: [
              { set_type: 'warmup', weight_kg: 40, reps: 10, duration_sec: null, distance_m: null, rir: null, completed: 1 },
              { set_type: 'normal', weight_kg: 80, reps: 8, duration_sec: null, distance_m: null, rir: 2, completed: 1 },
              { set_type: 'normal', weight_kg: 80, reps: null, duration_sec: null, distance_m: null, rir: null, completed: 0 },
            ],
          },
          { exercise_name: 'Dips', metric: 'reps_only', notes: null, sets: [{ set_type: 'normal', weight_kg: null, reps: 10, duration_sec: null, distance_m: null, rir: null, completed: 0 }] },
        ],
        prs: [{}],
        volumeKg: 1040,
      },
      'kg',
      'km',
    );
    expect(text).toMatch(/^Push · 2026-11-26/);
    expect(text).toMatch(/1 PR\b/);
    expect(text).toMatch(/1\. 40 kg × 10 \(warm-up\)/);
    expect(text).toMatch(/2\. 80 kg × 8 @ 2 RIR/);
    expect(text).not.toMatch(/Dips/);
    expect(text.split('\n').filter((l) => /^\s+\d\./.test(l))).toHaveLength(2);
  });
});
