/**
 * A day's logging state (`nutrition_days`, 1.6): complete, incomplete or fasting, id = the date.
 * The adaptive estimate and Insights count complete days (and days that look complete, see
 * core/nutrition/days.ts) and leave the rest out instead of treating them as low intake.
 *
 * 1.5 kept "Day fully logged" as a list of dates in kv (`nutrition.complete_days`). Those dates
 * still read as complete when a day has no row, and marking a day complete still writes the list,
 * so a backup opened in 1.5 shows the same days.
 */
import { range, type DayKey } from '@/core/dates';
import { isDayStatus, type DayStatus, type LoggedDay } from '@/core/nutrition/days';

import { emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, kvGet, kvSet, remove, upsert } from '../../helpers';
import { dailyTotals } from './entries';

const LEGACY_KEY = 'nutrition.complete_days';
/** Live-query dependency for anything that reads day states. */
export const COMPLETE_DAYS_TABLE = 'nutrition_days';
const LEGACY_TABLE = `kv:${LEGACY_KEY}`;
/** Both tables (rows and the 1.5 list), for `useLive` dependencies. */
export const DAY_STATUS_TABLES = [COMPLETE_DAYS_TABLE, LEGACY_TABLE] as const;

const legacyComplete = (): Set<DayKey> => new Set(kvGet<string[]>(LEGACY_KEY, []));

/** Day states in [from, to] (rows first, then the 1.5 list as complete). */
export function dayStatuses(from: DayKey, to: DayKey): Map<DayKey, DayStatus> {
  const out = new Map<DayKey, DayStatus>();
  for (const d of legacyComplete()) if (d >= from && d <= to) out.set(d, 'complete');
  const rows = db().all<{ id: string; status: string; deleted_at: number | null }>('SELECT id, status, deleted_at FROM nutrition_days WHERE id >= ? AND id <= ?', [from, to]);
  for (const r of rows) {
    if (r.deleted_at != null) continue;
    if (isDayStatus(r.status)) out.set(r.id, r.status);
  }
  return out;
}

export function getDayStatus(date: DayKey): DayStatus | null {
  return dayStatuses(date, date).get(date) ?? null;
}

/** Sets (or clears, with null) a day's state. Writes the 1.5 list too, for older builds. */
export function setDayStatus(date: DayKey, status: DayStatus | null): void {
  if (status) upsert('nutrition_days', { id: date, date, status }, { emit: false });
  else if (db().get(`SELECT id FROM nutrition_days WHERE id = ? AND ${ALIVE}`, [date])) remove('nutrition_days', date, { emit: false });
  const s = legacyComplete();
  const had = s.has(date);
  if (status === 'complete' || status === 'fasting') s.add(date);
  else s.delete(date);
  if (had !== s.has(date)) kvSet(LEGACY_KEY, [...s].sort().slice(-400));
  emit('nutrition_days');
}

/** Days marked complete or fasting (the 1.5 "Day fully logged" meaning). */
export function completeDays(from: DayKey = '0000-01-01', to: DayKey = '9999-12-31'): Set<DayKey> {
  const out = new Set<DayKey>();
  for (const [d, s] of dayStatuses(from, to)) if (s === 'complete' || s === 'fasting') out.add(d);
  return out;
}

export function isDayComplete(date: DayKey): boolean {
  const s = getDayStatus(date);
  return s === 'complete' || s === 'fasting';
}

/** 1.5 switch: on = complete, off = no state (automatic). */
export function setDayComplete(date: DayKey, complete: boolean): void {
  setDayStatus(date, complete ? 'complete' : null);
}

/** Every day in [from, to] with calories, entries, meals with food and the day's state. */
export function loggedDays(from: DayKey, to: DayKey): LoggedDay[] {
  const totals = new Map(dailyTotals(from, to).map((d) => [d.date, d]));
  const meals = new Map(
    db()
      .all<{ date: string; n: number }>(`SELECT date, COUNT(DISTINCT meal) AS n FROM food_entries WHERE ${ALIVE} AND date >= ? AND date <= ? GROUP BY date`, [from, to])
      .map((r) => [r.date, Number(r.n)]),
  );
  const states = dayStatuses(from, to);
  return range(from, to).map((date) => {
    const t = totals.get(date);
    return { date, kcal: t?.kcal ?? 0, entries: t?.entries ?? 0, meals: meals.get(date) ?? 0, status: states.get(date) ?? null };
  });
}
