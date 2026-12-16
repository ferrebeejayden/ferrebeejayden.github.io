/**
 * Food library: search over stored foods (recents, favourites, custom, scanned, recipes,
 * materialised USDA) plus the bundled reference set; custom food CRUD; favourites;
 * barcode lookup.
 */
import { addDays, today, type DayKey } from '@/core/dates';
import { barcodeVariants, cleanBarcode } from '@/core/nutrition/foodApis';
import { smartSearchFoods, type QueryAmount } from '@/core/nutrition/searchQuery';
import type { Serving } from '@/core/nutrition/servings';
import type { FoodFacts } from '@/core/nutrition/diet';
import type { Nutrients, ReferenceFood } from '@/core/types';
import { POPULAR_FOOD_IDS } from '@/data/foods';

import { batch, emit, tableVersion } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, json, placeholders, remove, update } from '../../helpers';
import { cleanServings, ensureFood, foodRow, mapFood, nutrientColumns, onReferenceSourceChange, referenceFood, referenceFoods, refToFood, type Food, type FoodRow, type FoodSource } from './common';
import { refreshRecipesUsing } from './recipes';

export type FoodTab = 'recent' | 'frequent' | 'favorites' | 'mine' | 'all';

export const FOOD_TABS: { value: FoodTab; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'recent', label: 'Recent' },
  { value: 'frequent', label: 'Frequent' },
  { value: 'favorites', label: 'Favorites' },
  { value: 'mine', label: 'Mine' },
];

const USER_SOURCES: FoodSource[] = ['custom', 'off', 'fdc', 'recipe'];

/** The columns search needs; full rows are only read for the results shown. */
interface LightRow {
  id: string;
  name: string;
  brand: string | null;
  source: FoodSource;
  favorite: number;
  last_used_at: number | null;
  updated_at: number;
}

interface Candidate {
  id: string;
  /** Search text: name plus brand as a trailing segment. */
  name: string;
  light?: LightRow;
  ref?: ReferenceFood;
}

let refCandidates: Candidate[] | null = null;
onReferenceSourceChange(() => {
  refCandidates = null;
  storedIndexCache = null;
});

function referenceCandidates(): Candidate[] {
  if (!refCandidates) refCandidates = referenceFoods().map((r) => ({ id: r.id, name: r.name, ref: r }));
  return refCandidates;
}

const POPULAR = POPULAR_FOOD_IDS;
const RECENT_POOL = 300;

/**
 * Search pools built once per change to `foods` instead of on every keystroke: stored
 * candidates are reused while their row is unchanged, so their prepared search tokens
 * (cached per object in foodSearch) survive between keystrokes.
 */
interface StoredIndex {
  key: string;
  db: object;
  refs: Candidate[];
  stored: Candidate[];
  all: Candidate[];
  recent: Candidate[];
  favorites: Candidate[];
  mine: Candidate[];
  boostIds: Set<string>;
  recentIds: string[];
}
let storedIndexCache: StoredIndex | null = null;

function storedIndex(): StoredIndex {
  // The table version covers every app write (they all emit); the aggregate also catches
  // writes that bypassed the bus.
  const sig = db().get<{ n: number; u: number | null; d: number | null }>('SELECT COUNT(*) AS n, MAX(updated_at) AS u, MAX(deleted_at) AS d FROM foods');
  const key = `${tableVersion('foods')}|${sig?.n ?? 0}|${sig?.u ?? 0}|${sig?.d ?? 0}`;
  const refs = referenceCandidates();
  const prev = storedIndexCache;
  if (prev && prev.key === key && prev.refs === refs && prev.db === db()) return prev;
  const old = new Map(prev && prev.db === db() ? prev.stored.map((c) => [c.id, c]) : []);
  const stored = db()
    .all<LightRow>(`SELECT id, name, brand, source, favorite, last_used_at, updated_at FROM foods WHERE ${ALIVE}`)
    .map((r): Candidate => {
      const name = r.brand ? `${r.name}, ${r.brand}` : r.name;
      const o = old.get(r.id);
      return o && o.name === name && o.light!.updated_at === r.updated_at ? o : { id: r.id, name, light: r };
    });
  // Stored rows (incl. materialised USDA foods, same id) replace their reference entry.
  const ids = new Set(stored.map((c) => c.id));
  const all = stored.slice();
  for (const c of refs) if (!ids.has(c.id)) all.push(c);
  const recent = stored
    .filter((c) => c.light!.last_used_at != null)
    .sort((a, b) => b.light!.last_used_at! - a.light!.last_used_at!)
    .slice(0, RECENT_POOL);
  const favorites = stored.filter((c) => c.light!.favorite);
  const mine = stored.filter((c) => USER_SOURCES.includes(c.light!.source));
  storedIndexCache = { key, db: db(), refs, stored, all, recent, favorites, mine, boostIds: new Set([...favorites.map((c) => c.id), ...POPULAR]), recentIds: recent.map((c) => c.id) };
  return storedIndexCache;
}

