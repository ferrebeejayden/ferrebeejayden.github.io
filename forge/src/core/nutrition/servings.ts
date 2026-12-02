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
}

/**
 * Units a food can be logged in: grams, ounces, ml for drinks (≈1 g/ml) and the food's
 * household servings.
 */
export function unitOptions(servings: readonly Serving[], opts: { liquid?: boolean } = {}): UnitOption[] {
  const out: UnitOption[] = [
    { unit: 'g', label: 'g', grams: 1 },
    { unit: 'oz', label: 'oz', grams: G_PER_OZ },
  ];
  if (opts.liquid) out.push({ unit: 'ml', label: 'ml', grams: 1 });
  const seen = new Set(out.map((o) => o.unit));
  for (const s of servings) {
    if (!s.label || !(s.grams > 0) || seen.has(s.label)) continue;
    seen.add(s.label);
    out.push({ unit: s.label, label: s.label, grams: s.grams });
  }
  return out;
}

/** Grams for `quantity` of `unit`, or null when the unit isn't known for this food. */
export function gramsFor(quantity: number, unit: string, servings: readonly Serving[]): number | null {
  const q = fin(quantity);
  switch (unit) {
    case 'g':
    case 'ml':
      return q;
    case 'oz':
      return q * G_PER_OZ;
    case 'kg':
      return q * 1000;
    case 'lb':
      return q * 453.59237;
  }
  const s = servings.find((x) => x.label === unit);
  return s && s.grams > 0 ? q * s.grams : null;
}

/** Initial quantity + unit when a food is opened: the default serving, else the first, else 100 g. */
export function defaultPortion(servings: readonly Serving[]): { quantity: number; unit: string } {
  const s = servings.find((x) => x.default && x.grams > 0) ?? servings.find((x) => x.grams > 0);
  return s ? { quantity: 1, unit: s.label } : { quantity: 100, unit: 'g' };
}

/** "150 g", "5 oz", "2 medium" (from serving "1 medium"), "1.5 × cup". */
export function quantityLabel(quantity: number, unit: string): string {
  const q = trimNumber(quantity, 2);
  if (unit === 'g' || unit === 'oz' || unit === 'ml' || unit === 'kg' || unit === 'lb') return `${q} ${unit}`;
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
