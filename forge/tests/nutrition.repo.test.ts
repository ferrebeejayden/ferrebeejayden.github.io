import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, today } from '@/core/dates';
import { EMPTY_NUTRIENTS, type Nutrients, type ReferenceFood } from '@/core/types';
import { setDb } from '@/db/driver';
import { migrate } from '@/db/migrations';
import { logMeasurement } from '@/db/repos/body';
import {
  addMealSlot,
  addPlanFood,
  addPlanRecipe,
  applyPlanDay,
  copyDay,
  copyMeal,
  createPlan,
  dailyTotals,
  dayTotals,
  deleteFood,
  entriesFor,
  findFoodByBarcode,
  generateGroceryList,
  getEntry,
  getFood,
  getPlan,
  getRecipe,
  listGrocery,
  listSavedMeals,
  logFood,
  logSavedMeal,
  mealSlots,
  mealTotals,
  quickAdd,
  recentFoods,
  saveFood,
  saveMealFromLog,
  saveRecipe,
  searchFoodHits,
  setDayComplete,
  setGroceryChecked,
  setReferenceFoodSource,
  toggleFavorite,
  updateEntry,
} from '@/db/repos/nutrition';
import { ensureSingletons, setGoal, updateProfile } from '@/db/repos/settings';
import { intakeSummary } from '@/features/nutrition/analytics';
import { applyCheckin, checkinStatus, runCheckin } from '@/features/nutrition/checkin';
import { currentTargetSet, saveTargetSet, targetsForDay } from '@/features/nutrition/plan';
import { createSqlJsDb } from '@/db/sqljs';

const n = (p: Partial<Nutrients>): Nutrients => ({ ...EMPTY_NUTRIENTS, ...p });
const p_missing = (m: string[]) => m.some((x) => /complete days/.test(x));

const REFS: ReferenceFood[] = [
  { id: 'usda-chicken1', name: 'Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw', category: 'meat_poultry', per100g: n({ kcal: 120, protein: 22.5, fat: 2.6, sodium: 45 }), servings: [{ label: '1 breast', grams: 200 }], state: 'raw' },
  { id: 'usda-rice0001', name: 'Rice, white, long-grain, raw', category: 'grains_pasta', per100g: n({ kcal: 365, protein: 7.1, carbs: 80, fat: 0.7, fiber: 1.3 }), servings: [{ label: '1 cup', grams: 185 }], state: 'raw' },
  { id: 'usda-oil00001', name: 'Oil, olive, salad or cooking', category: 'fats_oils', per100g: n({ kcal: 884, fat: 100, satFat: 13.8 }), servings: [{ label: '1 tbsp', grams: 13.5 }] },
  { id: 'usda-banana01', name: 'Bananas, raw', category: 'fruits', per100g: n({ kcal: 89, protein: 1.1, carbs: 22.8, fat: 0.3, fiber: 2.6, sugar: 12.2 }), servings: [{ label: '1 medium', grams: 118 }], state: 'raw' },
];
const [CHICKEN, RICE, OIL, BANANA] = REFS.map((r) => r.id);

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
  setReferenceFoodSource(() => REFS);
});
beforeEach(() => {
  const d = createSqlJsDb(SQL);
  migrate(d);
  setDb(d);
  ensureSingletons();
});

const D = '2026-11-20';

