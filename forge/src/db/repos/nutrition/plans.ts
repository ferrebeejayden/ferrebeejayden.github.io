/**
 * Meal plans (days × meals of foods/recipes), applying a plan day to the log, and the
 * grocery list generated from a plan (plus manual items).
 */
import { addDays, type DayKey } from '@/core/dates';
import { checkableDiets, dietConflicts, dishFindings, foodFindings as findingsOf, groupsFromTags, type DietFinding, type DietPrefs } from '@/core/nutrition/diet';
import { aggregateGrocery, groceryQuantityLabel, grocerySection, planGroceryLines, type FoodLike, type RecipeLike } from '@/core/nutrition/grocery';
import { describeGrams, multiplyNutrients, quantityLabel, scaleNutrients, sumNutrients } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS, type Nutrients } from '@/core/types';
import { trimNumber } from '@/core/units';

import { batch, emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, remove, removeWhere, update } from '../../helpers';
import { ensureFood, getFood, type Food } from './common';
import { logFood } from './entries';
import { getRecipe, recipeFoodId, type Recipe } from './recipes';

export interface MealPlan {
  id: string;
  name: string;
  startDate: DayKey | null;
  days: number;
  isTemplate: boolean;
  budget: number | null;
  notes: string | null;
}

export interface PlanItem {
  id: string;
  planId: string;
  dayIndex: number;
  meal: string;
  foodId: string | null;
  recipeId: string | null;
  name: string;
  servings: number;
  grams: number | null;
  nutrients: Nutrients;
  /** "2 medium (236 g)" / "1.5 servings". */
  amountLabel: string;
}

interface PlanRow {
  id: string;
  name: string;
  start_date: string | null;
  days: number;
  is_template: number;
  budget: number | null;
  notes: string | null;
}

interface PlanItemRow {
  id: string;
  plan_id: string;
  day_index: number;
  meal: string;
  food_id: string | null;
  recipe_id: string | null;
  name: string;
  servings: number;
  grams: number | null;
}

const PLAN_TABLES = ['meal_plans', 'meal_plan_items'] as const;

const mapPlan = (r: PlanRow): MealPlan => ({ id: r.id, name: r.name, startDate: r.start_date ?? null, days: r.days, isTemplate: !!r.is_template, budget: r.budget ?? null, notes: r.notes ?? null });

export const MAX_PLAN_DAYS = 28;

export function createPlan(i: { name: string; days?: number; startDate?: DayKey | null; isTemplate?: boolean }): string {
  return insert('meal_plans', { name: i.name.trim() || 'Meal plan', days: Math.min(MAX_PLAN_DAYS, Math.max(1, Math.round(i.days ?? 7))), start_date: i.startDate ?? null, is_template: i.isTemplate ? 1 : 0 });
}

export function updatePlan(id: string, patch: Partial<Pick<MealPlan, 'name' | 'days' | 'startDate' | 'isTemplate' | 'notes' | 'budget'>>): void {
  const row: Record<string, string | number | null> = {};
  if (patch.name !== undefined) row.name = patch.name.trim() || 'Meal plan';
  if (patch.days !== undefined) row.days = Math.min(MAX_PLAN_DAYS, Math.max(1, Math.round(patch.days)));
  if (patch.startDate !== undefined) row.start_date = patch.startDate;
  if (patch.isTemplate !== undefined) row.is_template = patch.isTemplate ? 1 : 0;
  if (patch.notes !== undefined) row.notes = patch.notes;
  if (patch.budget !== undefined) row.budget = patch.budget;
  update('meal_plans', id, row);
}

export function deletePlan(id: string): void {
  db().tx(() => {
    remove('meal_plans', id, { emit: false });
    removeWhere('meal_plan_items', 'plan_id = ?', [id], { emit: false });
  });
  emit(PLAN_TABLES);
}

function itemRows(planId: string): PlanItemRow[] {
  return db().all<PlanItemRow>(`SELECT * FROM meal_plan_items WHERE ${ALIVE} AND plan_id = ? ORDER BY day_index, created_at`, [planId]);
}

