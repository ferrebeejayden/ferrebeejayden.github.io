/**
 * Saved meals: a named group of foods + amounts created from a logged meal and logged
 * again in one tap. Items reference foods (current values are used when re-logging).
 */
import type { DayKey } from '@/core/dates';
import { gramsFor, scaleNutrients, sumNutrients } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS, type Nutrients } from '@/core/types';

import { batch, emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, now, placeholders, remove, removeWhere, update } from '../../helpers';
import { getFood } from './common';
import { entriesFor, getEntry, logFood, type FoodEntry } from './entries';

export interface SavedMealItem {
  id: string;
  foodId: string;
  name: string;
  quantity: number;
  unit: string;
  grams: number;
  nutrients: Nutrients;
}

export interface SavedMeal {
  id: string;
  name: string;
  notes: string | null;
  favorite: boolean;
  items: SavedMealItem[];
  totals: Nutrients;
}

interface MealRow {
  id: string;
  name: string;
  notes: string | null;
  favorite: number | null;
}

const mealOf = (r: MealRow, list: SavedMealItem[]): SavedMeal => ({ id: r.id, name: r.name, notes: r.notes, favorite: r.favorite === 1, items: list, totals: sumNutrients(list.map((i) => i.nutrients)) });

interface ItemRow {
  id: string;
  saved_meal_id: string;
  food_id: string;
  name: string;
  quantity: number;
  unit: string;
  grams: number;
  position: number;
}

function loadItems(mealIds: string[]): Map<string, SavedMealItem[]> {
  const out = new Map<string, SavedMealItem[]>();
  if (!mealIds.length) return out;
  const rows = db().all<ItemRow>(`SELECT * FROM saved_meal_items WHERE ${ALIVE} AND saved_meal_id IN (${placeholders(mealIds.length)}) ORDER BY position`, mealIds);
  for (const r of rows) {
    const food = getFood(r.food_id, { includeDeleted: true });
    const item: SavedMealItem = { id: r.id, foodId: r.food_id, name: food?.name ?? r.name, quantity: r.quantity, unit: r.unit, grams: r.grams, nutrients: food ? scaleNutrients(food.per100, r.grams) : { ...EMPTY_NUTRIENTS } };
    const list = out.get(r.saved_meal_id) ?? [];
    list.push(item);
    out.set(r.saved_meal_id, list);
  }
  return out;
}

/** Saved meals, favorites first, then the most recently logged or edited. */
export function listSavedMeals(): SavedMeal[] {
  const rows = db().all<MealRow>(`SELECT id, name, notes, favorite FROM saved_meals WHERE ${ALIVE} ORDER BY COALESCE(favorite, 0) DESC, updated_at DESC`);
  const items = loadItems(rows.map((r) => r.id));
  return rows.map((r) => mealOf(r, items.get(r.id) ?? []));
}

export function getSavedMeal(id: string): SavedMeal | null {
  const r = db().get<MealRow>(`SELECT id, name, notes, favorite FROM saved_meals WHERE id = ? AND ${ALIVE}`, [id]);
  if (!r) return null;
  return mealOf(r, loadItems([id]).get(id) ?? []);
}

export function setSavedMealFavorite(id: string, favorite: boolean): void {
  update('saved_meals', id, { favorite: favorite ? 1 : 0 });
}

/**
 * Creates a saved meal from log entries. Quick-add entries (no food) can't be re-logged
 * reliably and are skipped; `skipped` says how many.
 */
export function createSavedMeal(name: string, entries: readonly FoodEntry[]): { id: string; skipped: number } {
  const usable = entries.filter((e) => e.foodId && e.grams != null && e.grams > 0);
  const id = batch(() =>
    db().tx(() => {
      const mid = insert('saved_meals', { name: name.trim() || 'Saved meal' }, { emit: false });
      usable.forEach((e, position) => insert('saved_meal_items', { saved_meal_id: mid, food_id: e.foodId!, name: e.name, quantity: e.quantity, unit: e.unit, grams: e.grams!, position }, { emit: false }));
      emit(['saved_meals', 'saved_meal_items']);
      return mid;
    }),
  );
  return { id, skipped: entries.length - usable.length };
}