describe('food logging', () => {
  it('materialises a reference food once and snapshots nutrients on the entry', () => {
    const id = logFood({ foodId: CHICKEN, date: D, meal: 'lunch', quantity: 150, unit: 'g' });
    const e = getEntry(id)!;
    expect(e).toMatchObject({ foodId: CHICKEN, grams: 150, quantity: 150, unit: 'g', name: REFS[0].name });
    expect(e.nutrients).toMatchObject({ kcal: 180, protein: 33.75, fat: 3.9 });
    logFood({ foodId: CHICKEN, date: D, meal: 'dinner', quantity: 1, unit: '1 breast' });
    const f = getFood(CHICKEN)!;
    expect(f).toMatchObject({ source: 'usda', isReference: false, useCount: 2 });
    expect(recentFoods().map((x) => x.id)).toEqual([CHICKEN]);
    expect(dayTotals(D)).toMatchObject({ kcal: 420, protein: 78.75, entries: 2 });
  });

  it('rejects unknown units and non-positive amounts', () => {
    expect(() => logFood({ foodId: BANANA, date: D, meal: 'snack', quantity: 1, unit: '1 slice' })).toThrow();
    expect(() => logFood({ foodId: BANANA, date: D, meal: 'snack', quantity: 0, unit: 'g' })).toThrow();
    expect(entriesFor(D)).toHaveLength(0);
  });

  it('editing a food never changes past entries', () => {
    const fid = saveFood({ name: 'Protein bar', brand: 'Acme', barcode: '3017620422003', servings: [{ label: '1 bar', grams: 50, default: true }], per100: n({ kcal: 400, protein: 40, carbs: 30, fat: 12 }) });
    const past = logFood({ foodId: fid, date: D, meal: 'snack', quantity: 1, unit: '1 bar' });
    expect(getEntry(past)!.nutrients.kcal).toBe(200);
    saveFood({ id: fid, name: 'Protein bar v2', barcode: '3017620422003', servings: [{ label: '1 bar', grams: 60 }], per100: n({ kcal: 500, protein: 30 }) });
    expect(getEntry(past)!).toMatchObject({ name: 'Protein bar', grams: 50, nutrients: { kcal: 200, protein: 20 } });
    // Re-sizing the past entry rescales its own snapshot, not the edited food.
    updateEntry(past, { quantity: 2 });
    expect(getEntry(past)!).toMatchObject({ grams: 100, nutrients: { kcal: 400, protein: 40 } });
    const fresh = logFood({ foodId: fid, date: D, meal: 'snack', quantity: 1, unit: '1 bar' });
    expect(getEntry(fresh)!.nutrients).toMatchObject({ kcal: 300, protein: 18 });
    expect(findFoodByBarcode('3017620422003')?.id).toBe(fid);
    deleteFood(fid);
    expect(getEntry(past)!.nutrients.kcal).toBe(400);
    expect(findFoodByBarcode('3017620422003')).toBeNull();
  });

  it('moves entries and changes units', () => {
    const id = logFood({ foodId: BANANA, date: D, meal: 'breakfast', quantity: 1, unit: '1 medium' });
    updateEntry(id, { meal: 'snack', date: addDays(D, 1), quantity: 200, unit: 'g' });
    expect(getEntry(id)).toMatchObject({ meal: 'snack', date: addDays(D, 1), grams: 200, nutrients: { kcal: 178 } });
  });

  it('quick add computes calories from macros and keeps the estimate flag', () => {
    const id = quickAdd({ date: D, meal: 'dinner', name: 'Restaurant pasta', protein: 30, carbs: 100, fat: 20, isEstimate: true });
    expect(getEntry(id)).toMatchObject({ foodId: null, isEstimate: true, nutrients: { kcal: 700 } });
    expect(() => quickAdd({ date: D, meal: 'dinner' })).toThrow();
  });

  it('copies a meal or a whole day with snapshots intact', () => {
    logFood({ foodId: RICE, date: D, meal: 'lunch', quantity: 100, unit: 'g' });
    logFood({ foodId: CHICKEN, date: D, meal: 'lunch', quantity: 200, unit: 'g' });
    quickAdd({ date: D, meal: 'snack', kcal: 250, isEstimate: true });
    const to = addDays(D, 1);
    const ids = copyDay(D, to);
    expect(ids).toHaveLength(3);
    expect(dayTotals(to)).toMatchObject({ kcal: dayTotals(D).kcal, entries: 3 });
    expect(entriesFor(to).find((e) => e.foodId === null)?.isEstimate).toBe(true);
    const moved = copyMeal(D, 'lunch', addDays(D, 2), 'dinner');
    expect(moved).toHaveLength(2);
    expect(entriesFor(addDays(D, 2), 'dinner')).toHaveLength(2);
    expect(getFood(RICE)!.useCount).toBe(3);
  });

  it('reports per-meal totals in slot order including custom slots', () => {
    const pre = addMealSlot('Pre-workout');
    logFood({ foodId: BANANA, date: D, meal: pre, quantity: 1, unit: '1 medium' });
    logFood({ foodId: RICE, date: D, meal: 'lunch', quantity: 50, unit: 'g' });
    const totals = mealTotals(D);
    expect(totals.map((t) => t.meal)).toEqual(['breakfast', 'lunch', 'dinner', 'snack', pre]);
    expect(totals.find((t) => t.meal === pre)).toMatchObject({ label: 'Pre-workout', kcal: 105.02, entries: 1 });
    expect(totals.find((t) => t.meal === 'breakfast')).toMatchObject({ kcal: 0, entries: 0 });
    expect(mealSlots()).toHaveLength(5);
  });
});

