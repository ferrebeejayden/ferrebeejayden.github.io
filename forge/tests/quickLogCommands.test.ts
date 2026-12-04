import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { parseUtterance, type ExerciseCandidate } from '@/core/ai/parser';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { updatePreferences } from '@/db/repos/settings';
import { quickLog } from '@/features/workout/quickLog';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';

import { freshDb } from './helpers/db';

const LIB: ExerciseCandidate[] = [
  { id: 'bench', name: 'Barbell Bench Press', aliases: ['Bench press'] },
  { id: 'lat-pd', name: 'Lat Pulldown' },
  { id: 'dip', name: 'Dip' },
];
const ctx = (o: Partial<Parameters<typeof parseUtterance>[1]> = {}) => ({ exercises: LIB, hasFocus: true, hasPlanned: false, ...o });
const one = (s: string, o?: Partial<Parameters<typeof parseUtterance>[1]>) => parseUtterance(s, ctx(o))[0];

describe('parser: the phrases people say mid-set', () => {
  it.each([
    ['70 for 8', { type: 'log_set', weight: 70, reps: 8 }],
    ['70x8', { type: 'log_set', weight: 70, reps: 8 }],
    ['70 X 8', { type: 'log_set', weight: 70, reps: 8 }],
    ['70*8', { type: 'log_set', weight: 70, reps: 8 }],
    ['70 kg 8 reps', { type: 'log_set', weight: 70, unit: 'kg', reps: 8 }],
    ['62,5 for 8', { type: 'log_set', weight: 62.5, reps: 8 }],
    ['62.5x8', { type: 'log_set', weight: 62.5, reps: 8 }],
    ['40 per side for 10 warm-up', { type: 'log_set', weight: 40, reps: 10, setType: 'warmup', loadHint: 'per_side' }],
    ['bodyweight 12', { type: 'log_set', bodyweight: true, reps: 12 }],
    ['+20 for 6', { type: 'log_set', weight: 20, reps: 6, loadHint: 'bodyweight_added' }],
    ['8 reps at RIR 2', { type: 'log_set', reps: 8, rir: 2, weight: null }],
    ['60 for 10, 2 left', { type: 'log_set', weight: 60, reps: 10, rir: 2 }],
    ['for 8', { type: 'log_set', weight: null, reps: 8 }],
    ['drop set 50 for 10', { type: 'log_set', setType: 'drop', weight: 50, reps: 10 }],
    ['30 for 12 left side', { type: 'log_set', side: 'left' }],
    ['14 kg left 10 right 9', { type: 'log_set', weight: 14, leftReps: 10, rightReps: 9, reps: 9 }],
    ['failure', { type: 'mark_last', setType: 'failure' }],
    ['RIR 2', { type: 'mark_last', rir: 2 }],
    ['same again', { type: 'repeat_last' }],
    ['same', { type: 'repeat_last' }],
    ['next exercise', { type: 'navigate', dir: 1 }],
    ['previous exercise', { type: 'navigate', dir: -1 }],
    ['add a set', { type: 'add_set', setType: null }],
    ['add a warm-up set', { type: 'add_set', setType: 'warmup' }],
    ['undo', { type: 'undo' }],
    ['rest 2 min', { type: 'rest', sec: 120 }],
    ['rest 90', { type: 'rest', sec: 90 }],
    ['rest 1:30', { type: 'rest', sec: 90 }],
    ['skip rest', { type: 'skip_rest' }],
    ['finish workout', { type: 'finish' }],
    ['done', { type: 'complete_planned', reps: null }],
  ] as const)('%s', (s, want) => {
    expect(one(s)).toMatchObject(want);
  });

  it('“bench press 100 for 5” still selects the exercise', () => {
    const a = parseUtterance('bench press 100 for 5', ctx());
    expect(a[0]).toMatchObject({ type: 'select_exercise', exerciseId: 'bench' });
    expect(a[1]).toMatchObject({ type: 'log_set', weight: 100, reps: 5 });
  });

  it('explains what it heard when it cannot tell', () => {
    expect(one('70')).toMatchObject({ type: 'clarify', question: expect.stringMatching(/I heard 70/) });
    expect(one('hmm')).toMatchObject({ type: 'clarify', question: expect.stringMatching(/same again/) });
    expect(parseUtterance('blah 70', ctx())[1]).toMatchObject({ type: 'clarify', question: expect.stringMatching(/couldn’t find “blah”/) });
  });
});

