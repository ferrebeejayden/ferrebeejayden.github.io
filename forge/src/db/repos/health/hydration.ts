/** Hydration log. Amounts in ml; optional electrolytes in mg as entered by the user. */
import { dayKey, type DayKey } from '@/core/dates';

import { db } from '../../driver';
import { ALIVE, insert, remove } from '../../helpers';

export interface HydrationLog {
  id: string;
  date: DayKey;
  logged_at: number;
  amount_ml: number;
  beverage: string;
  sodium_mg: number | null;
  potassium_mg: number | null;
  magnesium_mg: number | null;
}

export interface WaterInput {
  amountMl: number;
  beverage?: string;
  /** Defaults to now; pass a time on another day to back-fill. */
  at?: number;
  sodiumMg?: number | null;
  potassiumMg?: number | null;
  magnesiumMg?: number | null;
}

export function logWater(i: WaterInput): string {
  if (!(i.amountMl > 0) || i.amountMl > 5000) throw new Error('Enter an amount between 1 ml and 5 L.');
  const at = i.at ?? Date.now();
  return insert('hydration_logs', {
    date: dayKey(at),
    logged_at: at,
    amount_ml: i.amountMl,
    beverage: i.beverage ?? 'water',
    sodium_mg: i.sodiumMg ?? null,
    potassium_mg: i.potassiumMg ?? null,
    magnesium_mg: i.magnesiumMg ?? null,
  });
}

export const deleteWater = (id: string) => remove('hydration_logs', id);

export function listWater(date: DayKey): HydrationLog[] {
  return db().all<HydrationLog>(`SELECT * FROM hydration_logs WHERE ${ALIVE} AND date = ? ORDER BY logged_at DESC, created_at DESC`, [date]);
}

export function waterTotal(date: DayKey): number {
  return db().get<{ ml: number | null }>(`SELECT SUM(amount_ml) AS ml FROM hydration_logs WHERE ${ALIVE} AND date = ?`, [date])?.ml ?? 0;
}

export function waterTotals(from: DayKey, to: DayKey): Map<DayKey, number> {
  const rows = db().all<{ date: DayKey; ml: number }>(`SELECT date, SUM(amount_ml) AS ml FROM hydration_logs WHERE ${ALIVE} AND date >= ? AND date <= ? GROUP BY date`, [from, to]);
  return new Map(rows.map((r) => [r.date, r.ml]));
}

/** Electrolyte totals for a day (mg), only counting entries that recorded them. */
export function electrolyteTotals(date: DayKey): { sodium: number; potassium: number; magnesium: number } {
  const r = db().get<{ s: number | null; p: number | null; m: number | null }>(`SELECT SUM(sodium_mg) AS s, SUM(potassium_mg) AS p, SUM(magnesium_mg) AS m FROM hydration_logs WHERE ${ALIVE} AND date = ?`, [date]);
  return { sodium: r?.s ?? 0, potassium: r?.p ?? 0, magnesium: r?.m ?? 0 };
}

/** Soft-deletes the most recent entry of the day. Returns it, or null if there was none. */
export function undoLastWater(date: DayKey): HydrationLog | null {
  const last = listWater(date)[0];
  if (!last) return null;
  deleteWater(last.id);
  return last;
}