describe('food search', () => {
  it('combines stored and reference foods and respects tabs', () => {
    const custom = saveFood({ name: 'Banana bread', brand: 'Grandma', servings: [], per100: n({ kcal: 326 }) });
    logFood({ foodId: CHICKEN, date: D, meal: 'lunch', quantity: 100, unit: 'g' });
    toggleFavorite(OIL);
    expect(searchFoodHits('banana', 'all').map((f) => f.id)).toEqual([BANANA, custom]);
    expect(searchFoodHits('grandma', 'all').map((f) => f.id)).toEqual([custom]);
    expect(searchFoodHits('', 'recent').map((f) => f.id)).toEqual([CHICKEN]);
    expect(searchFoodHits('', 'favorites').map((f) => f.id)).toEqual([OIL]);
    expect(searchFoodHits('', 'mine').map((f) => f.id)).toEqual([custom]);
    expect(searchFoodHits('chicken', 'mine')).toEqual([]);
    // A materialised reference food appears once.
    expect(searchFoodHits('chicken', 'all').map((f) => f.id)).toEqual([CHICKEN]);
    expect(searchFoodHits('chicken', 'all')[0].isReference).toBe(false);
  });
});

describe('recipes', () => {
  it('computes per-serving and per-100 g cooked nutrition and logs as a food', () => {
    const id = saveRecipe({
      name: 'Chicken & rice',
      servings: 4,
      cookedWeightG: 1200,
      ingredients: [
        { foodId: CHICKEN, quantity: 500, unit: 'g' },
        { foodId: RICE, quantity: 1, unit: '1 cup' },
        { foodId: OIL, quantity: 1, unit: '1 tbsp' },
      ],
    });
    const r = getRecipe(id)!;
    const total = 600 + 365 * 1.85 + 884 * 0.135;
    expect(r.ingredients.map((i) => i.grams)).toEqual([500, 185, 13.5]);
    expect(r.nutrition.total.kcal).toBeCloseTo(total, 1);
    expect(r.nutrition.perServing.kcal).toBeCloseTo(total / 4, 1);
    expect(r.nutrition.servingGrams).toBe(300);
    expect(r.nutrition.per100g.kcal).toBeCloseTo(total / 12, 1);
    const food = getFood(r.foodId!)!;
    expect(food).toMatchObject({ source: 'recipe', recipeId: id, state: 'cooked' });
    expect(food.servings[0]).toMatchObject({ label: '1 serving', grams: 300 });
    const e = getEntry(logFood({ foodId: food.id, date: D, meal: 'dinner', quantity: 1, unit: '1 serving' }))!;
    expect(e.nutrients.kcal).toBeCloseTo(total / 4, 0);
    expect(e.source).toBe('recipe');
  });

  it('re-computes recipes when an ingredient food is edited', () => {
    const sauce = saveFood({ name: 'Sauce', servings: [], per100: n({ kcal: 100 }) });
    const id = saveRecipe({ name: 'Pasta', servings: 2, ingredients: [{ foodId: sauce, quantity: 200, unit: 'g' }] });
    expect(getFood(getRecipe(id)!.foodId!)!.per100.kcal).toBe(100);
    saveFood({ id: sauce, name: 'Sauce', servings: [], per100: n({ kcal: 150 }) });
    expect(getFood(getRecipe(id)!.foodId!)!.per100.kcal).toBe(150);
  });
});

describe('saved meals', () => {
  it('saves a logged meal (skipping quick adds) and logs it in one go', () => {
    logFood({ foodId: BANANA, date: D, meal: 'breakfast', quantity: 1, unit: '1 medium' });
    logFood({ foodId: RICE, date: D, meal: 'breakfast', quantity: 40, unit: 'g' });
    quickAdd({ date: D, meal: 'breakfast', kcal: 50 });
    const { id, skipped } = saveMealFromLog(D, 'breakfast', 'Usual breakfast');
    expect(skipped).toBe(1);
    const meals = listSavedMeals();
    expect(meals[0]).toMatchObject({ id, name: 'Usual breakfast' });
    expect(meals[0].items).toHaveLength(2);
    expect(meals[0].totals.kcal).toBeCloseTo(105.02 + 146, 2);
    const ids = logSavedMeal(id, addDays(D, 1), 'lunch');
    expect(ids).toHaveLength(2);
    expect(dayTotals(addDays(D, 1)).kcal).toBeCloseTo(251.02, 2);
  });
});

