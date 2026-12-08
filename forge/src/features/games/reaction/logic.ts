/**
 * Reaction: tap to start, wait for the panel to change colour after a random delay (seeded),
 * then tap as fast as possible. The result is the time between the change appearing and the
 * tap, in milliseconds. Tapping before the change (or so soon after it that it must have been
 * a guess) is "too soon" and doesn't count.
 *
 * Times are passed in by the screen (a monotonic clock), so the rules are pure and testable.
 */
import { nextRandom } from '../rng';

export type ReactionPhase = 'ready' | 'waiting' | 'go' | 'result' | 'early';

export interface ReactionState {
  phase: ReactionPhase;
  /** Delay before the change for the round in progress. */
  delayMs: number;
  /** When the change was shown (monotonic ms). */
  goAt: number | null;
  /** Last valid result. */
  lastMs: number | null;
  /** Recent valid results, newest last (for the average). */
  recent: number[];
  rounds: number;
  rng: number;
}

export const MIN_DELAY_MS = 1200;
export const MAX_DELAY_MS = 4000;
/** Faster than this can't be a reaction to the change: it counts as too soon (a guess). */
export const ANTICIPATION_MS = 90;
const RECENT = 5;

export function newReaction(seed: number): ReactionState {
  return { phase: 'ready', delayMs: 0, goAt: null, lastMs: null, recent: [], rounds: 0, rng: seed | 0 };
}

/** Starts a round: a new random wait before the change. */
export function arm(s: ReactionState): ReactionState {
  const [v, rng] = nextRandom(s.rng);
  const delayMs = Math.round(MIN_DELAY_MS + v * (MAX_DELAY_MS - MIN_DELAY_MS));
  return { ...s, phase: 'waiting', delayMs, goAt: null, rng };
}

/** The screen has shown the change at `now`. */
export function show(s: ReactionState, now: number): ReactionState {
  return s.phase === 'waiting' ? { ...s, phase: 'go', goAt: now } : s;
}

/** A tap at `now`, whatever the phase. */
export function tap(s: ReactionState, now: number): ReactionState {
  switch (s.phase) {
    case 'ready':
    case 'result':
    case 'early':
      return arm(s);
    case 'waiting':
      return { ...s, phase: 'early', goAt: null };
    case 'go': {
      const ms = Math.max(0, Math.round(now - (s.goAt ?? now)));
      if (ms < ANTICIPATION_MS) return { ...s, phase: 'early', goAt: null };
      return { ...s, phase: 'result', lastMs: ms, recent: [...s.recent, ms].slice(-RECENT), rounds: s.rounds + 1, goAt: null };
    }
  }
}

/** Paused or hidden mid-round: the round is dropped (a wait can't be judged fairly afterwards). */
export function cancel(s: ReactionState): ReactionState {
  return s.phase === 'waiting' || s.phase === 'go' ? { ...s, phase: 'ready', goAt: null } : s;
}

/** Average of the recent results (null before the first). */
export function average(s: Pick<ReactionState, 'recent'>): number | null {
  return s.recent.length ? Math.round(s.recent.reduce((a, b) => a + b, 0) / s.recent.length) : null;
}
