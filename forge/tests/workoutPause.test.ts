/**
 * Pausing a workout and finishing one that was left open (core/training/workoutTime and the
 * workout store):
 *  - Pause and resume: paused stretches live in the draft (they survive a reload), the clock and
 *    a running rest timer stop, paused time is left out of the duration and of the rest recorded
 *    between sets, and undo never takes a pause back. Ticking a set resumes.
 *  - No silent back-dating: a live workout started over 12 hours ago, or whose last set was long
 *    ago, keeps its real set times; it ends at its last set unless the person chose another end.
 *    Only a workout deliberately logged for an earlier day ("Log a past workout") still gets the
 *    1.7.0 treatment (ends an hour after its start, set times spread inside it).
 *
 * Changed from 1.7.0 on purpose: finishing any draft older than 12 hours used to set the end to
 * start + 1 h and rewrite every set's time. That now applies to past-dated logs only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { dayKey } from '@/core/dates';
import { remainingMs } from '@/core/training/timer';
import {
  activeMs,
  closePauses,
  defaultEnd,
  durationSec,
  endFromClock,
  endQuestion,
  isPaused,
  lastSetAt,
  LONG_GAP_MS,
  loggedAfterTheFact,
  pausedMs,
  pausedSince,
  STALE_DRAFT_MS,
  type WorkoutPause,
} from '@/core/training/workoutTime';
import { emptyDraft, newSet, type WorkoutDraft } from '@/core/workout';
import { kvGet } from '@/db/helpers';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { getSession, sessionToDraft } from '@/db/repos/sessions';
import { updatePreferences } from '@/db/repos/settings';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';

import { freshDb } from './helpers/db';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Wednesday 23 December 2026, 6:30 pm local time. */
const T0 = new Date(2026, 11, 23, 18, 30, 12, 345).getTime();

const st = () => useWorkout.getState();
const draft = () => st().draft!;
const at = (ms: number) => vi.setSystemTime(ms);
const later = (ms: number) => at(Date.now() + ms);

let press: string;

function tick(k: number, patch: { weightKg?: number; reps?: number } = { weightKg: 40, reps: 10 }, opts: { noTimer?: boolean } = { noTimer: true }) {
  const e = draft().exercises[0]!;
  const s = e.sets[k]!;
  st().updateSet(e.id, s.id, patch);
  return st().completeSet(e.id, s.id, opts);
}

function startPress() {
  st().startEmpty('Chest');
  st().addExercises([press]);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(T0);
  await freshDb();
  updatePreferences({ unit_weight: 'kg', auto_rest_timer: true, default_rest_sec: 120 });
  press = saveCustomExercise({ name: 'Chest Press Machine', primary: ['chest'], equipment: 'machine_selectorized', mechanic: 'compound', loadType: 'stack', repMin: 8, repMax: 10 });
  invalidateExerciseIndex();
  useWorkout.setState({ draft: null, undoStack: [], meta: { mode: 'live', lastAction: null } });
  useRestTimer.setState({ timer: null });
});

afterEach(() => {
  vi.useRealTimers();
});

// ───────────── The clock (pure) ─────────────

