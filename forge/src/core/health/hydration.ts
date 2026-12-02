/** Hydration presets. Every beverage counts at face value toward the daily fluid total. */
import { toMl, type FluidUnit } from '../units';

export const BEVERAGES = ['water', 'sparkling', 'coffee', 'tea', 'milk', 'juice', 'sports_drink', 'electrolyte', 'soda', 'other'] as const;
export type Beverage = (typeof BEVERAGES)[number];

export const BEVERAGE_LABELS: Record<Beverage, string> = {
  water: 'Water',
  sparkling: 'Sparkling water',
  coffee: 'Coffee',
  tea: 'Tea',
  milk: 'Milk',
  juice: 'Juice',
  sports_drink: 'Sports drink',
  electrolyte: 'Electrolyte drink',
  soda: 'Soda',
  other: 'Other',
};

/** Quick-add amounts in ml for the user's fluid unit (round numbers in that unit). */
export function quickAddMl(u: FluidUnit): { ml: number; label: string }[] {
  return u === 'ml' ? [250, 500, 750].map((v) => ({ ml: v, label: `${v} ml` })) : [8, 16, 24].map((v) => ({ ml: toMl(v, 'oz'), label: `${v} oz` }));
}
