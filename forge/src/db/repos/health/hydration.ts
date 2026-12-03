/** Hydration log. Amounts in ml; optional electrolytes in mg as entered by the user. */
import { dayKey, type DayKey } from '@/core/dates';

import { db } from '../../driver';
import { ALIVE, insert, remove, update } from '../../helpers';

export interface HydrationLog {
  id: string;
  date: DayKey;
  logged_at: number;
  amount_ml: number;
  beverage: string;
  sodium_mg: number | null;
  potassium_mg: number | null;
  magnesium_mg: number | null;
  /** manual | assistant | file (see core/health/source). */
  source: string;
}

export interface WaterInput {
  amountMl: number;
  beverage?: string;
  /** Defaults to now; pass a time on another day to back-fill. */
  at?: number;
  sodiumMg?: number | null;
  potassiumMg?: number | null;
  magnesiumMg?: number | null;
  source?: 'manual' | 'assistant';
}

/** Returns an error message for impossible entries, else null. */
export function validateWater(i: Pick<WaterInput, 'amountMl' | 'at' | 'sodiumMg' | 'potassiumMg' | 'magnesiumMg'>, nowMs = Date.now()): string | null {
  if (!Number.isFinite(i.amountMl) || !(i.amountMl >= 1) || i.amountMl > 5000) return 'Enter an amount between 1 ml and 5 L.';
  if (i.at != null && i.at > nowMs + 5 * 60000) return 'That time is in the future.';
  for (const mg of [i.sodiumMg, i.potassiumMg, i.magnesiumMg]) if (mg != null && (!Number.isFinite(mg) || mg < 0 || mg > 10000)) return 'Electrolytes must be between 0 and 10,000 mg.';
  return null;
}

export function logWater(i: WaterInput): string {
  const err = validateWater(i);
  if (err) throw new Error(err);
  const at = i.at ?? Date.now();
  return insert('hydration_logs', {
    date: dayKey(at),
    logged_at: at,
    amount_ml: i.amountMl,
    beverage: i.beverage ?? 'water',
    sodium_mg: i.sodiumMg ?? null,
    potassium_mg: i.potassiumMg ?? null,
    magnesium_mg: i.magnesiumMg ?? null,
    source: i.source ?? 'manual',
  });
}

/** Edits an entry (amount, drink, time, electrolytes). Moving the time to another day re-files it. */
export function updateWater(id: string, patch: Partial<Omit<WaterInput, 'source'>>): void {
  const cur = getWater(id);
  if (!cur) throw new Error('Entry not found.');
  const next = {
    amountMl: patch.amountMl ?? cur.amount_ml,
    at: patch.at ?? cur.logged_at,
    sodiumMg: patch.sodiumMg !== undefined ? patch.sodiumMg : cur.sodium_mg,
    potassiumMg: patch.potassiumMg !== undefined ? patch.potassiumMg : cur.potassium_mg,
    magnesiumMg: patch.magnesiumMg !== undefined ? patch.magnesiumMg : cur.magnesium_mg,
  };
  const err = validateWater(next);
  if (err) throw new Error(err);
  update('hydration_logs', id, {
    amount_ml: next.amountMl,
    logged_at: next.at,
    date: dayKey(next.at),
    beverage: patch.beverage ?? cur.beverage,
    sodium_mg: next.sodiumMg ?? null,
    potassium_mg: next.potassiumMg ?? null,
    magnesium_mg: next.magnesiumMg ?? null,
  });
}

export function getWater(id: string): HydrationLog | null {
  return db().get<HydrationLog>(`SELECT * FROM hydration_logs WHERE id = ? AND ${ALIVE}`, [id]) ?? null;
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

/** Distinct sources of the entries in [from, to] (for chart captions). */
export function waterSources(from: DayKey, to: DayKey): string[] {
  return db()
    .all<{ source: string }>(`SELECT DISTINCT source FROM hydration_logs WHERE ${ALIVE} AND date >= ? AND date <= ?`, [from, to])
    .map((r) => r.source);
}

/** Soft-deletes the most recent entry of the day. Returns it, or null if there was none. */
export function undoLastWater(date: DayKey): HydrationLog | null {
  const last = listWater(date)[0];
  if (!last) return null;
  deleteWater(last.id);
  return last;
}
