/**
 * Food library: search over stored foods (recents, favourites, custom, scanned, recipes,
 * materialised USDA) plus the bundled reference set; custom food CRUD; favourites;
 * barcode lookup.
 */
import { barcodeVariants, cleanBarcode } from '@/core/nutrition/foodApis';
import { searchFoods } from '@/core/nutrition/foodSearch';
import type { Serving } from '@/core/nutrition/servings';
import type { FoodFacts } from '@/core/nutrition/diet';
import type { Nutrients, ReferenceFood } from '@/core/types';
import { POPULAR_FOOD_IDS } from '@/data/foods';

import { batch, emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, json, placeholders, remove, update } from '../../helpers';
import { cleanServings, ensureFood, foodRow, mapFood, nutrientColumns, onReferenceSourceChange, referenceFood, referenceFoods, refToFood, type Food, type FoodRow, type FoodSource } from './common';
import { refreshRecipesUsing } from './recipes';

export type FoodTab = 'recent' | 'favorites' | 'mine' | 'all';

export const FOOD_TABS: { value: FoodTab; label: string }[] = [
  { value: 'recent', label: 'Recent' },
  { value: 'favorites', label: 'Favorites' },
  { value: 'mine', label: 'My foods' },
  { value: 'all', label: 'All' },
];

const USER_SOURCES: FoodSource[] = ['custom', 'off', 'fdc', 'recipe'];

interface Candidate {
  id: string;
  /** Search text: name plus brand as a trailing segment. */
  name: string;
  row?: FoodRow;
  ref?: ReferenceFood;
}

let refCandidates: Candidate[] | null = null;
onReferenceSourceChange(() => {
  refCandidates = null;
});

function referenceCandidates(): Candidate[] {
  if (!refCandidates) refCandidates = referenceFoods().map((r) => ({ id: r.id, name: r.name, ref: r }));
  return refCandidates;
}

const rowCandidate = (r: FoodRow): Candidate => ({ id: r.id, name: r.brand ? `${r.name}, ${r.brand}` : r.name, row: r });

const toFood = (c: Candidate): Food => (c.row ? mapFood(c.row) : refToFood(c.ref!));

const POPULAR = POPULAR_FOOD_IDS;

function rows(where: string, params: (string | number)[] = [], order = 'name COLLATE NOCASE', limit = 2000): FoodRow[] {
  return db().all<FoodRow>(`SELECT * FROM foods WHERE ${ALIVE} AND ${where} ORDER BY ${order} LIMIT ${limit}`, params);
}

const userWhere = `source IN (${USER_SOURCES.map((s) => `'${s}'`).join(',')})`;

/**
 * Foods for a search tab. An empty query lists the tab (recents by recency, favourites and
 * my foods by name / recency, "All" = recents then popular staples); a query ranks the
 * tab's pool with `searchFoods` (favourites and staples boosted, recents boosted).
 */
export function searchFoodHits(query: string, tab: FoodTab = 'all', limit = 50): Food[] {
  const q = query.trim();
  const recentRows = rows('last_used_at IS NOT NULL', [], 'last_used_at DESC', 300);
  if (!q) {
    switch (tab) {
      case 'recent':
        return recentRows.slice(0, limit).map(mapFood);
      case 'favorites':
        return rows('favorite = 1').slice(0, limit).map(mapFood);
      case 'mine':
        return rows(userWhere, [], 'COALESCE(last_used_at, updated_at) DESC').slice(0, limit).map(mapFood);
      case 'all': {
        const out: Food[] = recentRows.slice(0, 10).map(mapFood);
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
  }
  let pool: Candidate[];
  switch (tab) {
    case 'recent':
      pool = recentRows.map(rowCandidate);
      break;
    case 'favorites':
      pool = rows('favorite = 1').map(rowCandidate);
      break;
    case 'mine':
      pool = rows(userWhere).map(rowCandidate);
      break;
    case 'all': {
      const stored = db().all<FoodRow>(`SELECT * FROM foods WHERE ${ALIVE}`);
      // Stored rows (incl. materialised USDA foods, same id) replace their reference entry.
      const ids = new Set(stored.map((r) => r.id));
      pool = stored.map(rowCandidate);
      for (const c of referenceCandidates()) if (!ids.has(c.id)) pool.push(c);
      break;
    }
  }
  const favorites = pool.filter((c) => c.row?.favorite).map((c) => c.id);
  const boostIds = new Set([...favorites, ...POPULAR]);
  const recentIds = recentRows.map((r) => r.id);
  return searchFoods(pool, q, { limit, boostIds, recentIds }).map(toFood);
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

export function setFavorite(id: string, favorite: boolean): void {
  db().tx(() => {
    ensureFood(id, { emit: false });
    update('foods', id, { favorite: favorite ? 1 : 0 }, { emit: false });
  });
  emit('foods');
}

export function toggleFavorite(id: string): boolean {
  const r = foodRow(id);
  const next = !(r && r.deleted_at == null && r.favorite);
  setFavorite(id, next);
  return next;
}
