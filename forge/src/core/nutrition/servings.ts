/**
 * Serving units, gram conversion and nutrient arithmetic. Pure TypeScript.
 *
 * Foods store nutrients per 100 g plus household servings (grams per unit). Entries store
 * an absolute nutrient snapshot computed from quantity × unit → grams.
 */
import { EMPTY_NUTRIENTS, type Nutrients } from '../types';
import { G_PER_OZ, trimNumber } from '../units';

export interface Serving {
  label: string;
  grams: number;
  /** Pre-selected when the food is opened (e.g. the label serving of a scanned product). */
  default?: boolean;
}

export const NUTRIENT_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'satFat'] as const satisfies readonly (keyof Nutrients)[];

export const NUTRIENT_LABELS: Record<keyof Nutrients, { label: string; unit: 'kcal' | 'g' | 'mg' }> = {
  kcal: { label: 'Calories', unit: 'kcal' },
  protein: { label: 'Protein', unit: 'g' },
  carbs: { label: 'Carbs', unit: 'g' },
  fat: { label: 'Fat', unit: 'g' },
  fiber: { label: 'Fiber', unit: 'g' },
  sugar: { label: 'Sugar', unit: 'g' },
  sodium: { label: 'Sodium', unit: 'mg' },
  satFat: { label: 'Saturated fat', unit: 'g' },
};

const fin = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
const r2 = (v: number) => Math.round(v * 100) / 100;

export function scaleNutrients(per100: Nutrients, grams: number): Nutrients {
  return multiplyNutrients(per100, fin(grams) / 100);
}

export function multiplyNutrients(n: Nutrients, factor: number): Nutrients {
  const f = fin(factor);
  const out = { ...EMPTY_NUTRIENTS };
  for (const k of NUTRIENT_KEYS) out[k] = r2(fin(n[k]) * f);
  return out;
}

export function addNutrients(a: Nutrients, b: Nutrients): Nutrients {
  const out = { ...EMPTY_NUTRIENTS };
  for (const k of NUTRIENT_KEYS) out[k] = r2(fin(a[k]) + fin(b[k]));
  return out;
}

export function sumNutrients(list: readonly Nutrients[]): Nutrients {
  return list.reduce<Nutrients>((acc, n) => addNutrients(acc, n), { ...EMPTY_NUTRIENTS });
}

/** Converts nutrients for one serving of `servingGrams` to per-100 g values. */
export function perServingToPer100(n: Nutrients, servingGrams: number): Nutrients {
  if (!(servingGrams > 0)) return { ...EMPTY_NUTRIENTS };
  return multiplyNutrients(n, 100 / servingGrams);
}

export const kcalFromMacros = (protein: number, carbs: number, fat: number) => fin(protein) * 4 + fin(carbs) * 4 + fin(fat) * 9;

/** Share of macro energy from protein / carbs / fat (0..1 each, sums to 1 when any macro > 0). */
export function macroEnergySplit(n: Pick<Nutrients, 'protein' | 'carbs' | 'fat'>): { protein: number; carbs: number; fat: number } {
  const p = fin(n.protein) * 4;
  const c = fin(n.carbs) * 4;
  const f = fin(n.fat) * 9;
  const t = p + c + f;
  if (!t) return { protein: 0, carbs: 0, fat: 0 };
  return { protein: p / t, carbs: c / t, fat: f / t };
}

export interface UnitOption {
  /** Stored in food_entries.unit: 'g', 'oz', 'ml' or a serving label. */
  unit: string;
  label: string;
  grams: number;
  /** Worked out from another volume serving (e.g. "1 tsp" from "1 tbsp"), not listed by the source. */
  derived?: boolean;
  /** Assumes water's density (1 g per ml) because the food has no volume serving. */
  approx?: boolean;
}

/** Millilitres per US household volume unit (USDA portions use US customary measures). */
export const ML_PER = { cup: 236.588, tbsp: 14.787, tsp: 4.929, floz: 29.5735, ml: 1, l: 1000 } as const;

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const AMOUNT = '(\\d+(?:[.,]\\d+)?(?:\\s+\\d+/\\d+)?|\\d+/\\d+|[½¼¾⅓⅔⅛])';
const VOLUME_UNIT = '(cups?|c\\.?|tbsps?\\.?|tablespoons?|tbs\\.?|tsps?\\.?|teaspoons?|fl\\.?\\s?oz\\.?|fluid\\s+ounces?|ml|millilit(?:er|re)s?|l|lit(?:er|re)s?)';
const PLAIN_VOLUME = new RegExp(`^${AMOUNT}?\\s*${VOLUME_UNIT}(?:\\s*,\\s*fluid)?$`, 'i');
const PAREN_VOLUME = new RegExp(`\\(\\s*${AMOUNT}\\s*${VOLUME_UNIT}\\s*\\)`, 'i');