describe('workout clock', () => {
  const pauses: WorkoutPause[] = [
    { from: 10 * MIN, to: 15 * MIN },
    { from: 40 * MIN, to: null },
  ];

  it('counts paused time inside a span, an open pause running to its end', () => {
    expect(pausedMs(pauses, 0, 60 * MIN)).toBe(25 * MIN);
    expect(pausedMs(pauses, 12 * MIN, 45 * MIN)).toBe(8 * MIN);
    expect(pausedMs(pauses, 20 * MIN, 30 * MIN)).toBe(0);
    expect(pausedMs([], 0, HOUR)).toBe(0);
    expect(pausedMs(undefined, 0, HOUR)).toBe(0);
    expect(pausedMs(pauses, HOUR, 0)).toBe(0);
  });

  it('active time stops while paused; the duration leaves paused time out', () => {
    const d = { startedAt: 0, pauses };
    expect(isPaused(d)).toBe(true);
    expect(pausedSince(d)).toBe(40 * MIN);
    expect(activeMs(d, 40 * MIN)).toBe(35 * MIN);
    expect(activeMs(d, 2 * HOUR)).toBe(35 * MIN);
    const closed = { startedAt: 0, pauses: closePauses(pauses, 50 * MIN) };
    expect(isPaused(closed)).toBe(false);
    expect(closed.pauses[1]).toEqual({ from: 40 * MIN, to: 50 * MIN });
    expect(durationSec(closed, HOUR)).toBe(45 * 60);
    expect(durationSec({ startedAt: 0 }, HOUR)).toBe(3600);
    // Closing at a time before an open pause began leaves it empty, never negative.
    expect(closePauses([{ from: 10, to: null }], 5)).toEqual([{ from: 10, to: 10 }]);
  });

  const withSets = (startedAt: number, ticks: number[], extra: Partial<WorkoutDraft> = {}): WorkoutDraft => {
    const d = emptyDraft('W', startedAt);
    d.exercises.push({
      id: 'e1',
      exerciseId: 'x',
      name: 'X',
      loadType: 'total',
      metric: 'weight_reps',
      unilateral: false,
      mechanic: 'compound',
      category: 'strength',
      supersetGroup: null,
      restSec: 90,
      warmupRestSec: 60,
      customRest: false,
      repMin: 8,
      repMax: 10,
      targetRir: null,
      equipmentId: null,
      settings: {},
      notes: null,
      sets: [...ticks.map((t) => newSet({ weightKg: 50, reps: 8, completed: true, completedAt: t })), newSet()],
    });
    return { ...d, ...extra };
  };

  it('asks when a workout ended only when it was left open', () => {
    const d = withSets(T0, [T0 + 5 * MIN, T0 + 20 * MIN]);
    expect(lastSetAt(d)).toBe(T0 + 20 * MIN);
    // Finishing straight after the last set: no question, it ends now.
    expect(endQuestion(d, T0 + 25 * MIN)).toBeNull();
    expect(defaultEnd(d, T0 + 25 * MIN)).toBe(T0 + 25 * MIN);
    // The last set was long ago.
    expect(endQuestion(d, T0 + 20 * MIN + LONG_GAP_MS + 1)).toEqual({ reason: 'gap', lastSetAt: T0 + 20 * MIN });
    expect(defaultEnd(d, T0 + 3 * HOUR)).toBe(T0 + 20 * MIN);
    // Started over 12 hours ago.
    expect(endQuestion(d, T0 + STALE_DRAFT_MS + 1)).toEqual({ reason: 'old', lastSetAt: T0 + 20 * MIN });
    // Paused since the last set: paused time isn't "left open".
    const paused = { ...d, pauses: [{ from: T0 + 21 * MIN, to: null }] };
    expect(endQuestion(paused, T0 + 3 * HOUR)).toBeNull();
    // Nothing ticked and old: asked, with no last set to offer.
    expect(endQuestion(withSets(T0, []), T0 + 13 * HOUR)).toEqual({ reason: 'old', lastSetAt: null });
    expect(defaultEnd(withSets(T0, []), T0 + 13 * HOUR)).toBe(T0 + 13 * HOUR);
  });

  it('tells a workout logged for an earlier day from one left open', () => {
    const evening = new Date(2026, 11, 20, 18, 0, 0, 0).getTime();
    const now = T0;
    // Flagged by "Log a past workout".
    expect(loggedAfterTheFact(withSets(evening, [now - MIN], { pastLog: true }), now)).toBe(true);
    expect(endQuestion(withSets(evening, [now - MIN], { pastLog: true }), now)).toBeNull();
    expect(defaultEnd(withSets(evening, [now - MIN], { pastLog: true }), now)).toBe(evening + HOUR);
    // From 1.7.0 (no flag): started at exactly 6 pm, every set ticked days later.
    expect(loggedAfterTheFact(withSets(evening, [now - 2 * MIN, now - MIN]), now)).toBe(true);
    // A real workout at 6 pm whose sets were ticked then, left open: not a past log.
    expect(loggedAfterTheFact(withSets(evening, [evening + 5 * MIN]), now)).toBe(false);
    expect(loggedAfterTheFact(withSets(evening + 1, [now - MIN]), now)).toBe(false);
    expect(loggedAfterTheFact(withSets(evening, [now - MIN], { pastLog: false }), now)).toBe(false);
    // A fresh draft is never one.
    expect(loggedAfterTheFact(withSets(now - HOUR, [now - MIN]), now)).toBe(false);
  });

  it('reads a typed end time as the first such time after the start, never in the future', () => {
    const start = new Date(2026, 11, 22, 18, 5).getTime();
    const now = new Date(2026, 11, 23, 9, 0).getTime();
    expect(endFromClock('19:15', start, now)).toBe(new Date(2026, 11, 22, 19, 15).getTime());
    expect(endFromClock('00:30', start, now)).toBe(new Date(2026, 11, 23, 0, 30).getTime());
    expect(endFromClock('18:05', start, now)).toBe(start);
    expect(endFromClock('10:00', start, now)).toBeNull(); // tomorrow 10:00 is after now
    expect(endFromClock('25:00', start, now)).toBeNull();
    expect(endFromClock('soon', start, now)).toBeNull();
  });
});

