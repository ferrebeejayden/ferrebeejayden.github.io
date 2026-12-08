/**
 * When the rest-time games are offered, and how often the game screen's rest countdown needs
 * to redraw. Pure (no React, no stores), so the workout screen can import it without loading
 * any game code.
 */
import { isDone, type TimerState } from '@/core/training/timer';

export const GAMES_ROUTE = '/workout/games' as const;

/** Settings → Workout settings → "Games while resting" (`preferences.progression.minigames`). */
export function gamesEnabled(prefs: { progression?: { minigames?: boolean } | null } | null | undefined): boolean {
  return prefs?.progression?.minigames !== false;
}

/** "Play while resting" shows only while a rest is counting down (or paused) and games are on. */
export function showPlayEntry(timer: TimerState | null | undefined, now: number, enabled: boolean): boolean {
  return enabled && !!timer && !isDone(timer, now);
}

/**
 * Milliseconds until the countdown's displayed second changes (just after the boundary), or
 * null when nothing on screen changes: a paused timer, or a finished one without count-up.
 * The game screen redraws its rest bar once a second at most, aligned to the timer.
 */
export function nextTickMs(t: TimerState | null | undefined, now: number, countUp: boolean): number | null {
  if (!t || t.pausedRemainingMs != null) return null;
  const rem = t.endsAt - now;
  if (rem > 0) return (rem % 1000 || 1000) + 4;
  if (!countUp) return null;
  return 1000 - ((now - t.endsAt) % 1000) + 4;
}
