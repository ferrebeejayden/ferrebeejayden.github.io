/**
 * Food form values (nutrition label → per 100 g food input). Pure, so it is unit tested
 * without the UI. Used by FoodForm (custom foods and the barcode confirm step).
 */
import { TAGGABLE_GROUPS, type FoodFacts, type IngredientGroup } from '@/core/nutrition/diet';
import { cleanBarcode, isValidGtin, type ParsedProduct } from '@/core/nutrition/foodApis';
import { checkFoodValues, kcalFromMacros, NUTRIENT_KEYS, perServingToPer100, scaleNutrients, type Serving } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS, type Nutrients } from '@/core/types';
import type { Food, FoodInput } from '@/db/repos/nutrition';

export type NutrientValues = Record<keyof Nutrients, number | null>;

export interface FoodFormValues {
  name: string;
  brand: string;
  barcode: string;
  basis: 'serving' | '100g';
  servingLabel: string;
  /** The serving size, in `servingUnit` (ml counts as 1 g per ml, audit NU-23). */
  servingGrams: number | null;
  servingUnit: 'g' | 'ml';
  nutrients: NutrientValues;
  extraServings: { label: string; grams: number | null }[];
  /** Kept from the source food so editing or copying doesn't lose them. */
  category: string | null;
  state: 'raw' | 'cooked' | null;
  /** Verified facts from the source (product data or earlier tags). */
  facts: FoodFacts | null;
  /** The user's "contains" tags; null = not touched (facts stay as they are). */
  tags: IngredientGroup[] | null;
}

const emptyValues = (): NutrientValues => Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, null])) as NutrientValues;
const toValues = (n: Nutrients): NutrientValues => Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, Math.round(n[k] * 10) / 10])) as NutrientValues;

export function blankFoodValues(over: Partial<FoodFormValues> = {}): FoodFormValues {
  return {
    name: '',
    brand: '',
    barcode: '',
    basis: 'serving',
    servingLabel: '1 serving',
    servingGrams: null,
    servingUnit: 'g',
    nutrients: emptyValues(),
    extraServings: [],
    category: null,
    state: null,
    facts: null,
    tags: null,
    ...over,
  };
}

/** Form values from a stored food: per default serving when it has one, else per 100 g. */
export function valuesFromFood(f: Food): FoodFormValues {
  const def = f.servings.find((s) => s.default) ?? (f.source === 'usda' ? undefined : f.servings[0]);
  const rest = f.servings.filter((s) => s !== def).map((s) => ({ label: s.label, grams: s.grams }));
  const keep = { category: f.category, state: f.state, facts: f.facts, tags: f.facts?.source === 'user' ? [...f.facts.contains] : null };
  // A serving saved in ml ("1 bottle (500 ml)" = 500 g) edits as 500 ml again.
  const ml = def ? ML_SUFFIX.exec(def.label) : null;
  const inMl = !!ml && !!def && Math.abs(Number(ml[1]) - def.grams) < 0.5;
  if (def)
    return {
      name: f.name,
      brand: f.brand ?? '',
      barcode: f.barcode ?? '',
      basis: 'serving',
      servingLabel: inMl ? def.label.slice(0, ml!.index).trim() : def.label,
      servingGrams: def.grams,
      servingUnit: inMl ? 'ml' : 'g',
      nutrients: toValues(scaleNutrients(f.per100, def.grams)),
      extraServings: rest,
      ...keep,
    };
  return { name: f.name, brand: f.brand ?? '', barcode: f.barcode ?? '', basis: '100g', servingLabel: '', servingGrams: null, servingUnit: 'g', nutrients: toValues(f.per100), extraServings: rest, ...keep };
}

/** Form values from an Open Food Facts product (per 100 g as published; missing values left blank). */
export function valuesFromProduct(p: ParsedProduct): FoodFormValues {
  const n = toValues(p.per100);
  for (const k of p.missing) n[k] = null;
  return {
    name: p.name,
    brand: p.brand ?? '',
    barcode: p.barcode,
    basis: '100g',
    servingLabel: p.serving?.label ?? '',
    servingGrams: p.serving?.grams ?? null,
    servingUnit: 'g',
    nutrients: n,
    extraServings: [],
    category: null,
    state: null,
    facts: p.facts,
    tags: null,
  };
}

