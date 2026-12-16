/**
 * Recipes: ingredients (raw weights), servings and optional cooked batch weight. Each
 * recipe owns a food row (source 'recipe', recipe_id) holding per-100 g cooked values and
 * a "1 serving" unit, so a recipe is searched and logged like any other food.
 */
import { recipeNutrition, type RecipeNutrition } from '@/core/nutrition/recipe';
import { gramsFor, scaleNutrients, type Serving } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS, type Nutrients } from '@/core/types';

import { batch, emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, json, now, placeholders, remove, removeWhere, update } from '../../helpers';
import { jsonStrings } from '../../jsonShape';
import { ensureFood, getFood, mapFood, nutrientColumns, type FoodRow } from './common';

export interface RecipeIngredient {
  id: string;
  foodId: string;
  name: string;
  quantity: number;
  unit: string;
  grams: number;
  per100: Nutrients;
  nutrients: Nutrients;
  position: number;
}

/**
 * Recipe categories (audit NU-18), stored as these words in `recipes.category` so the meal
 * planner can read which meals a recipe suits. Other stored words are kept and shown as typed.
 */
export const RECIPE_CATEGORIES = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'main', label: 'Main' },
  { value: 'meal prep', label: 'Meal prep' },
  { value: 'side', label: 'Side' },
  { value: 'snack', label: 'Snack' },
  { value: 'dessert', label: 'Dessert' },
  { value: 'drink', label: 'Drink' },
] as const;

export const recipeCategoryLabel = (c: string | null | undefined): string | null => (!c ? null : (RECIPE_CATEGORIES.find((x) => x.value === c)?.label ?? c.charAt(0).toUpperCase() + c.slice(1)));

export interface Recipe {
  id: string;
  name: string;
  /** One of RECIPE_CATEGORIES (or a word from another build), null = none. */
  category: string | null;
  favorite: boolean;
  servings: number;
  cookedWeightG: number | null;
  prepMin: number | null;
  cookMin: number | null;
  instructions: string | null;
  notes: string | null;
  tags: string[];
  foodId: string | null;
  ingredients: RecipeIngredient[];
  nutrition: RecipeNutrition;
}

export interface RecipeSummary {
  id: string;
  name: string;
  category: string | null;
  favorite: boolean;
  servings: number;
  foodId: string | null;
  ingredientCount: number;
  perServing: Nutrients;
  servingGrams: number;
}

export interface RecipeInput {
  id?: string;
  name: string;
  /** undefined keeps the stored category; null clears it. */
  category?: string | null;
  /** undefined keeps the stored star. */
  favorite?: boolean;
  servings: number;
  cookedWeightG?: number | null;
  prepMin?: number | null;
  cookMin?: number | null;
  instructions?: string | null;
  notes?: string | null;
  tags?: string[];
  ingredients: { foodId: string; quantity: number; unit: string; grams?: number | null }[];
}

interface RecipeRow {
  id: string;
  name: string;
  category?: string | null;
  favorite?: number | null;
  servings: number;
  cooked_weight_g: number | null;
  prep_min: number | null;
  cook_min: number | null;
  instructions: string | null;
  tags_json: string;
  food_id: string | null;
  notes: string | null;
}

interface IngredientRow {
  id: string;
  recipe_id: string;
  food_id: string;
  name: string;
  quantity: number;
  unit: string;
  grams: number;
  position: number;
}

function loadIngredients(recipeIds: string[]): Map<string, RecipeIngredient[]> {
  const out = new Map<string, RecipeIngredient[]>();
  if (!recipeIds.length) return out;
  const rows = db().all<IngredientRow>(`SELECT * FROM recipe_ingredients WHERE ${ALIVE} AND recipe_id IN (${placeholders(recipeIds.length)}) ORDER BY position`, recipeIds);
  const foodIds = [...new Set(rows.map((r) => r.food_id))];
  const foods = new Map<string, Nutrients>();
  if (foodIds.length) {
    for (const f of db().all<FoodRow>(`SELECT * FROM foods WHERE id IN (${placeholders(foodIds.length)})`, foodIds)) foods.set(f.id, mapFood(f).per100);
  }
  for (const r of rows) {
    const per100 = foods.get(r.food_id) ?? getFood(r.food_id)?.per100 ?? { ...EMPTY_NUTRIENTS };
    const list = out.get(r.recipe_id) ?? [];
    list.push({ id: r.id, foodId: r.food_id, name: r.name, quantity: r.quantity, unit: r.unit, grams: r.grams, per100, nutrients: scaleNutrients(per100, r.grams), position: r.position });
    out.set(r.recipe_id, list);
  }
  return out;
}

/**
 * A recipe is a favorite when starred in the recipe list or on its food: both write both flags
 * (see `setRecipeFavorite` and foods' `setFavorite`); recipes starred before 1.6 only had the food's.
 */
function favoriteOf(r: RecipeRow, foodFavorites: ReadonlySet<string>): boolean {
  if (r.favorite != null) return r.favorite === 1;
  return !!r.food_id && foodFavorites.has(r.food_id);
}

