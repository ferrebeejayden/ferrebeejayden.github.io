/**
 * Grocery list aggregation from meal-plan items. Recipes are expanded into their
 * ingredients scaled by planned servings; identical foods are summed by food id.
 */
import type { FoodCategory } from '../types';
import { describeGrams, formatGrams, type Serving } from './servings';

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

/** Flattens plan items into per-food gram lines (recipes → ingredients × servings / batch servings). */
export function planGroceryLines(items: readonly PlanItemLike[], recipes: ReadonlyMap<string, RecipeLike>, foods: ReadonlyMap<string, FoodLike>): GroceryLine[] {
  const out: GroceryLine[] = [];
  for (const it of items) {
    if (it.recipeId) {
      const r = recipes.get(it.recipeId);
      if (!r) continue;
      const factor = (it.servings > 0 ? it.servings : 1) / (r.servings > 0 ? r.servings : 1);
      for (const ing of r.ingredients) {
        const f = foods.get(ing.foodId);
        out.push({ foodId: ing.foodId, name: f?.name ?? ing.name, grams: ing.grams * factor, category: f?.category ?? null });
      }
    } else if (it.foodId && it.grams != null && it.grams > 0) {
      const f = foods.get(it.foodId);
      out.push({ foodId: it.foodId, name: f?.name ?? it.name, grams: it.grams, category: f?.category ?? null });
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

/** "450 g" or "≈ 3 medium · 354 g" when the food has a household serving. */
export function groceryQuantityLabel(grams: number, servings: readonly Serving[] = []): string {
  const s = servings.find((x) => x.grams > 0 && !/^1?\s*(g|gram|oz)\b/i.test(x.label));
  if (s) {
    const n = grams / s.grams;
    if (n >= 0.75 && n <= 60) {
      const count = Math.ceil(n * 2 - 0.05) / 2;
      const d = describeGrams(count * s.grams, [s]);
      if (d.unit !== 'g') return `≈ ${d.label.replace(/ \(.+\)$/, '')} · ${formatGrams(grams)}`;
    }
  }
  return formatGrams(grams);
}