// ───────────── Pause and resume ─────────────

describe('pausing a workout', () => {
  it('stops the clock, survives a reload and is left out of the saved duration', () => {
    startPress();
    const started = draft().startedAt;
    later(10 * MIN);
    tick(0);
    later(MIN);
    st().pause();
    expect(isPaused(draft())).toBe(true);
    expect(draft().pauses).toEqual([{ from: Date.now(), to: null }]);
    // Written straight away, so a reload or a closed app restores it paused.
    expect(kvGet<WorkoutDraft | null>('active_workout', null)?.pauses?.[0]?.to).toBeNull();
    const frozen = activeMs(draft(), Date.now());
    later(25 * MIN);
    expect(activeMs(draft(), Date.now())).toBe(frozen);

    useWorkout.setState({ draft: null, undoStack: [] });
    st().hydrate();
    expect(isPaused(draft())).toBe(true);
    expect(activeMs(draft(), Date.now())).toBe(frozen);

    st().resume();
    expect(isPaused(draft())).toBe(false);
    later(5 * MIN);
    tick(1);
    later(MIN);
    const res = st().finish()!;
    const s = getSession(res.sessionId)!.session;
    expect(s.ended_at).toBe(Date.now());
    expect(s.duration_sec).toBe(Math.round((Date.now() - started - 25 * MIN) / 1000));
    expect(s.duration_sec).toBe((10 + 1 + 5 + 1) * 60);
  });

  it('pauses a running rest timer and resumes it with the workout', () => {
    startPress();
    tick(0, { weightKg: 40, reps: 10 }, {});
    const timer = useRestTimer.getState().timer!;
    expect(timer.pausedRemainingMs).toBeNull();
    later(30_000);
    const left = remainingMs(timer, Date.now());
    st().pause();
    expect(useRestTimer.getState().timer!.pausedRemainingMs).toBe(left);
    expect(draft().pauses![0]!.rest).toBe(true);
    later(10 * MIN);
    expect(remainingMs(useRestTimer.getState().timer!, Date.now())).toBe(left);
    st().resume();
    const t = useRestTimer.getState().timer!;
    expect(t.pausedRemainingMs).toBeNull();
    expect(t.endsAt).toBe(Date.now() + left);
  });

  it('leaves a rest timer the person paused themselves, or one already over, as it was', () => {
    startPress();
    tick(0, { weightKg: 40, reps: 10 }, {});
    useRestTimer.getState().pause();
    st().pause();
    expect(draft().pauses![0]!.rest).toBeUndefined();
    st().resume();
    expect(useRestTimer.getState().timer!.pausedRemainingMs).not.toBeNull();

    useRestTimer.getState().resume();
    later(10 * MIN); // rest is over
    st().pause();
    expect(useRestTimer.getState().timer!.pausedRemainingMs).toBeNull();
    expect(draft().pauses![1]!.rest).toBeUndefined();
  });

  it('ticking a set resumes, and the rest it records leaves the pause out', () => {
    startPress();
    tick(0);
    later(2 * MIN);
    st().pause();
    later(20 * MIN);
    st().resume();
    later(MIN);
    tick(1);
    expect(draft().exercises[0]!.sets[0]!.restSec).toBe(3 * 60);
    // Paused again, then a tick straight away: the workout is running again.
    later(MIN);
    st().pause();
    later(40 * MIN);
    tick(2);
    expect(isPaused(draft())).toBe(false);
    expect(draft().pauses).toHaveLength(2);
    expect(draft().pauses![1]!.to).toBe(Date.now());
    // 41 minutes on the clock, 1 of them resting: still recorded as rest (paused time left out).
    expect(draft().exercises[0]!.sets[1]!.restSec).toBe(60);
  });

  it('undo never takes a pause back', () => {
    startPress();
    tick(0);
    st().pause();
    expect(st().undo()).toBe('Complete set');
    expect(draft().exercises[0]!.sets[0]!.completed).toBe(false);
    expect(isPaused(draft())).toBe(true);
    st().resume();
    st().undo();
    expect(isPaused(draft())).toBe(false);
  });

  it('finishing while paused ends now and leaves the open pause out', () => {
    startPress();
    const started = draft().startedAt;
    later(15 * MIN);
    tick(0);
    st().pause();
    later(10 * MIN);
    const res = st().finish()!;
    const s = getSession(res.sessionId)!.session;
    expect(s.ended_at).toBe(Date.now());
    expect(s.duration_sec).toBe(15 * 60);
    expect(Date.now() - started).toBe(25 * MIN);
  });

  it('does nothing while editing a saved workout, and an edit keeps the paused time out', () => {
    startPress();
    later(10 * MIN);
    tick(0);
    st().pause();
    later(30 * MIN);
    st().resume();
    later(5 * MIN);
    const res = st().finish()!;
    expect(getSession(res.sessionId)!.session.duration_sec).toBe(15 * 60);

    expect(st().startEdit(res.sessionId)).toBe(true);
    st().pause();
    expect(draft().pauses).toBeUndefined();
    const e = draft().exercises[0]!;
    st().updateSet(e.id, e.sets[0]!.id, { reps: 12 });
    st().finish();
    const s = getSession(res.sessionId)!;
    expect(s.logs[0]!.sets[0]!.reps).toBe(12);
    expect(s.session.duration_sec).toBe(15 * 60);
    expect(sessionToDraft(res.sessionId, 'edit')!.startedAt).toBe(s.session.started_at);
  });
});