/** Full foods for ranked candidates (one query for the stored ones). */
function toFoods(list: readonly Candidate[]): Food[] {
  const ids = list.filter((c) => c.light).map((c) => c.id);
  const full = new Map(
    ids.length
      ? db()
          .all<FoodRow>(`SELECT * FROM foods WHERE id IN (${placeholders(ids.length)})`, ids)
          .map((r) => [r.id, r])
      : [],
  );
  const out: Food[] = [];
  for (const c of list) {
    if (c.ref) out.push(refToFood(c.ref));
    else {
      const r = full.get(c.id);
      if (r) out.push(mapFood(r));
    }
  }
  return out;
}

function rows(where: string, params: (string | number)[] = [], order = 'name COLLATE NOCASE', limit = 2000): FoodRow[] {
  return db().all<FoodRow>(`SELECT * FROM foods WHERE ${ALIVE} AND ${where} ORDER BY ${order} LIMIT ${limit}`, params);
}

const userWhere = `source IN (${USER_SOURCES.map((s) => `'${s}'`).join(',')})`;

export interface FoodSearchResult {
  foods: Food[];
  /** The words searched instead when nothing matched the query as typed (typo correction). */
  corrected: string | null;
  /** An amount typed with the food ("2 eggs", "150 g chicken"). */
  amount: QueryAmount | null;
}

/**
 * `searchFoodHits` with what the search understood: a corrected spelling and a typed amount
 * (audit NU-1, NU-2). An empty query lists the tab as `searchFoodHits` does.
 */
export function searchFoodResults(query: string, tab: FoodTab = 'all', limit = 50): FoodSearchResult {
  const q = query.trim();
  if (!q) return { foods: searchFoodHits('', tab, limit), corrected: null, amount: null };
  const ix = storedIndex();
  const pool = tab === 'recent' ? ix.recent : tab === 'favorites' ? ix.favorites : tab === 'mine' ? ix.mine : tab === 'frequent' ? frequentPool(ix) : ix.all;
  const r = smartSearchFoods(pool, q, { limit, boostIds: ix.boostIds, recentIds: ix.recentIds });
  return { foods: toFoods(r.items), corrected: r.corrected, amount: r.amount };
}

/** Stored candidates for the foods in the Frequent list (searched within on the Frequent tab). */
function frequentPool(ix: StoredIndex): Candidate[] {
  const ids = new Set(frequentFoodIds({ limit: 200 }).map((f) => f.id));
  return ix.stored.filter((c) => ids.has(c.id));
}

/**
 * Foods for a search tab. An empty query lists the tab (recents by recency, favourites and
 * my foods by name / recency, "All" = recents then popular staples); a query ranks the
 * tab's pool (favourites and staples boosted, recents boosted), with typed amounts, aliases
 * and typo correction (see `searchFoodResults`).
 */
export function searchFoodHits(query: string, tab: FoodTab = 'all', limit = 50): Food[] {
  const q = query.trim();
  if (q) return searchFoodResults(q, tab, limit).foods;
  const recentRows = tab === 'recent' || tab === 'all' ? rows('last_used_at IS NOT NULL', [], 'last_used_at DESC', tab === 'all' ? 10 : limit) : [];
  switch (tab) {
    case 'recent':
      return recentRows.map(mapFood);
    case 'favorites':
      return rows('favorite = 1', [], 'name COLLATE NOCASE', limit).map(mapFood);
    case 'mine':
      return rows(userWhere, [], 'COALESCE(last_used_at, updated_at) DESC', limit).map(mapFood);
    case 'frequent':
      return frequentFoods({ limit }).map((f) => f.food);
    case 'all': {
      const out: Food[] = recentRows.map(mapFood);
      const seen = new Set(out.map((f) => f.id));
      const stored = new Map(POPULAR.length ? rows(`id IN (${placeholders(POPULAR.length)})`, POPULAR).map((r) => [r.id, r]) : []);
      for (const id of POPULAR) {
        if (out.length >= limit) break;
        if (seen.has(id)) continue;
        const r = stored.get(id);
        const ref = r ? null : referenceFood(id);
        if (r) out.push(mapFood(r));
        else if (ref) out.push(refToFood(ref));
        seen.add(id);
      }
      return out;
    }
  }
  return [];
}

