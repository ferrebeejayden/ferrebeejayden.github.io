/**
 * Phase 12 W4 data layer: last amounts (NU-3), frequent foods (NU-10), whole-meal scaling (NU-9),
 * undo for destructive actions (NU-16), recipe favourites and categories (NU-18), fiber toggle (NU-19).
 */
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, today } from '@/core/dates';
import { EMPTY_NUTRIENTS, type Nutrients, type ReferenceFood } from '@/core/types';
import { setDb } from '@/db/driver';
import { migrate } from '@/db/migrations';
import {
  createSavedMeal,
  deleteFood,
  deleteRecipe,
  deleteSavedMeal,
  entriesFor,
  frequentFoods,
  getFood,
  getNutritionPrefs,
  getRecipe,
  getSavedMeal,
  lastPortions,
  listRecipes,
  listSavedMeals,
  logFood,
  logSavedMeal,
  recipeFoodId,
  removeSavedMealItem,
  restoreFood,
  restoreRecipe,
  restoreSavedMeal,
  restoreSavedMealItem,
  saveFood,
  saveRecipe,
  searchFoodHits,
  searchFoodResults,
  setFavorite,
  setRecipeCategory,
  setRecipeFavorite,
  setReferenceFoodSource,
  setSavedMealFavorite,
  getEntry,
  quickAdd,
  updateEntry,
  updateNutritionPrefs,
  updateQuickAdd,
  updateSavedMealItem,
} from '@/db/repos/nutrition';
import { exportBackup, restoreBackup } from '@/db/repos/backup';
import { ensureSingletons } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';
import { blankFoodValues, evaluateFoodForm, valuesFromFood } from '@/features/nutrition/foodFormValues';
import { isLiquidFood, unitOptions } from '@/core/nutrition/servings';

const n = (p: Partial<Nutrients>): Nutrients => ({ ...EMPTY_NUTRIENTS, ...p });
const REFS: ReferenceFood[] = [
  { id: 'usda-egg00001', name: 'Egg, whole, raw, fresh', category: 'eggs', per100g: n({ kcal: 143, protein: 12.6, fat: 9.5 }), servings: [{ label: '1 large', grams: 50 }], state: 'raw' },
  {
    id: 'usda-oats0001',
    name: 'Cereals, oats, regular and quick, not fortified, dry',
    category: 'grains_pasta',
    per100g: n({ kcal: 379, protein: 13.2, carbs: 67.7, fat: 6.5, fiber: 10.1 }),
    servings: [{ label: '1 cup', grams: 81 }],
  },
  { id: 'usda-banana01', name: 'Bananas, raw', category: 'fruits', per100g: n({ kcal: 89, protein: 1.1, carbs: 22.8, fat: 0.3, fiber: 2.6 }), servings: [{ label: '1 medium', grams: 118 }], state: 'raw' },
];
const [EGG, OATS, BANANA] = REFS.map((r) => r.id);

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
const day = (k: number) => `2026-11-${String(10 + k).padStart(2, '0')}`;

describe('last logged amount (NU-3)', () => {
  it('returns the most recent amount per food', () => {
    logFood({ foodId: EGG, date: day(1), meal: 'breakfast', quantity: 2, unit: '1 large' });
    logFood({ foodId: EGG, date: day(2), meal: 'breakfast', quantity: 3, unit: '1 large' });
    logFood({ foodId: OATS, date: day(2), meal: 'breakfast', quantity: 60, unit: 'g' });
    const last = lastPortions([EGG, OATS, BANANA]);
    expect(last.get(EGG)).toMatchObject({ quantity: 3, unit: '1 large', grams: 150 });
    expect(last.get(OATS)).toMatchObject({ quantity: 60, unit: 'g', grams: 60 });
    expect(last.has(BANANA)).toBe(false);
  });
});

describe('frequent foods (NU-10)', () => {
  it('ranks foods by the number of days they were logged, per meal', () => {
    for (let i = 1; i <= 4; i++) logFood({ foodId: OATS, date: day(i), meal: 'breakfast', quantity: 60, unit: 'g' });
    for (let i = 1; i <= 2; i++) logFood({ foodId: EGG, date: day(i), meal: 'breakfast', quantity: 2, unit: '1 large' });
    // Three entries on one day count as one day: not frequent.
    for (let i = 0; i < 3; i++) logFood({ foodId: BANANA, date: day(1), meal: 'snack', quantity: 1, unit: '1 medium' });
    const all = frequentFoods({ to: D });
    expect(all.map((f) => [f.food.id, f.days])).toEqual([
      [OATS, 4],
      [EGG, 2],
    ]);
    expect(frequentFoods({ to: D, meal: 'snack' })).toEqual([]);
    // The Frequent tab (last 60 days up to today) shows the same order.
    if (D >= addDays(today(), -60)) expect(searchFoodHits('', 'frequent').map((f) => f.id)).toEqual([OATS, EGG]);
  });

  it('leaves deleted foods out', () => {
    const id = saveFood({ name: 'Overnight oats', servings: [{ label: '1 jar', grams: 300, default: true }], per100: n({ kcal: 150 }) });
    for (let i = 1; i <= 3; i++) logFood({ foodId: id, date: day(i), meal: 'breakfast', quantity: 1, unit: '1 jar' });
    expect(frequentFoods({ to: D }).map((f) => f.food.id)).toEqual([id]);
    deleteFood(id);
    expect(frequentFoods({ to: D })).toEqual([]);
    restoreFood(id);
    expect(frequentFoods({ to: D }).map((f) => f.food.id)).toEqual([id]);
    expect(getFood(id)?.name).toBe('Overnight oats');
  });
});

