/**
 * Online search results as foods: shown with the regular food row before anything is stored,
 * and stored as a local food when one is opened (reused when it was stored before), so it is
 * searchable, loggable and editable offline from then on. No React Native imports (tested).
 */
import type { FdcFood, ParsedProduct } from '@/core/nutrition/foodApis';
import { parseAmountQuery } from '@/core/nutrition/searchQuery';
import { formatKcal, scaleNutrients, type Serving } from '@/core/nutrition/servings';
import type { Nutrients } from '@/core/types';
import { findFoodByBarcode, findFoodBySourceRef, saveFood, type Food } from '@/db/repos/nutrition';

import { foodInputFromProduct } from './foodFormValues';

/** The words sent online: the query without a typed amount ("150 g fage yogurt" → "fage yogurt"). */
export function onlineQueryWords(query: string): string {
  const q = query.trim().replace(/\s+/g, ' ');
  return (parseAmountQuery(q)?.text ?? q).trim();
}

const asFood = (over: Pick<Food, 'id' | 'name' | 'brand' | 'barcode' | 'source' | 'sourceRef' | 'servings' | 'per100' | 'facts'>): Food => ({
  category: null,
  state: null,
  recipeId: null,
  favorite: false,
  useCount: 0,
  lastUsedAt: null,
  deleted: false,
  isReference: false,
  ...over,
});

/** An Open Food Facts product as a food row (not stored until it is opened). */
export const offProductAsFood = (p: ParsedProduct): Food =>
  asFood({ id: `off:${p.barcode}`, name: p.name, brand: p.brand, barcode: p.barcode, source: 'off', sourceRef: `off:${p.barcode}`, servings: p.serving ? [p.serving] : [], per100: p.per100, facts: p.facts });

/** A USDA FoodData Central result as a food row (not stored until it is opened). */
export const fdcAsFood = (f: FdcFood): Food =>
  asFood({ id: `fdc:${f.fdcId}`, name: f.name, brand: f.brand, barcode: f.barcode, source: 'fdc', sourceRef: `fdc:${f.fdcId}`, servings: f.serving ? [f.serving] : [], per100: f.per100, facts: f.facts });

/** Products that can be stored as they are (their label values pass the same checks as the barcode screen). */
export const usableOffProducts = (products: readonly ParsedProduct[]): ParsedProduct[] => products.filter((p) => foodInputFromProduct(p) != null);

/**
 * Stores an Open Food Facts product as the barcode screen does (same values, label serving and
 * source), or returns the food already stored for it: one saved from search or a scan, or the
 * user's own food with the same barcode. Null when the product's values need the label first.
 */
export function saveOffProduct(p: ParsedProduct): string | null {
  const existing = findFoodBySourceRef(`off:${p.barcode}`) ?? findFoodByBarcode(p.barcode);
  if (existing) return existing.id;
  const input = foodInputFromProduct(p);
  if (!input) return null;
  return saveFood({ ...input, source: 'off', sourceRef: `off:${p.barcode}` });
}

/** Stores an FDC result as a local food (reused if it was saved before). Returns the food id. */
export function saveFdcFood(f: FdcFood): string {
  const ref = `fdc:${f.fdcId}`;
  const existing = findFoodBySourceRef(ref);
  if (existing) return existing.id;
  return saveFood({ name: f.name, brand: f.brand, barcode: f.barcode, servings: f.serving ? [f.serving] : [], per100: f.per100, source: 'fdc', sourceRef: ref, facts: f.facts });
}

/** The 100 g line an online result shows ("100 g · 59 kcal …" is drawn by the row). */
export const PER_100G = { quantity: 100, unit: 'g', grams: 100, kind: 'default' as const };

export const per100Portion = (per100: Nutrients) => ({ ...PER_100G, n: per100 });

/** "Label serving: 1 pot (150 g) · 89 kcal", or null when the product lists no serving. */
export function labelServingLine(serving: Serving | null, per100: Nutrients): string | null {
  if (!serving || !(serving.grams > 0)) return null;
  const g = Math.round(serving.grams * 10) / 10;
  // "1 serving (30 g)" already says its weight; "1 bar" gets it added.
  const label = /\(\s*[\d.,]+\s*(g|ml)\s*\)/i.test(serving.label) ? serving.label : `${serving.label} (${g} g)`;
  return `Label serving: ${label} · ${formatKcal(scaleNutrients(per100, serving.grams).kcal)} kcal`;
}

/** "No fat or protein data" for products whose label values are missing from Open Food Facts. */
export function missingMacrosLine(p: Pick<ParsedProduct, 'missing'>): string | null {
  const names: Partial<Record<keyof Nutrients, string>> = { protein: 'protein', carbs: 'carbs', fat: 'fat' };
  const gone = p.missing.map((k) => names[k]).filter((x): x is string => !!x);
  if (!gone.length) return null;
  return `No ${gone.length > 1 ? `${gone.slice(0, -1).join(', ')} or ${gone[gone.length - 1]}` : gone[0]} data`;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago": when stored results were fetched. */
export function savedAgo(at: number, nowMs: number = Date.now()): string {
  const m = Math.max(0, Math.floor((nowMs - at) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}
