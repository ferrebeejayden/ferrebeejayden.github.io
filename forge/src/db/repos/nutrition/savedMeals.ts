/**
 * Saved meals: a named group of foods + amounts created from a logged meal and logged
 * again in one tap. Items reference foods (current values are used when re-logging).
 */
import type { DayKey } from '@/core/dates';
import { scaleNutrients, sumNutrients } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS, type Nutrients } from '@/core/types';

import { batch, emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, placeholders, remove, removeWhere, update } from '../../helpers';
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
  items: SavedMealItem[];
  totals: Nutrients;
}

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

export function listSavedMeals(): SavedMeal[] {
  const rows = db().all<{ id: string; name: string; notes: string | null }>(`SELECT id, name, notes FROM saved_meals WHERE ${ALIVE} ORDER BY updated_at DESC`);
  const items = loadItems(rows.map((r) => r.id));
  return rows.map((r) => {
    const list = items.get(r.id) ?? [];
    return { ...r, items: list, totals: sumNutrients(list.map((i) => i.nutrients)) };
  });
}

export function getSavedMeal(id: string): SavedMeal | null {
  const r = db().get<{ id: string; name: string; notes: string | null }>(`SELECT id, name, notes FROM saved_meals WHERE id = ? AND ${ALIVE}`, [id]);
  if (!r) return null;
  const list = loadItems([id]).get(id) ?? [];
  return { ...r, items: list, totals: sumNutrients(list.map((i) => i.nutrients)) };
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

export function deleteSavedMeal(id: string): void {
  db().tx(() => {
    remove('saved_meals', id, { emit: false });
    removeWhere('saved_meal_items', 'saved_meal_id = ?', [id], { emit: false });
  });
  emit(['saved_meals', 'saved_meal_items']);
}

export function removeSavedMealItem(itemId: string): void {
  remove('saved_meal_items', itemId);
}

/** Logs every item of a saved meal. Returns the new entry ids (for undo). */
export function logSavedMeal(id: string, date: DayKey, meal: string): string[] {
  const m = getSavedMeal(id);
  if (!m) return [];
  const ids = batch(() =>
    db().tx(() => m.items.map((it) => logFood({ foodId: it.foodId, date, meal, quantity: it.quantity, unit: it.unit, fallbackGrams: it.grams, source: 'saved_meal' }))),
  );
  update('saved_meals', id, {}, { emit: true });
  return ids;
}