function parseAmount(s: string | undefined): number {
  if (!s) return 1;
  const t = s.trim();
  if (FRACTIONS[t]) return FRACTIONS[t];
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(t);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = /^(\d+)\/(\d+)$/.exec(t);
  if (frac) return Number(frac[2]) > 0 ? Number(frac[1]) / Number(frac[2]) : NaN;
  return Number(t.replace(',', '.'));
}

function mlPerUnit(u: string): number {
  const x = u.toLowerCase().replace(/\.$/, '');
  if (/^(cups?|c)$/.test(x)) return ML_PER.cup;
  if (/^(tbsps?|tablespoons?|tbs)$/.test(x)) return ML_PER.tbsp;
  if (/^(tsps?|teaspoons?)$/.test(x)) return ML_PER.tsp;
  if (/^(fl\.?\s?oz|fluid\s+ounces?)/.test(x)) return ML_PER.floz;
  if (/^(ml|millilit)/.test(x)) return ML_PER.ml;
  return ML_PER.l;
}

/**
 * Volume in ml of one serving with this label, when the label is a plain volume ("1 cup",
 * "2 tbsp", "250 ml", "1 cup, fluid") or states one in brackets ("1 can (12 fl oz)",
 * "1 bottle (500 ml)"). Descriptive measures like "1 cup, chopped" return null: how tightly
 * pieces pack varies, so those are only used exactly as listed.
 */
export function servingVolumeMl(label: string): number | null {
  const t = label.trim();
  const m = PLAIN_VOLUME.exec(t) ?? PAREN_VOLUME.exec(t);
  if (!m) return null;
  const ml = parseAmount(m[1]) * mlPerUnit(m[2]);
  return Number.isFinite(ml) && ml > 0 ? ml : null;
}

/**
 * Grams per ml implied by the food's first volume serving (milk "1 cup" = 244 g →
 * 1.03 g/ml; olive oil "1 tbsp" = 13.5 g → 0.91 g/ml). Null when it has none.
 */
export function densityFromServings(servings: readonly Serving[]): number | null {
  for (const s of servings) {
    if (!(s.grams > 0)) continue;
    const ml = servingVolumeMl(s.label);
    if (ml) return s.grams / ml;
  }
  return null;
}

/** Density used for ml / fl oz: from a volume serving when plausible for a liquid, else water's. */
function liquidDensity(servings: readonly Serving[]): { gPerMl: number; approx: boolean } {
  const d = densityFromServings(servings);
  return d != null && d >= 0.5 && d <= 2 ? { gPerMl: d, approx: false } : { gPerMl: 1, approx: true };
}

/** Words that make a food a drink whatever its category ("Orange juice, chilled" is a fruit in USDA). */
const DRINK_WORDS = /\b(juice|milk|buttermilk|drink|beverage|broth|stock|bouillon|soup|smoothie|shake|nectar|water|kefir|lemonade|kombucha|soda|cola|coffee|tea)\b/i;
/** Liquids only within liquid-ish categories ("oil" in "tuna in oil" is fish). */
const LIQUID_WORDS = /\b(oil|vinegar|syrup|beer|wine|spirits?|vodka|whiske?y|rum|gin|tequila|liqueur|cream|half and half|creamer|sauce|dressing)\b/i;
const NOT_LIQUID =
  /\b(powder(ed)?|dry|dried|mix|granules|crystals|instant|flakes|bars?|cheese|ice cream|chocolate|cereal|candy|crackers?|cookies?|biscuits?|bread|cake|tablets?|leaves|beans?|nuts?|seeds?|chestnuts?)\b|\b(juice|water|syrup|oil) pack(ed)?\b|\b(in|with) (water|oil|juice|syrup|sauce|broth|gravy)\b/i;
const LIQUID_CATEGORIES = new Set(['beverages', 'soups', 'dairy', 'fats_oils', 'sauces_condiments', 'sweets_desserts', 'other']);
const SOLID_CATEGORIES = new Set(['meat_poultry', 'fish_seafood', 'eggs', 'bread_bakery', 'potatoes', 'snacks']);

