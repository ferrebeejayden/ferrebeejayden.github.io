/**
 * Shared food-row plumbing: row ↔ domain mapping, the bundled reference-food index and
 * materialisation of reference foods into `foods` (so entries, recipes and plans always
 * point at a stable `foods.id`; the id of a materialised USDA food is its reference id).
 */
import { parseFacts, type FoodFacts } from '@/core/nutrition/diet';
import type { Serving } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS, type Nutrients, type ReferenceFood } from '@/core/types';
import { loadReferenceFoods } from '@/data/foods';

import { emit } from '../../bus';
import { db } from '../../driver';
import { insert, json, now } from '../../helpers';
import { isPlainObject, jsonArray } from '../../jsonShape';

export type FoodSource = 'usda' | 'custom' | 'off' | 'fdc' | 'recipe';

/** Where a food's numbers come from, named honestly (audit NU-5). */
export const FOOD_SOURCE_LABELS: Record<FoodSource, string> = {
  usda: 'USDA',
  custom: 'Your food',
  off: 'Open Food Facts',
  fdc: 'USDA FDC',
  recipe: 'Your recipe',
};

export interface FoodRow {
  id: string;
  name: string;
  brand: string | null;
  barcode: string | null;
  source: FoodSource;
  source_ref: string | null;
  category: string | null;
  state: string | null;
  servings_json: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  sodium: number;
  sat_fat: number;
  micros_json: string;
  /** Verified diet/allergen facts (JSON), NULL = unknown. Added in migration 6. */
  diet_json?: string | null;
  recipe_id: string | null;
  favorite: number;
  use_count: number;
  last_used_at: number | null;
  updated_at: number;
  deleted_at: number | null;
}

export interface Food {
  id: string;
  name: string;
  brand: string | null;
  barcode: string | null;
  source: FoodSource;
  sourceRef: string | null;
  category: string | null;
  state: 'raw' | 'cooked' | null;
  servings: Serving[];
  /** Nutrients per 100 g. */
  per100: Nutrients;
  recipeId: string | null;
  favorite: boolean;
  useCount: number;
  lastUsedAt: number | null;
  deleted: boolean;
  /** A bundled reference food that has not been copied into `foods` yet. */
  isReference: boolean;
  /** Verified diet/allergen facts (product data or the user's tags); null = unknown. */
  facts: FoodFacts | null;
}

export interface NutrientColumns {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  sodium: number;
  sat_fat: number;
}

const r2 = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

export function nutrientsFromRow(r: Partial<NutrientColumns>): Nutrients {
  return { kcal: r2(r.kcal), protein: r2(r.protein), carbs: r2(r.carbs), fat: r2(r.fat), fiber: r2(r.fiber), sugar: r2(r.sugar), sodium: r2(r.sodium), satFat: r2(r.sat_fat) };
}

export function nutrientColumns(n: Nutrients): NutrientColumns {
  return { kcal: r2(n.kcal), protein: r2(n.protein), carbs: r2(n.carbs), fat: r2(n.fat), fiber: r2(n.fiber), sugar: r2(n.sugar), sodium: r2(n.sodium), sat_fat: r2(n.satFat) };
}

/** Drops empty/invalid servings and duplicate labels; keeps at most one default. */
export function cleanServings(list: readonly Serving[]): Serving[] {
  const seen = new Set<string>();
  let hasDefault = false;
  const out: Serving[] = [];
  for (const s of list) {
    const label = s.label.trim();
    if (!label || !(s.grams > 0) || seen.has(label)) continue;
    seen.add(label);
    const isDefault = !!s.default && !hasDefault;
    if (isDefault) hasDefault = true;
    out.push(isDefault ? { label, grams: Math.round(s.grams * 100) / 100, default: true } : { label, grams: Math.round(s.grams * 100) / 100 });
  }
  return out;
}

