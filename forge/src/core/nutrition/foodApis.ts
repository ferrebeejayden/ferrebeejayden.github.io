/**
 * Parsers for online food sources. Pure and dependency-free so they can be unit tested;
 * network calls live in features/nutrition/lookup.ts.
 *
 *  - Open Food Facts product API v2 (barcode lookup) and keyword search, values per 100 g.
 *  - USDA FoodData Central search API (optional, user-supplied key), values per 100 g.
 *
 * Both sources are crowd-sourced or label-derived, so the parsers never trust shapes:
 * numbers may arrive as strings, fields may be missing, units vary.
 */
import { EMPTY_NUTRIENTS, type Nutrients } from '../types';
import { factsFromOffProduct, type FoodFacts } from './diet';
import type { Serving } from './servings';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Finite non-negative number from a number or numeric string, else null. */
function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(',', '.')) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ') : null;
}

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

// ───────────────────────── Barcodes ─────────────────────────

export function cleanBarcode(code: string): string {
  return code.replace(/\D/g, '');
}

/** GS1 check digit validation for EAN-8, UPC-A (12), EAN-13 and GTIN-14. */
export function isValidGtin(code: string): boolean {
  const c = cleanBarcode(code);
  if (![8, 12, 13, 14].includes(c.length)) return false;
  const digits = c.split('').map(Number);
  const check = digits.pop()!;
  let sum = 0;
  digits.reverse().forEach((d, i) => (sum += d * (i % 2 === 0 ? 3 : 1)));
  return (10 - (sum % 10)) % 10 === check;
}

export type RestrictedBarcode = 'in_store' | 'coupon' | 'internal';

/**
 * GS1 numbers that never identify a product worldwide (audit NU-22), so looking them up on Open
 * Food Facts can only find someone else's unrelated item:
 *  - in_store: restricted circulation, printed by the shop for weighed or priced items (EAN-13
 *    prefixes 20–29 and 02; UPC-A number system 2);
 *  - coupon: coupons and refund receipts (EAN-13 98–99 and 05; UPC-A number system 5);
 *  - internal: a company's own numbering (EAN-13 04; UPC-A number system 4; EAN-8 starting 0 or 2).
 * Null for ordinary product codes (and for codes of other lengths).
 */
export function restrictedBarcode(code: string): RestrictedBarcode | null {
  const c = cleanBarcode(code);
  if (c.length === 8) return c[0] === '0' || c[0] === '2' ? 'internal' : null;
  const ean = c.length === 12 ? '0' + c : c.length === 14 && c[0] === '0' ? c.slice(1) : c.length === 13 ? c : null;
  if (!ean) return null;
  const p2 = ean.slice(0, 2);
  if (ean[0] === '2' || p2 === '02') return 'in_store';
  if (p2 === '98' || p2 === '99' || p2 === '05') return 'coupon';
  if (p2 === '04') return 'internal';
  return null;
}

/** Equivalent spellings of the same product code (UPC-A ↔ EAN-13 with a leading 0). */
export function barcodeVariants(code: string): string[] {
  const c = cleanBarcode(code);
  if (!c) return [];
  const out = new Set([c]);
  if (c.length === 12) out.add('0' + c);
  if (c.length === 13 && c.startsWith('0')) out.add(c.slice(1));
  if (c.length === 14 && c.startsWith('0')) out.add(c.slice(1));
  return [...out];
}

// ───────────────────────── Open Food Facts ─────────────────────────

export const OFF_FIELDS = [
  'code',
  'product_name',
  'product_name_en',
  'generic_name',
  'brands',
  'nutriments',
  'serving_size',
  'serving_quantity',
  'serving_quantity_unit',
  'ingredients_text',
  'ingredients_text_en',
  'allergens_tags',
  'traces_tags',
  'ingredients_analysis_tags',
] as const;

export function offProductUrl(code: string): string {
  return `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(cleanBarcode(code))}.json?fields=${OFF_FIELDS.join(',')}`;
}

export interface ParsedProduct {
  barcode: string;
  name: string;
  brand: string | null;
  per100: Nutrients;
  serving: Serving | null;
  /** Which nutrients the source did not provide (stored as 0). */
  missing: (keyof Nutrients)[];
  /** False when calories are unknown — the user must fill them in before saving. */
  hasEnergy: boolean;
  /** Allergen tags, ingredient list and analysis from the product, when published. */
  facts: FoodFacts | null;
}

export type OffResult = { status: 'found'; product: ParsedProduct } | { status: 'not_found' } | { status: 'invalid' };