// ───────────────────────── Recent amounts and frequent foods ─────────────────────────

export interface LastPortion {
  quantity: number;
  unit: string;
  /** Grams as logged (null for quick adds, which have no food). */
  grams: number | null;
  date: DayKey;
  meal: string;
}

/**
 * The amount most recently logged of each food (audit NU-3), read from the log itself, so it
 * needs no stored column and comes back with a restored backup.
 */
export function lastPortions(foodIds: readonly string[]): Map<string, LastPortion> {
  const out = new Map<string, LastPortion>();
  const ids = [...new Set(foodIds)].filter((id) => !id.startsWith('fdc:'));
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    const rows = db().all<{ food_id: string; quantity: number; unit: string; grams: number | null; date: string; meal: string }>(
      `SELECT e.food_id, e.quantity, e.unit, e.grams, e.date, e.meal FROM food_entries e
       JOIN (SELECT food_id, MAX(logged_at) AS at FROM food_entries WHERE ${ALIVE} AND food_id IN (${placeholders(chunk.length)}) GROUP BY food_id) x
         ON x.food_id = e.food_id AND x.at = e.logged_at
       WHERE e.${ALIVE} ORDER BY e.created_at DESC`,
      chunk,
    );
    for (const r of rows) if (!out.has(r.food_id) && Number(r.quantity) > 0) out.set(r.food_id, { quantity: Number(r.quantity), unit: r.unit, grams: r.grams ?? null, date: r.date, meal: r.meal });
  }
  return out;
}

export interface FrequentFood {
  food: Food;
  /** Days in the window the food was logged on. */
  days: number;
}

/** Ids of the foods logged on the most days lately (≥ `minDays`), most days first. */
function frequentFoodIds(opts: { meal?: string; days?: number; limit?: number; minDays?: number; to?: DayKey } = {}): { id: string; days: number }[] {
  const to = opts.to ?? today();
  const from = addDays(to, -(opts.days ?? 60));
  const params: (string | number)[] = [from, to];
  let where = `${ALIVE} AND food_id IS NOT NULL AND date >= ? AND date <= ?`;
  if (opts.meal) {
    where += ' AND meal = ?';
    params.push(opts.meal);
  }
  params.push(opts.minDays ?? 2, opts.limit ?? 10);
  return db()
    .all<{ food_id: string; n: number }>(`SELECT food_id, COUNT(DISTINCT date) AS n, MAX(logged_at) AS last FROM food_entries WHERE ${where} GROUP BY food_id HAVING n >= ? ORDER BY n DESC, last DESC LIMIT ?`, params)
    .map((r) => ({ id: r.food_id, days: Number(r.n) }));
}

/**
 * Foods logged on the most days in the last `days` days (default 60), optionally at one meal
 * (audit NU-10). Deleted foods are left out; a food needs at least `minDays` days (default 2).
 */
export function frequentFoods(opts: { meal?: string; days?: number; limit?: number; minDays?: number; to?: DayKey } = {}): FrequentFood[] {
  const top = frequentFoodIds({ ...opts, limit: (opts.limit ?? 10) + 10 });
  if (!top.length) return [];
  const full = new Map(
    db()
      .all<FoodRow>(
        `SELECT * FROM foods WHERE ${ALIVE} AND id IN (${placeholders(top.length)})`,
        top.map((t) => t.id),
      )
      .map((r) => [r.id, mapFood(r)]),
  );
  const out: FrequentFood[] = [];
  for (const t of top) {
    const food = full.get(t.id);
    if (food) out.push({ food, days: t.days });
    if (out.length >= (opts.limit ?? 10)) break;
  }
  return out;
}

/** Most recently logged foods, newest first. */
export function recentFoods(limit = 30): Food[] {
  return rows('last_used_at IS NOT NULL', [], 'last_used_at DESC', limit).map(mapFood);
}