// ───────────── Finishing a workout left open ─────────────

describe('finishing never back-dates silently', () => {
  it('a workout left open overnight keeps its real set times and ends at its last set', () => {
    startPress();
    const started = draft().startedAt;
    later(4 * MIN);
    tick(0);
    later(3 * MIN);
    tick(1);
    const times = draft().exercises[0]!.sets.filter((s) => s.completed).map((s) => s.completedAt);
    const last = Date.now();
    later(14 * HOUR);
    expect(endQuestion(draft(), Date.now())).toEqual({ reason: 'old', lastSetAt: last });
    const res = st().finish()!;
    const s = getSession(res.sessionId)!;
    expect(s.session.ended_at).toBe(last);
    expect(s.session.duration_sec).toBe(7 * 60);
    expect(s.logs[0]!.sets.map((x) => x.completed_at)).toEqual(times);
    expect(s.session.date).toBe(dayKey(started));
  });

  it('uses the end the person chose: now, or a time they picked', () => {
    startPress();
    const started = draft().startedAt;
    later(4 * MIN);
    tick(0);
    later(14 * HOUR);
    const now = Date.now();
    const res = st().finish({ endedAt: now })!;
    const s = getSession(res.sessionId)!.session;
    expect(s.ended_at).toBe(now);
    expect(s.duration_sec).toBe(Math.round((now - started) / 1000));

    at(T0 + 2 * 86400000);
    startPress();
    const start2 = draft().startedAt;
    later(5 * MIN);
    tick(0);
    later(30 * MIN);
    // Last time had one set, so this workout starts with one: add the second.
    if (draft().exercises[0]!.sets.length < 2) st().addSet(draft().exercises[0]!.id);
    tick(1); // ticked at home, long after the gym
    later(HOUR);
    const picked = start2 + 20 * MIN;
    const res2 = st().finish({ endedAt: picked })!;
    const s2 = getSession(res2.sessionId)!;
    expect(s2.session.ended_at).toBe(picked);
    expect(s2.session.duration_sec).toBe(20 * 60);
    // The set ticked after the chosen end is saved at the end; the earlier one keeps its time.
    expect(s2.logs[0]!.sets.map((x) => x.completed_at)).toEqual([start2 + 5 * MIN, picked]);
  });

  it('a long gap since the last set ends at that set when nothing else was chosen', () => {
    startPress();
    later(20 * MIN);
    tick(0);
    const last = Date.now();
    later(2 * HOUR);
    expect(endQuestion(draft(), Date.now())?.reason).toBe('gap');
    const s = getSession(st().finish()!.sessionId)!.session;
    expect(s.ended_at).toBe(last);
    expect(s.duration_sec).toBe(20 * 60);
  });

  it('a finish soon after the last set ends now, as always', () => {
    startPress();
    later(20 * MIN);
    tick(0);
    later(10 * MIN);
    const s = getSession(st().finish()!.sessionId)!.session;
    expect(s.ended_at).toBe(Date.now());
    expect(s.duration_sec).toBe(30 * 60);
  });

  it('a workout logged for an earlier day keeps the 1.7.0 behaviour', () => {
    const evening = new Date(2026, 11, 20, 18, 0, 0).getTime();
    // As "Log a past workout" starts it.
    st().startEmpty('Workout');
    st().startDraft({ ...draft(), startedAt: evening, pastLog: true });
    st().addExercises([press]);
    tick(0);
    later(MIN);
    tick(1);
    expect(endQuestion(draft(), Date.now())).toBeNull();
    const s = getSession(st().finish()!.sessionId)!;
    expect(s.session.date).toBe('2026-12-20');
    expect(s.session.ended_at).toBe(evening + HOUR);
    expect(s.session.duration_sec).toBe(3600);
    expect(s.logs[0]!.sets.map((x) => x.completed_at)).toEqual([evening + 2 * MIN, evening + 4 * MIN]);
    expect(s.logs[0]!.sets.every((x) => x.rest_sec == null)).toBe(true);
  });

  it('a past log started by 1.7.0 (no flag) is still treated as one', () => {
    const evening = new Date(2026, 11, 21, 18, 0, 0).getTime();
    st().startEmpty('Workout');
    const legacy = { ...draft(), startedAt: evening };
    delete (legacy as Partial<WorkoutDraft>).pastLog;
    st().startDraft(legacy);
    st().addExercises([press]);
    tick(0);
    const s = getSession(st().finish()!.sessionId)!;
    expect(s.session.date).toBe('2026-12-21');
    expect(s.session.ended_at).toBe(evening + HOUR);
    expect(s.logs[0]!.sets[0]!.completed_at).toBe(evening + 2 * MIN);
  });
});
