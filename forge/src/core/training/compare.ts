/**
 * Session-to-session comparisons (pure). Used on the finished-workout summary and in history:
 * "this time vs last time" for a whole template and for each exercise.
 *
 * Directions are always "better / worse" in the lifter's sense: for assisted exercises less
 * assistance (a higher effective load) is better, so a lower entered weight counts as up.
 */
import type { EquipmentType, LoadType, Side } from '../types';

export interface LogStats {
  /** Entered weight of the top set (kg). */
  topWeightKg: number | null;
  topReps: number | null;
  topSide?: Side | null;
  /** Load per rep of the top set (kg) after load-type maths; null when unknown. */
  topLoadKg: number | null;
  /** Best est. 1RM (kg); 0 = no estimate. */
  bestE1rm: number;
  e1rmLowConfidence?: boolean;
  reps: number;
  volumeKg: number;
  sets: number;
  loadType: LoadType;
}

export interface SessionTotalsLike {
  volumeKg: number;
  sets: number;
  reps: number;
  hardSets?: number;
  durationSec?: number | null;
}

export type Direction = 'up' | 'down' | 'same';
export type MetricKey = 'top' | 'e1rm' | 'reps' | 'volume' | 'sets' | 'hardSets' | 'duration';

export interface MetricDelta {
  key: MetricKey;
  label: string;
  current: number | null;
  previous: number | null;
  /** current − previous (in the metric's own unit; for "top" it is the load difference). */
  diff: number | null;
  /** Relative change (−1..∞), null when the previous value is 0 or unknown. */
  pct: number | null;
  /** null when either side is unknown. */
  direction: Direction | null;
}

export const METRIC_LABELS: Record<MetricKey, string> = {
  top: 'Top set',
  e1rm: 'Best est. 1RM',
  reps: 'Total reps',
  volume: 'Volume',
  sets: 'Working sets',
  hardSets: 'Hard sets',
  duration: 'Duration',
};

/** Changes smaller than this are "same" (rounding noise, plate maths). */
const SAME = { kg: 0.25, pct: 0.005 };

function delta(key: MetricKey, current: number | null, previous: number | null, sameAbs = 1e-9, samePct = 0): MetricDelta {
  if (current == null || previous == null || !Number.isFinite(current) || !Number.isFinite(previous)) {
    return { key, label: METRIC_LABELS[key], current, previous, diff: null, pct: null, direction: null };
  }
  const diff = current - previous;
  const pct = previous !== 0 ? diff / Math.abs(previous) : null;
  const same = Math.abs(diff) <= sameAbs || (pct != null && Math.abs(pct) < samePct);
  return { key, label: METRIC_LABELS[key], current, previous, diff, pct, direction: same ? 'same' : diff > 0 ? 'up' : 'down' };
}

/** A sortable "how heavy was the top set" value; higher is better for every load type. */
export function topSetScore(s: Pick<LogStats, 'topLoadKg' | 'topWeightKg' | 'loadType'>): number | null {
  if (s.topLoadKg != null) return s.topLoadKg;
  if (s.topWeightKg == null) return null;
  // Unknown bodyweight: entered weight still orders sets (assistance inverted).
  return s.loadType === 'assisted' ? -s.topWeightKg : s.topWeightKg;
}

/**
 * Top set direction: heavier load wins; at the same load, more reps wins. Loads are only
 * comparable when both sessions used the same load type.
 */
export function compareTopSet(cur: LogStats, prev: LogStats): MetricDelta {
  if (cur.loadType !== prev.loadType) return delta('top', null, null);
  const a = topSetScore(cur);
  const b = topSetScore(prev);
  const d = delta('top', a, b, SAME.kg / 2);
  if (d.direction === 'same' && cur.topReps != null && prev.topReps != null && cur.topReps !== prev.topReps) {
    return { ...d, direction: cur.topReps > prev.topReps ? 'up' : 'down' };
  }
  return d;
}

/** Exercise vs the previous time it was done. `prev` null → first time (no deltas). */
export function compareLogs(cur: LogStats, prev: LogStats | null): MetricDelta[] {
  if (!prev) return [];
  const sameType = cur.loadType === prev.loadType;
  return [
    compareTopSet(cur, prev),
    sameType ? delta('e1rm', cur.bestE1rm || null, prev.bestE1rm || null, SAME.kg) : delta('e1rm', null, null),
    delta('reps', cur.reps, prev.reps),
    sameType ? delta('volume', cur.volumeKg, prev.volumeKg, SAME.kg, SAME.pct) : delta('volume', null, null),
    delta('sets', cur.sets, prev.sets),
  ];
}

/** Whole session vs the previous session of the same template. */
export function compareSessions(cur: SessionTotalsLike, prev: SessionTotalsLike | null): MetricDelta[] {
  if (!prev) return [];
  const out = [delta('volume', cur.volumeKg, prev.volumeKg, SAME.kg, SAME.pct), delta('sets', cur.sets, prev.sets), delta('reps', cur.reps, prev.reps)];
  if (cur.hardSets != null && prev.hardSets != null) out.push(delta('hardSets', cur.hardSets, prev.hardSets));
  if (cur.durationSec && prev.durationSec) out.push(delta('duration', cur.durationSec, prev.durationSec, 30));
  return out;
}

const MACHINE_TYPES = new Set<EquipmentType>(['cable', 'smith_machine', 'machine_plate', 'machine_selectorized', 'hammer_strength', 'mts', 'assisted_machine', 'sled', 'cardio_machine']);

/**
 * Identity of the machine an exercise was done on, for "different machine" labels: the linked
 * equipment when there is one, else the gym for machine/stack exercises (another gym's machine is
 * another machine). Free weights and bodyweight → null (no machine to compare).
 */
export function machineKey(log: { equipmentId: string | null; gymId: string | null; loadType: LoadType; equipment: EquipmentType | null }): string | null {
  if (log.equipmentId) return `eq:${log.equipmentId}`;
  if (log.loadType === 'stack' || (log.equipment && MACHINE_TYPES.has(log.equipment))) return `gym:${log.gymId ?? ''}`;
  return null;
}

/** Summary line for a set of deltas ("3 up, 1 down"). */
export function tally(deltas: MetricDelta[]): { up: number; down: number; same: number } {
  const t = { up: 0, down: 0, same: 0 };
  for (const d of deltas) if (d.direction) t[d.direction]++;
  return t;
}