describe('meal plans & grocery list', () => {
  it('aggregates grams per food across days and recipes; applies a plan day', () => {
    const rec = saveRecipe({ name: 'Stir fry', servings: 4, ingredients: [{ foodId: CHICKEN, quantity: 500, unit: 'g' }, { foodId: OIL, quantity: 13.5, unit: 'g' }] });
    const plan = createPlan({ name: 'Cut week', days: 7 });
    addPlanFood({ planId: plan, dayIndex: 0, meal: 'lunch', foodId: CHICKEN, grams: 200 });
    addPlanRecipe({ planId: plan, dayIndex: 0, meal: 'dinner', recipeId: rec, servings: 2 });
    addPlanFood({ planId: plan, dayIndex: 1, meal: 'breakfast', foodId: BANANA, grams: 236 });
    addPlanFood({ planId: plan, dayIndex: 1, meal: 'lunch', foodId: CHICKEN, grams: 150 });
    const p = getPlan(plan)!;
    expect(p.items).toHaveLength(4);
    expect(p.items.find((i) => i.foodId === BANANA)?.amountLabel).toBe('2 medium (236 g)');

    expect(generateGroceryList(plan)).toBe(3);
    const list = listGrocery();
    const by = Object.fromEntries(list.map((g) => [g.name, g]));
    expect(by[REFS[0].name].quantity).toBe(600);
    expect(by['Oil, olive, salad or cooking'].quantity).toBe(7);
    expect(by['Bananas, raw']).toMatchObject({ quantity: 236, section: 'Produce', label: '≈ 2 medium · 236 g' });

    // Regenerating keeps check marks.
    setGroceryChecked(by[REFS[0].name].id, true);
    addPlanFood({ planId: plan, dayIndex: 2, meal: 'lunch', foodId: CHICKEN, grams: 100 });
    generateGroceryList(plan);
    const again = listGrocery().find((g) => g.foodId === CHICKEN)!;
    expect(again).toMatchObject({ quantity: 700, checked: true });

    const ids = applyPlanDay(plan, 1, D);
    expect(ids).toHaveLength(2);
    const banana = entriesFor(D).find((e) => e.foodId === BANANA)!;
    expect(banana).toMatchObject({ quantity: 2, unit: '1 medium', grams: 236, source: 'plan' });
    const dinner = applyPlanDay(plan, 0, addDays(D, 1));
    expect(dinner).toHaveLength(2);
    expect(entriesFor(addDays(D, 1), 'dinner')[0].nutrients.kcal).toBeCloseTo((600 + 884 * 0.135) / 2, 0);
  });
});

