/**
 * Hold timer for timed sets (planks, hangs, wall sits): a short get-ready count, then the clock
 * runs until the lifter stops it, and the time held fills the set. Absolute timestamps only, so
 * it stays right through re-renders and a phone that sleeps for a moment.
 */

/** Get-ready count before the clock starts (time to get into position). */
export const HOLD_LEAD_MS = 3000;

export interface HoldState {
  exId: string;
  setId: string;
  /** When the clock starts (the tap plus the get-ready count). */
  startsAt: number;
  /** The set's target in seconds, if it has one (the bar fills to it). */
  targetSec: number | null;
}

export function startHold(exId: string, setId: string, targetSec: number | null, now: number, leadMs = HOLD_LEAD_MS): HoldState {
  return { exId, setId, startsAt: now + Math.max(0, leadMs), targetSec: targetSec != null && targetSec > 0 ? Math.round(targetSec) : null };
}

/** "ready" during the get-ready count, then "holding". */
export function holdPhase(h: HoldState, now: number): 'ready' | 'holding' {
  return now < h.startsAt ? 'ready' : 'holding';
}

/** Whole seconds left in the get-ready count (3, 2, 1). */
export function holdLeadLeft(h: HoldState, now: number): number {
  return Math.max(0, Math.ceil((h.startsAt - now) / 1000));
}

/** Whole seconds held so far (0 during the get-ready count). */
export function holdElapsedSec(h: HoldState, now: number): number {
  return Math.max(0, Math.floor((now - h.startsAt) / 1000));
}

/** 0–1 towards the target (0 without one). */
export function holdProgress(h: HoldState, now: number): number {
  if (!h.targetSec) return 0;
  return Math.min(1, Math.max(0, (now - h.startsAt) / 1000 / h.targetSec));
}

/** True once the target has been reached. */
export function holdReached(h: HoldState, now: number): boolean {
  return h.targetSec != null && holdElapsedSec(h, now) >= h.targetSec;
}

/** Skips the rest of the get-ready count: the clock starts now. */
export function goNow(h: HoldState, now: number): HoldState {
  return now < h.startsAt ? { ...h, startsAt: now } : h;
}
