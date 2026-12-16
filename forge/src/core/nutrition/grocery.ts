/**
 * Grocery list aggregation from meal-plan items. Recipes are expanded into their
 * ingredients scaled by planned servings; identical foods are summed by food id.
 *
 * 1.6 adds purchase amounts (NU-12): cooked plan weights become raw weights to buy
 * (purchase.ts), the pantry is taken off, package sizes round up to whole packages, and
 * costs come only from prices the person entered. Nothing here invents a price.
 */
import type { FoodCategory } from '../types';
import { formatMoney } from './plannerPrefs';
import { packLabel, packsNeeded, pieceServing, type PackSize, type RawMatch } from './purchase';
import { formatGrams, type Serving } from './servings';

export interface GroceryLine {
  foodId: string;
  name: string;
  grams: number;
  category?: string | null;
}

export interface PlanItemLike {
  foodId: string | null;
  recipeId: string | null;
  name: string;
  servings: number;
  grams: number | null;
}

export interface RecipeLike {
  servings: number;
  ingredients: { foodId: string; name: string; grams: number }[];
}

export interface FoodLike {
  name: string;
  category?: string | null;
}

/**
 * Flattens plan items into per-food gram lines (recipes → ingredients × servings / batch
 * servings). `people` multiplies every amount (the plan's portions are per person).
 */
export function planGroceryLines(items: readonly PlanItemLike[], recipes: ReadonlyMap<string, RecipeLike>, foods: ReadonlyMap<string, FoodLike>, people = 1): GroceryLine[] {
  const out: GroceryLine[] = [];
  const k = people > 0 && Number.isFinite(people) ? people : 1;
  for (const it of items) {
    if (it.recipeId) {
      const r = recipes.get(it.recipeId);
      if (!r) continue;
      const factor = ((it.servings > 0 ? it.servings : 1) / (r.servings > 0 ? r.servings : 1)) * k;
      for (const ing of r.ingredients) {
        const f = foods.get(ing.foodId);
        out.push({ foodId: ing.foodId, name: f?.name ?? ing.name, grams: ing.grams * factor, category: f?.category ?? null });
      }
    } else if (it.foodId && it.grams != null && it.grams > 0) {
      const f = foods.get(it.foodId);
      out.push({ foodId: it.foodId, name: f?.name ?? it.name, grams: it.grams * k, category: f?.category ?? null });
    }
  }
  return out;
}

export const GROCERY_SECTIONS = ['Produce', 'Meat & seafood', 'Dairy & eggs', 'Bakery', 'Pantry', 'Drinks', 'Other'] as const;
export type GrocerySection = (typeof GROCERY_SECTIONS)[number];

const SECTION_BY_CATEGORY: Partial<Record<FoodCategory, GrocerySection>> = {
  vegetables: 'Produce',
  fruits: 'Produce',
  potatoes: 'Produce',
  salads: 'Produce',
  meat_poultry: 'Meat & seafood',
  fish_seafood: 'Meat & seafood',
  dairy: 'Dairy & eggs',
  eggs: 'Dairy & eggs',
  bread_bakery: 'Bakery',
  grains_pasta: 'Pantry',
  breakfast: 'Pantry',
  legumes: 'Pantry',
  nuts_seeds: 'Pantry',
  fats_oils: 'Pantry',
  sauces_condiments: 'Pantry',
  spices: 'Pantry',
  soups: 'Pantry',
  snacks: 'Pantry',
  sweets_desserts: 'Pantry',
  beverages: 'Drinks',
};

export function grocerySection(category: string | null | undefined): GrocerySection {
  if (category && (GROCERY_SECTIONS as readonly string[]).includes(category)) return category as GrocerySection;
  return (category && SECTION_BY_CATEGORY[category as FoodCategory]) || 'Other';
}

export interface GroceryAggregate {
  foodId: string;
  name: string;
  grams: number;
  section: GrocerySection;
}

