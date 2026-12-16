/**
 * Strength charts, one line per machine (pure).
 *
 * The same lift on two machines is two lifts as far as the numbers go: a 120 kg sled at one gym
 * and 140 kg on a lighter sled at another are not progress or regress. So sessions are split
 * the way records are (core/training/prs → prBucket): free weights and bodyweight compare
 * everywhere and stay one line; machines and cables get one line per recorded machine, or per
 * gym when no machine was recorded. Lines keep their colour slot by first use, all time, so a
 * machine keeps its colour whatever the date range shows.
 *
 * A line needs 3 sessions: with 1 or 2 the sessions are drawn as dots and the chart says how
 * many more it needs. No chart is drawn when no machine has 3.
 */
import { isMachineLoad, prBucket } from '@/core/training/prs';
import type { EquipmentType, LoadType } from '@/core/types';
import type { ExercisePlace } from '@/db/repos/exerciseLog';

/** Sessions needed before a line (a trend) is drawn. */
export const MIN_TREND_POINTS = 3;

export interface SeriesPoint {
  sessionId: string;
  at: number;
  loadType: LoadType;
  gymId: string | null;
  equipmentId: string | null;
}

export interface PlaceName {
  /** "Hammer Strength sled", "City Gym", "All sessions". */
  label: string;
  /** "City Gym", "machine not recorded", or null. */
  sub: string | null;
  kind: 'machine' | 'gym' | 'all';
}

export interface StrengthSeries<P extends SeriesPoint> {
  key: string;
  label: string;
  sub: string | null;
  kind: PlaceName['kind'];
  /** Colour slot (first use, all time). */
  slot: number;
  points: P[];
  /** Enough sessions for a line. */
  trend: boolean;
}

/** The key a session's numbers compare under (the records' bucket). */
export const seriesKey = (p: Pick<SeriesPoint, 'loadType' | 'gymId' | 'equipmentId'>, equipment: EquipmentType | null | undefined): string =>
  prBucket({ loadType: p.loadType, equipment, equipmentId: p.equipmentId, gymId: p.gymId });

/** A short name for a place a lift was done (machine, else gym). */
export function placeName(
  key: string,
  o: { equipmentId: string | null; equipmentName?: string | null; gymId: string | null; gymName?: string | null },
  machineLoad: boolean,
): PlaceName {
  if (!machineLoad) return { label: 'All sessions', sub: null, kind: 'all' };
  if (key.includes('|m|')) return { label: o.equipmentName?.trim() || 'Removed machine', sub: o.gymId ? o.gymName?.trim() || 'Removed gym' : null, kind: 'machine' };
  return { label: o.gymId ? o.gymName?.trim() || 'Removed gym' : 'No gym set', sub: 'machine not recorded', kind: 'gym' };
}

/** The places of an exercise by series key, in colour-slot order (first use first). */
export function placeIndex(places: readonly ExercisePlace[], equipment: EquipmentType | null | undefined): Map<string, PlaceName & { slot: number }> {
  const out = new Map<string, PlaceName & { slot: number }>();
  for (const p of places) {
    const key = seriesKey(p, equipment);
    if (out.has(key)) continue;
    out.set(key, { ...placeName(key, p, isMachineLoad(p.loadType, equipment)), slot: out.size });
  }
  return out;
}

/**
 * Splits one load type's sessions (oldest first) into lines by machine. Places missing from the
 * index (logged after it was read) get the next slots, named generically.
 */
export function splitSeries<P extends SeriesPoint>(points: readonly P[], o: { equipment?: EquipmentType | null; places: Map<string, PlaceName & { slot: number }> }): StrengthSeries<P>[] {
  const groups = new Map<string, P[]>();
  for (const p of points) {
    const k = seriesKey(p, o.equipment);
    const g = groups.get(k);
    if (g) g.push(p);
    else groups.set(k, [p]);
  }
  let extra = o.places.size;
  const out: StrengthSeries<P>[] = [];
  for (const [key, pts] of groups) {
    const known = o.places.get(key);
    const name = known ?? { ...placeName(key, pts[0], isMachineLoad(pts[0].loadType, o.equipment)), slot: extra++ };
    out.push({ key, label: name.label, sub: name.sub, kind: name.kind, slot: name.slot, points: pts, trend: pts.length >= MIN_TREND_POINTS });
  }
  return out.sort((a, b) => a.slot - b.slot);
}

/** What the chart can honestly show. */
export type ChartState = { kind: 'empty' } | { kind: 'few'; sessions: number; needed: number } | { kind: 'ok' };

export function chartState(series: readonly StrengthSeries<SeriesPoint>[]): ChartState {
  const total = series.reduce((n, s) => n + s.points.length, 0);
  if (!total) return { kind: 'empty' };
  const most = Math.max(...series.map((s) => s.points.length));
  if (most < MIN_TREND_POINTS) return { kind: 'few', sessions: most, needed: MIN_TREND_POINTS - most };
  return { kind: 'ok' };
}

/** "Log 1 more session to see a trend" / "… on Cybex sled …". */
export function fewText(needed: number, where?: string | null): string {
  return `Log ${needed} more session${needed === 1 ? '' : 's'}${where ? ` on ${where}` : ''} to see a trend. A line needs ${MIN_TREND_POINTS} sessions.`;
}

/** The series whose latest session is the most recent (what the user does now). */
export function currentSeries<P extends SeriesPoint>(series: readonly StrengthSeries<P>[]): StrengthSeries<P> | null {
  let best: StrengthSeries<P> | null = null;
  for (const s of series) if (!best || s.points[s.points.length - 1].at > best.points[best.points.length - 1].at) best = s;
  return best;
}

/** First → latest change of a line, only when it is a trend (null otherwise). */
export function seriesChange(values: readonly number[]): { from: number; to: number; delta: number; pct: number | null } | null {
  if (values.length < MIN_TREND_POINTS) return null;
  const from = values[0];
  const to = values[values.length - 1];
  return { from, to, delta: to - from, pct: from > 0 ? (to - from) / from : null };
}