function resolveItems(rows: PlanItemRow[]): PlanItem[] {
  const recipes = new Map<string, Recipe | null>();
  const foods = new Map<string, Food | null>();
  return rows.map((r) => {
    let nutrients: Nutrients = { ...EMPTY_NUTRIENTS };
    let amountLabel = '';
    let name = r.name;
    if (r.recipe_id) {
      if (!recipes.has(r.recipe_id)) recipes.set(r.recipe_id, getRecipe(r.recipe_id));
      const rec = recipes.get(r.recipe_id);
      if (rec) {
        nutrients = multiplyNutrients(rec.nutrition.perServing, r.servings);
        name = rec.name;
      }
      amountLabel = `${trimNumber(r.servings, 2)} serving${r.servings === 1 ? '' : 's'}`;
    } else if (r.food_id) {
      if (!foods.has(r.food_id)) foods.set(r.food_id, getFood(r.food_id, { includeDeleted: true }));
      const f = foods.get(r.food_id);
      const g = r.grams ?? 0;
      if (f) {
        nutrients = scaleNutrients(f.per100, g);
        name = f.name;
      }
      amountLabel = describeGrams(g, f?.servings ?? []).label;
    }
    return { id: r.id, planId: r.plan_id, dayIndex: r.day_index, meal: r.meal, foodId: r.food_id, recipeId: r.recipe_id, name, servings: r.servings, grams: r.grams, nutrients, amountLabel };
  });
}

export function getPlan(id: string): (MealPlan & { items: PlanItem[] }) | null {
  const r = db().get<PlanRow>(`SELECT * FROM meal_plans WHERE id = ? AND ${ALIVE}`, [id]);
  if (!r) return null;
  return { ...mapPlan(r), items: resolveItems(itemRows(id)).filter((i) => i.dayIndex < r.days) };
}

/** Per-day totals (index = day). */
export function planDayTotals(plan: MealPlan & { items: PlanItem[] }): Nutrients[] {
  return Array.from({ length: plan.days }, (_, d) => sumNutrients(plan.items.filter((i) => i.dayIndex === d).map((i) => i.nutrients)));
}

export function listPlans(): (MealPlan & { itemCount: number; avgKcal: number })[] {
  return db()
    .all<PlanRow>(`SELECT * FROM meal_plans WHERE ${ALIVE} ORDER BY is_template DESC, updated_at DESC`)
    .map((r) => {
      const p = getPlan(r.id)!;
      const totals = planDayTotals(p);
      const planned = totals.filter((t) => t.kcal > 0);
      return { ...mapPlan(r), itemCount: p.items.length, avgKcal: planned.length ? planned.reduce((s, t) => s + t.kcal, 0) / planned.length : 0 };
    });
}

/**
 * Adds a food (grams) to a plan day. A recipe's food is stored as a recipe item with
 * servings = grams / serving weight, so the grocery list expands its ingredients.
 */
export function addPlanFood(i: { planId: string; dayIndex: number; meal: string; foodId: string; grams: number }): string {
  if (!(i.grams > 0)) throw new Error('Enter an amount greater than zero.');
  return db().tx(() => {
    const food = ensureFood(i.foodId, { emit: false });
    if (!food) throw new Error('Food not found.');
    if (food.recipeId) {
      const serving = food.servings.find((s) => s.default) ?? food.servings[0];
      return addPlanRecipe({ planId: i.planId, dayIndex: i.dayIndex, meal: i.meal, recipeId: food.recipeId, servings: serving ? Math.round((i.grams / serving.grams) * 100) / 100 : 1 });
    }
    const id = insert('meal_plan_items', { plan_id: i.planId, day_index: i.dayIndex, meal: i.meal, food_id: food.id, name: food.name, servings: 1, grams: Math.round(i.grams * 100) / 100 }, { emit: false });
    update('meal_plans', i.planId, {}, { emit: false });
    emit([...PLAN_TABLES, 'foods']);
    return id;
  });
}

