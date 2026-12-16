/**
 * Local-calendar date helpers. Day keys are 'YYYY-MM-DD' in the device's local timezone.
 * Weekday index: 0 = Monday … 6 = Sunday (ISO order) throughout the app.
 * Week start (Preferences.week_start) uses the same index: 0 = weeks start on Monday, 6 = on
 * Sunday. Calendars and weekly summaries get their days and order from the week helpers here.
 */
import { formatTimeOfDay, type ClockFormat } from './timeFormat';

export type DayKey = string;

const pad = (n: number) => String(n).padStart(2, '0');

export function dayKey(d: Date | number = new Date()): DayKey {
  const x = typeof d === 'number' ? new Date(d) : d;
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

export function parseDay(key: DayKey): Date {
  // Fast path for the usual 'YYYY-MM-DD' (called per day in multi-year trends and charts).
  if (key.length === 10 && key.charCodeAt(4) === 45 && key.charCodeAt(7) === 45) return new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8));
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function today(): DayKey {
  return dayKey(new Date());
}

export function addDays(key: DayKey, n: number): DayKey {
  const d = parseDay(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

/** Whole days from a to b (b - a), DST-safe. */
export function diffDays(a: DayKey, b: DayKey): number {
  const da = parseDay(a);
  const db = parseDay(b);
  return Math.round((Date.UTC(db.getFullYear(), db.getMonth(), db.getDate()) - Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())) / 86400000);
}

/** ISO weekday 0 = Monday … 6 = Sunday. */
export function weekday(key: DayKey | Date): number {
  const d = typeof key === 'string' ? parseDay(key) : key;
  return (d.getDay() + 6) % 7;
}

/**
 * A stored week start as an ISO weekday index (Preferences.week_start: 0 = Monday, 6 = Sunday).
 * Anything that isn't a whole number 0…6 means Monday.
 */
export function normalizeWeekStart(v: unknown): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 6 ? n : 0;
}

/** Position of `key` within its week: 0 for the first day of the week, 6 for the last. */
export function dayOfWeek(key: DayKey | Date, weekStart = 0): number {
  return (weekday(key) - normalizeWeekStart(weekStart) + 7) % 7;
}

/** Start of the week containing `key`. weekStart: 0 = Monday, 6 = Sunday. */
export function startOfWeek(key: DayKey, weekStart = 0): DayKey {
  return addDays(key, -dayOfWeek(key, weekStart));
}

/** Last day of the week containing `key`. */
export function endOfWeek(key: DayKey, weekStart = 0): DayKey {
  return addDays(startOfWeek(key, weekStart), 6);
}

/** The seven days of the week containing `key`, first day of the week first. */
export function weekDays(key: DayKey, weekStart = 0): DayKey[] {
  const from = startOfWeek(key, weekStart);
  return Array.from({ length: 7 }, (_, i) => addDays(from, i));
}

/** ISO weekday indexes (0 = Monday … 6 = Sunday) in display order for this week start. */
export function weekdayOrder(weekStart = 0): number[] {
  const s = normalizeWeekStart(weekStart);
  return Array.from({ length: 7 }, (_, i) => (i + s) % 7);
}

/** ISO weekday indexes, without duplicates, sorted into display order ("Sun, Mon, Wed"). */
export function sortWeekdays(days: readonly number[], weekStart = 0): number[] {
  const s = normalizeWeekStart(weekStart);
  return [...new Set(days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => ((a - s + 7) % 7) - ((b - s + 7) % 7));
}

/**
 * The month grid for `month`: the first cell (the first day of the week containing the 1st)
 * and the number of cells, always whole weeks (28, 35 or 42).
 */
export function monthGrid(month: DayKey, weekStart = 0): { from: DayKey; cells: number } {
  const first = startOfMonth(month);
  const from = startOfWeek(first, weekStart);
  return { from, cells: Math.ceil((diffDays(from, first) + daysInMonth(first)) / 7) * 7 };
}

export function startOfMonth(key: DayKey): DayKey {
  return key.slice(0, 8) + '01';
}

export function daysInMonth(key: DayKey): number {
  const d = parseDay(key);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

export function addMonths(key: DayKey, n: number): DayKey {
  const d = parseDay(startOfMonth(key));
  d.setMonth(d.getMonth() + n);
  return dayKey(d);
}

export function range(from: DayKey, to: DayKey): DayKey[] {
  const out: DayKey[] = [];
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k);
  return out;
}

export function startOfDayMs(key: DayKey): number {
  return parseDay(key).getTime();
}

export function endOfDayMs(key: DayKey): number {
  return parseDay(addDays(key, 1)).getTime() - 1;
}

export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const WEEKDAY_LETTER = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
export const WEEKDAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));

export function formatDay(key: DayKey, style: 'short' | 'long' | 'weekday' = 'short'): string {
  const d = parseDay(key);
  const wd = WEEKDAY_SHORT[weekday(d)];
  if (style === 'weekday') return wd;
  if (style === 'long') return `${WEEKDAY_LONG[weekday(d)]}, ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
  return `${wd}, ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
}

export function relativeDay(key: DayKey, ref: DayKey = today()): string {
  const n = diffDays(ref, key);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n < 0 && n > -7) return `${-n} days ago`;
  return formatDay(key);
}

/** "1:05:09" / "24:18" from seconds. */
export function formatDuration(sec: number, alwaysHours = false): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0 || alwaysHours) return `${pad(h)}:${pad(m)}:${pad(r)}`;
  return `${pad(m)}:${pad(r)}`;
}

/** "1h 12m" style. */
export function formatMinutes(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}m`;
  return r ? `${h}h ${pad(r)}m` : `${h}h`;
}

/** Local clock time ("7:05 PM" or "19:05", following the user's 12/24-hour setting; core/timeFormat). */
export function formatClock(ms: number, fmt?: ClockFormat): string {
  return formatTimeOfDay(ms, fmt);
}

/** 'HH:MM' → minutes after midnight. */
export function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function ageFromBirthDate(birth: DayKey, ref: DayKey = today()): number {
  const b = parseDay(birth);
  const r = parseDay(ref);
  let age = r.getFullYear() - b.getFullYear();
  if (r.getMonth() < b.getMonth() || (r.getMonth() === b.getMonth() && r.getDate() < b.getDate())) age--;
  return age;
}

export function birthDateFromAge(age: number, ref: DayKey = today()): DayKey {
  const r = parseDay(ref);
  return dayKey(new Date(r.getFullYear() - age, r.getMonth(), r.getDate()));
}