describe('typo-tolerant search over stored foods (NU-1)', () => {
  it('finds a custom food through a typo and reports the correction', () => {
    saveFood({ name: 'Protein pancakes', servings: [{ label: '1 stack', grams: 200, default: true }], per100: n({ kcal: 220, protein: 20 }) });
    const r = searchFoodResults('protien pancakes', 'mine');
    expect(r.foods.map((f) => f.name)).toEqual(['Protein pancakes']);
    expect(r.corrected).toBe('protein pancakes');
  });

  it('splits a typed amount from the query', () => {
    const r = searchFoodResults('2 eggs', 'all');
    expect(r.amount).toMatchObject({ quantity: 2, unit: null });
    expect(r.foods[0]?.id).toBe(EGG);
  });
});

describe('saved meals (NU-9, NU-16)', () => {
  function meal() {
    const a = logFood({ foodId: EGG, date: D, meal: 'breakfast', quantity: 2, unit: '1 large' });
    const b = logFood({ foodId: OATS, date: D, meal: 'breakfast', quantity: 60, unit: 'g' });
    return createSavedMeal(
      'Usual breakfast',
      entriesFor(D).filter((e) => [a, b].includes(e.id)),
    ).id;
  }

  it('logs the whole meal scaled', () => {
    const id = meal();
    const ids = logSavedMeal(id, '2026-11-21', 'breakfast', 1.5);
    const logged = entriesFor('2026-11-21');
    expect(ids).toHaveLength(2);
    expect(logged.find((e) => e.foodId === EGG)).toMatchObject({ quantity: 3, unit: '1 large', grams: 150 });
    expect(logged.find((e) => e.foodId === OATS)).toMatchObject({ quantity: 90, grams: 90 });
  });

  it('edits one item’s amount', () => {
    const id = meal();
    const egg = getSavedMeal(id)!.items.find((i) => i.foodId === EGG)!;
    updateSavedMealItem(egg.id, 4);
    expect(getSavedMeal(id)!.items.find((i) => i.id === egg.id)).toMatchObject({ quantity: 4, grams: 200 });
    expect(() => updateSavedMealItem(egg.id, 0)).toThrow();
  });

  it('removing an item or the whole meal can be undone', () => {
    const id = meal();
    const first = getSavedMeal(id)!.items[0];
    removeSavedMealItem(first.id);
    expect(getSavedMeal(id)!.items).toHaveLength(1);
    restoreSavedMealItem(first.id);
    expect(getSavedMeal(id)!.items).toHaveLength(2);
    const del = deleteSavedMeal(id);
    expect(listSavedMeals()).toEqual([]);
    restoreSavedMeal(del);
    expect(getSavedMeal(id)!.items).toHaveLength(2);
  });

  it('lists favourites first', () => {
    const a = meal();
    const b = createSavedMeal('Snack', entriesFor(D).slice(0, 1)).id;
    setSavedMealFavorite(a, true);
    expect(listSavedMeals().map((m) => [m.id, m.favorite])).toEqual([
      [a, true],
      [b, false],
    ]);
  });
});

describe('recipes (NU-18, NU-16)', () => {
  const recipe = () =>
    saveRecipe({
      name: 'Banana oat bake',
      servings: 4,
      category: 'breakfast',
      ingredients: [
        { foodId: OATS, quantity: 200, unit: 'g' },
        { foodId: BANANA, quantity: 2, unit: '1 medium' },
      ],
    });

  it('keeps a category and a favourite in sync with the recipe’s food', () => {
    const id = recipe();
    expect(getRecipe(id)).toMatchObject({ category: 'breakfast', favorite: false });
    setRecipeFavorite(id, true);
    expect(listRecipes()[0]).toMatchObject({ id, favorite: true, category: 'breakfast' });
    expect(getFood(recipeFoodId(id)!)!.favorite).toBe(true);
    // Starring the recipe's food in search stars the recipe too.
    setFavorite(recipeFoodId(id)!, false);
    expect(getRecipe(id)!.favorite).toBe(false);
    setRecipeCategory(id, 'snack');
    expect(getRecipe(id)!.category).toBe('snack');
    // Saving without a category keeps the one set; the editor's star is saved with the recipe.
    saveRecipe({ id, name: 'Banana oat bake', servings: 4, ingredients: getRecipe(id)!.ingredients });
    expect(getRecipe(id)!.category).toBe('snack');
    saveRecipe({ id, name: 'Banana oat bake', servings: 4, favorite: true, ingredients: getRecipe(id)!.ingredients });
    expect(getRecipe(id)!.favorite).toBe(true);
    expect(getFood(recipeFoodId(id)!)!.favorite).toBe(true);
  });

  it('deleting a recipe can be undone with its ingredients and food', () => {
    const id = recipe();
    const foodId = recipeFoodId(id)!;
    const d = deleteRecipe(id);
    expect(getRecipe(id)).toBeNull();
    restoreRecipe(d);
    expect(getRecipe(id)!.ingredients).toHaveLength(2);
    expect(getFood(foodId)).not.toBeNull();
  });
});

