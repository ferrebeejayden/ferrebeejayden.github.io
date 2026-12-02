/**
 * Recipe nutrition. Ingredients are weighed raw/as-added; an optional cooked weight of the
 * whole batch turns totals into per-100 g cooked values (water loss or gain while cooking
 * changes grams, not nutrients).
 */
import { EMPTY_NUTRIENTS, type Nutrients } from '../types';
import { multiplyNutrients, scaleNutrients, sumNutrients } from './servings';

export interface RecipeIngredientInput {
  grams: number;
  per100: Nutrients;
}

export interface RecipeNutrition {
  total: Nutrients;
  perServing: Nutrients;
  /** Per 100 g of the finished dish (cooked weight when given, else the raw sum). */
  per100g: Nutrients;
  rawGrams: number;
  /** Weight of the finished batch. */
  yieldGrams: number;
  servingGrams: number;
  servings: number;
}

export function recipeNutrition(ingredients: readonly RecipeIngredientInput[], servings: number, cookedWeightG?: number | null): RecipeNutrition {
  const total = sumNutrients(ingredients.map((i) => scaleNutrients(i.per100, i.grams)));
  const rawGrams = ingredients.reduce((s, i) => s + (Number.isFinite(i.grams) && i.grams > 0 ? i.grams : 0), 0);
  const n = Number.isFinite(servings) && servings > 0 ? servings : 1;
  const yieldGrams = cookedWeightG != null && cookedWeightG > 0 ? cookedWeightG : rawGrams;
  return {
    total,
    perServing: multiplyNutrients(total, 1 / n),
    per100g: yieldGrams > 0 ? multiplyNutrients(total, 100 / yieldGrams) : { ...EMPTY_NUTRIENTS },
    rawGrams,
    yieldGrams,
    servingGrams: yieldGrams / n,
    servings: n,
  };
}
