/**
 * The workout clock (pure): paused stretches, the time actually spent training, and when a
 * workout that was left open really ended.
 *
 * Pauses are stored on the draft (`WorkoutDraft.pauses`), so a paused workout is still paused
 * after a reload or an app restart, and paused time never counts towards the duration.
 *
 * Finishing a workout never rewrites its times silently. Only a workout deliberately logged for
 * an earlier day ("Log a past workout", `pastLog`) gets plausible set times inside an hour, as
 * before. A live workout that was left open (started over 12 h ago, or whose last set was long
 * ago) asks once when it ended: at the last set (the default), now, or a time the user picks.
 */
import type { WorkoutDraft } from '../workout';

/** A paused stretch of a workout (ms). `to` is null while it is still paused. */
export interface WorkoutPause {
  from: number;
  to: number | null;
  /** The rest timer was counting down when the workout was paused: it resumes with the workout. */
  rest?: boolean;
}

type Clocked = Pick<WorkoutDraft, 'startedAt'> & { pauses?: readonly WorkoutPause[] | null };

/** A draft this old when finished was left open (or logged for an earlier day). */
export const STALE_DRAFT_MS = 12 * 3600 * 1000;
/** Training time since the last ticked set after which finishing asks when the workout ended. */
export const LONG_GAP_MS = 30 * 60 * 1000;
/** A workout logged for an earlier day ends this long after its start (1.7.0 behaviour, kept). */
export const PAST_LOG_LENGTH_MS = 3600 * 1000;

/** True while the workout is paused. */
export function isPaused(d: { pauses?: readonly WorkoutPause[] | null } | null | undefined): boolean {
  const last = d?.pauses?.[d.pauses.length - 1];
  return !!last && last.to == null;
}

/** When the current pause started (null when not paused). */
export function pausedSince(d: { pauses?: readonly WorkoutPause[] | null } | null | undefined): number | null {
  return isPaused(d) ? d!.pauses![d!.pauses!.length - 1]!.from : null;
}

/** Paused time inside [from, to] (ms). A pause still open runs to `to`. */
export function pausedMs(pauses: readonly WorkoutPause[] | null | undefined, from: number, to: number): number {
  if (!pauses?.length || to <= from) return 0;
  let n = 0;
  for (const p of pauses) {
    const a = Math.max(from, p.from);
    const b = Math.min(to, p.to ?? to);
    if (b > a) n += b - a;
  }
  return n;
}

/** Time spent training from the start until `now`: paused stretches left out. */
export function activeMs(d: Clocked, now: number): number {
  return Math.max(0, now - d.startedAt - pausedMs(d.pauses, d.startedAt, now));
}

/** Seconds a saved workout lasted: start to end, paused time left out. */
export function durationSec(d: Clocked, endedAt: number): number {
  return Math.max(0, Math.round((endedAt - d.startedAt - pausedMs(d.pauses, d.startedAt, endedAt)) / 1000));
}

/** Pauses with the open one (if any) closed at `at`. */
export function closePauses(pauses: readonly WorkoutPause[] | null | undefined, at: number): WorkoutPause[] {
  return (pauses ?? []).map((p) => (p.to == null ? { ...p, to: Math.max(p.from, at) } : p));
}

/** When the last set was ticked (null when none was). */
export function lastSetAt(d: Pick<WorkoutDraft, 'exercises'>): number | null {
  let last: number | null = null;
  for (const e of d.exercises) for (const s of e.sets) if (s.completed && s.completedAt != null && (last == null || s.completedAt > last)) last = s.completedAt;
  return last;
}

/**
 * True for a workout deliberately logged for an earlier day. Newer drafts say so (`pastLog`);
 * one started by "Log a past workout" in 1.7.0 or earlier is recognised by its start (exactly
 * 18:00:00.000 local time, how that button dated it) with every set ticked over 12 h later.
 */
export function loggedAfterTheFact(d: Pick<WorkoutDraft, 'startedAt' | 'exercises'> & { pastLog?: boolean; pauses?: readonly WorkoutPause[] | null }, now: number): boolean {
  if (d.pastLog != null) return d.pastLog;
  if (now - d.startedAt <= STALE_DRAFT_MS || d.pauses?.length) return false;
  const at = new Date(d.startedAt);
  if (at.getHours() !== 18 || at.getMinutes() !== 0 || at.getSeconds() !== 0 || at.getMilliseconds() !== 0) return false;
  const done = d.exercises.flatMap((e) => e.sets.filter((s) => s.completed && s.completedAt != null));
  return done.length > 0 && done.every((s) => s.completedAt! - d.startedAt > STALE_DRAFT_MS);
}

/** Why finishing asks when the workout ended. */
export type EndQuestion = {
  /** 'old': started over 12 h ago; 'gap': the last set was long ago. */
  reason: 'old' | 'gap';
  /** The last ticked set (the default answer), or null when none was ticked. */
  lastSetAt: number | null;
};

/**
 * Whether finishing should ask when the workout ended (null: it ends now, no question). Time on
 * pause after the last set doesn't count: pausing and finishing later is not "left open".
 */
export function endQuestion(d: Clocked & Pick<WorkoutDraft, 'exercises'> & { pastLog?: boolean }, now: number): EndQuestion | null {
  if (loggedAfterTheFact(d, now)) return null;
  const last = lastSetAt(d);
  if (now - d.startedAt > STALE_DRAFT_MS) return { reason: 'old', lastSetAt: last };
  if (last != null && now - last - pausedMs(d.pauses, last, now) > LONG_GAP_MS) return { reason: 'gap', lastSetAt: last };
  return null;
}

/**
 * The end a finish uses when none was chosen: now, or for a workout left open (see endQuestion)
 * its last set. A workout logged for an earlier day ends an hour after its start, as before.
 */
export function defaultEnd(d: Clocked & Pick<WorkoutDraft, 'exercises'> & { pastLog?: boolean }, now: number): number {
  if (loggedAfterTheFact(d, now)) return d.startedAt + PAST_LOG_LENGTH_MS;
  const q = endQuestion(d, now);
  return q?.lastSetAt != null ? Math.max(d.startedAt, q.lastSetAt) : now;
}

/**
 * A clock time typed for the end ("19:15") as a moment: the first such time at or after the
 * start, and not later than now. Null when it would be in the future or more than a day after
 * the start.
 */
export function endFromClock(hm: string, startedAt: number, now: number): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  const start = new Date(startedAt);
  const at = new Date(start.getFullYear(), start.getMonth(), start.getDate(), h, min, 0, 0).getTime();
  // Times earlier in the day than the start mean the next day (a workout past midnight).
  const end = at < startedAt - 60 * 1000 ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1, h, min, 0, 0).getTime() : Math.max(at, startedAt);
  if (end > now || end - startedAt > 24 * 3600 * 1000) return null;
  return end;
}
