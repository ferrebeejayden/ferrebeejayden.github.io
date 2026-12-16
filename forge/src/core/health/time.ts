/** Clock-time parsing/formatting for manual entry ("23:30", "11:30 pm", "7", "0730"). */
import { formatHm, type ClockFormat } from '../timeFormat';

/** Parses a clock time to minutes after midnight, or null if it isn't one. */
export function parseClock(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, '').replace('.', ':');
  const m = /^(\d{1,2})(?::?(\d{2}))?(a|am|p|pm)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const ap = m[3];
  if (min > 59) return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    if (ap.startsWith('a')) h = h === 12 ? 0 : h;
    else h = h === 12 ? 12 : h + 12;
  } else if (h > 23) return null;
  return h * 60 + min;
}

/**
 * "11:30 PM" or "23:30" from minutes after midnight (wraps outside 0–1439), following the
 * user's 12/24-hour setting (core/timeFormat) unless `fmt` is given.
 */
export function formatClockMin(min: number, fmt?: ClockFormat): string {
  return formatHm(min, fmt);
}

/** "HH:MM" (24 h) from minutes after midnight. */
export function toHm(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

const STRICT_HM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/**
 * Any clock time a person might type ("23:30", "11:30 pm", "7", "0730", "7.05") as a stored
 * 24-hour "HH:MM", or null when it isn't a time.
 */
export function readHm(text: string): string | null {
  const t = text.trim().replace('.', ':');
  const m = STRICT_HM.exec(t.length === 4 && !t.includes(':') ? `${t.slice(0, 2)}:${t.slice(2)}` : t);
  if (m) return `${m[1].padStart(2, '0')}:${m[2]}`;
  const min = parseClock(text);
  return min == null ? null : toHm(min);
}