describe('targets, adherence and check-ins', () => {
  it('saves training/rest splits and turns them off the same day', () => {
    const base = { kcal: 2400, protein: 160, carbs: 260, fat: 80, fiber: 34 };
    saveTargetSet({ base, split: { training: { ...base, kcal: 2600, carbs: 310 }, rest: { ...base, kcal: 2130, carbs: 193 } }, source: 'calculated' });
    expect(currentTargetSet().split).toBe(true);
    saveTargetSet({ base: { ...base, kcal: 2300 }, source: 'manual' });
    const set = currentTargetSet();
    expect(set).toMatchObject({ split: false, training: null, rest: null });
    expect(set.all?.kcal).toBe(2300);
    expect(targetsForDay(today())?.kcal).toBe(2300);
  });

  it('measures adherence against the targets in effect', () => {
    saveTargetSet({ base: { kcal: 2000, protein: 150, carbs: 200, fat: 60, fiber: 28 }, source: 'manual', effectiveFrom: '2026-01-01' });
    quickAdd({ date: D, meal: 'lunch', kcal: 2050, protein: 140 });
    quickAdd({ date: addDays(D, 1), meal: 'lunch', kcal: 2500, protein: 160 });
    quickAdd({ date: addDays(D, 2), meal: 'lunch', kcal: 1900, protein: 120 });
    const s = intakeSummary(D, addDays(D, 3));
    expect(s.adherence).toMatchObject({ logged: 3, onTarget: 1, kcalOk: 2, proteinOk: 2 });
    expect(s.averages.days).toBe(3);
    expect(s.avgTarget?.kcal).toBe(2000);
    expect(dailyTotals(D, addDays(D, 3))).toHaveLength(4);
  });

  // Revised in 1.6 (audit NC-6 to NC-8): the check-in reads 28 days, skips the first 10 days after
  // a diet start or target change (water and glycogen) and needs 14 complete days and 8 weigh-ins.
  // The 1.5 version seeded 21 days straight after the goal started, which is now (correctly)
  // calibration. The data now starts 40 days back so the 28-day window is clean, and the
  // expected values are worked by hand below instead of read from the 1.5 result shape.
  it('runs a weekly check-in from intake + weigh-ins and applies it within caps', () => {
    updateProfile({ sex: 'male', birth_date: '1990-01-01', height_cm: 180, activity_level: 'light', training_days: [0, 2, 4], session_minutes: 60, avg_steps: 8000 });
    const start = addDays(today(), -40);
    setGoal({ type: 'fat_loss', started_on: start, start_weight_kg: 86, target_weight_kg: 80, target_body_fat: null, calorie_strategy: 'moderate_deficit', custom_adjust_kcal: null, notes: null });
    saveTargetSet({ base: { kcal: 2300, protein: 170, carbs: 230, fat: 75, fiber: 32 }, source: 'calculated', tdee: 2800, effectiveFrom: start });
    // Eating 2,300 while losing 0.75 kg a week → 2,300 + 0.75 × 7,700 / 7 = 3,125 kcal burned.
    for (let i = 0; i < 40; i++) {
      const date = addDays(start, i);
      quickAdd({ date, meal: 'lunch', kcal: 2300, protein: 170 });
      setDayComplete(date, true);
      logMeasurement({ kind: 'weight', value: 86 - (0.75 / 7) * i, at: new Date(`${date}T07:00:00`).getTime() });
    }
    expect(checkinStatus().due).toBe(true);
    const r = runCheckin();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = r.preview;
    expect(p.adaptive.used).toBe(true);
    expect(p.adaptive.completeDays).toBe(28);
    expect(p.adaptive.observation!.tdee).toBeCloseTo(3125, 0);
    // The estimate lands between the formula starting point and what the data says.
    expect(p.adaptive.estimate).toBeGreaterThan(Math.min(p.adaptive.initial, 3125));
    expect(p.adaptive.estimate).toBeLessThan(3125.5);
    // Ideal = estimate − 500 is far above 2,300, so the step is capped at +150.
    expect(p.decision.capped).toBe(true);
    expect(p.result.recommendedKcal).toBe(2450);
    expect(p.result.recommendedKcal).toBeGreaterThanOrEqual(p.floorKcal);
    expect(p.result.explanation.length).toBeGreaterThan(2);
    expect(checkinStatus().pending?.id).toBe(r.id);
    expect(applyCheckin(r.id)).toBe(true);
    const t = currentTargetSet().all!;
    expect(t).toMatchObject({ kcal: 2450, protein: 170, fat: 75, source: 'adaptive' });
    expect(t.carbs).toBe(230 + 150 / 4 + 0.5); // 267.5 → 268 (whole grams, half rounds up)
    expect(checkinStatus()).toMatchObject({ due: false, pending: null });
  });

  it('refuses honestly while the target is still settling in', () => {
    updateProfile({ sex: 'male', birth_date: '1990-01-01', height_cm: 180, avg_steps: 8000 });
    const start = addDays(today(), -21);
    setGoal({ type: 'fat_loss', started_on: start, start_weight_kg: 86, target_weight_kg: 80, target_body_fat: null, calorie_strategy: 'moderate_deficit', custom_adjust_kcal: null, notes: null });
    saveTargetSet({ base: { kcal: 2300, protein: 170, carbs: 230, fat: 75, fiber: 32 }, source: 'calculated', tdee: 2800, effectiveFrom: start });
    for (let i = 0; i < 21; i++) {
      const date = addDays(start, i);
      quickAdd({ date, meal: 'lunch', kcal: 2300 });
      setDayComplete(date, true);
      logMeasurement({ kind: 'weight', value: 86 - (0.5 / 7) * i, at: new Date(`${date}T07:00:00`).getTime() });
    }
    const r = runCheckin();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Days 1-10 are left out: 11 complete days remain (< 14), so the estimate is not updated.
    expect(p_missing(r.preview.adaptive.missing)).toBe(true);
    expect(r.preview.adaptive.used).toBe(false);
    expect(r.preview.adaptive.estimate).toBe(r.preview.adaptive.initial);
    expect(r.preview.decision.action).toBe('not_enough_data');
    expect(r.preview.result.recommendedKcal).toBe(2300);
  });

  it('explains why a check-in cannot run yet', () => {
    expect(runCheckin()).toMatchObject({ ok: false });
    saveTargetSet({ base: { kcal: 2000, protein: 150, carbs: 200, fat: 60, fiber: 28 }, source: 'manual' });
    quickAdd({ date: addDays(today(), -3), meal: 'lunch', kcal: 2000 });
    const r = runCheckin();
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/ready in 4 days/);
  });
});
