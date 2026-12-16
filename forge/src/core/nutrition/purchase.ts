/**
 * Purchase amounts for the grocery list: what to buy, not what ends up on the plate.
 *
 * Cooked → raw. Plans often hold cooked weights ("Rice, white, long-grain, cooked 180 g").
 * Forge's bundled food data (USDA SR Legacy) has many foods in both states, so a cooked food
 * is mapped to its raw counterpart by name (the same description with the cooking words
 * removed), plus a short list of checked pairs whose USDA names differ. The weight factor is
 * then worked out from the two USDA rows, assuming one nutrient is kept through cooking:
 *  - protein for meat, poultry, fish and eggs (water and fat cook out, protein stays);
 *  - energy for grains, pasta, cereals, legumes, potatoes and vegetables (water is added or
 *    lost, the dry matter stays).
 * raw grams = cooked grams × (cooked value per 100 g ÷ raw value per 100 g).
 *
 * This is an APPROXIMATION computed by Forge, not a published yield table: samples, cuts and
 * cooking differ, and it ignores bones, skin and peel. A factor outside a plausible range for
 * its food group is not used; the line then keeps its cooked weight and says so. See
 * docs/meal-planning.md.
 *
 * Units. Plans are in grams. Package and pantry sizes may be in other units; mass units
 * convert exactly, volume needs the food's own volume serving (USDA household measure) and
 * pieces need its own piece serving. Nothing falls back to "1 g per ml".
 */
import type { Serving } from './servings';
import { densityFromServings, servingVolumeMl } from './servings';

export interface RefFoodLike {
  id: string;
  name: string;
  category?: string | null;
  state?: 'raw' | 'cooked' | null;
  per100g: { kcal: number; protein: number };
}

export interface RawMatch {
  rawId: string;
  /** raw grams = cooked grams × factor. */
  factor: number;
  /** The nutrient assumed to be kept through cooking. */
  basis: 'protein' | 'energy';
}

/** Comma-separated parts of a USDA name that only describe cooking, salt or preparation. */
const METHOD_PART =
  /^(cooked|raw|dry|uncooked|unprepared|boiled|roasted|grilled|broiled|braised|baked|fried|pan-fried|pan-broiled|stewed|simmered|steamed|microwaved|poached|stir-fried|dry heat|moist heat|drained|with salt|without salt|with added salt|without added salt|no salt added|cooked with water|cooked in water|prepared with water|cooked without salt|not fortified|crumbles|pan-browned)$/;

/** The name with cooking words removed: "Rice, white, long-grain, cooked" → "rice|white|long-grain". */
export function rawMatchKey(name: string): string {
  return name
    .toLowerCase()
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && !METHOD_PART.test(s))
    .join('|');
}

/**
 * Cooked → raw pairs in Forge's food data whose USDA names differ by more than cooking words.
 * Each pair is the same food in the same form (checked in tests/mealPlanner.test.ts).
 */
export const RAW_PAIRS: Readonly<Record<string, string>> = {
  'usda-2e8ud4jq': 'usda-d7jmr4ns', // Chicken, breast, meat only, cooked, roasted → …breast, skinless, boneless, meat only, raw
  'usda-dpnw12iq': 'usda-9d7cfr1a', // Chicken, thigh, meat only, cooked, roasted → Chicken, dark meat, thigh, meat only, raw
  'usda-d3kgeruf': 'usda-2hmtx3xz', // Beef, ground, 80/20, patty, cooked → raw
  'usda-4lek6qk9': 'usda-94q956em', // Beef, ground, 85/15, patty, cooked → raw
  'usda-0ihi5qvk': 'usda-3lg5p0pp', // Beef, ground, 90/10, patty, cooked → raw
  'usda-99fh9vx9': 'usda-8idey9ts', // Turkey, ground, 93% lean, pan-broiled crumbles → raw
  'usda-5tch7t93': 'usda-22br0cu2', // Egg, whole, cooked, hard-boiled → Egg, whole, raw, fresh
  'usda-a113bl7a': 'usda-22br0cu2', // Egg, whole, cooked, fried → raw
  'usda-8x333ndv': 'usda-1669mv98', // Lentils, mature seeds, cooked, boiled → Lentils, raw
  'usda-2ditn0h8': 'usda-0jei8xxf', // Potatoes, boiled, without skin, flesh → Potatoes, flesh and skin, raw
  'usda-6tzk0nc0': 'usda-8l20r7ms', // Sweet potato, baked in skin, flesh → Sweet potato, raw, unprepared
};

