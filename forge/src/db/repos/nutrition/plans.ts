/**
 * Meal plans (days × meals of foods/recipes), applying a plan day to the log, and the
 * grocery list generated from a plan (plus manual items).
 *
 * 1.6: a plan has a number of people (`meal_plans.prefs_json`); portions stay per person and
 * the grocery list multiplies. Items can be leftovers (`prep_day_index` = the day they are
 * cooked). Grocery lines are purchase amounts: raw weights, minus the pantry, in whole
 * packages when the person entered a package size, priced only from prices they entered.
 */
import { addDays, type DayKey } from '@/core/dates';
import { checkableDiets, dietConflicts, dishFindings, foodFindings as findingsOf, groupsFromTags, type DietFinding, type DietPrefs } from '@/core/nutrition/diet';
import {
  aggregatePurchase,
  costTotals,
  groceryQuantityLabel,
  grocerySection,
  lineCost,
  pantryCover,
  planGroceryLines,
  toPurchaseLines,
  type CookedSource,
  type CostStatus,
  type CostTotals,
  type FoodLike,
  type RawLookup,
  type RecipeLike,
} from '@/core/nutrition/grocery';
import { isCurrencyCode } from '@/core/nutrition/plannerPrefs';
import { isPackUnit, rawIndex, type PackSize } from '@/core/nutrition/purchase';
import { describeGrams, multiplyNutrients, quantityLabel, scaleNutrients, sumNutrients } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS, type Nutrients } from '@/core/types';
import { trimNumber } from '@/core/units';

import { batch, emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, json, parseJson, remove, removeWhere, update } from '../../helpers';
import { ensureFood, getFood, referenceFoods, type Food } from './common';
import { logFood } from './entries';
import { pantryByFood } from './pantry';
import { addPrice, deletePricesFor, lastPrices } from './prices';
import { getRecipe, recipeFoodId, type Recipe } from './recipes';

export interface MealPlan {
  id: string;
  name: string;
  startDate: DayKey | null;
  days: number;
  isTemplate: boolean;
  budget: number | null;
  notes: string | null;
  /** People the grocery list feeds (portions are per person). */
  people: number;
  /** Set when the plan came from the generator. */
  generated: { seed: number; at: number } | null;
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
  /** Leftovers: the plan day it is cooked on (null = cooked the day it's eaten). */
  prepDayIndex: number | null;
}

interface PlanRow {
  id: string;
  name: string;
  start_date: string | null;
  days: number;
  is_template: number;
  budget: number | null;
  notes: string | null;
  prefs_json?: string | null;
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
  prep_day_index?: number | null;
}

const PLAN_TABLES = ['meal_plans', 'meal_plan_items'] as const;

export const MAX_PLAN_PEOPLE = 12;

/** `meal_plans.prefs_json`: `{ people, generated: { seed, at } }`. Unknown keys are kept on write. */
export function parsePlanPrefs(raw: string | null | undefined): { people: number; generated: MealPlan['generated']; rest: Record<string, unknown> } {
  const v = parseJson<unknown>(raw ?? null, null);
  const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const n = typeof o.people === 'number' && Number.isFinite(o.people) ? Math.round(o.people) : 1;
  const g = o.generated && typeof o.generated === 'object' ? (o.generated as Record<string, unknown>) : null;
  const generated = g && typeof g.seed === 'number' ? { seed: g.seed, at: typeof g.at === 'number' ? g.at : 0 } : null;
  return { people: Math.min(MAX_PLAN_PEOPLE, Math.max(1, n)), generated, rest: o };
}

const mapPlan = (r: PlanRow): MealPlan => {
  const pp = parsePlanPrefs(r.prefs_json);
  return { id: r.id, name: r.name, startDate: r.start_date ?? null, days: r.days, isTemplate: !!r.is_template, budget: r.budget ?? null, notes: r.notes ?? null, people: pp.people, generated: pp.generated };
};

export const MAX_PLAN_DAYS = 28;

export function createPlan(i: { name: string; days?: number; startDate?: DayKey | null; isTemplate?: boolean }): string {
  return insert('meal_plans', { name: i.name.trim() || 'Meal plan', days: Math.min(MAX_PLAN_DAYS, Math.max(1, Math.round(i.days ?? 7))), start_date: i.startDate ?? null, is_template: i.isTemplate ? 1 : 0 });
}