export function mapFood(r: FoodRow): Food {
  return {
    id: r.id,
    name: r.name,
    brand: r.brand ?? null,
    barcode: r.barcode ?? null,
    source: r.source,
    sourceRef: r.source_ref ?? null,
    category: r.category ?? null,
    state: r.state === 'raw' || r.state === 'cooked' ? r.state : null,
    servings: jsonArray(r.servings_json).filter((x): x is Serving => isPlainObject(x) && typeof x.label === 'string' && typeof x.grams === 'number' && Number.isFinite(x.grams) && x.grams > 0),
    per100: nutrientsFromRow(r),
    recipeId: r.recipe_id ?? null,
    favorite: !!r.favorite,
    useCount: Number(r.use_count) || 0,
    lastUsedAt: r.last_used_at ?? null,
    deleted: r.deleted_at != null,
    isReference: false,
    facts: parseFacts(r.diet_json),
  };
}

// ───────────────────────── Reference foods ─────────────────────────

let refSource: () => readonly ReferenceFood[] = loadReferenceFoods;
let refIndex: Map<string, ReferenceFood> | null = null;

/** Overrides where reference foods come from (tests decode the JSON themselves). */
export function setReferenceFoodSource(fn: () => readonly ReferenceFood[]): void {
  refSource = fn;
  refIndex = null;
  refListeners.forEach((l) => l());
}

const refListeners = new Set<() => void>();
/** Lets dependent caches (search candidates) reset when the reference source changes. */
export function onReferenceSourceChange(l: () => void): void {
  refListeners.add(l);
}

export function referenceFoods(): readonly ReferenceFood[] {
  return refSource();
}

export function referenceFood(id: string): ReferenceFood | undefined {
  if (!refIndex) refIndex = new Map(refSource().map((f) => [f.id, f]));
  return refIndex.get(id);
}

export function refToFood(ref: ReferenceFood): Food {
  return {
    id: ref.id,
    name: ref.name,
    brand: null,
    barcode: null,
    source: 'usda',
    sourceRef: ref.id,
    category: ref.category,
    state: ref.state ?? null,
    servings: ref.servings.map((s) => ({ ...s })),
    per100: { ...EMPTY_NUTRIENTS, ...ref.per100g },
    recipeId: null,
    favorite: false,
    useCount: 0,
    lastUsedAt: null,
    deleted: false,
    isReference: true,
    facts: null,
  };
}

export function foodRow(id: string): FoodRow | undefined {
  return db().get<FoodRow>('SELECT * FROM foods WHERE id = ?', [id]);
}

/**
 * A food by id: the stored row (alive, or deleted with `includeDeleted`), else the bundled
 * reference food with that id.
 */
export function getFood(id: string, opts: { includeDeleted?: boolean } = {}): Food | null {
  const r = foodRow(id);
  if (r && (r.deleted_at == null || opts.includeDeleted)) return mapFood(r);
  const ref = referenceFood(id);
  return ref ? refToFood(ref) : null;
}

/**
 * Returns the stored food for `id`, copying a reference food into `foods` (source 'usda')
 * the first time it is used. Deleted user foods are returned as-is (flagged `deleted`) so
 * saved meals and plans that point at them keep working.
 */
export function ensureFood(id: string, opts: { emit?: boolean } = {}): Food | null {
  const r = foodRow(id);
  if (r) {
    if (r.deleted_at != null && r.source === 'usda') {
      db().run('UPDATE foods SET deleted_at = NULL, updated_at = ? WHERE id = ?', [now(), id]);
      if (opts.emit !== false) emit('foods');
      return mapFood({ ...r, deleted_at: null });
    }
    return mapFood(r);
  }
  const ref = referenceFood(id);
  if (!ref) return null;
  insert(
    'foods',
    { id: ref.id, name: ref.name, source: 'usda', source_ref: ref.id, category: ref.category, state: ref.state ?? null, servings_json: json(ref.servings), ...nutrientColumns(ref.per100g) },
    { emit: opts.emit },
  );
  return { ...refToFood(ref), isReference: false };
}

/** Bumps use_count / last_used_at (drives Recents and search ranking). */
export function recordFoodUse(id: string, at: number = now()): void {
  db().run('UPDATE foods SET use_count = use_count + 1, last_used_at = MAX(COALESCE(last_used_at, 0), ?), updated_at = ? WHERE id = ?', [at, now(), id]);
}

export const fin = (v: number | null | undefined): number => (v != null && Number.isFinite(v) && v > 0 ? v : 0);
