/**
 * Cardio estimates. Calories are population estimates (MET / ACSM equations), always labelled
 * "estimate" in the UI unless the user or a device provided the number.
 */
import { CARDIO_METS, netMetKcal } from '../nutrition/energy';

export type CardioActivity = keyof typeof CARDIO_METS;
export const CARDIO_ACTIVITIES = Object.keys(CARDIO_METS) as CardioActivity[];

export const CARDIO_LABELS: Record<string, string> = {
  walking: 'Walking',
  walking_pad: 'Walking pad',
  incline_walk: 'Incline walk',
  running: 'Running',
  treadmill: 'Treadmill run',
  cycling: 'Cycling',
  stationary_bike: 'Stationary bike',
  stairmaster: 'Stair climber',
  elliptical: 'Elliptical',
  rowing: 'Rowing',
  swimming: 'Swimming',
  hiking: 'Hiking',
  hiit: 'HIIT',
  sports: 'Sports',
  other: 'Other',
};

/** Activities where distance + pace are meaningful. */
export const DISTANCE_ACTIVITIES = new Set<string>(['walking', 'walking_pad', 'incline_walk', 'running', 'treadmill', 'cycling', 'stationary_bike', 'rowing', 'swimming', 'hiking', 'elliptical']);
/** Activities shown as pace (min/km) rather than speed. */
export const PACE_ACTIVITIES = new Set<string>(['walking', 'walking_pad', 'incline_walk', 'running', 'treadmill', 'hiking', 'rowing', 'swimming']);
export const INCLINE_ACTIVITIES = new Set<string>(['walking', 'walking_pad', 'incline_walk', 'treadmill', 'running']);

export const speedKmh = (distanceM: number | null | undefined, durationSec: number) => (distanceM && durationSec > 0 ? distanceM / 1000 / (durationSec / 3600) : null);

const WALK_KINDS = new Set(['walking', 'walking_pad', 'incline_walk', 'treadmill', 'running', 'hiking']);

/**
 * MET for an activity. For walking/running with a known speed, the ACSM metabolic equations
 * account for grade: walking VO₂ = 0.1·S + 1.8·S·G + 3.5, running VO₂ = 0.2·S + 0.9·S·G + 3.5
 * (S in m/min, G as a fraction); MET = VO₂ / 3.5.
 */
export function cardioMet(activity: string, opts: { speedKmh?: number | null; inclinePct?: number | null } = {}): number {
  const base = CARDIO_METS[activity] ?? CARDIO_METS.other;
  const s = opts.speedKmh;
  if (!WALK_KINDS.has(activity) || !s || s <= 0 || s > 25) return base;
  const mPerMin = (s * 1000) / 60;
  const grade = Math.max(0, Math.min(0.4, (opts.inclinePct ?? 0) / 100));
  const running = s >= 8 || (s >= 6.5 && (activity === 'running' || activity === 'treadmill'));
  const vo2 = running ? 0.2 * mPerMin + 0.9 * mPerMin * grade + 3.5 : 0.1 * mPerMin + 1.8 * mPerMin * grade + 3.5;
  return vo2 / 3.5;
}

/** Net kcal above resting for a session (estimate). */
export function cardioKcalEstimate(p: { activity: string; weightKg: number; durationSec: number; distanceM?: number | null; inclinePct?: number | null }): number {
  const met = cardioMet(p.activity, { speedKmh: speedKmh(p.distanceM, p.durationSec), inclinePct: p.inclinePct });
  return Math.round(netMetKcal(met, p.weightKg, p.durationSec / 60));
}