export function favoriteFoods(): Food[] {
  return rows('favorite = 1').map(mapFood);
}

/** Custom, scanned and FDC foods (not recipes). */
export function myFoods(): Food[] {
  return rows(`source IN ('custom','off','fdc')`).map(mapFood);
}

export function findFoodByBarcode(code: string): Food | null {
  const v = barcodeVariants(code);
  if (!v.length) return null;
  const r = db().get<FoodRow>(`SELECT * FROM foods WHERE ${ALIVE} AND barcode IN (${placeholders(v.length)}) ORDER BY updated_at DESC LIMIT 1`, v);
  return r ? mapFood(r) : null;
}

/** FDC foods are cached by `source_ref = 'fdc:<id>'` so re-picking one reuses the row. */
export function findFoodBySourceRef(ref: string): Food | null {
  const r = db().get<FoodRow>(`SELECT * FROM foods WHERE ${ALIVE} AND source_ref = ? LIMIT 1`, [ref]);
  return r ? mapFood(r) : null;
}

export interface FoodInput {
  id?: string;
  name: string;
  brand?: string | null;
  barcode?: string | null;
  category?: string | null;
  state?: 'raw' | 'cooked' | null;
  servings: Serving[];
  per100: Nutrients;
  source?: Extract<FoodSource, 'custom' | 'off' | 'fdc'>;
  sourceRef?: string | null;
  /** Verified diet/allergen facts; undefined keeps what is stored, null clears. */
  facts?: FoodFacts | null;
}

/**
 * Creates or updates a user food (custom / scanned / FDC). Editing changes future logs
 * only — entries keep their nutrient snapshot. Recipes using the food are re-computed.
 */
export function saveFood(i: FoodInput): string {
  const name = i.name.trim();
  if (!name) throw new Error('A food needs a name.');
  const row = {
    name,
    brand: i.brand?.trim() || null,
    barcode: i.barcode ? cleanBarcode(i.barcode) || null : null,
    category: i.category ?? null,
    state: i.state ?? null,
    servings_json: json(cleanServings(i.servings)),
    // undefined keeps the stored facts on edit; null clears them.
    ...(i.facts !== undefined ? { diet_json: i.facts ? json(i.facts) : null } : {}),
    ...nutrientColumns(i.per100),
  };
  return batch(() => {
    const existing = i.id ? foodRow(i.id) : undefined;
    if (existing && i.id) {
      if (existing.source === 'usda' || existing.source === 'recipe') throw new Error('Reference foods and recipes can’t be edited here.');
      update('foods', i.id, { ...row, deleted_at: null }, { emit: false });
      refreshRecipesUsing(i.id);
      emit('foods');
      return i.id;
    }
    const id = insert('foods', { ...(i.id ? { id: i.id } : {}), ...row, source: i.source ?? 'custom', source_ref: i.sourceRef ?? null }, { emit: false });
    emit('foods');
    return id;
  });
}

/** Soft-deletes a user food. Past entries, recipes and saved meals keep working. */
export function deleteFood(id: string): void {
  const r = foodRow(id);
  if (!r || r.source === 'usda' || r.source === 'recipe') return;
  remove('foods', id);
}

/** Undo for `deleteFood` (audit NU-16). */
export function restoreFood(id: string): void {
  const r = foodRow(id);
  if (!r || r.deleted_at == null || r.source === 'usda' || r.source === 'recipe') return;
  update('foods', id, { deleted_at: null });
}

export function setFavorite(id: string, favorite: boolean): void {
  let recipe = false;
  db().tx(() => {
    const f = ensureFood(id, { emit: false });
    update('foods', id, { favorite: favorite ? 1 : 0 }, { emit: false });
    // A recipe's food and the recipe carry the same star (recipe list and search agree).
    if (f?.recipeId && db().get(`SELECT id FROM recipes WHERE id = ?`, [f.recipeId])) {
      update('recipes', f.recipeId, { favorite: favorite ? 1 : 0 }, { emit: false });
      recipe = true;
    }
  });
  emit(recipe ? ['foods', 'recipes'] : 'foods');
}

export function toggleFavorite(id: string): boolean {
  const r = foodRow(id);
  const next = !(r && r.deleted_at == null && r.favorite);
  setFavorite(id, next);
  return next;
}