export function addPlanRecipe(i: { planId: string; dayIndex: number; meal: string; recipeId: string; servings: number }): string {
  const rec = getRecipe(i.recipeId);
  if (!rec) throw new Error('Recipe not found.');
  const servings = i.servings > 0 ? i.servings : 1;
  const id = insert(
    'meal_plan_items',
    { plan_id: i.planId, day_index: i.dayIndex, meal: i.meal, recipe_id: rec.id, name: rec.name, servings, grams: Math.round(rec.nutrition.servingGrams * servings * 10) / 10 },
    { emit: false },
  );
  update('meal_plans', i.planId, {}, { emit: false });
  emit(PLAN_TABLES);
  return id;
}

export function updatePlanItem(id: string, patch: { grams?: number; servings?: number; dayIndex?: number; meal?: string }): void {
  const row: Record<string, string | number | null> = {};
  if (patch.grams != null && patch.grams > 0) row.grams = Math.round(patch.grams * 100) / 100;
  if (patch.servings != null && patch.servings > 0) row.servings = patch.servings;
  if (patch.dayIndex != null) row.day_index = patch.dayIndex;
  if (patch.meal) row.meal = patch.meal;
  update('meal_plan_items', id, row);
}

export const removePlanItem = (id: string) => remove('meal_plan_items', id);

/** Replaces day `to` with a copy of day `from`. Returns the number of items copied. */
export function copyPlanDay(planId: string, from: number, to: number): number {
  if (from === to) return 0;
  const src = itemRows(planId).filter((r) => r.day_index === from);
  db().tx(() => {
    removeWhere('meal_plan_items', 'plan_id = ? AND day_index = ?', [planId, to], { emit: false });
    for (const r of src) insert('meal_plan_items', { plan_id: planId, day_index: to, meal: r.meal, food_id: r.food_id, recipe_id: r.recipe_id, name: r.name, servings: r.servings, grams: r.grams }, { emit: false });
  });
  emit(PLAN_TABLES);
  return src.length;
}

export function duplicatePlan(id: string, name?: string): string | null {
  const p = db().get<PlanRow>(`SELECT * FROM meal_plans WHERE id = ? AND ${ALIVE}`, [id]);
  if (!p) return null;
  const items = itemRows(id);
  const nid = db().tx(() => {
    const n = insert('meal_plans', { name: name ?? `${p.name} (copy)`, days: p.days, start_date: null, is_template: 0, budget: p.budget, notes: p.notes }, { emit: false });
    for (const r of items) insert('meal_plan_items', { plan_id: n, day_index: r.day_index, meal: r.meal, food_id: r.food_id, recipe_id: r.recipe_id, name: r.name, servings: r.servings, grams: r.grams }, { emit: false });
    return n;
  });
  emit(PLAN_TABLES);
  return nid;
}

/** The calendar date of a plan day, when the plan has a start date. */
export const planDate = (plan: Pick<MealPlan, 'startDate'>, dayIndex: number): DayKey | null => (plan.startDate ? addDays(plan.startDate, dayIndex) : null);

/** Logs every item of a plan day to `date`. Returns the new entry ids (for undo). */
export function applyPlanDay(planId: string, dayIndex: number, date: DayKey): string[] {
  const items = itemRows(planId).filter((r) => r.day_index === dayIndex);
  return batch(() =>
    db().tx(() => {
      const ids: string[] = [];
      for (const r of items) {
        if (r.recipe_id) {
          const fid = recipeFoodId(r.recipe_id);
          // An empty recipe has no serving to log.
          if (fid && getFood(fid)?.servings.length) ids.push(logFood({ foodId: fid, date, meal: r.meal, quantity: r.servings, unit: '1 serving', fallbackGrams: r.grams, source: 'plan' }));
        } else if (r.food_id && r.grams) {
          const food = getFood(r.food_id, { includeDeleted: true });
          const d = describeGrams(r.grams, food?.servings ?? []);
          ids.push(logFood({ foodId: r.food_id, date, meal: r.meal, quantity: d.quantity, unit: d.unit, fallbackGrams: r.grams, source: 'plan' }));
        }
      }
      return ids;
    }),
  );
}

// ───────────────────────── Grocery list ─────────────────────────

export interface GroceryItem {
  id: string;
  planId: string | null;
  name: string;
  quantity: number | null;
  unit: string | null;
  section: string;
  checked: boolean;
  foodId: string | null;
  /** "≈ 3 medium · 354 g", "2 cartons". */
  label: string;
  /** User-entered estimated price for this line, in their own currency. */
  estCost: number | null;
}

