/**
 * Food log. Every entry snapshots name, brand, grams and nutrients at log time, so editing
 * or deleting a food later never rewrites history. Quick-add entries have no food_id.
 */
import { addDays, range, type DayKey } from '@/core/dates';
import type { DayIntake } from '@/core/nutrition/adherence';
import { gramsFor, kcalFromMacros, multiplyNutrients, scaleNutrients, sumNutrients } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS, type Nutrients } from '@/core/types';

import { batch, emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, now, placeholders, remove, update } from '../../helpers';
import { ensureFood, fin, getFood, nutrientColumns, nutrientsFromRow, recordFoodUse, type NutrientColumns } from './common';
import { mealName, mealSlots } from './slots';

export type EntrySource = 'search' | 'barcode' | 'quick' | 'copy' | 'saved_meal' | 'plan' | 'recipe';

export interface FoodEntry {
  id: string;
  date: DayKey;
  meal: string;
  foodId: string | null;
  name: string;
  brand: string | null;
  quantity: number;
  unit: string;
  grams: number | null;
  nutrients: Nutrients;
  source: string;
  isEstimate: boolean;
  loggedAt: number;
  notes: string | null;
}

interface EntryRow extends NutrientColumns {
  id: string;
  date: string;
  meal: string;
  food_id: string | null;
  name: string;
  brand: string | null;
  quantity: number;
  unit: string;
  grams: number | null;
  source: string;
  is_estimate: number;
  logged_at: number;
  notes: string | null;
}

const ENTRY_TABLES = ['food_entries', 'foods'] as const;

