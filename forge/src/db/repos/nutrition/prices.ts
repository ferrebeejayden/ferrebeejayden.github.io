/**
 * Food prices the person entered (`food_prices`, 1.6). Forge never fetches or guesses a
 * price: every row here was typed in. A row is the price of one package (package_qty +
 * package_unit), or of the line as bought when it has no package size. Old rows are kept as
 * history; the newest one per food is "the last price" used for new grocery lists.
 */
import { today, type DayKey } from '@/core/dates';
import { isCurrencyCode } from '@/core/nutrition/plannerPrefs';
import { isPackUnit, type PackSize } from '@/core/nutrition/purchase';

import { db } from '../../driver';
import { ALIVE, insert, placeholders, remove, removeWhere } from '../../helpers';

export interface FoodPrice {
  id: string;
  foodId: string | null;
  name: string;
  price: number;
  pack: PackSize | null;
  store: string | null;
  currency: string | null;
  recordedOn: DayKey;
}

interface PriceRow {
  id: string;
  food_id: string | null;
  name: string;
  price: number;
  package_qty: number | null;
  package_unit: string | null;
  store: string | null;
  currency: string | null;
  recorded_on: string;
  created_at: number;
}

export const MAX_PRICE = 100000;

const mapPrice = (r: PriceRow): FoodPrice => ({
  id: r.id,
  foodId: r.food_id ?? null,
  name: r.name,
  price: Number(r.price),
  pack: r.package_qty != null && r.package_qty > 0 && isPackUnit(r.package_unit) ? { qty: Number(r.package_qty), unit: r.package_unit } : null,
  store: r.store ?? null,
  currency: isCurrencyCode(r.currency) ? r.currency : null,
  recordedOn: r.recorded_on,
});

export interface PriceInput {
  foodId?: string | null;
  name: string;
  price: number;
  packQty?: number | null;
  packUnit?: string | null;
  store?: string | null;
  currency?: string | null;
  recordedOn?: DayKey;
}

/** Records a price. Throws on values a person wouldn't mean (negative, absurd, unknown unit). */
export function addPrice(i: PriceInput, opts: { emit?: boolean } = {}): string {
  const name = i.name.trim();
  if (!name) throw new Error('Name the item.');
  if (!Number.isFinite(i.price) || i.price < 0 || i.price > MAX_PRICE) throw new Error('Enter a price between 0 and 100,000.');
  const hasPack = i.packQty != null;
  if (hasPack && (!Number.isFinite(i.packQty) || !(i.packQty! > 0) || i.packQty! > MAX_PRICE)) throw new Error('Enter a package size greater than zero.');
  if (hasPack && !isPackUnit(i.packUnit)) throw new Error('Choose a unit for the package size.');
  if (i.currency != null && !isCurrencyCode(i.currency)) throw new Error('Choose a currency.');
  return insert(
    'food_prices',
    {
      food_id: i.foodId ?? null,
      name: name.slice(0, 120),
      price: Math.round(i.price * 100) / 100,
      package_qty: hasPack ? Math.round(i.packQty! * 1000) / 1000 : null,
      package_unit: hasPack ? (i.packUnit as string) : null,
      store: i.store?.trim().slice(0, 60) || null,
      currency: i.currency ?? null,
      recorded_on: i.recordedOn ?? today(),
    },
    opts,
  );
}

/** The newest price for each of `foodIds` (all foods when omitted). */
export function lastPrices(foodIds?: readonly string[]): Map<string, FoodPrice> {
  const out = new Map<string, FoodPrice>();
  if (foodIds && !foodIds.length) return out;
  const where = foodIds ? `AND food_id IN (${placeholders(foodIds.length)})` : 'AND food_id IS NOT NULL';
  const rows = db().all<PriceRow>(`SELECT * FROM food_prices WHERE ${ALIVE} ${where} ORDER BY recorded_on DESC, created_at DESC`, foodIds ? [...foodIds] : []);
  for (const r of rows) if (r.food_id && !out.has(r.food_id)) out.set(r.food_id, mapPrice(r));
  return out;
}

export function lastPrice(foodId: string): FoodPrice | null {
  return lastPrices([foodId]).get(foodId) ?? null;
}

/** Every price recorded for a food, newest first. */
export function priceHistory(foodId: string): FoodPrice[] {
  return db().all<PriceRow>(`SELECT * FROM food_prices WHERE ${ALIVE} AND food_id = ? ORDER BY recorded_on DESC, created_at DESC`, [foodId]).map(mapPrice);
}

/** The latest price per food (and per name for prices without a food), newest first. */
export function listLatestPrices(): FoodPrice[] {
  const rows = db().all<PriceRow>(`SELECT * FROM food_prices WHERE ${ALIVE} ORDER BY recorded_on DESC, created_at DESC`);
  const seen = new Set<string>();
  const out: FoodPrice[] = [];
  for (const r of rows) {
    const k = r.food_id ? `f:${r.food_id}` : `n:${r.name.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(mapPrice(r));
  }
  return out;
}

export const deletePrice = (id: string) => remove('food_prices', id);

/** Removes every recorded price for a food (the person's "forget this price"). */
export function deletePricesFor(foodId: string): void {
  removeWhere('food_prices', 'food_id = ?', [foodId]);
}