interface GroceryRow {
  id: string;
  plan_id: string | null;
  name: string;
  quantity: number | null;
  unit: string | null;
  category: string | null;
  checked: number;
  food_id: string | null;
  est_cost: number | null;
}

/**
 * (Re)builds the generated part of the grocery list for a plan: aggregates grams per food
 * across all days (recipes expanded). Manual items are untouched; check marks survive
 * regeneration for foods still on the list. Returns the number of generated items.
 */
export function generateGroceryList(planId: string): number {
  const plan = getPlan(planId);
  if (!plan) return 0;
  const recipes = new Map<string, RecipeLike>();
  const foods = new Map<string, FoodLike>();
  for (const it of plan.items) {
    if (it.recipeId && !recipes.has(it.recipeId)) {
      const r = getRecipe(it.recipeId);
      if (r) recipes.set(r.id, { servings: r.servings, ingredients: r.ingredients.map((x) => ({ foodId: x.foodId, name: x.name, grams: x.grams })) });
    }
  }
  const foodIds = new Set<string>();
  for (const it of plan.items) if (it.foodId) foodIds.add(it.foodId);
  for (const r of recipes.values()) for (const x of r.ingredients) foodIds.add(x.foodId);
  for (const id of foodIds) {
    const f = getFood(id, { includeDeleted: true });
    if (f) foods.set(id, { name: f.name, category: f.category });
  }
  const agg = aggregateGrocery(planGroceryLines(plan.items, recipes, foods));
  db().tx(() => {
    const old = db().all<{ food_id: string; checked: number; est_cost: number | null }>(`SELECT food_id, checked, est_cost FROM grocery_items WHERE ${ALIVE} AND plan_id = ? AND food_id IS NOT NULL`, [planId]);
    const checked = new Set(old.filter((o) => o.checked).map((o) => o.food_id));
    const cost = new Map(old.filter((o) => o.est_cost != null).map((o) => [o.food_id, o.est_cost]));
    removeWhere('grocery_items', 'plan_id = ? AND food_id IS NOT NULL', [planId], { emit: false });
    for (const a of agg)
      insert(
        'grocery_items',
        { plan_id: planId, name: a.name, quantity: a.grams, unit: 'g', category: a.section, checked: checked.has(a.foodId) ? 1 : 0, food_id: a.foodId, est_cost: cost.get(a.foodId) ?? null },
        { emit: false },
      );
  });
  emit('grocery_items');
  return agg.length;
}

export function listGrocery(): GroceryItem[] {
  const rows = db().all<GroceryRow>(`SELECT * FROM grocery_items WHERE ${ALIVE} ORDER BY checked, name COLLATE NOCASE`);
  const servings = new Map<string, Food | null>();
  return rows.map((r) => {
    let label = '';
    if (r.unit === 'g' && r.quantity != null) {
      if (r.food_id && !servings.has(r.food_id)) servings.set(r.food_id, getFood(r.food_id, { includeDeleted: true }));
      label = groceryQuantityLabel(r.quantity, (r.food_id && servings.get(r.food_id)?.servings) || []);
    } else if (r.quantity != null) label = quantityLabel(r.quantity, r.unit || 'pcs').replace(/ pcs$/, '');
    else if (r.unit) label = r.unit;
    return { id: r.id, planId: r.plan_id, name: r.name, quantity: r.quantity, unit: r.unit, section: grocerySection(r.category), checked: !!r.checked, foodId: r.food_id, label, estCost: r.est_cost ?? null };
  });
}

export function addGroceryItem(i: { name: string; quantity?: number | null; unit?: string | null; category?: string | null }): string {
  const name = i.name.trim();
  if (!name) throw new Error('Name the item.');
  return insert('grocery_items', { name, quantity: i.quantity ?? null, unit: i.unit?.trim() || null, category: i.category ?? 'Other', checked: 0 });
}

export function setGroceryChecked(id: string, checked: boolean): void {
  update('grocery_items', id, { checked: checked ? 1 : 0 });
}