export function updatePlan(id: string, patch: Partial<Pick<MealPlan, 'name' | 'days' | 'startDate' | 'isTemplate' | 'notes' | 'budget' | 'people'>>): void {
  const row: Record<string, string | number | null> = {};
  if (patch.people !== undefined) {
    const cur = db().get<{ prefs_json: string | null }>('SELECT prefs_json FROM meal_plans WHERE id = ?', [id]);
    const pp = parsePlanPrefs(cur?.prefs_json);
    row.prefs_json = json({ ...pp.rest, people: Math.min(MAX_PLAN_PEOPLE, Math.max(1, Math.round(patch.people))) });
  }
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
    return {
      id: r.id,
      planId: r.plan_id,
      dayIndex: r.day_index,
      meal: r.meal,
      foodId: r.food_id,
      recipeId: r.recipe_id,
      name,
      servings: r.servings,
      grams: r.grams,
      nutrients,
      amountLabel,
      prepDayIndex: r.prep_day_index != null && r.prep_day_index !== r.day_index ? r.prep_day_index : null,
    };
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
    const n = insert('meal_plans', { name: name ?? `${p.name} (copy)`, days: p.days, start_date: null, is_template: 0, budget: p.budget, notes: p.notes, prefs_json: p.prefs_json ?? null }, { emit: false });
    for (const r of items)
      insert(
        'meal_plan_items',
        { plan_id: n, day_index: r.day_index, meal: r.meal, food_id: r.food_id, recipe_id: r.recipe_id, name: r.name, servings: r.servings, grams: r.grams, prep_day_index: r.prep_day_index ?? null },
        { emit: false },
      );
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

/** `grocery_items.package_json` for generated lines (1.6). */
interface LineDetails {
  v: 1;
  /** Package size and price per package from the last price the person entered. */
  pack: PackSize | null;
  packs: number | null;
  price: number | null;
  currency: string | null;
  status: CostStatus;
  /** Grams needed before the pantry. */
  need: number | null;
  cooked: CookedSource[];
  cookedOnly: boolean;
  /** Pantry amounts that can't be compared with grams ("1 l"). */
  pantryUnconverted: string[];
  /** est_cost was typed on the line (not worked out from a food price). */
  manual?: boolean;
}

function parseDetails(raw: string | null | undefined): LineDetails | null {
  const v = parseJson<Partial<LineDetails> | null>(raw ?? null, null);
  if (!v || typeof v !== 'object' || v.v !== 1) return null;
  const pack = v.pack && typeof v.pack.qty === 'number' && v.pack.qty > 0 && isPackUnit(v.pack.unit) ? { qty: v.pack.qty, unit: v.pack.unit } : null;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  return {
    v: 1,
    pack,
    packs: num(v.packs),
    price: num(v.price),
    currency: isCurrencyCode(v.currency) ? v.currency : null,
    status: v.status === 'priced' || v.status === 'no_conversion' || v.status === 'nothing_to_buy' ? v.status : 'no_price',
    need: num(v.need),
    cooked: Array.isArray(v.cooked) ? v.cooked.filter((c): c is CookedSource => !!c && typeof c.foodId === 'string' && typeof c.grams === 'number') : [],
    cookedOnly: v.cookedOnly === true,
    pantryUnconverted: Array.isArray(v.pantryUnconverted) ? v.pantryUnconverted.filter((x): x is string => typeof x === 'string') : [],
    manual: v.manual === true,
  };
}

export interface GroceryItem {
  id: string;
  planId: string | null;
  name: string;
  /** Generated lines: grams to buy (after the pantry). */
  quantity: number | null;
  unit: string | null;
  section: string;
  checked: boolean;
  foodId: string | null;
  /** "≈ 3 medium · 354 g", "2 cartons". */
  label: string;
  /** Cost of the line from prices the person entered, in `currency`. */
  estCost: number | null;
  currency: string | null;
  /** Grams the pantry covers. */
  pantryQty: number | null;
  /** Grams needed before the pantry. */
  needGrams: number | null;
  pack: PackSize | null;
  packs: number | null;
  pricePerPack: number | null;
  costStatus: CostStatus | null;
  /** Cooked plan amounts this raw amount was worked out from (approximate). */
  cooked: CookedSource[];
  /** A cooked food with no raw counterpart: the amount is a cooked weight. */
  cookedOnly: boolean;
  pantryUnconverted: string[];
  /** The pantry covers all of it: nothing to buy. */
  covered: boolean;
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
  package_json?: string | null;
  pantry_qty?: number | null;
}

/** Cooked food id → its raw counterpart in Forge's food data (null when there is none). */
export const rawLookup: RawLookup = (foodId) => {
  const m = rawIndex(referenceFoods()).get(foodId);
  if (!m) return null;
  const raw = getFood(m.rawId, { includeDeleted: true });
  return raw ? { ...m, name: raw.name, category: raw.category } : null;
};

function planFoods(items: readonly PlanItem[]): { recipes: Map<string, RecipeLike>; foods: Map<string, FoodLike & { state: Food['state'] }> } {
  const recipes = new Map<string, RecipeLike>();
  const foods = new Map<string, FoodLike & { state: Food['state'] }>();
  for (const it of items) {
    if (it.recipeId && !recipes.has(it.recipeId)) {
      const r = getRecipe(it.recipeId);
      if (r) recipes.set(r.id, { servings: r.servings, ingredients: r.ingredients.map((x) => ({ foodId: x.foodId, name: x.name, grams: x.grams })) });
    }
  }
  const foodIds = new Set<string>();
  for (const it of items) if (it.foodId) foodIds.add(it.foodId);
  for (const r of recipes.values()) for (const x of r.ingredients) foodIds.add(x.foodId);
  for (const id of foodIds) {
    const f = getFood(id, { includeDeleted: true });
    if (f) foods.set(id, { name: f.name, category: f.category, state: f.state });
  }
  return { recipes, foods };
}

/** Raw purchase grams per food for some plan items (× people). */
export function purchaseNeeds(items: readonly PlanItem[], people = 1) {
  const { recipes, foods } = planFoods(items);
  return aggregatePurchase(
    toPurchaseLines(planGroceryLines(items, recipes, foods, people), rawLookup, (id) => foods.get(id)?.state === 'cooked'),
  );
}

function priceLine(buyGrams: number, foodId: string, price: { price: number; pack: PackSize | null; currency: string | null }) {
  const food = getFood(foodId, { includeDeleted: true });
  return lineCost(buyGrams, price, food?.servings ?? []);
}

/**
 * (Re)builds the generated part of the grocery list for a plan: raw purchase grams per food
 * across all days (recipes expanded, × people), minus the pantry, priced from the last price
 * entered for each food. Manual items are untouched; check marks and prices typed on a line
 * survive regeneration for foods still on the list. Returns the number of generated items.
 */
export function generateGroceryList(planId: string): number {
  const plan = getPlan(planId);
  if (!plan) return 0;
  const agg = purchaseNeeds(plan.items, plan.people);
  const pantry = pantryByFood();
  const prices = lastPrices(agg.map((a) => a.foodId));
  db().tx(() => {
    const old = db().all<{ food_id: string; checked: number; est_cost: number | null; package_json: string | null }>(
      `SELECT food_id, checked, est_cost, package_json FROM grocery_items WHERE ${ALIVE} AND plan_id = ? AND food_id IS NOT NULL`,
      [planId],
    );
    const checked = new Set(old.filter((o) => o.checked).map((o) => o.food_id));
    // A price typed on a line in 1.5 (or on a line without a remembered food price) is kept.
    const typed = new Map(
      old
        .filter((o) => o.est_cost != null && (parseDetails(o.package_json)?.manual ?? o.package_json == null))
        .map((o) => [o.food_id, { cost: o.est_cost as number, currency: parseDetails(o.package_json)?.currency ?? null }]),
    );
    removeWhere('grocery_items', 'plan_id = ? AND food_id IS NOT NULL', [planId], { emit: false });
    for (const a of agg) {
      const have = pantry.get(a.foodId);
      const cover = pantryCover(a.grams, have?.grams);
      const p = prices.get(a.foodId);
      let cost: number | null = null;
      let details: LineDetails = {
        v: 1,
        pack: p?.pack ?? null,
        packs: null,
        price: p?.price ?? null,
        currency: p?.currency ?? null,
        status: cover.buy > 0 ? 'no_price' : 'nothing_to_buy',
        need: a.grams,
        cooked: a.cooked,
        cookedOnly: a.cookedOnly,
        pantryUnconverted: (have?.unconverted ?? []).map((u) => `${u.quantity ?? ''} ${u.unit ?? ''}`.trim()),
      };
      if (p) {
        const lc = priceLine(cover.buy, a.foodId, p);
        cost = lc.cost;
        details = { ...details, packs: lc.packs, status: lc.status };
      } else if (typed.has(a.foodId) && cover.buy > 0) {
        const t = typed.get(a.foodId)!;
        cost = t.cost;
        details = { ...details, status: 'priced', currency: t.currency, manual: true };
      }
      insert(
        'grocery_items',
        {
          plan_id: planId,
          name: a.name,
          quantity: cover.buy,
          unit: 'g',
          category: a.section,
          checked: checked.has(a.foodId) ? 1 : 0,
          food_id: a.foodId,
          est_cost: cost,
          package_json: json(details),
          pantry_qty: cover.fromPantry > 0 ? cover.fromPantry : null,
        },
        { emit: false },
      );
    }
  });
  emit('grocery_items');
  return agg.length;
}

export function listGrocery(): GroceryItem[] {
  const rows = db().all<GroceryRow>(`SELECT * FROM grocery_items WHERE ${ALIVE} ORDER BY checked, name COLLATE NOCASE`);
  const foods = new Map<string, Food | null>();
  return rows.map((r) => {
    const d = parseDetails(r.package_json);
    let label = '';
    if (r.unit === 'g' && r.quantity != null) {
      if (r.food_id && !foods.has(r.food_id)) foods.set(r.food_id, getFood(r.food_id, { includeDeleted: true }));
      label = r.quantity > 0 ? groceryQuantityLabel(r.quantity, (r.food_id && foods.get(r.food_id)?.servings) || []) : '';
    } else if (r.quantity != null) label = quantityLabel(r.quantity, r.unit || 'pcs').replace(/ pcs$/, '');
    else if (r.unit) label = r.unit;
    const pantryQty = r.pantry_qty != null && r.pantry_qty > 0 ? Number(r.pantry_qty) : null;
    return {
      id: r.id,
      planId: r.plan_id,
      name: r.name,
      quantity: r.quantity,
      unit: r.unit,
      section: grocerySection(r.category),
      checked: !!r.checked,
      foodId: r.food_id,
      label,
      estCost: r.est_cost ?? null,
      currency: d?.currency ?? null,
      pantryQty,
      needGrams: d?.need ?? null,
      pack: d?.pack ?? null,
      packs: d?.packs ?? null,
      pricePerPack: d?.pack ? d.price : null,
      costStatus: d?.status ?? (r.est_cost != null ? 'priced' : null),
      cooked: d?.cooked ?? [],
      cookedOnly: d?.cookedOnly ?? false,
      pantryUnconverted: d?.pantryUnconverted ?? [],
      covered: r.unit === 'g' && r.quantity != null && r.quantity <= 0 && pantryQty != null,
    };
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
export const restoreGroceryItem = (id: string) => update('grocery_items', id, { deleted_at: null });

/** A price typed on the line itself, for what the line buys (1.5 behaviour). */
export function setGroceryCost(id: string, cost: number | null): void {
  if (cost != null && (!Number.isFinite(cost) || cost < 0 || cost > 100000)) throw new Error('Enter a price between 0 and 100,000.');
  const r = db().get<GroceryRow>('SELECT * FROM grocery_items WHERE id = ?', [id]);
  const d = parseDetails(r?.package_json);
  update('grocery_items', id, { est_cost: cost == null ? null : Math.round(cost * 100) / 100, ...(d ? { package_json: json({ ...d, manual: cost != null, status: cost != null ? 'priced' : 'no_price' }) } : {}) });
}

export interface GroceryPriceInput {
  price: number;
  packQty?: number | null;
  packUnit?: string | null;
  currency?: string | null;
  store?: string | null;
}

/**
 * Sets the price on a line. For a food, the price is remembered (`food_prices`) and used for
 * every later list; with a package size the line is priced in whole packages. A line without
 * a food keeps the price on the line only.
 */
export function setGroceryPrice(id: string, p: GroceryPriceInput): void {
  const r = db().get<GroceryRow>(`SELECT * FROM grocery_items WHERE id = ? AND ${ALIVE}`, [id]);
  if (!r) return;
  const currency = p.currency ?? null;
  if (!r.food_id) {
    if (!Number.isFinite(p.price) || p.price < 0 || p.price > 100000) throw new Error('Enter a price between 0 and 100,000.');
    update('grocery_items', id, { est_cost: Math.round(p.price * 100) / 100, package_json: json({ v: 1, pack: null, packs: null, price: p.price, currency, status: 'priced', need: null, cooked: [], cookedOnly: false, pantryUnconverted: [], manual: true } satisfies LineDetails) });
    return;
  }
  db().tx(() => {
    addPrice({ foodId: r.food_id, name: r.name, price: p.price, packQty: p.packQty ?? null, packUnit: p.packUnit ?? null, currency, store: p.store ?? null }, { emit: false });
    repriceRows([r]);
  });
  emit(['grocery_items', 'food_prices']);
}

/** Forgets the remembered price of the line's food (or clears a typed price) and unprices the line. */
export function clearGroceryPrice(id: string): void {
  const r = db().get<GroceryRow>(`SELECT * FROM grocery_items WHERE id = ? AND ${ALIVE}`, [id]);
  if (!r) return;
  db().tx(() => {
    if (r.food_id) deletePricesFor(r.food_id);
    const d = parseDetails(r.package_json);
    update('grocery_items', id, { est_cost: null, ...(d ? { package_json: json({ ...d, pack: null, packs: null, price: null, manual: false, status: (r.quantity ?? 0) > 0 ? 'no_price' : 'nothing_to_buy' }) } : {}) }, { emit: false });
  });
  emit(['grocery_items', 'food_prices']);
}

function repriceRows(rows: readonly GroceryRow[]): void {
  const ids = [...new Set(rows.map((r) => r.food_id).filter((x): x is string => !!x))];
  const prices = lastPrices(ids);
  for (const r of rows) {
    if (!r.food_id || r.unit !== 'g') continue;
    const p = prices.get(r.food_id);
    const d = parseDetails(r.package_json) ?? { v: 1 as const, pack: null, packs: null, price: null, currency: null, status: 'no_price' as CostStatus, need: r.quantity, cooked: [], cookedOnly: false, pantryUnconverted: [] };
    if (!p) {
      if (d.price != null && !d.manual) update('grocery_items', r.id, { est_cost: null, package_json: json({ ...d, pack: null, packs: null, price: null, status: (r.quantity ?? 0) > 0 ? 'no_price' : 'nothing_to_buy' }) }, { emit: false });
      continue;
    }
    const lc = priceLine(r.quantity ?? 0, r.food_id, p);
    update('grocery_items', r.id, { est_cost: lc.cost, package_json: json({ ...d, pack: p.pack, packs: lc.packs, price: p.price, currency: p.currency, status: lc.status, manual: false }) }, { emit: false });
  }
}

/** Re-prices generated lines from the latest remembered prices (after prices are edited). */
export function repriceGrocery(): void {
  const rows = db().all<GroceryRow>(`SELECT * FROM grocery_items WHERE ${ALIVE} AND food_id IS NOT NULL`);
  db().tx(() => repriceRows(rows));
  emit('grocery_items');
}

export interface GroceryCost extends CostTotals {
  items: number;
  /** Budget of the plan the list was built from (when it's a single plan with a budget). */
  budget: number | null;
  planId: string | null;
  /** Lines the pantry covers completely. */
  covered: number;
}

/** Cost of what's left to buy against its plan's budget. Unpriced items are counted, not guessed. */
export function groceryCost(items: GroceryItem[], currency: string | null = null): GroceryCost {
  const plans = [...new Set(items.map((i) => i.planId).filter((x): x is string => !!x))];
  const plan = plans.length === 1 ? getPlan(plans[0]) : null;
  const totals = costTotals(
    items.map((i) => ({ cost: i.estCost, currency: i.currency, toBuy: !i.covered })),
    currency,
  );
  return { ...totals, items: items.length, budget: plan?.budget ?? null, planId: plan?.id ?? null, covered: items.filter((i) => i.covered).length };
}

/** Plans (other than `planId`) that still have generated lines on the grocery list, with their names. */
export function otherGroceryPlans(planId: string | null): { id: string; name: string }[] {
  return db().all<{ id: string; name: string }>(
    `SELECT DISTINCT p.id, p.name FROM grocery_items g JOIN meal_plans p ON p.id = g.plan_id WHERE g.deleted_at IS NULL AND g.food_id IS NOT NULL AND g.plan_id IS NOT NULL AND g.plan_id != ? ORDER BY p.name COLLATE NOCASE`,
    [planId ?? ''],
  );
}

/** Removes lines generated from plans other than `planId` (items added by hand stay). */
export function clearOtherGeneratedGrocery(planId: string): void {
  removeWhere('grocery_items', 'plan_id IS NOT NULL AND plan_id != ? AND food_id IS NOT NULL', [planId]);
}

export function clearCheckedGrocery(): number {
  const n = db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM grocery_items WHERE ${ALIVE} AND checked = 1`)?.n ?? 0;
  removeWhere('grocery_items', 'checked = 1', []);
  return n;
}

export function clearGrocery(): void {
  removeWhere('grocery_items', '1 = 1', []);
}

/**
 * Raw ingredient grams cooked on a plan day (× people): its own meals plus leftovers cooked
 * that day for later. Used to offer taking them out of the pantry.
 */
export function planDayIngredients(planId: string, dayIndex: number): { foodId: string; name: string; grams: number }[] {
  const plan = getPlan(planId);
  if (!plan) return [];
  const items = plan.items.filter((i) => (i.prepDayIndex ?? i.dayIndex) === dayIndex);
  return purchaseNeeds(items, plan.people).map((a) => ({ foodId: a.foodId, name: a.name, grams: a.grams }));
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
