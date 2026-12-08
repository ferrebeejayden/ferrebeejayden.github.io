/**
 * Progress photo sessions and comparisons (pure, unit tested). A session is every photo taken
 * on one day; comparisons pair two days for one view. Forge only lines photos up and shows
 * the weight and tape measurements you logged: it never estimates body fat, muscle or health
 * from a photo.
 */
import { diffDays, type DayKey } from '@/core/dates';
import type { PhotoPose, ProgressPhoto } from '@/db/repos/body';

export interface PhotoSession {
  date: DayKey;
  /** Newest photo per view on that day. */
  views: Partial<Record<PhotoPose, ProgressPhoto>>;
  /** Every photo that day, newest first. */
  photos: ProgressPhoto[];
  /** Weight saved with the photos, if any. */
  weightKg: number | null;
}

/** Groups photos (any order) into sessions, newest day first. */
export function groupSessions(photos: readonly ProgressPhoto[]): PhotoSession[] {
  const by = new Map<DayKey, ProgressPhoto[]>();
  for (const p of photos) {
    const list = by.get(p.date);
    if (list) list.push(p);
    else by.set(p.date, [p]);
  }
  return [...by.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, list]) => {
      const views: PhotoSession['views'] = {};
      for (const p of list) if (!views[p.pose]) views[p.pose] = p;
      return { date, views, photos: list, weightKg: list.find((p) => p.weight_kg != null)?.weight_kg ?? null };
    });
}

/** Days with a photo of this view, oldest first. */
export function datesWithView(sessions: readonly PhotoSession[], view: PhotoPose): DayKey[] {
  return sessions
    .filter((s) => s.views[view])
    .map((s) => s.date)
    .sort();
}

/** Views that appear on at least two days (comparable), in the usual order. */
export function comparableViews(sessions: readonly PhotoSession[]): PhotoPose[] {
  return (['front', 'side', 'back', 'other'] as const).filter((v) => datesWithView(sessions, v).length >= 2);
}

export interface ComparePair {
  before: DayKey;
  after: DayKey;
}

/**
 * The pair to show for a view: the requested days when both have that view, else the oldest
 * and the newest. `before` is always the earlier day. Null with fewer than two days.
 */
export function pickPair(sessions: readonly PhotoSession[], view: PhotoPose, want?: Partial<ComparePair>): ComparePair | null {
  const dates = datesWithView(sessions, view);
  if (dates.length < 2) return null;
  let a = want?.before && dates.includes(want.before) ? want.before : dates[0];
  let b = want?.after && dates.includes(want.after) ? want.after : dates[dates.length - 1];
  if (a === b) {
    // Both ends on one day: keep the end that was asked for and move the other to a neighbour.
    const i = dates.indexOf(a);
    const prev = dates[i - 1];
    const next = dates[i + 1];
    if (want?.after === b && prev) a = prev;
    else if (next) b = next;
    else a = prev;
  }
  return a < b ? { before: a, after: b } : { before: b, after: a };
}

/** The same pair the other way round (the after photo on the left). */
export const swapPair = (p: ComparePair): ComparePair => ({ before: p.after, after: p.before });

export interface MeasureValue {
  kind: string;
  value: number;
  date: DayKey;
}

export interface CompareStats {
  /** Whole days between the two days (always ≥ 0). */
  days: number;
  /** Later minus earlier, null when either is missing. */
  weightDeltaKg: number | null;
  /** Measurements logged for both days (each the latest on or before its day), later minus earlier. */
  measures: { kind: string; before: MeasureValue; after: MeasureValue; delta: number }[];
}

/**
 * Numbers to show beside a comparison. `measuresOn(day)` returns the latest logged value of
 * each tape measurement on or before that day.
 */
export function compareStats(pair: ComparePair, weight: { before: number | null; after: number | null }, measuresOn: (day: DayKey) => MeasureValue[]): CompareStats {
  const [early, late] = pair.before <= pair.after ? [pair.before, pair.after] : [pair.after, pair.before];
  const flip = early !== pair.before;
  const wEarly = flip ? weight.after : weight.before;
  const wLate = flip ? weight.before : weight.after;
  const a = new Map(measuresOn(early).map((m) => [m.kind, m]));
  const measures: CompareStats['measures'] = [];
  for (const m of measuresOn(late)) {
    const b = a.get(m.kind);
    // Only a value that changed day: the same old entry on both sides says nothing.
    if (b && !(b.date === m.date && b.value === m.value)) measures.push({ kind: m.kind, before: b, after: m, delta: Math.round((m.value - b.value) * 10) / 10 });
  }
  return { days: Math.abs(diffDays(early, late)), weightDeltaKg: wEarly != null && wLate != null ? Math.round((wLate - wEarly) * 100) / 100 : null, measures };
}

/** Slider position (0–1) after a step, kept inside the frame. */
export const stepSlider = (pos: number, delta: number) => Math.round(Math.max(0, Math.min(1, pos + delta)) * 100) / 100;

/** The most recent earlier photo of the same view (the "ghost" guide for a new photo). */
export function previousOfView(photos: readonly ProgressPhoto[], view: PhotoPose, before: DayKey): ProgressPhoto | null {
  let best: ProgressPhoto | null = null;
  for (const p of photos) if (p.pose === view && p.date < before && (!best || p.date > best.date)) best = p;
  if (best) return best;
  // Same day (a retake later in the day) counts when there is nothing older.
  for (const p of photos) if (p.pose === view && p.date === before) return p;
  return null;
}