export const removeGroceryItem = (id: string) => remove('grocery_items', id);

export function setGroceryCost(id: string, cost: number | null): void {
  if (cost != null && (!Number.isFinite(cost) || cost < 0 || cost > 100000)) throw new Error('Enter a price between 0 and 100,000.');
  update('grocery_items', id, { est_cost: cost == null ? null : Math.round(cost * 100) / 100 });
}

export interface GroceryCost {
  total: number;
  priced: number;
  items: number;
  /** Budget of the plan the list was built from (when it's a single plan with a budget). */
  budget: number | null;
  planId: string | null;
}

/** Estimated cost of the list against its plan's budget. Unpriced items are counted, not guessed. */
export function groceryCost(items: GroceryItem[]): GroceryCost {
  const priced = items.filter((i) => i.estCost != null);
  const plans = [...new Set(items.map((i) => i.planId).filter((x): x is string => !!x))];
  const plan = plans.length === 1 ? getPlan(plans[0]) : null;
  return { total: priced.reduce((a, i) => a + (i.estCost ?? 0), 0), priced: priced.length, items: items.length, budget: plan?.budget ?? null, planId: plan?.id ?? null };
}

export function clearCheckedGrocery(): number {
  const n = db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM grocery_items WHERE ${ALIVE} AND checked = 1`)?.n ?? 0;
  removeWhere('grocery_items', 'checked = 1', []);
  return n;
}

export function clearGrocery(): void {
  removeWhere('grocery_items', '1 = 1', []);
}

// ───────────────────────── Dietary fit ─────────────────────────

const shortName = (n: string) => (n.length <= 40 ? n : n.split(',').slice(0, 2).join(','));
const dietFood = (f: Pick<Food, 'name' | 'category' | 'per100' | 'facts'>) => ({ name: f.name, category: f.category, carbs: f.per100.carbs, facts: f.facts });

/** Diets from the user's profile that a food may break (any evidence; the UI says which). */
export function foodDietConflicts(f: Pick<Food, 'name' | 'category' | 'per100'> & { facts?: Food['facts'] }, diets: string[]): string[] {
  return dietConflicts(dietFood({ ...f, facts: f.facts ?? null }), diets);
}

/** What a food's data (verified) and name (guess) say about the user's diets and allergies. */
export function foodFindings(f: Pick<Food, 'name' | 'category' | 'per100' | 'facts' | 'recipeId'>, prefs: DietPrefs): DietFinding[] {
  if (f.recipeId) return recipeFindings(f.recipeId, prefs);
  return findingsOf(dietFood(f), prefs);
}

/** A recipe: its ingredients' data and names, plus the user's tags on the recipe. */
export function recipeFindings(recipeId: string, prefs: DietPrefs, recipe: Recipe | null = getRecipe(recipeId)): DietFinding[] {
  if (!recipe) return [];
  const parts = recipe.ingredients.map((x) => {
    const f = x.foodId ? getFood(x.foodId, { includeDeleted: true }) : null;
    return { name: f?.name ?? x.name, label: shortName(f?.name ?? x.name), category: f?.category ?? null, facts: f?.facts ?? null };
  });
  return dishFindings(parts, prefs, { name: recipe.name, tags: groupsFromTags(recipe.tags), carbsPer100: recipe.nutrition.per100g.carbs });
}

export function planItemFindings(it: Pick<PlanItem, 'foodId' | 'recipeId' | 'name' | 'grams' | 'nutrients'>, prefs: DietPrefs): DietFinding[] {
  if (it.recipeId) return recipeFindings(it.recipeId, prefs);
  const f = it.foodId ? getFood(it.foodId, { includeDeleted: true }) : null;
  return f ? findingsOf(dietFood(f), prefs) : findingsOf({ name: it.name }, prefs);
}

export function planItemDietConflicts(it: Pick<PlanItem, 'foodId' | 'recipeId' | 'name' | 'grams' | 'nutrients'>, diets: string[]): string[] {
  const d = checkableDiets(diets);
  if (!d.length) return [];
  const f = planItemFindings(it, { diets: d });
  return d.filter((x) => f.some((y) => y.concerns.includes(x)));
}
