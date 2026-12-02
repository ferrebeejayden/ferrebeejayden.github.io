import type { SetType } from '../types';

export interface PrevSet {
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  rir?: number | null;
  rpe?: number | null;
  durationSec?: number | null;
  distanceM?: number | null;
}

/**
 * Aligns previous-session sets to the current set list. Warm-ups match warm-ups in order;
 * all other set types match the previous working sets in order. Returns one entry
 * (or null) per current set.
 */
export function alignPrevious<T extends PrevSet>(current: { setType: SetType }[], previous: T[]): (T | null)[] {
  const prevWarm = previous.filter((s) => s.setType === 'warmup');
  const prevWork = previous.filter((s) => s.setType !== 'warmup');
  let wi = 0;
  let ki = 0;
  return current.map((c) => {
    if (c.setType === 'warmup') return prevWarm[wi++] ?? null;
    return prevWork[ki++] ?? null;
  });
}

/** Working-set number labels: warm-ups get "W", others 1..n. */
export function setLabels(sets: { setType: SetType }[], short: Record<SetType, string>): string[] {
  let n = 0;
  return sets.map((s) => {
    if (s.setType === 'warmup') return short.warmup || 'W';
    n++;
    const tag = short[s.setType];
    return tag ? `${tag}` : String(n);
  });
}