let bench: string;
let pulldown: string;

beforeEach(async () => {
  await freshDb();
  updatePreferences({ unit_weight: 'kg' });
  bench = saveCustomExercise({ name: 'Bench Press Machine', aliases: ['Bench'], primary: ['chest'], equipment: 'machine_selectorized', mechanic: 'compound', loadType: 'stack', repMin: 6, repMax: 8 });
  pulldown = saveCustomExercise({ name: 'Lat Pulldown', primary: ['lats'], equipment: 'cable', mechanic: 'compound', loadType: 'stack' });
  saveCustomExercise({ name: 'Weighted Dip', primary: ['chest'], equipment: 'bodyweight', mechanic: 'compound', loadType: 'bodyweight_added' });
  invalidateExerciseIndex();
  useWorkout.setState({ draft: null, undoStack: [] });
  useRestTimer.setState({ timer: null });
});

const ex = (i = 0) => useWorkout.getState().draft!.exercises[i];
const done = (i = 0) => ex(i).sets.filter((s) => s.completed);

describe('quick-log bar end-to-end', () => {
  it('logs, repeats, marks effort, adds sets and navigates', () => {
    useWorkout.getState().startEmpty();
    useWorkout.getState().addExercises([bench, pulldown]);
    useWorkout.getState().update({ focusExerciseId: ex(0).id });

    expect(quickLog('70x8').message).toMatch(/Logged 70 kg × 8 \(set 1 of 3\)/);
    expect(useRestTimer.getState().timer).not.toBeNull();
    expect(quickLog('same again').message).toMatch(/70 kg × 8 again \(set 2 of 3\)/);
    expect(quickLog('failure').message).toMatch(/set 2 of 3 .* to failure/);
    expect(done()[1]).toMatchObject({ setType: 'failure', rir: 0 });
    expect(quickLog('skip rest').message).toBe('Rest skipped.');
    expect(useRestTimer.getState().timer).toBeNull();
    expect(quickLog('rest 2 min').message).toMatch(/2:00/);
    expect(quickLog('8 reps').message).toMatch(/70 kg × 8 \(set 3 of 3\)/); // weight from the set before
    expect(quickLog('add a set').message).toMatch(/set 4 of 4/);
    expect(quickLog('next exercise').message).toMatch(/Now: Lat Pulldown · set 1 of 3/);
    expect(quickLog('60 for 10').ok).toBe(true);
    expect(done(1)).toHaveLength(1);
    expect(quickLog('previous exercise').message).toMatch(/Now: Bench Press Machine · set 4 of 4/);
    expect(quickLog('done').message).toMatch(/70 kg × 8 on Bench Press Machine/);
    expect(done(0)).toHaveLength(4);
    expect(quickLog('undo').message).toMatch(/Undid/);
    expect(done(0)).toHaveLength(3);
    expect(quickLog('next exercise').ok).toBe(true);
    expect(quickLog('next exercise').ok).toBe(false); // already the last one
  });

  it('asks to confirm finishing and never finishes by itself', () => {
    useWorkout.getState().startEmpty();
    expect(quickLog('finish workout').ok).toBe(false); // nothing logged yet
    useWorkout.getState().addExercises([bench]);
    quickLog('70 for 8');
    const r = quickLog('finish workout');
    expect(r).toMatchObject({ ok: true, action: 'finish' });
    expect(useWorkout.getState().draft).not.toBeNull();
  });

  it('switches to added weight for “+20 for 6” and logs bodyweight sets', () => {
    useWorkout.getState().startEmpty();
    expect(quickLog('weighted dip +20 for 6').ok).toBe(true);
    expect(done()[0]).toMatchObject({ weightKg: 20, reps: 6 });
    expect(ex().loadType).toBe('bodyweight_added');
    expect(quickLog('bodyweight 12').ok).toBe(true);
    expect(done()[1]).toMatchObject({ weightKg: 0, reps: 12 });
  });

  it('gives a helpful message instead of guessing', () => {
    useWorkout.getState().startEmpty();
    useWorkout.getState().addExercises([bench]);
    const r = quickLog('8 reps');
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/What weight for Bench Press Machine/);
    expect(quickLog('same again').ok).toBe(false);
    expect(quickLog('failure').ok).toBe(false);
    expect(done()).toHaveLength(0);
  });
});