function foodFavorites(rows: readonly RecipeRow[]): Set<string> {
  const ids = rows.filter((r) => r.favorite == null && r.food_id).map((r) => r.food_id!);
  if (!ids.length) return new Set();
  return new Set(
    db()
      .all<{ id: string }>(`SELECT id FROM foods WHERE favorite = 1 AND id IN (${placeholders(ids.length)})`, ids)
      .map((x) => x.id),
  );
}

function mapRecipe(r: RecipeRow, ingredients: RecipeIngredient[], favs: ReadonlySet<string> = foodFavorites([r])): Recipe {
  return {
    id: r.id,
    name: r.name,
    category: r.category ?? null,
    favorite: favoriteOf(r, favs),
    servings: r.servings,
    cookedWeightG: r.cooked_weight_g ?? null,
    prepMin: r.prep_min ?? null,
    cookMin: r.cook_min ?? null,
    instructions: r.instructions ?? null,
    notes: r.notes ?? null,
    tags: jsonStrings(r.tags_json),
    foodId: r.food_id ?? null,
    ingredients,
    nutrition: recipeNutrition(ingredients, r.servings, r.cooked_weight_g),
  };
}

export function getRecipe(id: string): Recipe | null {
  const r = db().get<RecipeRow>(`SELECT * FROM recipes WHERE id = ? AND ${ALIVE}`, [id]);
  if (!r) return null;
  return mapRecipe(r, loadIngredients([id]).get(id) ?? []);
}

export function listRecipes(): RecipeSummary[] {
  const rows = db().all<RecipeRow>(`SELECT * FROM recipes WHERE ${ALIVE} ORDER BY name COLLATE NOCASE`);
  const ings = loadIngredients(rows.map((r) => r.id));
  const favs = foodFavorites(rows);
  return rows.map((r) => {
    const rec = mapRecipe(r, ings.get(r.id) ?? [], favs);
    return {
      id: r.id,
      name: r.name,
      category: rec.category,
      favorite: rec.favorite,
      servings: r.servings,
      foodId: r.food_id,
      ingredientCount: rec.ingredients.length,
      perServing: rec.nutrition.perServing,
      servingGrams: rec.nutrition.servingGrams,
    };
  });
}

/** Stars or un-stars a recipe, and its food, so search's Favorites agrees (audit NU-18). */
export function setRecipeFavorite(id: string, favorite: boolean): void {
  db().tx(() => {
    const r = db().get<{ food_id: string | null }>('SELECT food_id FROM recipes WHERE id = ?', [id]);
    if (!r) return;
    update('recipes', id, { favorite: favorite ? 1 : 0 }, { emit: false });
    if (r.food_id && db().get('SELECT id FROM foods WHERE id = ?', [r.food_id])) update('foods', r.food_id, { favorite: favorite ? 1 : 0 }, { emit: false });
  });
  emit(['recipes', 'foods']);
}

export function setRecipeCategory(id: string, category: string | null): void {
  update('recipes', id, { category: category?.trim() || null });
}

/** Servings offered when logging the recipe food. */
function recipeServings(n: RecipeNutrition): Serving[] {
  if (!(n.servingGrams > 0)) return [];
  const s: Serving[] = [{ label: '1 serving', grams: Math.round(n.servingGrams * 10) / 10, default: true }];
  if (n.servings > 1 && n.yieldGrams > 0) s.push({ label: `Whole recipe (${Math.round(n.servings * 10) / 10} servings)`, grams: Math.round(n.yieldGrams * 10) / 10 });
  return s;
}

/** Writes the recipe's food row from current ingredient values. Returns the food id. */
export function syncRecipeFood(recipeId: string, opts: { emit?: boolean } = {}): string | null {
  const rec = getRecipe(recipeId);
  if (!rec) return null;
  const row = {
    name: rec.name,
    source: 'recipe',
    recipe_id: rec.id,
    category: 'prepared_meals',
    state: rec.cookedWeightG ? 'cooked' : null,
    servings_json: json(recipeServings(rec.nutrition)),
    ...nutrientColumns(rec.nutrition.per100g),
  };
  let foodId = rec.foodId;
  const existing = foodId ? db().get<{ id: string }>('SELECT id FROM foods WHERE id = ?', [foodId]) : undefined;
  if (foodId && existing) update('foods', foodId, { ...row, deleted_at: null }, { emit: false });
  else {
    foodId = insert('foods', row, { emit: false });
    update('recipes', rec.id, { food_id: foodId }, { emit: false });
  }
  if (opts.emit !== false) emit(['foods', 'recipes']);
  return foodId;
}

/** Re-computes every recipe that uses `foodId` (after the food was edited). */
export function refreshRecipesUsing(foodId: string): void {
  const ids = db().all<{ recipe_id: string }>(`SELECT DISTINCT i.recipe_id FROM recipe_ingredients i JOIN recipes r ON r.id = i.recipe_id WHERE i.food_id = ? AND i.${ALIVE} AND r.${ALIVE}`, [foodId]);
  for (const { recipe_id } of ids) syncRecipeFood(recipe_id, { emit: false });
  if (ids.length) emit(['foods', 'recipes']);
}