/**
 * Whether ml / fl oz make sense for a food: drinks, soups, oils, milk, sauces. Powders and
 * solids don't get them (a scoop of protein powder isn't 1 g per ml).
 */
export function isLiquidFood(f: { name: string; category?: string | null; servings?: readonly Serving[] }): boolean {
  const servings = f.servings ?? [];
  if (servings.some((s) => /\bfl\.?\s?oz\b|\bml\b|\bfluid\b/i.test(s.label))) return true;
  if (NOT_LIQUID.test(f.name)) return false;
  if (f.category === 'beverages' || f.category === 'soups') return true;
  if (DRINK_WORDS.test(f.name) && !(f.category && SOLID_CATEGORIES.has(f.category))) return true;
  if (f.category && !LIQUID_CATEGORIES.has(f.category)) return false;
  return LIQUID_WORDS.test(f.name);
}

/** Plain units (shown as a suffix rather than "label · grams"). */
export const isBasicUnit = (unit: string) => unit === 'g' || unit === 'oz' || unit === 'ml' || unit === 'fl oz' || unit === 'kg' || unit === 'lb';

const DERIVED_VOLUMES: { unit: string; ml: number }[] = [
  { unit: '1 cup', ml: ML_PER.cup },
  { unit: '1 tbsp', ml: ML_PER.tbsp },
  { unit: '1 tsp', ml: ML_PER.tsp },
];

/**
 * Units a food can be logged in: grams, ounces, ml and fl oz for liquids, the food's own
 * household servings, and cup / tbsp / tsp worked out from a volume serving it has (oil
 * "1 tbsp" = 13.5 g → "1 tsp" = 4.5 g, matching USDA's portion weights).
 */
export function unitOptions(servings: readonly Serving[], opts: { liquid?: boolean } = {}): UnitOption[] {
  const out: UnitOption[] = [
    { unit: 'g', label: 'g', grams: 1 },
    { unit: 'oz', label: 'oz', grams: G_PER_OZ },
  ];
  if (opts.liquid) {
    const d = liquidDensity(servings);
    const approx = d.approx ? { approx: true } : {};
    out.push({ unit: 'ml', label: 'ml', grams: d.gPerMl, ...approx }, { unit: 'fl oz', label: 'fl oz', grams: ML_PER.floz * d.gPerMl, ...approx });
  }
  const seen = new Set(out.map((o) => o.unit));
  const volumes: number[] = [];
  for (const s of servings) {
    if (!s.label || !(s.grams > 0) || seen.has(s.label)) continue;
    seen.add(s.label);
    out.push({ unit: s.label, label: s.label, grams: s.grams });
    const ml = servingVolumeMl(s.label);
    if (ml) volumes.push(ml);
  }
  const density = densityFromServings(servings);
  if (density != null) {
    for (const v of DERIVED_VOLUMES) {
      if (seen.has(v.unit) || volumes.some((ml) => Math.abs(ml - v.ml) < 0.5)) continue;
      out.push({ unit: v.unit, label: v.unit, grams: Math.round(v.ml * density * 100) / 100, derived: true });
    }
  }
  return out;
}

/** Grams for `quantity` of `unit`, or null when the unit isn't known for this food. */
export function gramsFor(quantity: number, unit: string, servings: readonly Serving[]): number | null {
  const q = fin(quantity);
  switch (unit) {
    case 'g':
      return q;
    case 'ml':
      return q * liquidDensity(servings).gPerMl;
    case 'fl oz':
      return q * ML_PER.floz * liquidDensity(servings).gPerMl;
    case 'oz':
      return q * G_PER_OZ;
    case 'kg':
      return q * 1000;
    case 'lb':
      return q * 453.59237;
  }
  const s = servings.find((x) => x.label === unit);
  if (s && s.grams > 0) return q * s.grams;
  // A volume measure the food doesn't list itself (e.g. "1 tsp" of a food with "1 tbsp").
  const ml = servingVolumeMl(unit);
  const density = ml ? densityFromServings(servings) : null;
  return ml && density ? Math.round(q * ml * density * 100) / 100 : null;
}

/**
 * Raw vs cooked reminder for foods whose weight changes a lot with cooking (meat, fish,
 * grains, pasta, legumes, potatoes): 100 g of dry rice is ~365 kcal, cooked ~130 kcal.
 */