type Group = 'protein' | 'starch' | 'produce';
const GROUP_BY_CATEGORY: Record<string, Group> = {
  meat_poultry: 'protein',
  fish_seafood: 'protein',
  eggs: 'protein',
  grains_pasta: 'starch',
  breakfast: 'starch',
  legumes: 'starch',
  vegetables: 'produce',
  potatoes: 'produce',
  fruits: 'produce',
};

/**
 * Plausible raw ÷ cooked weight ranges per food group. Starches take up water (raw is lighter);
 * meat and fish lose water and fat (raw is heavier; bacon loses about two thirds); eggs and
 * produce change little.
 */
const FACTOR_RANGE: Record<Group | 'eggs', [number, number]> = {
  starch: [0.1, 0.9],
  protein: [1.0, 3.5],
  eggs: [0.7, 1.3],
  produce: [0.7, 1.4],
};

/** The approximate raw ÷ cooked factor for a pair, or null when it isn't plausible. */
export function yieldFactor(cooked: RefFoodLike, raw: RefFoodLike): RawMatch | null {
  const category = cooked.category ?? raw.category ?? '';
  const group = GROUP_BY_CATEGORY[category];
  if (!group) return null;
  const byProtein = group === 'protein';
  const c = byProtein ? cooked.per100g.protein : cooked.per100g.kcal;
  const r = byProtein ? raw.per100g.protein : raw.per100g.kcal;
  if (!(r >= (byProtein ? 5 : 15)) || !(c > 0)) return null;
  const factor = Math.round((c / r) * 100) / 100;
  const [lo, hi] = FACTOR_RANGE[category === 'eggs' ? 'eggs' : group];
  if (factor < lo || factor > hi) return null;
  return { rawId: raw.id, factor, basis: byProtein ? 'protein' : 'energy' };
}

const indexCache = new WeakMap<readonly RefFoodLike[], Map<string, RawMatch>>();

/**
 * cooked food id → raw counterpart and factor, for every cooked food in `foods` that has one.
 * Ambiguous names (two raw rows with the same key) are left out.
 */
export function rawIndex(foods: readonly RefFoodLike[]): Map<string, RawMatch> {
  const cached = indexCache.get(foods);
  if (cached) return cached;
  const byId = new Map(foods.map((f) => [f.id, f]));
  const rawByKey = new Map<string, RefFoodLike | null>();
  for (const f of foods) {
    if (f.state !== 'raw') continue;
    const k = rawMatchKey(f.name);
    rawByKey.set(k, rawByKey.has(k) ? null : f);
  }
  const out = new Map<string, RawMatch>();
  for (const f of foods) {
    if (f.state !== 'cooked') continue;
    const pairId = RAW_PAIRS[f.id];
    const raw = pairId ? byId.get(pairId) : rawByKey.get(rawMatchKey(f.name));
    if (!raw || raw.id === f.id) continue;
    const m = yieldFactor(f, raw);
    if (m) out.set(f.id, m);
  }
  indexCache.set(foods, out);
  return out;
}

// ───────────────────────── Units ─────────────────────────

export const PACK_UNITS = ['g', 'kg', 'oz', 'lb', 'ml', 'l', 'pcs'] as const;
export type PackUnit = (typeof PACK_UNITS)[number];
export const isPackUnit = (u: unknown): u is PackUnit => (PACK_UNITS as readonly unknown[]).includes(u);

