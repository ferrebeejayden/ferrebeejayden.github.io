/**
 * Recovery breaks (injury, illness, travel): editing the list stored in the progression
 * settings. One break can be ongoing at a time. While a break overlaps a week that misses the
 * weekly target, that week neither breaks nor extends a streak (docs/13-PROGRESSION.md §7).
 * Pure: settings in, settings out.
 */
import { addDays, type DayKey } from '../dates';

import type { BreakReason, ProgressionPrefs, RecoveryBreak } from './prefs';

/** The break covering `day`, if any (an ongoing break covers every day from its start). */
export function breakOn(prefs: Pick<ProgressionPrefs, 'breaks'>, day: DayKey): RecoveryBreak | null {
  return prefs.breaks.find((b) => b.from <= day && (b.to == null || day <= b.to)) ?? null;
}

/** The ongoing break (no end date), if any. */
export const ongoingBreak = (prefs: Pick<ProgressionPrefs, 'breaks'>): RecoveryBreak | null => prefs.breaks.find((b) => b.to == null) ?? null;

/**
 * Starts an ongoing break on `from`. When a break already covers that day (an ongoing one
 * always does), nothing changes: there is only ever one break at a time. A later break that
 * hasn't started yet is ended the day before `from` would overlap it — in practice the list is
 * only ever extended at the end.
 */
export function startBreak(prefs: ProgressionPrefs, o: { id: string; from: DayKey; reason: BreakReason }): ProgressionPrefs {
  if (breakOn(prefs, o.from)) return prefs;
  const next = { id: o.id, from: o.from, to: null, reason: o.reason };
  const later = prefs.breaks.find((b) => b.from > o.from);
  const added = later ? { ...next, to: addDays(later.from, -1) } : next;
  return { ...prefs, breaks: [...prefs.breaks, added].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)) };
}

/**
 * Ends a break on `day` (inclusive). Ending it on the day it started keeps that one day;
 * ending it before it started removes it.
 */
export function endBreak(prefs: ProgressionPrefs, id: string, day: DayKey): ProgressionPrefs {
  return {
    ...prefs,
    breaks: prefs.breaks.flatMap((b) => (b.id !== id ? [b] : day < b.from ? [] : [{ ...b, to: day }])),
  };
}

export function removeBreak(prefs: ProgressionPrefs, id: string): ProgressionPrefs {
  return { ...prefs, breaks: prefs.breaks.filter((b) => b.id !== id) };
}