function mapEntry(r: EntryRow): FoodEntry {
  return {
    id: r.id,
    date: r.date,
    meal: r.meal,
    foodId: r.food_id ?? null,
    name: r.name,
    brand: r.brand ?? null,
    quantity: Number(r.quantity),
    unit: r.unit,
    grams: r.grams ?? null,
    nutrients: nutrientsFromRow(r),
    source: r.source,
    isEstimate: !!r.is_estimate,
    loggedAt: r.logged_at,
    notes: r.notes ?? null,
  };
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export function getEntry(id: string): FoodEntry | null {
  const r = db().get<EntryRow>(`SELECT * FROM food_entries WHERE id = ? AND ${ALIVE}`, [id]);
  return r ? mapEntry(r) : null;
}

export function entriesFor(date: DayKey, meal?: string): FoodEntry[] {
  const rows = meal
    ? db().all<EntryRow>(`SELECT * FROM food_entries WHERE ${ALIVE} AND date = ? AND meal = ? ORDER BY logged_at, created_at`, [date, meal])
    : db().all<EntryRow>(`SELECT * FROM food_entries WHERE ${ALIVE} AND date = ? ORDER BY logged_at, created_at`, [date]);
  return rows.map(mapEntry);
}

export interface LogFoodInput {
  foodId: string;
  date: DayKey;
  meal: string;
  quantity: number;
  unit: string;
  source?: EntrySource;
  notes?: string | null;
  at?: number;
  /** Used when `unit` is no longer one of the food's servings (e.g. a saved meal item). */
  fallbackGrams?: number | null;
}

/** Logs a food: quantity × unit → grams → nutrient snapshot. Returns the entry id. */
export function logFood(i: LogFoodInput): string {
  if (!(i.quantity > 0)) throw new Error('Enter an amount greater than zero.');
  return db().tx(() => {
    const food = ensureFood(i.foodId, { emit: false });
    if (!food) throw new Error('Food not found.');
    let quantity = i.quantity;
    let unit = i.unit;
    let grams = gramsFor(quantity, unit, food.servings);
    if (grams == null && i.fallbackGrams != null && i.fallbackGrams > 0) {
      grams = i.fallbackGrams;
      quantity = r2(i.fallbackGrams);
      unit = 'g';
    }
    if (grams == null) throw new Error(`“${unit}” isn’t a unit for ${food.name}.`);
    const n = scaleNutrients(food.per100, grams);
    const at = i.at ?? now();
    const id = insert(
      'food_entries',
      {
        date: i.date,
        meal: i.meal,
        food_id: food.id,
        name: food.name,
        brand: food.brand,
        quantity,
        unit,
        grams: r2(grams),
        ...nutrientColumns(n),
        source: i.source ?? (food.recipeId ? 'recipe' : 'search'),
        is_estimate: 0,
        logged_at: at,
        notes: i.notes ?? null,
      },
      { emit: false },
    );
    recordFoodUse(food.id, at);
    emit(ENTRY_TABLES);
    return id;
  });
}

export interface EntryPatch {
  quantity?: number;
  unit?: string;
  meal?: string;
  date?: DayKey;
  notes?: string | null;
}

/**
 * Edits an entry. Amount changes rescale the entry's own snapshot (nutrients per gram as
 * logged), never the food's current values — so editing a food later can't leak into
 * past days, and re-sizing a past entry keeps the values it was logged with.
 */
export function updateEntry(id: string, patch: EntryPatch): void {
  const e = getEntry(id);
  if (!e) return;
  const row: Record<string, string | number | null> = {};
  if (patch.meal) row.meal = patch.meal;
  if (patch.date) row.date = patch.date;
  if (patch.notes !== undefined) row.notes = patch.notes;
  if (patch.quantity != null || patch.unit != null) {
    const q = patch.quantity ?? e.quantity;
    const unit = patch.unit ?? e.unit;
    if (!(q > 0)) throw new Error('Enter an amount greater than zero.');
    let n: Nutrients;
    let grams: number | null = null;
    if (e.grams != null && e.grams > 0) {
      if (unit === e.unit && e.quantity > 0) grams = (e.grams / e.quantity) * q;
      else {
        const food = e.foodId ? getFood(e.foodId, { includeDeleted: true }) : null;
        grams = gramsFor(q, unit, food?.servings ?? []);
      }
      if (grams == null) throw new Error(`“${unit}” isn’t a unit for ${e.name}.`);
      n = multiplyNutrients(e.nutrients, grams / e.grams);
    } else {
      n = multiplyNutrients(e.nutrients, e.quantity > 0 ? q / e.quantity : 1);
    }
    Object.assign(row, { quantity: q, unit, grams: grams == null ? null : r2(grams) }, nutrientColumns(n));
  }
  update('food_entries', id, row);
}

export const moveEntry = (id: string, to: { date?: DayKey; meal?: string }) => updateEntry(id, to);

export function deleteEntry(id: string): void {
  remove('food_entries', id);
}

export function deleteEntries(ids: readonly string[]): void {
  if (!ids.length) return;
  const t = now();
  db().run(`UPDATE food_entries SET deleted_at = ?, updated_at = ? WHERE id IN (${placeholders(ids.length)})`, [t, t, ...ids]);
  emit('food_entries');
}

/** Undo for deletes. */
export function restoreEntries(ids: readonly string[]): void {
  if (!ids.length) return;
  db().run(`UPDATE food_entries SET deleted_at = NULL, updated_at = ? WHERE id IN (${placeholders(ids.length)})`, [now(), ...ids]);
  emit('food_entries');
}

export interface QuickAddInput {
  date: DayKey;
  meal: string;
  name?: string | null;
  kcal?: number | null;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
  fiber?: number | null;
  /** Restaurant guesses, AI estimates etc. Shown with an "Est." label. */
  isEstimate?: boolean;
  notes?: string | null;
}

function quickNutrients(i: Pick<QuickAddInput, 'kcal' | 'protein' | 'carbs' | 'fat' | 'fiber'>): Nutrients {
  const protein = fin(i.protein);
  const carbs = fin(i.carbs);
  const fat = fin(i.fat);
  const kcal = fin(i.kcal) || kcalFromMacros(protein, carbs, fat);
  return { ...EMPTY_NUTRIENTS, kcal, protein, carbs, fat, fiber: fin(i.fiber) };
}

/** Logs calories/macros without a food. kcal defaults to 4/4/9 from macros when omitted. */
export function quickAdd(i: QuickAddInput): string {
  const n = quickNutrients(i);
  if (!(n.kcal > 0)) throw new Error('Enter calories or at least one macro.');
  return insert('food_entries', {
    date: i.date,
    meal: i.meal,
    food_id: null,
    name: i.name?.trim() || 'Quick add',
    quantity: 1,
    unit: 'serving',
    grams: null,
    ...nutrientColumns(n),
    source: 'quick',
    is_estimate: i.isEstimate ? 1 : 0,
    logged_at: now(),
    notes: i.notes ?? null,
  });
}

/**
 * Edits a quick add. A field left out keeps its value; a field given as null is cleared, so
 * clearing the calories works them out from the macros again (as when the entry was added).
 */
export function updateQuickAdd(id: string, i: Partial<QuickAddInput>): void {
  const e = getEntry(id);
  if (!e) return;
  const pick = (v: number | null | undefined, was: number) => (v === undefined ? was : v);
  const n = quickNutrients({
    kcal: pick(i.kcal, e.nutrients.kcal),
    protein: pick(i.protein, e.nutrients.protein),
    carbs: pick(i.carbs, e.nutrients.carbs),
    fat: pick(i.fat, e.nutrients.fat),
    fiber: pick(i.fiber, e.nutrients.fiber),
  });
  if (!(n.kcal > 0)) throw new Error('Enter calories or at least one macro.');
  update('food_entries', id, {
    ...nutrientColumns({ ...e.nutrients, ...n }),
    name: i.name !== undefined ? i.name?.trim() || 'Quick add' : e.name,
    date: i.date ?? e.date,
    meal: i.meal ?? e.meal,
    is_estimate: i.isEstimate !== undefined ? (i.isEstimate ? 1 : 0) : e.isEstimate ? 1 : 0,
    notes: i.notes !== undefined ? i.notes : e.notes,
  });
}

// ───────────────────────── Copying ─────────────────────────

function cloneEntries(src: FoodEntry[], toDate: DayKey, toMeal?: string): string[] {
  if (!src.length) return [];
  return batch(() =>
    db().tx(() => {
      const t = now();
      const ids = src.map((e, k) => {
        const id = insert(
          'food_entries',
          {
            date: toDate,
            meal: toMeal ?? e.meal,
            food_id: e.foodId,
            name: e.name,
            brand: e.brand,
            quantity: e.quantity,
            unit: e.unit,
            grams: e.grams,
            ...nutrientColumns(e.nutrients),
            source: 'copy',
            is_estimate: e.isEstimate ? 1 : 0,
            logged_at: t + k,
            notes: e.notes,
          },
          { emit: false },
        );
        if (e.foodId) recordFoodUse(e.foodId, t);
        return id;
      });
      emit(ENTRY_TABLES);
      return ids;
    }),
  );
}

/** Copies entries (keeping their snapshots). Returns the new entry ids (for undo). */
export function copyEntries(ids: readonly string[], toDate: DayKey, toMeal?: string): string[] {
  if (!ids.length) return [];
  const rows = db().all<EntryRow>(`SELECT * FROM food_entries WHERE ${ALIVE} AND id IN (${placeholders(ids.length)}) ORDER BY logged_at, created_at`, [...ids]);
  return cloneEntries(rows.map(mapEntry), toDate, toMeal);
}

export function copyMeal(fromDate: DayKey, fromMeal: string, toDate: DayKey, toMeal: string = fromMeal): string[] {
  return cloneEntries(entriesFor(fromDate, fromMeal), toDate, toMeal);
}

export function copyDay(fromDate: DayKey, toDate: DayKey): string[] {
  return cloneEntries(entriesFor(fromDate), toDate);
}

// ───────────────────────── Repeating a meal ─────────────────────────

/** What a meal held the last time it was logged, offered to repeat into an empty meal. */
export interface MealRepeat {
  meal: string;
  /** The last day before the viewed one on which the meal had entries. */
  fromDate: DayKey;
  entries: number;
  nutrients: Nutrients;
  /** The entries' names, in the order they were logged. */
  names: string[];
}

/** How far back repeating looks for a meal's last entries. */
export const REPEAT_LOOKBACK_DAYS = 30;

/**
 * For each meal, what it held on the last day before `date` (within `days`) that it had
 * anything logged: usually yesterday, else the last day it was eaten (a weekday breakfast
 * skipped at the weekend). Meals with nothing in that window are absent.
 */
export function lastMeals(date: DayKey, days = REPEAT_LOOKBACK_DAYS): Map<string, MealRepeat> {
  const out = new Map<string, MealRepeat>();
  const rows = db().all<{ meal: string; d: string }>(`SELECT meal, MAX(date) AS d FROM food_entries WHERE ${ALIVE} AND date < ? AND date >= ? GROUP BY meal`, [date, addDays(date, -days)]);
  for (const r of rows) {
    const list = entriesFor(r.d, r.meal);
    if (!list.length) continue;
    out.set(r.meal, { meal: r.meal, fromDate: r.d, entries: list.length, nutrients: sumNutrients(list.map((e) => e.nutrients)), names: list.map((e) => e.name) });
  }
  return out;
}

/**
 * Fills `meal` on `date` with what it held the last time (see `lastMeals`). Returns the new
 * entry ids (for undo), or [] when there is nothing to repeat.
 */
export function repeatLastMeal(date: DayKey, meal: string, days = REPEAT_LOOKBACK_DAYS): string[] {
  const last = lastMeals(date, days).get(meal);
  return last ? copyMeal(last.fromDate, meal, date) : [];
}

// ───────────────────────── Totals ─────────────────────────

const SUMS = `COALESCE(SUM(kcal),0) AS kcal, COALESCE(SUM(protein),0) AS protein, COALESCE(SUM(carbs),0) AS carbs, COALESCE(SUM(fat),0) AS fat,
  COALESCE(SUM(fiber),0) AS fiber, COALESCE(SUM(sugar),0) AS sugar, COALESCE(SUM(sodium),0) AS sodium, COALESCE(SUM(sat_fat),0) AS sat_fat, COUNT(*) AS entries`;

/** Totals for a day (Home dashboard). */
export function dayTotals(date: DayKey): Nutrients & { entries: number } {
  const r = db().get<NutrientColumns & { entries: number }>(`SELECT ${SUMS} FROM food_entries WHERE ${ALIVE} AND date = ?`, [date]);
  return { ...nutrientsFromRow(r ?? {}), entries: Number(r?.entries ?? 0) };
}

export interface MealTotal {
  meal: string;
  label: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  entries: number;
}

/** Per-meal totals for a day in slot order (every slot, including empty ones). */
export function mealTotals(date: DayKey): MealTotal[] {
  const slots = mealSlots();
  const rows = db().all<NutrientColumns & { meal: string; entries: number }>(`SELECT meal, ${SUMS} FROM food_entries WHERE ${ALIVE} AND date = ? GROUP BY meal`, [date]);
  const by = new Map(rows.map((r) => [r.meal, r]));
  const mk = (meal: string, label: string): MealTotal => {
    const r = by.get(meal);
    const n = nutrientsFromRow(r ?? {});
    return { meal, label, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, entries: Number(r?.entries ?? 0) };
  };
  const out = slots.map((s) => mk(s.id, s.name));
  // Entries in a slot that was removed still count.
  for (const r of rows) if (!slots.some((s) => s.id === r.meal)) out.push(mk(r.meal, mealName(r.meal, slots)));
  return out;
}

/** One row per day in [from, to] (zeros for days with nothing logged). */
export function dailyTotals(from: DayKey, to: DayKey): DayIntake[] {
  const rows = db().all<NutrientColumns & { date: string; entries: number }>(`SELECT date, ${SUMS} FROM food_entries WHERE ${ALIVE} AND date >= ? AND date <= ? GROUP BY date`, [from, to]);
  const by = new Map(rows.map((r) => [r.date, r]));
  return range(from, to).map((date) => {
    const r = by.get(date);
    const n = nutrientsFromRow(r ?? {});
    return { date, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, fiber: n.fiber, entries: Number(r?.entries ?? 0) };
  });
}

/** Earliest logged day (for history ranges). */
export function firstLoggedDay(): DayKey | null {
  return db().get<{ d: string | null }>(`SELECT MIN(date) AS d FROM food_entries WHERE ${ALIVE}`)?.d ?? null;
}

// Day completion moved to ./days.ts (nutrition_days, 1.6); the barrel still exports
// completeDays / isDayComplete / setDayComplete / COMPLETE_DAYS_TABLE from there.