const GRAMS_PER: Partial<Record<PackUnit, number>> = { g: 1, kg: 1000, oz: 28.349523125, lb: 453.59237 };
const ML_PER: Partial<Record<PackUnit, number>> = { ml: 1, l: 1000 };

const WEIGHT_LABEL = /^\s*\d*\.?\d*\s*(g|grams?|oz|ounces?|lbs?|pounds?|kg)\b/i;

/** The food's own piece serving ("1 medium", "1 large", "1 breast"), when it has one. */
export function pieceServing(servings: readonly Serving[]): Serving | null {
  for (const s of servings) {
    if (!(s.grams > 0)) continue;
    if (!/^1\s+\S/.test(s.label.trim())) continue;
    if (WEIGHT_LABEL.test(s.label) || servingVolumeMl(s.label) != null) continue;
    if (/\b(cup|tbsp|tsp|tablespoon|teaspoon|serving|portion|package|container|recipe)\b/i.test(s.label)) continue;
    return s;
  }
  return null;
}

/** Grams per ml from the food's own volume serving, when plausible. */
export function foodDensity(servings: readonly Serving[]): number | null {
  const d = densityFromServings(servings);
  return d != null && d >= 0.2 && d <= 3 ? d : null;
}

export interface GramsConversion {
  grams: number;
  /** How it was converted: exactly (mass), with the food's volume serving, or its piece serving. */
  via: 'mass' | 'volume' | 'piece';
  /** The serving the conversion used, for the label ("1 medium = 118 g"). */
  serving?: Serving;
}

/** `qty unit` in grams for this food, or null when Forge has no food-specific conversion. */
export function toGrams(qty: number, unit: string, servings: readonly Serving[] = []): GramsConversion | null {
  if (!(qty > 0) || !Number.isFinite(qty)) return null;
  const u = unit.trim().toLowerCase();
  const mass = GRAMS_PER[u as PackUnit];
  if (mass) return { grams: qty * mass, via: 'mass' };
  const ml = ML_PER[u as PackUnit];
  if (ml) {
    const d = foodDensity(servings);
    if (d == null) return null;
    const s = servings.find((x) => servingVolumeMl(x.label) != null);
    return { grams: qty * ml * d, via: 'volume', serving: s };
  }
  if (u === 'pcs' || u === 'pc' || u === 'piece' || u === 'pieces') {
    const p = pieceServing(servings);
    return p ? { grams: qty * p.grams, via: 'piece', serving: p } : null;
  }
  return null;
}

export interface PackSize {
  qty: number;
  unit: PackUnit;
}

export interface PacksNeeded {
  packs: number;
  /** Grams in one package (converted). */
  packGrams: number;
  via: GramsConversion['via'];
}

/** Whole packages needed to cover `needGrams` (0 when nothing is needed), or null without a conversion. */
export function packsNeeded(needGrams: number, pack: PackSize, servings: readonly Serving[] = []): PacksNeeded | null {
  const c = toGrams(pack.qty, pack.unit, servings);
  if (!c || !(c.grams > 0)) return null;
  const packs = needGrams > 0 ? Math.max(1, Math.ceil(needGrams / c.grams - 1e-9)) : 0;
  return { packs, packGrams: c.grams, via: c.via };
}

const trim = (n: number) => String(Math.round(n * 100) / 100);

/** "500 g", "1 l", "6 pcs". */
export function packLabel(p: PackSize): string {
  return `${trim(p.qty)} ${p.unit}`;
}

/** How a price reads on a price list: "each", "per pack of 6", "per kg", "per 500 g". */
export function perPackLabel(p: PackSize): string {
  if (p.unit === 'pcs') return p.qty === 1 ? 'each' : `per pack of ${trim(p.qty)}`;
  return p.qty === 1 ? `per ${p.unit}` : `per ${packLabel(p)}`;
}