/**
 * The food an Open Food Facts product becomes when saved unchanged: the barcode screen's form
 * values, checked the same way, so search results and scanned products get the same per-100 g
 * values, label serving and units. Null when the values need fixing from the label first.
 */
export function foodInputFromProduct(p: ParsedProduct): NonNullable<FoodFormResult['input']> | null {
  return evaluateFoodForm(valuesFromProduct(p)).input;
}

/** Facts to store: the user's tags when they set any (keeping a published ingredient list), else the source's. */
export function factsFromForm(v: Pick<FoodFormValues, 'facts' | 'tags'>): FoodFacts | null {
  if (v.tags == null) return v.facts;
  const out: FoodFacts = { source: 'user', contains: TAGGABLE_GROUPS.filter((g) => v.tags!.includes(g)) };
  if (v.facts?.ingredients) out.ingredients = v.facts.ingredients;
  return out;
}

const ML_SUFFIX = /\(\s*([\d.]+)\s*ml\s*\)\s*$/i;

const servingLabel = (s: string) => {
  const t = s.trim();
  if (!t) return '1 serving';
  return /^\d/.test(t) ? t : `1 ${t}`;
};

export interface FoodFormResult {
  input: Omit<FoodInput, 'id' | 'source' | 'sourceRef'> | null;
  errors: string[];
  warnings: string[];
  derivedKcal: number | null;
}

export function evaluateFoodForm(v: FoodFormValues): FoodFormResult {
  const errors: string[] = [];
  if (!v.name.trim()) errors.push('Give the food a name.');
  const raw: Nutrients = { ...EMPTY_NUTRIENTS };
  for (const k of NUTRIENT_KEYS) raw[k] = v.nutrients[k] ?? 0;
  const derivedKcal = v.nutrients.kcal == null && (raw.protein || raw.carbs || raw.fat) ? Math.round(kcalFromMacros(raw.protein, raw.carbs, raw.fat)) : null;
  if (derivedKcal != null) raw.kcal = derivedKcal;
  if (v.nutrients.kcal == null && derivedKcal == null) errors.push('Enter calories (or protein, carbs and fat).');
  const g = v.servingGrams;
  if (v.basis === 'serving' && !(g != null && g > 0)) errors.push(`Enter the serving size in ${v.servingUnit === 'ml' ? 'ml' : 'grams'} — it’s on the label next to the serving.`);
  const per100 = v.basis === 'serving' ? (g && g > 0 ? perServingToPer100(raw, g) : raw) : raw;
  const check = checkFoodValues(per100);
  errors.push(...check.errors);
  const code = cleanBarcode(v.barcode);
  const warnings = [...check.warnings];
  if (code && !isValidGtin(code)) warnings.push('The barcode doesn’t look like a standard EAN/UPC code.');
  const servings: Serving[] = [];
  if (g != null && g > 0) {
    // In ml: stored as grams at 1 g per ml, and the label keeps the volume, so the food is
    // offered in ml and fl oz too.
    const label = servingLabel(v.servingLabel);
    const ml = v.servingUnit === 'ml' && !/\bml\b/i.test(label) ? `${label} (${Math.round(g * 10) / 10} ml)` : label;
    servings.push({ label: ml, grams: g, default: true });
  }
  for (const s of v.extraServings) if (s.label.trim() && s.grams != null && s.grams > 0) servings.push({ label: servingLabel(s.label), grams: s.grams });
  return {
    input: errors.length ? null : { name: v.name.trim(), brand: v.brand.trim() || null, barcode: code || null, servings, per100, category: v.category, state: v.state, facts: factsFromForm(v) },
    errors,
    warnings,
    derivedKcal,
  };
}
