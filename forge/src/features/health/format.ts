/** Display helpers for health values in the user's units. */
import { diffDays, formatDay, formatMinutes, MONTHS_SHORT, parseDay, sortWeekdays, today as todayKey, WEEKDAY_SHORT, type DayKey } from '@/core/dates';
import { PACE_ACTIVITIES, paceBasis, paceSeconds } from '@/core/health/cardio';
import { displayWeight, formatDistance, trimNumber, type DistanceUnit, type WeightUnit } from '@/core/units';

export const formatSteps = (n: number | null | undefined) => (n == null ? '—' : Math.round(n).toLocaleString());
export const formatSleep = (min: number | null | undefined) => (min == null ? '—' : formatMinutes(min));
export const formatKg = (kg: number | null | undefined, u: WeightUnit, decimals = 1) => (kg == null ? '—' : `${displayWeight(kg, u, decimals)} ${u}`);

/** Signed change, e.g. "−0.4 kg/wk". */
export function formatDelta(v: number | null | undefined, unit: string, decimals = 1): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const r = Number(v.toFixed(decimals));
  if (r === 0) return `±0 ${unit}`;
  return `${r > 0 ? '+' : '−'}${trimNumber(Math.abs(r), decimals)} ${unit}`;
}

/** "5:24 /km" pace (rowing "/500 m", swimming "/100 m" or "/100 yd"). */
export function formatPace(distanceM: number | null | undefined, durationSec: number, u: DistanceUnit, activity = 'running'): string | null {
  const secPer = paceSeconds(activity, distanceM, durationSec, u);
  if (secPer == null) return null;
  const m = Math.floor(secPer / 60);
  const s = Math.round(secPer % 60);
  return `${s === 60 ? m + 1 : m}:${String(s === 60 ? 0 : s).padStart(2, '0')} /${paceBasis(activity, u).label}`;
}

export function formatSpeed(kmh: number | null | undefined, u: DistanceUnit): string | null {
  if (!kmh) return null;
  return u === 'km' ? `${trimNumber(kmh, 1)} km/h` : `${trimNumber(kmh / 1.609344, 1)} mph`;
}

/** Pace for running/walking-type activities, speed otherwise. */
export function paceOrSpeed(activity: string, distanceM: number | null, durationSec: number, kmh: number | null, u: DistanceUnit): string | null {
  return PACE_ACTIVITIES.has(activity) ? formatPace(distanceM, durationSec, u, activity) : formatSpeed(kmh, u);
}

export const formatDist = (m: number | null | undefined, u: DistanceUnit) => (m ? formatDistance(m, u, 2) : null);

/** "Dec 2" for chart axes. */
export function shortDate(key: DayKey): string {
  const d = parseDay(key);
  return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
}

export const longDate = (key: DayKey) => formatDay(key, 'long');

/** "today", "yesterday" or "Mon, Dec 21", to finish a sentence ("Saved 250 ml for yesterday"). */
export function dayPhrase(key: DayKey, ref: DayKey = todayKey()): string {
  const n = diffDays(ref, key);
  return n === 0 ? 'today' : n === -1 ? 'yesterday' : formatDay(key);
}

/**
 * A habit or supplement schedule: "Every day", "Weekdays", "Weekends", or the days in the
 * order of the user's week ("Sun, Mon, Wed" when weeks start on Sunday). `days` are ISO
 * weekday indexes (0 = Monday … 6 = Sunday); empty means every day.
 */
export function scheduleText(days: readonly number[], weekStart = 0): string {
  const d = sortWeekdays(days, weekStart);
  if (!d.length || d.length === 7) return 'Every day';
  const iso = [...d].sort((a, b) => a - b).join();
  if (iso === '0,1,2,3,4') return 'Weekdays';
  if (iso === '5,6') return 'Weekends';
  return d.map((i) => WEEKDAY_SHORT[i]).join(', ');
}