/** Sums lines by food id, rounds up to whole grams, sorts by store section then name. */
export function aggregateGrocery(lines: readonly GroceryLine[]): GroceryAggregate[] {
  const map = new Map<string, GroceryAggregate>();
  for (const l of lines) {
    if (!(l.grams > 0)) continue;
    const cur = map.get(l.foodId);
    if (cur) cur.grams += l.grams;
    else map.set(l.foodId, { foodId: l.foodId, name: l.name, grams: l.grams, section: grocerySection(l.category) });
  }
  return [...map.values()]
    .map((a) => ({ ...a, grams: Math.ceil(a.grams - 1e-9) }))
    .sort((a, b) => GROCERY_SECTIONS.indexOf(a.section) - GROCERY_SECTIONS.indexOf(b.section) || a.name.localeCompare(b.name));
}

const SIZE_WORD = /^(extra large|extra small|small|medium|large|jumbo)\b/i;

/** The shopping word for a piece serving: "1 medium whole (2-3/5" dia)" -> "medium", "1 slice" -> "slices". */
export function pieceWord(label: string, count: number): string {
  const rest = label.trim().replace(/^1\s+/, '').replace(/\s*\(.*$/, '').replace(/,.*$/, '').trim();
  const size = rest.match(SIZE_WORD);
  if (size) return size[1].toLowerCase();
  const word = rest.split(/\s+/)[0] || rest;
  if (count === 1 || !/^[a-z]+$/i.test(word)) return word;
  return /(s|x|ch|sh)$/i.test(word) ? `${word}es` : `${word}s`;
}

/** "450 g" or "≈ 3 medium · 354 g" when the food is bought by the piece (never "≈ 3 cup"). */
export function groceryQuantityLabel(grams: number, servings: readonly Serving[] = []): string {
  const s = pieceServing(servings);
  if (s) {
    const n = grams / s.grams;
    if (n >= 0.75 && n <= 60) {
      const count = Math.ceil(n * 2 - 0.05) / 2;
      return `≈ ${count} ${pieceWord(s.label, count)} · ${formatGrams(grams)}`;
    }
  }
  return formatGrams(grams);
}

// ───────────────────────── Purchase amounts (1.6) ─────────────────────────

/** Where a purchase line came from when it was converted from a cooked food. */
export interface CookedSource {
  foodId: string;
  name: string;
  /** Cooked grams planned. */
  grams: number;
  factor: number;
  basis: RawMatch['basis'];
}

export interface PurchaseLine extends GroceryLine {
  cooked?: CookedSource;
  /** A cooked food Forge has no raw counterpart for: the amount stays a cooked weight. */
  cookedOnly?: boolean;
}

/** The raw counterpart of a cooked food (null when there is none or the food isn't cooked). */
export type RawLookup = (foodId: string) => (RawMatch & { name: string; category: string | null }) | null;

/**
 * Converts cooked plan lines to raw purchase lines where Forge's food data has the raw food.
 * `isCooked` says which foods are stored as cooked (so ones without a match are flagged).
 */
export function toPurchaseLines(lines: readonly GroceryLine[], lookup: RawLookup, isCooked: (foodId: string) => boolean = () => false): PurchaseLine[] {
  return lines.map((l) => {
    const raw = lookup(l.foodId);
    if (raw) {
      return {
        foodId: raw.rawId,
        name: raw.name,
        category: raw.category ?? l.category ?? null,
        grams: l.grams * raw.factor,
        cooked: { foodId: l.foodId, name: l.name, grams: l.grams, factor: raw.factor, basis: raw.basis },
      };
    }
    return isCooked(l.foodId) ? { ...l, cookedOnly: true } : { ...l };
  });
}

export interface PurchaseAggregate extends GroceryAggregate {
  /** Cooked foods the amount was worked out from (approximate). */
  cooked: CookedSource[];
  cookedOnly: boolean;
}

/** Like `aggregateGrocery`, keeping where converted amounts came from. */
export function aggregatePurchase(lines: readonly PurchaseLine[]): PurchaseAggregate[] {
  const map = new Map<string, PurchaseAggregate>();
  for (const l of lines) {
    if (!(l.grams > 0)) continue;
    let cur = map.get(l.foodId);
    if (!cur) {
      cur = { foodId: l.foodId, name: l.name, grams: 0, section: grocerySection(l.category), cooked: [], cookedOnly: false };
      map.set(l.foodId, cur);
    }
    cur.grams += l.grams;
    if (l.cookedOnly) cur.cookedOnly = true;
    if (l.cooked) {
      const same = cur.cooked.find((c) => c.foodId === l.cooked!.foodId);
      if (same) same.grams += l.cooked.grams;
      else cur.cooked.push({ ...l.cooked });
    }
  }
  return [...map.values()]
    .map((a) => ({ ...a, grams: Math.ceil(a.grams - 1e-9), cooked: a.cooked.map((c) => ({ ...c, grams: Math.round(c.grams) })) }))
    .sort((a, b) => GROCERY_SECTIONS.indexOf(a.section) - GROCERY_SECTIONS.indexOf(b.section) || a.name.localeCompare(b.name));
}

/** Takes what the pantry has off what's needed. Both in grams; null pantry = nothing there. */
export function pantryCover(needGrams: number, pantryGrams: number | null | undefined): { buy: number; fromPantry: number } {
  const need = needGrams > 0 ? needGrams : 0;
  const have = pantryGrams != null && pantryGrams > 0 ? pantryGrams : 0;
  const fromPantry = Math.min(need, have);
  return { buy: Math.round((need - fromPantry) * 100) / 100, fromPantry: Math.round(fromPantry * 100) / 100 };
}

/** A price the person entered: per package when `pack` is set, else for the line as bought. */
export interface PriceInfo {
  price: number;
  pack: PackSize | null;
  currency: string | null;
}

export type CostStatus = 'priced' | 'no_price' | 'no_conversion' | 'nothing_to_buy';

export interface LineCost {
  cost: number | null;
  packs: number | null;
  packGrams: number | null;
  status: CostStatus;
}

/**
 * Cost of buying `buyGrams`: whole packages × package price. A price without a package size
 * is the price of the line as bought. A package size Forge can't convert to grams for this
 * food (e.g. ml without a volume serving) gives no cost rather than a guess.
 */
export function lineCost(buyGrams: number, price: PriceInfo | null, servings: readonly Serving[] = []): LineCost {
  if (!(buyGrams > 0)) return { cost: price ? 0 : null, packs: price?.pack ? 0 : null, packGrams: null, status: 'nothing_to_buy' };
  if (!price) return { cost: null, packs: null, packGrams: null, status: 'no_price' };
  if (!price.pack) return { cost: Math.round(price.price * 100) / 100, packs: null, packGrams: null, status: 'priced' };
  const n = packsNeeded(buyGrams, price.pack, servings);
  if (!n) return { cost: null, packs: null, packGrams: null, status: 'no_conversion' };
  return { cost: Math.round(n.packs * price.price * 100) / 100, packs: n.packs, packGrams: n.packGrams, status: 'priced' };
}

/** "2 × 500 g", "3 × 6 pcs", or just "13" when the price is per piece. */
export function packsLabel(packs: number, pack: PackSize): string {
  if (pack.unit === 'pcs' && pack.qty === 1) return String(packs);
  return `${packs} × ${packLabel(pack)}`;
}

export interface CostTotals {
  /** Sum of priced lines in `currency`. */
  total: number;
  priced: number;
  /** Lines to buy without a usable price. */
  unpriced: number;
  /** Priced lines in another currency (not added to the total). */
  otherCurrency: number;
}

/** Adds up line costs in one currency; lines without a price are counted, never estimated. */
export function costTotals(lines: readonly { cost: number | null; currency: string | null; toBuy: boolean }[], currency: string | null): CostTotals {
  const out: CostTotals = { total: 0, priced: 0, unpriced: 0, otherCurrency: 0 };
  for (const l of lines) {
    if (!l.toBuy) continue;
    if (l.cost == null) out.unpriced++;
    else if (currency && l.currency && l.currency !== currency) out.otherCurrency++;
    else {
      out.total += l.cost;
      out.priced++;
    }
  }
  out.total = Math.round(out.total * 100) / 100;
  return out;
}

export interface TextLine {
  name: string;
  section: string;
  /** "Buy 2 × 500 g", "≈ 3 medium · 354 g". */
  amount: string;
  checked: boolean;
  cost: number | null;
  currency?: string | null;
  /** "in pantry: 200 g". */
  note?: string;
}

/** The list as plain text for sharing, grouped by store section; checked items last. */
export function groceryText(lines: readonly TextLine[], opts: { title: string; currency: string | null; totals?: CostTotals | null }): string {
  const out: string[] = [opts.title];
  const open = lines.filter((l) => !l.checked);
  const done = lines.filter((l) => l.checked);
  const row = (l: TextLine, box: string) => {
    const bits = [l.amount, l.note, l.cost != null ? formatMoney(l.cost, l.currency ?? opts.currency) : null].filter(Boolean);
    return `${box} ${l.name}${bits.length ? ` — ${bits.join(' · ')}` : ''}`;
  };
  const sections = [...GROCERY_SECTIONS, ...new Set(open.map((l) => l.section).filter((s) => !(GROCERY_SECTIONS as readonly string[]).includes(s)))];
  for (const s of sections) {
    const list = open.filter((l) => l.section === s);
    if (!list.length) continue;
    out.push('', s);
    for (const l of list) out.push(row(l, '[ ]'));
  }
  if (done.length) {
    out.push('', 'Done');
    for (const l of done) out.push(row(l, '[x]'));
  }
  const t = opts.totals;
  if (t && (t.priced || t.unpriced)) {
    out.push('');
    out.push(`Estimated cost: ${formatMoney(t.total, opts.currency)} (${t.priced} priced${t.unpriced ? `, ${t.unpriced} without a price` : ''})`);
  }
  return out.join('\n');
}

// ───────────────────────── Shopping names ─────────────────────────

/** Leading USDA words that name a group rather than the food ("Fish, salmon" → "Salmon"). */
const GROUP_FIRST = /^(fish|cereals|nuts|seeds|crustaceans|mollusks|beverages|spices|candies|snacks)$/i;
/** Groups read better after the food ("Oil, olive" → "Olive oil", "Beans, black" → "Black beans"). */
const GROUP_AFTER = /^(oil|beans|peppers|squash|lettuce|cabbage|sauce|syrups?)$/i;
/** Parts of a USDA name that don't help in a shop. */
const NOISE =
  /^(raw|fresh|dry|uncooked|unprepared|cooked|meat only|broilers? or fryers|mature seeds|regular and quick|not fortified|without salt|with salt|without added salt|with added salt|no salt added|all types|separable lean only|commercially prepared|enriched|unenriched|salad or cooking|with added vitamin a and vitamin d|with added vitamin d|fluid|shelf stable|ripe|red|year round average|includes .*|flesh and skin)$/i;

/** "Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw" → { title: "Chicken", detail: "breast, skinless, boneless" }. */
export function shoppingName(name: string): { title: string; detail: string } {
  const parts = name.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return { title: name.trim(), detail: '' };
  let title = parts[0];
  let rest = parts.slice(1);
  if (GROUP_FIRST.test(parts[0])) {
    title = parts[1];
    rest = parts.slice(2);
  } else if (GROUP_AFTER.test(parts[0])) {
    title = `${parts[1]} ${parts[0].toLowerCase()}`;
    rest = parts.slice(2);
  }
  title = title.charAt(0).toUpperCase() + title.slice(1);
  const detail = rest.filter((p) => !NOISE.test(p)).slice(0, 3).join(', ');
  return { title, detail };
}