export function saveRecipe(i: RecipeInput): string {
  const name = i.name.trim() || 'Untitled recipe';
  const servings = i.servings > 0 ? i.servings : 1;
  return batch(() =>
    db().tx(() => {
      const fields = {
        name,
        servings,
        cooked_weight_g: i.cookedWeightG != null && i.cookedWeightG > 0 ? i.cookedWeightG : null,
        prep_min: i.prepMin ?? null,
        cook_min: i.cookMin ?? null,
        instructions: i.instructions?.trim() || null,
        notes: i.notes?.trim() || null,
        tags_json: json(i.tags ?? []),
        ...(i.category !== undefined ? { category: i.category?.trim() || null } : {}),
      };
      let id = i.id;
      if (id && db().get('SELECT id FROM recipes WHERE id = ?', [id])) {
        update('recipes', id, fields, { emit: false });
        removeWhere('recipe_ingredients', 'recipe_id = ?', [id], { emit: false });
      } else id = insert('recipes', { ...(id ? { id } : {}), ...fields }, { emit: false });
      i.ingredients.forEach((ing, position) => {
        const food = ensureFood(ing.foodId, { emit: false });
        if (!food) return;
        const grams = gramsFor(ing.quantity, ing.unit, food.servings) ?? ing.grams ?? null;
        if (grams == null || !(grams > 0)) return;
        insert('recipe_ingredients', { recipe_id: id, food_id: food.id, name: food.name, quantity: ing.quantity, unit: ing.unit, grams: Math.round(grams * 100) / 100, position }, { emit: false });
      });
      const foodId = syncRecipeFood(id, { emit: false });
      if (i.favorite !== undefined) {
        update('recipes', id, { favorite: i.favorite ? 1 : 0 }, { emit: false });
        if (foodId) update('foods', foodId, { favorite: i.favorite ? 1 : 0 }, { emit: false });
      }
      emit(['recipes', 'recipe_ingredients', 'foods']);
      return id;
    }),
  );
}

export interface DeletedRecipe {
  id: string;
  ingredientIds: string[];
  foodId: string | null;
}

/**
 * Soft-deletes the recipe and hides its food from search (logged entries keep their snapshot).
 * Returns what `restoreRecipe` needs to undo it.
 */
export function deleteRecipe(id: string): DeletedRecipe {
  let out: DeletedRecipe = { id, ingredientIds: [], foodId: null };
  db().tx(() => {
    const r = db().get<{ food_id: string | null }>('SELECT food_id FROM recipes WHERE id = ?', [id]);
    const ingredientIds = db()
      .all<{ id: string }>(`SELECT id FROM recipe_ingredients WHERE ${ALIVE} AND recipe_id = ?`, [id])
      .map((x) => x.id);
    const foodAlive = !!r?.food_id && !!db().get(`SELECT id FROM foods WHERE id = ? AND ${ALIVE}`, [r.food_id]);
    remove('recipes', id, { emit: false });
    removeWhere('recipe_ingredients', 'recipe_id = ?', [id], { emit: false });
    if (r?.food_id) remove('foods', r.food_id, { emit: false });
    out = { id, ingredientIds, foodId: foodAlive ? r!.food_id : null };
  });
  emit(['recipes', 'recipe_ingredients', 'foods']);
  return out;
}

/** Undo for `deleteRecipe` (audit NU-16): the recipe, its ingredients and its food come back. */
export function restoreRecipe(d: DeletedRecipe): void {
  const t = now();
  db().tx(() => {
    db().run('UPDATE recipes SET deleted_at = NULL, updated_at = ? WHERE id = ?', [t, d.id]);
    if (d.ingredientIds.length) db().run(`UPDATE recipe_ingredients SET deleted_at = NULL, updated_at = ? WHERE id IN (${placeholders(d.ingredientIds.length)})`, [t, ...d.ingredientIds]);
    if (d.foodId) db().run('UPDATE foods SET deleted_at = NULL, updated_at = ? WHERE id = ?', [t, d.foodId]);
  });
  emit(['recipes', 'recipe_ingredients', 'foods']);
}

export function duplicateRecipe(id: string): string | null {
  const r = getRecipe(id);
  if (!r) return null;
  return saveRecipe({
    name: `${r.name} (copy)`,
    category: r.category,
    servings: r.servings,
    cookedWeightG: r.cookedWeightG,
    prepMin: r.prepMin,
    cookMin: r.cookMin,
    instructions: r.instructions,
    notes: r.notes,
    tags: r.tags,
    ingredients: r.ingredients.map((x) => ({ foodId: x.foodId, quantity: x.quantity, unit: x.unit, grams: x.grams })),
  });
}

/** The recipe's food id (creating the food row if needed) for logging. */
export function recipeFoodId(recipeId: string): string | null {
  const r = db().get<{ food_id: string | null }>(`SELECT food_id FROM recipes WHERE id = ? AND ${ALIVE}`, [recipeId]);
  if (!r) return null;
  if (r.food_id && db().get(`SELECT id FROM foods WHERE id = ? AND ${ALIVE}`, [r.food_id])) return r.food_id;
  return syncRecipeFood(recipeId);
}
