/**
 * Which amount a food row offers to log in one tap (audit NU-2, NU-3), in order:
 *  1. the amount typed in the search ("2 eggs", "150 g chicken") when the food has that unit;
 *  2. the amount last logged of this food;
 *  3. the food's default serving.
 * Pure: the caller passes the food's servings and its last logged amount.
 */
import type { Nutrients } from '../types';
import type { AmountUnit, QueryAmount } from './searchQuery';
import { defaultPortion, gramsFor, isBasicUnit, isLiquidFood, ML_PER, scaleNutrients, servingVolumeMl, unitOptions, type Serving } from './servings';

export type PortionKind = 'typed' | 'last' | 'default';

export interface FoodPortion {
  quantity: number;
  unit: string;
  grams: number;
  n: Nutrients;
  kind: PortionKind;
}

interface PortionFood {
  name: string;
  category?: string | null;
  servings: readonly Serving[];
  per100: Nutrients;
}

const round = (v: number, step: number) => Math.round(v / step) * step;

/** A serving label that counts pieces ("1 large", "1 medium (7" long)", "1 breast"), not weight or volume. */
export function isCountServing(label: string): boolean {
  const l = label.trim().toLowerCase();
  if (!l || isBasicUnit(l)) return false;
  if (servingVolumeMl(l) != null) return false;
  if (/^\d+(?:\.\d+)?\s*(g|gram|grams|oz|ounce|ounces|ml|lb|kg)\b/.test(l)) return false;
  if (/\b(cups?|tbsps?|tsps?|tablespoons?|teaspoons?|fl\.? ?oz|ml)\b/.test(l) && !/\(.*\)/.test(l)) return false;
  return true;
}

const COUNT_WORD: Partial<Record<AmountUnit, RegExp>> = {
  slice: /\bslices?\b/i,
  scoop: /\bscoops?\b/i,
  piece: /\b(pieces?|pcs?)\b/i,
};
const VOLUME_UNIT: Partial<Record<AmountUnit, string>> = { cup: '1 cup', tbsp: '1 tbsp', tsp: '1 tsp' };

/**
 * The quantity and unit for a typed amount on this food, or null when it has no matching unit
 * (then the row keeps its usual amount). Never guesses a weight: "2 eggs" needs a piece
 * serving, "1 cup" a cup measure (or ml for a drink).
 */
export function resolveAmount(food: PortionFood, a: QueryAmount): { quantity: number; unit: string } | null {
  const liquid = isLiquidFood(food);
  const opts = unitOptions(food.servings, { liquid });
  const has = (u: string) => opts.some((o) => o.unit === u);
  switch (a.unit) {
    case 'g':
    case 'oz':
      return { quantity: a.quantity, unit: a.unit };
    case 'ml':
    case 'fl oz':
      return has(a.unit) ? { quantity: a.quantity, unit: a.unit } : null;
    case 'cup':
    case 'tbsp':
    case 'tsp': {
      const exact = VOLUME_UNIT[a.unit]!;
      if (has(exact)) return { quantity: a.quantity, unit: exact };
      const listed = food.servings.find((s) => s.label.toLowerCase().startsWith(exact) && s.grams > 0);
      if (listed) return { quantity: a.quantity, unit: listed.label };
      if (has('ml')) return { quantity: Math.round(a.quantity * ML_PER[a.unit]), unit: 'ml' };
      return null;
    }
    case 'serving': {
      const p = defaultPortion(food.servings);
      return p.unit === 'g' ? null : { quantity: a.quantity * p.quantity, unit: p.unit };
    }
    case 'slice':
    case 'scoop':
    case 'piece': {
      const s = food.servings.find((x) => x.grams > 0 && COUNT_WORD[a.unit!]!.test(x.label));
      if (s) return { quantity: a.quantity, unit: s.label };
      if (a.unit !== 'piece') return null;
      break;
    }
    case null:
      break;
  }
  // A plain count ("2 eggs"): the default serving when it is a piece, else the first piece serving.
  const def = food.servings.find((x) => x.default && x.grams > 0);
  const piece = def && isCountServing(def.label) ? def : food.servings.find((x) => x.grams > 0 && isCountServing(x.label));
  return piece ? { quantity: a.quantity, unit: piece.label } : null;
}

/** The last logged amount, when it still works for this food (else its grams). */
export function lastAmount(food: PortionFood, last: { quantity: number; unit: string; grams: number | null }): { quantity: number; unit: string } | null {
  if (!(last.quantity > 0)) return null;
  if (gramsFor(last.quantity, last.unit, food.servings) != null) return { quantity: last.quantity, unit: last.unit };
  if (last.grams != null && last.grams > 0) return { quantity: round(last.grams, 1), unit: 'g' };
  return null;
}

/** What a row logs in one tap, with its grams and nutrients. */
export function portionFor(food: PortionFood, opts: { amount?: QueryAmount | null; last?: { quantity: number; unit: string; grams: number | null } | null } = {}): FoodPortion {
  const pick = (p: { quantity: number; unit: string } | null, kind: PortionKind): FoodPortion | null => {
    if (!p) return null;
    const grams = gramsFor(p.quantity, p.unit, food.servings);
    return grams != null && grams > 0 ? { ...p, grams, n: scaleNutrients(food.per100, grams), kind } : null;
  };
  const d = defaultPortion(food.servings);
  return (
    (opts.amount ? pick(resolveAmount(food, opts.amount), 'typed') : null) ??
    (opts.last ? pick(lastAmount(food, opts.last), 'last') : null) ??
    pick(d, 'default') ?? { quantity: 100, unit: 'g', grams: 100, n: scaleNutrients(food.per100, 100), kind: 'default' }
  );
}
