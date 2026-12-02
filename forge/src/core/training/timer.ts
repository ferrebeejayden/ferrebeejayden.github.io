/**
 * Timestamp-based rest timer. The state stores absolute times, never a ticking counter,
 * so it stays exact across backgrounding, phone lock and process death.
 */
export interface TimerState {
  startedAt: number;
  endsAt: number;
  durationSec: number;
  /** ms remaining when paused; null when running */
  pausedRemainingMs: number | null;
}

export function startTimer(now: number, sec: number): TimerState {
  const s = Math.max(1, Math.round(sec));
  return { startedAt: now, endsAt: now + s * 1000, durationSec: s, pausedRemainingMs: null };
}

export function remainingMs(t: TimerState, now: number): number {
  return t.pausedRemainingMs != null ? t.pausedRemainingMs : Math.max(0, t.endsAt - now);
}

/** Time past zero (for the optional count-up after rest ends). */
export function overtimeMs(t: TimerState, now: number): number {
  return t.pausedRemainingMs != null ? 0 : Math.max(0, now - t.endsAt);
}

export function isDone(t: TimerState, now: number): boolean {
  return t.pausedRemainingMs == null && now >= t.endsAt;
}

export function adjustTimer(t: TimerState, deltaSec: number, now: number): TimerState {
  if (t.pausedRemainingMs != null) {
    const r = Math.max(1000, t.pausedRemainingMs + deltaSec * 1000);
    return { ...t, pausedRemainingMs: r, durationSec: Math.max(1, t.durationSec + deltaSec) };
  }
  // If already finished, +time restarts the countdown from now.
  const base = Math.max(now, t.endsAt);
  const endsAt = Math.max(now + 1000, base + deltaSec * 1000);
  return { ...t, endsAt, durationSec: Math.max(1, Math.round((endsAt - t.startedAt) / 1000)) };
}

export function pauseTimer(t: TimerState, now: number): TimerState {
  if (t.pausedRemainingMs != null) return t;
  return { ...t, pausedRemainingMs: Math.max(0, t.endsAt - now) };
}

export function resumeTimer(t: TimerState, now: number): TimerState {
  if (t.pausedRemainingMs == null) return t;
  return { ...t, endsAt: now + t.pausedRemainingMs, startedAt: now - (t.durationSec * 1000 - t.pausedRemainingMs), pausedRemainingMs: null };
}

export function restartTimer(t: TimerState, now: number): TimerState {
  return startTimer(now, t.durationSec);
}

export function progress(t: TimerState, now: number): number {
  const total = t.durationSec * 1000;
  return total ? 1 - remainingMs(t, now) / total : 1;
}