/** Parses a v2 product response. Accepts both `{status:1, product}` and bare product objects. */
export function parseOffResponse(raw: unknown, code: string): OffResult {
  if (!isObj(raw)) return { status: 'invalid' };
  if (raw.status === 0 || raw.status === '0' || raw.status === 'failure') return { status: 'not_found' };
  const p = isObj(raw.product) ? raw.product : null;
  if (!p) return { status: raw.status == null ? 'invalid' : 'not_found' };
  const n = isObj(p.nutriments) ? p.nutriments : {};
  const missing: (keyof Nutrients)[] = [];
  const pick = (key: keyof Nutrients, ...fields: string[]): number => {
    for (const f of fields) {
      const v = num(n[f]);
      if (v != null) return v;
    }
    missing.push(key);
    return 0;
  };

  let kcal = num(n['energy-kcal_100g']);
  if (kcal == null) {
    // `energy_100g` is always normalised to kJ by Open Food Facts.
    const kj = num(n['energy-kj_100g']) ?? num(n.energy_100g);
    if (kj != null) kcal = kj / 4.184;
  }
  if (kcal == null) missing.push('kcal');
  const sodiumG = num(n.sodium_100g);
  const saltG = num(n.salt_100g);
  let sodium = 0;
  if (sodiumG != null) sodium = sodiumG * 1000;
  else if (saltG != null) sodium = (saltG / 2.5) * 1000;
  else missing.push('sodium');

  const per100: Nutrients = {
    ...EMPTY_NUTRIENTS,
    kcal: round(kcal ?? 0, 0),
    protein: round(pick('protein', 'proteins_100g')),
    carbs: round(pick('carbs', 'carbohydrates_100g')),
    fat: round(pick('fat', 'fat_100g')),
    fiber: round(pick('fiber', 'fiber_100g')),
    sugar: round(pick('sugar', 'sugars_100g')),
    sodium: round(sodium, 0),
    satFat: round(pick('satFat', 'saturated-fat_100g')),
  };

  const name = str(p.product_name) ?? str(p.product_name_en) ?? str(p.generic_name);
  const brand = str(p.brands)?.split(',')[0]?.trim() || null;
  return {
    status: 'found',
    product: {
      barcode: str(p.code) ?? cleanBarcode(code),
      name: name ?? (brand ? `${brand} product` : `Product ${cleanBarcode(code)}`),
      brand,
      per100,
      serving: parseServing(p.serving_size, p.serving_quantity, p.serving_quantity_unit),
      missing,
      hasEnergy: kcal != null,
      facts: factsFromOffProduct(p),
    },
  };
}

/** Most products asked for per Open Food Facts search (one page; the app never pages through results). */
export const OFF_SEARCH_PAGE_SIZE = 20;

/**
 * Keyword search on Open Food Facts: the legacy `/cgi/search.pl` endpoint, which is the
 * full-text search OFF documents for apps (v2 `/api/v2/search` only filters by tags). Only
 * the search words are sent. OFF allows about 10 searches a minute per IP and asks apps not
 * to search as the user types, so callers search on an explicit action only.
 */
export function offSearchUrl(query: string, pageSize = OFF_SEARCH_PAGE_SIZE): string {
  const q = encodeURIComponent(query.trim().replace(/\s+/g, ' ').slice(0, 80));
  return `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${q}&search_simple=1&action=process&json=1&page_size=${pageSize}&fields=${OFF_FIELDS.join(',')}`;
}

/**
 * Products from a search response (`{ count, page, products: [...] }`), parsed exactly like a
 * barcode lookup. Products without a barcode or without any energy value are left out (they
 * can't be stored or logged without the label), and each barcode appears once.
 */
export function parseOffSearch(raw: unknown): ParsedProduct[] {
  if (!isObj(raw) || !Array.isArray(raw.products)) return [];
  const out: ParsedProduct[] = [];
  const seen = new Set<string>();
  for (const p of raw.products) {
    if (!isObj(p)) continue;
    const code = cleanBarcode(str(p.code) ?? '');
    if (code.length < 6 || seen.has(code)) continue;
    if (!str(p.product_name) && !str(p.product_name_en) && !str(p.generic_name)) continue;
    const r = parseOffResponse({ status: 1, product: p }, code);
    if (r.status !== 'found' || !r.product.hasEnergy) continue;
    seen.add(code);
    out.push(r.product);
  }
  return out;
}

/**
 * Serving from OFF fields: prefers `serving_quantity` (grams) and labels it with
 * `serving_size` ("1 bar (40 g)"). Falls back to parsing "30 g" / "250 ml" from the label.
 */
export function parseServing(size: unknown, quantity: unknown, unit?: unknown): Serving | null {
  const label = str(size);
  let grams = num(quantity);
  let u = typeof unit === 'string' ? unit.toLowerCase() : null;
  if (grams != null && u != null && u !== 'g' && u !== 'ml') grams = null;
  if (grams == null && label) {
    const m = /([\d.,]+)\s*(g|gr|grams?|ml|millilitres?|milliliters?)\b/i.exec(label);
    if (m) {
      grams = num(m[1]);
      u = m[2].toLowerCase().startsWith('m') ? 'ml' : 'g';
    }
  }
  if (grams == null || grams <= 0 || grams > 5000) return null;
  if (u == null) u = label && /\bml\b/i.test(label) ? 'ml' : 'g';
  const clean = label ? label.replace(/\s*\(\s*([\d.,]+\s*(g|ml))\s*\)\s*$/i, '').trim() : '';
  const isJustAmount = !clean || /^[\d.,]+\s*(g|gr|grams?|ml)$/i.test(clean);
  const g = round(grams, 1);
  return { label: isJustAmount ? `1 serving (${g} ${u})` : /^\d/.test(clean) ? clean : `1 ${clean}`, grams: g, default: true };
}

