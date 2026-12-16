/**
 * Logger tools added in 1.6: the hold timer for timed sets, drop sets ("Add drop"), the optional
 * effort column and when a suggestion counts as adding load.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { goNow, holdElapsedSec, holdLeadLeft, holdPhase, holdProgress, holdReached, startHold } from '@/core/training/hold';
import { addsLoad, type SessionSets } from '@/core/training/progression';
import { dropChainEnd, dropWeight, emptyDraft, newSet, type DraftExercise } from '@/core/workout';
import { db } from '@/db/driver';
import { getLoggerPrefs, setEffortColumn } from '@/db/repos/loggerPrefs';
import { getTrainingTab, setStrengthLifts } from '@/db/repos/trainingTab';
import { useHold } from '@/state/hold';
import { useWorkout } from '@/state/workout';
import { useRestTimer } from '@/state/timer';

import { freshDb } from './helpers/db';

describe('hold timer', () => {
  it('counts in, then holds; the bar fills to the target', () => {
    const h = startHold('e', 's', 30, 1_000);
    expect(holdPhase(h, 1_000)).toBe('ready');
    expect(holdLeadLeft(h, 1_000)).toBe(3);
    expect(holdLeadLeft(h, 3_100)).toBe(1);
    expect(holdElapsedSec(h, 3_900)).toBe(0);
    expect(holdPhase(h, 4_000)).toBe('holding');
    expect(holdElapsedSec(h, 19_000)).toBe(15);
    expect(holdProgress(h, 19_000)).toBeCloseTo(0.5);
    expect(holdReached(h, 33_500)).toBe(false);
    expect(holdReached(h, 34_000)).toBe(true);
    expect(holdProgress(h, 90_000)).toBe(1);
  });

  it('without a target it just counts up; "go now" skips the count-in', () => {
    const h = startHold('e', 's', null, 0);
    expect(h.targetSec).toBeNull();
    expect(holdProgress(h, 10_000)).toBe(0);
    expect(holdReached(h, 600_000)).toBe(false);
    const now = goNow(h, 1_200);
    expect(holdPhase(now, 1_200)).toBe('holding');
    expect(holdElapsedSec(now, 6_200)).toBe(5);
    // Already holding: unchanged.
    expect(goNow(now, 9_000)).toBe(now);
    expect(startHold('e', 's', 0, 0).targetSec).toBeNull();
  });

  it('the store returns the seconds held and forgets the hold', () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    useHold.getState().start('e', 's', 20);
    vi.setSystemTime(10_000 + 3_000 + 21_400);
    expect(useHold.getState().stop()).toBe(21);
    expect(useHold.getState().hold).toBeNull();
    useHold.getState().start('e', 's', null);
    useHold.getState().cancel();
    expect(useHold.getState().hold).toBeNull();
    vi.useRealTimers();
  });
});

describe('drop sets', () => {
  it('drops about 20%, to the machine’s step and at least one step lighter', () => {
    expect(dropWeight(100, 2.5)).toBe(80);
    expect(dropWeight(30, 5)).toBe(20);
    expect(dropWeight(20, 5)).toBe(15);
    expect(dropWeight(10, 5)).toBe(5);
    expect(dropWeight(5, 5)).toBeNull();
    expect(dropWeight(24, null)).toBe(19.2);
    expect(dropWeight(null, 2.5)).toBeNull();
    expect(dropWeight(0, 2.5)).toBeNull();
  });

  it('finds the end of a drop chain', () => {
    const sets = [{ setType: 'normal' }, { setType: 'drop' }, { setType: 'drop' }, { setType: 'normal' }] as const;
    expect(dropChainEnd(sets, 0)).toBe(2);
    expect(dropChainEnd(sets, 1)).toBe(2);
    expect(dropChainEnd(sets, 3)).toBe(3);
  });

  it('"Add drop" goes after the chain, lighter than its last set, and undoes', async () => {
    await freshDb();
    useWorkout.setState({ draft: null, undoStack: [], meta: { mode: 'live', lastAction: null } });
    useRestTimer.setState({ timer: null });
    const e: DraftExercise = {
      id: 'ex1',
      exerciseId: 'cable_pushdown',
      name: 'Pushdown',
      metric: 'weight_reps',
      loadType: 'stack',
      incrementKg: 5,
      restSec: 60,
      sets: [newSet({ weightKg: 30, reps: 12 }), newSet({ weightKg: 30, reps: 11 })],
      previous: null,
    } as DraftExercise;
    useWorkout.setState({ draft: { ...emptyDraft('Test'), exercises: [e] } });
    const st = useWorkout.getState();
    const first = st.addDrop('ex1', e.sets[1].id)!;
    let sets = useWorkout.getState().draft!.exercises[0].sets;
    expect(sets.map((s) => s.setType)).toEqual(['normal', 'normal', 'drop']);
    expect(sets[2]).toMatchObject({ id: first, targetWeightKg: 20 });
    // From the parent set again: lands after the existing drop, lighter than it.
    useWorkout.getState().addDrop('ex1', e.sets[1].id);
    sets = useWorkout.getState().draft!.exercises[0].sets;
    expect(sets.map((s) => s.setType)).toEqual(['normal', 'normal', 'drop', 'drop']);
    expect(sets[3].targetWeightKg).toBe(15);
    useWorkout.getState().undo();
    expect(useWorkout.getState().draft!.exercises[0].sets).toHaveLength(3);
  });
});

describe('effort column preference', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('is off by default, persists, and keeps the Training tab’s settings', () => {
    expect(getLoggerPrefs().effortColumn).toBe(false);
    setStrengthLifts(['barbell_bench_press']);
    setEffortColumn(true);
    expect(getLoggerPrefs().effortColumn).toBe(true);
    expect(getTrainingTab().strengthLifts).toEqual(['barbell_bench_press']);
    setStrengthLifts(['barbell_squat']);
    expect(getLoggerPrefs().effortColumn).toBe(true);
    setEffortColumn(false);
    expect(getLoggerPrefs().effortColumn).toBe(false);
    expect(getTrainingTab().strengthLifts).toEqual(['barbell_squat']);
  });

  it('reads leniently: junk in the column is treated as off', () => {
    db().run(`UPDATE preferences SET training_json = '[1,2]'`);
    expect(getLoggerPrefs().effortColumn).toBe(false);
    setEffortColumn(true);
    expect(getLoggerPrefs().effortColumn).toBe(true);
  });
});

describe('suggestions that add load', () => {
  const hist = (w: number, r: number): SessionSets[] => [{ at: 1, sets: [{ weightKg: w, reps: r, setType: 'normal', completed: true }] }];
  it('more weight than last time’s top set adds load; same weight with more reps does not', () => {
    const history = hist(80, 8);
    expect(addsLoad({ history, loadType: 'total' }, { action: 'increase', weightKg: 82.5 })).toBe(true);
    expect(addsLoad({ history, loadType: 'total' }, { action: 'add_reps', weightKg: 80 })).toBe(false);
    expect(addsLoad({ history, loadType: 'total' }, { action: 'deload', weightKg: 72.5 })).toBe(false);
    expect(addsLoad({ history, loadType: 'total' }, { action: 'harder', weightKg: 90 })).toBe(false);
    expect(addsLoad({ history: [], loadType: 'total' }, { action: 'increase', weightKg: 20 })).toBe(false);
  });
  it('assisted: less assistance is more load', () => {
    const history = hist(30, 8);
    expect(addsLoad({ history, loadType: 'assisted' }, { action: 'increase', weightKg: 25 })).toBe(true);
    expect(addsLoad({ history, loadType: 'assisted' }, { action: 'deload', weightKg: 35 })).toBe(false);
  });
});
