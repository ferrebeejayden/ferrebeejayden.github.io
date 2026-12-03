/**
 * Request validation and response trimming for the food-search function. Pure (no Deno
 * APIs), so the app's test suite covers it.
 */

export const MAX_QUERY_CHARS = 80;
export const MIN_QUERY_CHARS = 2;
export const MAX_PAGE_SIZE = 25;
export const MAX_BODY_BYTES = 2048;
const MAX_INGREDIENTS_CHARS = 4000;

export interface FoodSearchRequest {
  query: string;
  pageSize: number;
}

export type Validated = { ok: true; value: FoodSearchRequest } | { ok: false; error: string };

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

export function validateFoodSearch(body: unknown): Validated {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, error: 'Expected a JSON object' };
  const b = body as Record<string, unknown>;
  if (typeof b.query !== 'string') return { ok: false, error: 'query must be a string' };
  if (CONTROL.test(b.query)) return { ok: false, error: 'query contains control characters' };
  const query = b.query.trim().replace(/\s+/g, ' ');
  if (query.length < MIN_QUERY_CHARS) return { ok: false, error: `query must be at least ${MIN_QUERY_CHARS} characters` };
  if (query.length > MAX_QUERY_CHARS) return { ok: false, error: `query must be at most ${MAX_QUERY_CHARS} characters` };
  let pageSize = MAX_PAGE_SIZE;
  if (b.pageSize !== undefined) {
    if (typeof b.pageSize !== 'number' || !Number.isInteger(b.pageSize) || b.pageSize < 1 || b.pageSize > MAX_PAGE_SIZE) return { ok: false, error: `pageSize must be an integer from 1 to ${MAX_PAGE_SIZE}` };
    pageSize = b.pageSize;
  }
  const extra = Object.keys(b).filter((k) => k !== 'query' && k !== 'pageSize');
  if (extra.length) return { ok: false, error: `Unknown field: ${extra[0]}` };
  return { ok: true, value: { query, pageSize } };
}

/** Nutrients the app reads (FoodData Central nutrient ids and legacy numbers). */
const KEEP_IDS = new Set([1008, 2047, 2048, 1062, 1003, 1005, 1004, 1079, 2000, 1063, 1093, 1258]);
const KEEP_NUMBERS = new Set(['208', '957', '958', '268', '203', '205', '204', '291', '269', '269.3', '307', '606']);

export interface TrimmedNutrient {
  nutrientId?: number;
  nutrientNumber?: string;
  unitName?: string;
  value: number;
}

export interface TrimmedFood {
  fdcId: number;
  description: string;
  dataType?: string;
  brandName?: string;
  brandOwner?: string;
  gtinUpc?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
  ingredients?: string;
  foodNutrients: TrimmedNutrient[];
}

const str = (v: unknown, max = 200): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Keeps only the fields the app parses, so responses stay small and carry nothing else. */
export function trimFdcSearch(raw: unknown, limit = MAX_PAGE_SIZE): { foods: TrimmedFood[] } {
  const foods: TrimmedFood[] = [];
  const list = typeof raw === 'object' && raw !== null && Array.isArray((raw as { foods?: unknown }).foods) ? (raw as { foods: unknown[] }).foods : [];
  for (const f of list) {
    if (foods.length >= limit) break;
    if (typeof f !== 'object' || f === null) continue;
    const o = f as Record<string, unknown>;
    const fdcId = num(o.fdcId);
    const description = str(o.description);
    if (fdcId == null || !description) continue;
    const nutrients: TrimmedNutrient[] = [];
    for (const n of Array.isArray(o.foodNutrients) ? o.foodNutrients : []) {
      if (typeof n !== 'object' || n === null) continue;
      const x = n as Record<string, unknown>;
      const id = num(x.nutrientId);
      const nr = str(x.nutrientNumber, 10);
      const value = num(x.value);
      if (value == null || !((id != null && KEEP_IDS.has(id)) || (nr != null && KEEP_NUMBERS.has(nr)))) continue;
      nutrients.push({ ...(id != null ? { nutrientId: id } : {}), ...(nr ? { nutrientNumber: nr } : {}), ...(str(x.unitName, 10) ? { unitName: str(x.unitName, 10) } : {}), value });
    }
    const t: TrimmedFood = { fdcId, description, foodNutrients: nutrients };
    for (const k of ['dataType', 'brandName', 'brandOwner', 'gtinUpc', 'servingSizeUnit', 'householdServingFullText'] as const) {
      const v = str(o[k]);
      if (v) t[k] = v;
    }
    const size = num(o.servingSize);
    if (size != null) t.servingSize = size;
    const ingredients = str(o.ingredients, MAX_INGREDIENTS_CHARS);
    if (ingredients) t.ingredients = ingredients;
    foods.push(t);
  }
  return { foods };
}