// ───────────────────────── USDA FoodData Central ─────────────────────────

export const FDC_SEARCH_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';

export function fdcSearchUrl(query: string, pageSize = 25): string {
  const q = encodeURIComponent(query.trim());
  return `${FDC_SEARCH_URL}?query=${q}&pageSize=${pageSize}&dataType=${encodeURIComponent('Foundation,SR Legacy,Branded,Survey (FNDDS)')}`;
}

export interface FdcFood {
  fdcId: number;
  name: string;
  brand: string | null;
  dataType: string | null;
  barcode: string | null;
  per100: Nutrients;
  serving: Serving | null;
  /** The label's ingredient list (branded foods), as verified facts. */
  facts: FoodFacts | null;
}

/** nutrientId (new) / nutrientNumber (legacy) → field. Values in search results are per 100 g. */
const FDC_MAP: { field: keyof Nutrients; ids: number[]; numbers: string[] }[] = [
  { field: 'kcal', ids: [1008, 2047, 2048], numbers: ['208', '957', '958'] },
  { field: 'protein', ids: [1003], numbers: ['203'] },
  { field: 'carbs', ids: [1005], numbers: ['205'] },
  { field: 'fat', ids: [1004], numbers: ['204'] },
  { field: 'fiber', ids: [1079], numbers: ['291'] },
  { field: 'sugar', ids: [2000, 1063], numbers: ['269', '269.3'] },
  { field: 'sodium', ids: [1093], numbers: ['307'] },
  { field: 'satFat', ids: [1258], numbers: ['606'] },
];

function titleCase(s: string): string {
  // FDC branded descriptions are often SHOUTING; keep normal casing otherwise.
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[\s,(/-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
}

export function parseFdcSearch(raw: unknown): FdcFood[] {
  if (!isObj(raw) || !Array.isArray(raw.foods)) return [];
  const out: FdcFood[] = [];
  for (const f of raw.foods) {
    if (!isObj(f)) continue;
    const fdcId = num(f.fdcId);
    const desc = str(f.description);
    if (fdcId == null || !desc) continue;
    const per100 = { ...EMPTY_NUTRIENTS };
    const found = new Set<keyof Nutrients>();
    let kj: number | null = null;
    for (const n of Array.isArray(f.foodNutrients) ? f.foodNutrients : []) {
      if (!isObj(n)) continue;
      const id = num(n.nutrientId);
      const nr = typeof n.nutrientNumber === 'string' ? n.nutrientNumber : null;
      const value = num(n.value);
      if (value == null) continue;
      const unit = typeof n.unitName === 'string' ? n.unitName.toUpperCase() : '';
      if ((id === 1062 || nr === '268') && unit === 'KJ') {
        kj = value;
        continue;
      }
      const m = FDC_MAP.find((x) => (id != null && x.ids.includes(id)) || (nr != null && x.numbers.includes(nr)));
      if (!m || found.has(m.field)) continue;
      if (m.field === 'kcal' && unit === 'KJ') {
        kj = value;
        continue;
      }
      per100[m.field] = m.field === 'sodium' && unit === 'G' ? value * 1000 : value;
      found.add(m.field);
    }
    if (!found.has('kcal') && kj != null) per100.kcal = Math.round(kj / 4.184);
    const servingSize = num(f.servingSize);
    const servingUnit = typeof f.servingSizeUnit === 'string' ? f.servingSizeUnit.toLowerCase() : '';
    const household = str(f.householdServingFullText);
    const serving =
      servingSize != null && servingSize > 0 && ['g', 'grm', 'ml', 'mlt'].includes(servingUnit)
        ? { label: household ? (/^\d/.test(household) ? household : `1 ${household}`) : `1 serving (${round(servingSize, 1)} ${servingUnit.startsWith('m') ? 'ml' : 'g'})`, grams: round(servingSize, 1), default: true }
        : null;
    out.push({
      fdcId,
      name: titleCase(desc),
      brand: str(f.brandName) ?? str(f.brandOwner),
      dataType: str(f.dataType),
      barcode: str(f.gtinUpc),
      per100: Object.fromEntries(Object.entries(per100).map(([k, v]) => [k, round(v)])) as unknown as Nutrients,
      serving,
      facts: str(f.ingredients) ? { source: 'fdc', contains: [], ingredients: str(f.ingredients)!.slice(0, 4000) } : null,
    });
  }
  return out;
}