export function saveMealFromLog(date: DayKey, meal: string, name: string): { id: string; skipped: number } {
  return createSavedMeal(name, entriesFor(date, meal));
}

export function saveMealFromEntryIds(name: string, ids: readonly string[]): { id: string; skipped: number } {
  return createSavedMeal(name, ids.map(getEntry).filter((e): e is FoodEntry => !!e));
}

export function renameSavedMeal(id: string, name: string): void {
  if (name.trim()) update('saved_meals', id, { name: name.trim() });
}

/** Deletes a saved meal and its items. Returns what `restoreSavedMeal` needs to undo it. */
export function deleteSavedMeal(id: string): { id: string; itemIds: string[] } {
  const itemIds = db()
    .all<{ id: string }>(`SELECT id FROM saved_meal_items WHERE ${ALIVE} AND saved_meal_id = ?`, [id])
    .map((r) => r.id);
  db().tx(() => {
    remove('saved_meals', id, { emit: false });
    removeWhere('saved_meal_items', 'saved_meal_id = ?', [id], { emit: false });
  });
  emit(['saved_meals', 'saved_meal_items']);
  return { id, itemIds };
}

/** Undo for `deleteSavedMeal` (audit NU-16): the meal and exactly the items it had. */
export function restoreSavedMeal(r: { id: string; itemIds: readonly string[] }): void {
  const t = now();
  db().tx(() => {
    db().run('UPDATE saved_meals SET deleted_at = NULL, updated_at = ? WHERE id = ?', [t, r.id]);
    if (r.itemIds.length) db().run(`UPDATE saved_meal_items SET deleted_at = NULL, updated_at = ? WHERE id IN (${placeholders(r.itemIds.length)})`, [t, ...r.itemIds]);
  });
  emit(['saved_meals', 'saved_meal_items']);
}

export function removeSavedMealItem(itemId: string): void {
  remove('saved_meal_items', itemId);
}

/** Undo for `removeSavedMealItem`. */
export function restoreSavedMealItem(itemId: string): void {
  db().run('UPDATE saved_meal_items SET deleted_at = NULL, updated_at = ? WHERE id = ?', [now(), itemId]);
  emit('saved_meal_items');
}

/**
 * Changes one item's amount (audit NU-9). The unit must work for the food; a unit the food no
 * longer has keeps the item's grams per unit.
 */
export function updateSavedMealItem(itemId: string, quantity: number, unit?: string): void {
  if (!(quantity > 0)) throw new Error('Enter an amount greater than zero.');
  const r = db().get<ItemRow>(`SELECT * FROM saved_meal_items WHERE id = ? AND ${ALIVE}`, [itemId]);
  if (!r) return;
  const u = unit ?? r.unit;
  const food = getFood(r.food_id, { includeDeleted: true });
  const grams = (food ? gramsFor(quantity, u, food.servings) : null) ?? (u === r.unit && r.quantity > 0 ? (r.grams / r.quantity) * quantity : null);
  if (grams == null || !(grams > 0)) throw new Error(`“${u}” isn’t a unit for ${r.name}.`);
  update('saved_meal_items', itemId, { quantity, unit: u, grams: Math.round(grams * 100) / 100 });
}

/** Portions offered when logging a saved meal as a whole. */
export const SAVED_MEAL_SCALES = [0.5, 0.75, 1, 1.5, 2] as const;

/**
 * Logs every item of a saved meal, times `scale` (½ a meal, 1.5 meals…; audit NU-9). Returns
 * the new entry ids (for undo).
 */
export function logSavedMeal(id: string, date: DayKey, meal: string, scale = 1): string[] {
  const m = getSavedMeal(id);
  if (!m) return [];
  const f = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const q = (v: number) => Math.round(v * f * 100) / 100;
  const ids = batch(() =>
    db().tx(() => m.items.map((it) => logFood({ foodId: it.foodId, date, meal, quantity: q(it.quantity), unit: it.unit, fallbackGrams: it.grams * f, source: 'saved_meal' }))),
  );
  update('saved_meals', id, {}, { emit: true });
  return ids;
}