export function cookStateHint(f: { name: string; category?: string | null; state?: 'raw' | 'cooked' | null }): string | null {
  const matters = ['meat_poultry', 'fish_seafood', 'grains_pasta', 'legumes', 'potatoes'];
  if (!f.category || !matters.includes(f.category)) return null;
  const dry = /\b(dry|dried|uncooked)\b/i.test(f.name);
  if (f.state === 'raw' || dry) return `These values are for ${dry ? 'dry' : 'raw'} weight — weigh it before cooking. Weighed it cooked? Log a cooked version instead (search “cooked”).`;
  if (f.state === 'cooked') return 'These values are for cooked weight — weigh it after cooking. Weighed it raw? Log a raw version instead (search “raw”).';
  return null;
}

/** Initial quantity + unit when a food is opened: the default serving, else the first, else 100 g. */
export function defaultPortion(servings: readonly Serving[]): { quantity: number; unit: string } {
  const s = servings.find((x) => x.default && x.grams > 0) ?? servings.find((x) => x.grams > 0);
  return s ? { quantity: 1, unit: s.label } : { quantity: 100, unit: 'g' };
}

/** "150 g", "5 oz", "2 medium" (from serving "1 medium"), "1.5 × cup". */
export function quantityLabel(quantity: number, unit: string): string {
  const q = trimNumber(quantity, 2);
  if (isBasicUnit(unit)) return `${q} ${unit}`;
  if (unit === 'serving' || unit === 'portion') return `${q} ${unit}${quantity === 1 ? '' : 's'}`;
  const m = /^1\s+(.+)$/.exec(unit);
  if (m) return `${q} ${m[1]}`;
  return quantity === 1 ? unit : `${q} × ${unit}`;
}

/**
 * Describes a gram amount using a household serving when it is a clean multiple
 * (quarters between ¼ and 20), e.g. 236 g of a 118 g banana → "2 medium (236 g)".
 */
export function describeGrams(grams: number, servings: readonly Serving[]): { quantity: number; unit: string; label: string } {
  const g = fin(grams);
  for (const s of servings) {
    if (!(s.grams > 0)) continue;
    const n = g / s.grams;
    const quarters = Math.round(n * 4);
    if (quarters >= 1 && quarters <= 80 && Math.abs(n * 4 - quarters) < 0.02) {
      const q = quarters / 4;
      return { quantity: q, unit: s.label, label: `${quantityLabel(q, s.label)} (${formatGrams(g)})` };
    }
  }
  return { quantity: Number(g.toFixed(1)), unit: 'g', label: formatGrams(g) };
}

export function formatGrams(g: number): string {
  if (g >= 1000) return `${trimNumber(g / 1000, 2)} kg`;
  return `${trimNumber(g, g < 10 ? 1 : 0)} g`;
}

/** Display a macro amount: one decimal under 10 g, whole grams above. */
export function formatMacro(g: number): string {
  const v = fin(g);
  return v < 10 ? trimNumber(v, 1) : String(Math.round(v));
}

export function formatKcal(kcal: number): string {
  return Math.round(Number.isFinite(kcal) ? kcal : 0).toLocaleString('en-US');
}

export interface FoodValueCheck {
  errors: string[];
  warnings: string[];
}

/** Sanity checks for user-entered per-100 g values (blocking errors + soft warnings). */
export function checkFoodValues(per100: Nutrients): FoodValueCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const k of NUTRIENT_KEYS) {
    if (!Number.isFinite(per100[k]) || per100[k] < 0) errors.push(`${NUTRIENT_LABELS[k].label} can't be negative.`);
  }
  if (per100.kcal > 905) errors.push('More than 900 kcal per 100 g isn’t possible — check the serving size and calories.');
  const mass = fin(per100.protein) + fin(per100.carbs) + fin(per100.fat);
  if (mass > 100.5) errors.push('Protein, carbs and fat add up to more than 100 g per 100 g — check the serving size.');
  if (per100.sugar > per100.carbs + 0.5 && per100.carbs > 0) warnings.push('Sugar is higher than total carbs.');
  if (per100.satFat > per100.fat + 0.5 && per100.fat > 0) warnings.push('Saturated fat is higher than total fat.');
  const macroKcal = kcalFromMacros(per100.protein, per100.carbs, per100.fat);
  if (per100.kcal > 0 && macroKcal > 0) {
    const diff = Math.abs(macroKcal - per100.kcal) / Math.max(per100.kcal, macroKcal);
    if (diff > 0.25 && Math.abs(macroKcal - per100.kcal) > 20) warnings.push(`Calories don’t match the macros (≈${Math.round(macroKcal)} kcal per 100 g from protein, carbs and fat).`);
  }
  return { errors, warnings };
}
