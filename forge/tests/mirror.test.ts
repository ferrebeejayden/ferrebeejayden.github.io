/**
 * Web mirror of the active workout (src/state/mirror.ts): the IndexedDB copy must survive what
 * kills the localStorage copy, i.e. the whole browser process being killed right after a tap
 * (Chromium writes localStorage to disk lazily). Runs against fake-indexeddb.
 */
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { db, setDb } from '@/db/driver';
import { deleteAllData } from '@/db/repos/backup';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { __setMirrorIdbForTests, mirrorClear, mirrorRead, mirrorSettled, mirrorWrite, preloadMirror } from '@/state/mirror';
import { TIMER_MIRROR_KEY, useRestTimer } from '@/state/timer';
import { DRAFT_MIRROR_KEY, PERSIST_DEBOUNCE_MS, useWorkout } from '@/state/workout';

import { freshDb } from './helpers/db';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

/** The browser process dies: page memory and unflushed localStorage are gone, IndexedDB stays. */
function killBrowser(factory: IDBFactory) {
  __setMirrorIdbForTests(factory);
  vi.stubGlobal('localStorage', memoryStorage());
}

let factory: IDBFactory;
beforeEach(() => {
  factory = new IDBFactory();
  __setMirrorIdbForTests(factory);
  vi.stubGlobal('localStorage', memoryStorage());
});
afterEach(() => {
  __setMirrorIdbForTests(undefined);
  vi.unstubAllGlobals();
});

describe('mirror: IndexedDB copy', () => {
  it('survives losing localStorage and memory', async () => {
    mirrorWrite('k', { n: 1 }, 100);
    mirrorWrite('k', { n: 2 }, 200); // coalesced or chained behind the first
    await mirrorSettled();
    killBrowser(factory);
    expect(mirrorRead('k')).toBeNull(); // nothing read yet
    await preloadMirror(['k']);
    expect(mirrorRead('k')).toEqual({ savedAt: 200, value: { n: 2 } });
  });

  it('returns the newer of the two copies', async () => {
    mirrorWrite('k', 'old', 100);
    await mirrorSettled();
    __setMirrorIdbForTests(factory);
    await preloadMirror(['k']);
    localStorage.setItem('k', JSON.stringify({ savedAt: 300, value: 'newer in localStorage' }));
    expect(mirrorRead('k')?.value).toBe('newer in localStorage');
    localStorage.setItem('k', JSON.stringify({ savedAt: 50, value: 'older in localStorage' }));
    expect(mirrorRead('k')?.value).toBe('old');
  });

  it('clearing removes both copies', async () => {
    mirrorWrite('k', 'v', 100);
    mirrorClear('k');
    await mirrorSettled();
    killBrowser(factory);
    await preloadMirror(['k']);
    expect(mirrorRead('k')).toBeNull();
  });

  it('works without IndexedDB (localStorage only) and never blocks start-up', async () => {
    __setMirrorIdbForTests(null);
    mirrorWrite('k', 'v', 100);
    await preloadMirror(['k']);
    expect(mirrorRead('k')?.value).toBe('v');
  });
});

describe('active workout after the browser process is killed right after a tap', () => {
  let bench: string;
  beforeEach(async () => {
    await freshDb();
    bench = saveCustomExercise({ name: 'Bench Press', primary: ['chest'], equipment: 'barbell', mechanic: 'compound', loadType: 'total', repMin: 6, repMax: 8 });
    invalidateExerciseIndex();
  });
  afterEach(() => {
    useWorkout.setState({ draft: null, undoStack: [] });
    useRestTimer.setState({ timer: null });
    setDb(null);
  });

  it('restores the typed values, the ticked set and the rest timer from IndexedDB', async () => {
    const w = useWorkout.getState();
    w.startEmpty('Push');
    const [exId] = w.addExercises([bench]);
    const ex = () => useWorkout.getState().draft!.exercises.find((e) => e.id === exId)!;
    w.updateSet(exId, ex().sets[0].id, { weightKg: 61.2, reps: 8 });
    w.completeSet(exId, ex().sets[0].id);
    w.updateSet(exId, ex().sets[1].id, { weightKg: 63.5, reps: 6 }); // typed, not ticked
    // No waiting: the browser copy is written on every keystroke (the database write is batched,
    // PERSIST_DEBOUNCE_MS), so a kill straight after typing keeps what was typed.
    expect(PERSIST_DEBOUNCE_MS).toBeGreaterThan(0);
    const id = useWorkout.getState().draft!.id;
    const endsAt = useRestTimer.getState().timer!.endsAt;
    await mirrorSettled();

    // The in-memory database never reached disk (debounced save) and localStorage was lost.
    db().run("DELETE FROM kv WHERE key IN ('active_workout', 'rest_timer')");
    useWorkout.setState({ draft: null, undoStack: [] });
    useRestTimer.setState({ timer: null });
    killBrowser(factory);

    await preloadMirror([DRAFT_MIRROR_KEY, TIMER_MIRROR_KEY]);
    useWorkout.getState().hydrate();
    useRestTimer.getState().hydrate();
    const d = useWorkout.getState().draft!;
    expect(d.id).toBe(id);
    expect(d.exercises[0].sets[0]).toMatchObject({ completed: true, weightKg: 61.2, reps: 8 });
    expect(d.exercises[0].sets[1]).toMatchObject({ completed: false, weightKg: 63.5, reps: 6 });
    expect(useRestTimer.getState().timer?.endsAt).toBe(endsAt);
  });

  it('after "Delete all data" the in-progress workout does not come back on the next start', async () => {
    const w = useWorkout.getState();
    w.startEmpty('Push');
    const [exId] = w.addExercises([bench]);
    const set0 = useWorkout.getState().draft!.exercises[0].sets[0];
    w.updateSet(exId, set0.id, { weightKg: 60, reps: 8 });
    w.completeSet(exId, set0.id);
    // What Profile → Export & import → Delete everything does with the active workout.
    useWorkout.getState().discard();
    deleteAllData();
    await mirrorSettled();

    killBrowser(factory);
    await preloadMirror([DRAFT_MIRROR_KEY, TIMER_MIRROR_KEY]);
    useWorkout.getState().hydrate();
    useRestTimer.getState().hydrate();
    expect(useWorkout.getState().draft).toBeNull();
    expect(useRestTimer.getState().timer).toBeNull();
  });
});