describe('fiber visibility (NU-19)', () => {
  it('defaults on and is remembered', () => {
    expect(getNutritionPrefs().showFiber).toBe(true);
    updateNutritionPrefs({ showFiber: false });
    expect(getNutritionPrefs().showFiber).toBe(false);
  });
});

describe('custom foods in ml (NU-23)', () => {
  it('stores an ml serving at 1 g per ml, offers ml, and edits back in ml', () => {
    const v = blankFoodValues({ name: 'Iced coffee', servingLabel: '1 bottle', servingGrams: 250, servingUnit: 'ml' });
    v.nutrients.kcal = 120;
    const r = evaluateFoodForm(v);
    expect(r.input!.servings).toEqual([{ label: '1 bottle (250 ml)', grams: 250, default: true }]);
    const id = saveFood({ ...r.input!, source: 'custom' });
    const f = getFood(id)!;
    expect(isLiquidFood(f)).toBe(true);
    expect(unitOptions(f.servings, { liquid: true }).map((o) => o.unit)).toContain('ml');
    const back = valuesFromFood(f);
    expect(back).toMatchObject({ servingLabel: '1 bottle', servingGrams: 250, servingUnit: 'ml' });
  });

  it('grams stay grams', () => {
    const v = blankFoodValues({ name: 'Bar', servingLabel: '1 bar', servingGrams: 50 });
    v.nutrients.kcal = 200;
    expect(evaluateFoodForm(v).input!.servings).toEqual([{ label: '1 bar', grams: 50, default: true }]);
  });
});

describe('undo restores diary edits exactly (NU-16)', () => {
  it('an amount, unit or meal change', () => {
    const id = logFood({ foodId: EGG, date: D, meal: 'breakfast', quantity: 2, unit: '1 large' });
    const before = getEntry(id)!;
    updateEntry(id, { quantity: 150, unit: 'g', meal: 'lunch' });
    expect(getEntry(id)).toMatchObject({ grams: 150, meal: 'lunch' });
    updateEntry(id, { quantity: before.quantity, unit: before.unit, meal: before.meal });
    const after = getEntry(id)!;
    expect(after).toMatchObject({ quantity: 2, unit: '1 large', grams: 100, meal: 'breakfast' });
    expect(after.nutrients.kcal).toBeCloseTo(before.nutrients.kcal, 6);
  });

  it('a quick-add change', () => {
    const id = quickAdd({ date: D, meal: 'snack', name: 'Latte', kcal: 180, protein: 9 });
    const e = getEntry(id)!;
    updateQuickAdd(id, { name: 'Big latte', kcal: 260, protein: 13, meal: 'breakfast' });
    updateQuickAdd(id, { name: e.name, kcal: e.nutrients.kcal, protein: e.nutrients.protein, carbs: e.nutrients.carbs, fat: e.nutrients.fat, fiber: e.nutrients.fiber, isEstimate: e.isEstimate, meal: e.meal });
    expect(getEntry(id)).toMatchObject({ name: 'Latte', meal: 'snack', nutrients: { kcal: 180, protein: 9 } });
  });
});

describe('backup and restore keep the new daily-use data', () => {
  it('recipe category and star, saved meal star and the fiber setting survive a restore', () => {
    const rid = saveRecipe({ name: 'Oat bake', servings: 2, category: 'breakfast', favorite: true, ingredients: [{ foodId: OATS, quantity: 100, unit: 'g' }] });
    const a = logFood({ foodId: EGG, date: D, meal: 'breakfast', quantity: 2, unit: '1 large' });
    const mid = createSavedMeal('Eggs', entriesFor(D).filter((e) => e.id === a)).id;
    setSavedMealFavorite(mid, true);
    updateNutritionPrefs({ showFiber: false });
    const backup = JSON.parse(JSON.stringify(exportBackup()));
    const d = createSqlJsDb(SQL);
    migrate(d);
    setDb(d);
    ensureSingletons();
    restoreBackup(backup, { mode: 'replace' });
    expect(getRecipe(rid)).toMatchObject({ category: 'breakfast', favorite: true });
    expect(getSavedMeal(mid)!.favorite).toBe(true);
    expect(getNutritionPrefs().showFiber).toBe(false);
    expect(lastPortions([EGG]).get(EGG)).toMatchObject({ quantity: 2, unit: '1 large' });
  });
});
