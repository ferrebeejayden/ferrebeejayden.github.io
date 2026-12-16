/**
 * Which logged days are complete enough to trust (audit NC-7). The adaptive estimate and the
 * insights count complete days only, so a half-logged day never reads as eating little.
 *
 * - The person's answer wins: `complete`, `incomplete` or `fasting` (a fasting day is complete:
 *   low intake was real, not missing).
 * - Without an answer a day counts as complete automatically when it reaches at least 90 % of
 *   the person's median logged day AND has food in at least 3 meals (engineering defaults).
 * - Everything else is left out, never counted as zero.
 *
 * Pure (tests/nutritionDays.test.ts).
 */
import type { DayKey } from '../dates';

export const DAY_STATUSES = ['complete', 'incomplete', 'fasting'] as const;
export type DayStatus = (typeof DAY_STATUSES)[number];

export const isDayStatus = (v: unknown): v is DayStatus => DAY_STATUSES.includes(v as DayStatus);

export interface LoggedDay {
  date: DayKey;
  kcal: number;
  /** Food entries that day. */
  entries: number;
  /** Meals (slots) with at least one entry. */
  meals: number;
  /** The person's answer to "Was this day fully logged?" (null = not answered). */
  status: DayStatus | null;
}

/** A day counts automatically at ≥ 90 % of the median logged day… */
export const AUTO_COMPLETE_SHARE = 0.9;
/** …with food in at least 3 meals. */
export const AUTO_COMPLETE_MEALS = 3;

export type DayKind = 'complete' | 'fasting' | 'auto' | 'incomplete' | 'partial' | 'unlogged';

export const DAY_KIND_LABELS: Record<DayKind, string> = {
  complete: 'Marked complete',
  fasting: 'Fasting day',
  auto: 'Looks complete',
  incomplete: 'Marked not complete',
  partial: 'Possibly incomplete',
  unlogged: 'Nothing logged',
};

/** Days that count as fully logged. */
export const countsAsComplete = (k: DayKind): boolean => k === 'complete' || k === 'fasting' || k === 'auto';

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * The reference day for the automatic rule: the median of days marked complete when there are
 * at least 5 of them, else the median of every logged day not marked incomplete or fasting.
 */
export function referenceDayKcal(days: readonly LoggedDay[]): number | null {
  const marked = days.filter((d) => d.status === 'complete' && d.entries > 0).map((d) => d.kcal);
  if (marked.length >= 5) return median(marked);
  return median(days.filter((d) => d.entries > 0 && d.status !== 'incomplete' && d.status !== 'fasting').map((d) => d.kcal));
}

/** How one day counts. */
export function dayKind(d: LoggedDay, referenceKcal: number | null): DayKind {
  if (d.status === 'fasting') return 'fasting';
  if (d.status === 'complete') return d.entries > 0 ? 'complete' : 'unlogged';
  if (d.status === 'incomplete') return 'incomplete';
  if (!(d.entries > 0)) return 'unlogged';
  if (referenceKcal != null && referenceKcal > 0 && d.kcal >= AUTO_COMPLETE_SHARE * referenceKcal && d.meals >= AUTO_COMPLETE_MEALS) return 'auto';
  return 'partial';
}

export interface Completeness {
  days: { date: DayKey; kind: DayKind; kcal: number }[];
  complete: number;
  auto: number;
  fasting: number;
  incomplete: number;
  partial: number;
  unlogged: number;
  /** Days that count (complete + auto + fasting). */
  counted: number;
  /** counted ÷ all days in the range. */
  share: number;
  referenceKcal: number | null;
}

/** Every day in the range classified, with counts. `reference` defaults to `referenceDayKcal(days)`. */
export function completeness(days: readonly LoggedDay[], reference: number | null = referenceDayKcal(days)): Completeness {
  const out: Completeness = { days: [], complete: 0, auto: 0, fasting: 0, incomplete: 0, partial: 0, unlogged: 0, counted: 0, share: 0, referenceKcal: reference };
  for (const d of days) {
    const kind = dayKind(d, reference);
    out.days.push({ date: d.date, kind, kcal: d.kcal });
    out[kind]++;
    if (countsAsComplete(kind)) out.counted++;
  }
  out.share = days.length ? out.counted / days.length : 0;
  return out;
}
