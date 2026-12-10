import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { kvGet } from '@/db/helpers';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { listPrs, previousPerformance } from '@/db/repos/sessions';
import { updatePreferences } from '@/db/repos/settings';
import { getTemplate, saveTemplate } from '@/db/repos/templates';
import { quickLog } from '@/features/workout/quickLog';
import { useRestTimer } from '@/state/timer';
import { filledSet, useWorkout } from '@/state/workout';

import { freshDb } from './helpers/db';

let mts: string;

beforeEach(async () => {
  await freshDb();
  updatePreferences({ unit_weight: 'lb' });
  mts = saveCustomExercise({ name: 'MTS Incline Press', aliases: ['Incline MTS press'], primary: ['chest'], secondary: ['front_delts', 'triceps'], equipment: 'mts', mechanic: 'compound', loadType: 'per_side', repMin: 6, repMax: 8 });
  saveCustomExercise({ name: 'Lat Pulldown', primary: ['lats'], equipment: 'cable', mechanic: 'compound', loadType: 'stack' });
  invalidateExerciseIndex();
  useWorkout.setState({ draft: null, undoStack: [] });
  useRestTimer.setState({ timer: null });
});

describe('conversational logging end-to-end (brief example)', () => {
  it('logs warm-ups, plans and completes the working set', () => {
    useWorkout.getState().startEmpty('Push');
    expect(quickLog('Incline MTS press, warm-up 40 per side for 10').ok).toBe(true);
    expect(quickLog('60 for 11').ok).toBe(true);
    const plan = quickLog('Going to 70, aiming for 6–8');
    expect(plan.message).toMatch(/aiming for 6–8/);
    expect(quickLog('Got 7').message).toMatch(/× 7/);

    const ex = useWorkout.getState().draft!.exercises[0];
    expect(ex.exerciseId).toBe(mts);
    const done = ex.sets.filter((s) => s.completed);
    expect(done.map((s) => [s.setType, Math.round((s.weightKg ?? 0) / 0.45359237), s.reps])).toEqual([
      ['warmup', 40, 10],
      ['normal', 60, 11],
      ['normal', 70, 7],
    ]);
    // Rest timer started after the last set.
    expect(useRestTimer.getState().timer).not.toBeNull();
    // Draft persisted for crash safety.
    expect(kvGet<{ id: string } | null>('active_workout', null)?.id).toBe(useWorkout.getState().draft!.id);
  });

  it('keeps a lighter set after warm-ups as a warm-up when history shows a heavier working weight', () => {
    // Session 1: working 70 × 8.
    useWorkout.getState().startEmpty('Push');
    quickLog('Incline MTS press, 70 for 8');
    useWorkout.getState().finish();
    // Session 2: warm-up 40, then "60 for 11" (unspecified) stays a warm-up because 60 < 90% of 70.
    useWorkout.getState().startEmpty('Push');
    quickLog('Incline MTS press, warm-up 40 per side for 10');
    quickLog('60 for 11');
    const sets = useWorkout.getState().draft!.exercises[0].sets.filter((s) => s.completed);
    expect(sets.map((s) => s.setType)).toEqual(['warmup', 'warmup']);
  });

  it('asks instead of guessing', () => {
    useWorkout.getState().startEmpty();
    const r = quickLog('60 for 11');
    expect(r.ok).toBe(false);
    expect(useWorkout.getState().draft!.exercises).toHaveLength(0);
  });
});

describe('finishing, history integrity and progression', () => {
  it('saves the session, suggests progression and protects history from template edits', () => {
    const tplId = saveTemplate({ folderId: null, name: 'Upper A', notes: null, warmupNotes: null, color: null, exercises: [{ id: 'te1', exerciseId: mts, name: 'MTS Incline Press', supersetGroup: null, repMin: 6, repMax: 8, targetRir: 1, restSec: 150, loadType: 'per_side', progression: 'double', notes: null, alternatives: [], sets: [1, 2].map((i) => ({ id: `ts${i}`, setType: 'normal' as const, targetReps: 8, targetWeightKg: null, targetRir: 1, targetDurationSec: null, targetDistanceM: null })) }] });

    // Session 1 at 70 × 8, 8 with 2 RIR → next time suggest an increase.
    expect(useWorkout.getState().startTemplate(tplId)).toBe(true);
    let ex = useWorkout.getState().draft!.exercises[0];
    for (const s of ex.sets) {
      useWorkout.getState().updateSet(ex.id, s.id, { weightKg: 70 * 0.45359237, reps: 8, rir: 2 });
      useWorkout.getState().completeSet(ex.id, s.id, { noTimer: true });
    }
    const res = useWorkout.getState().finish()!;
    expect(res.sets).toBe(2);
    expect(useWorkout.getState().draft).toBeNull();
    expect(kvGet('active_workout', null)).toBeNull();

    // Editing the template doesn't change the saved session.
    const t = getTemplate(tplId)!;
    saveTemplate({ ...t, id: tplId, name: 'Upper A (edited)', exercises: [] });
    const prev = previousPerformance(mts);
    expect(prev?.sets).toHaveLength(2);
    expect(prev?.sessionName).toBe('Upper A');

    // Session 2: suggestion is an increase, shown but never applied by itself: the sets still
    // default to last time's 70 until "Use" is tapped.
    saveTemplate({ ...t, id: tplId });
    useWorkout.getState().startTemplate(tplId);
    ex = useWorkout.getState().draft!.exercises[0];
    expect(ex.suggestion?.action).toBe('increase');
    expect(Math.round(ex.suggestion!.weightKg! / 0.45359237)).toBe(75);
    expect(ex.sets[0].weightKg).toBeNull();
    expect(ex.sets[0].targetWeightKg).toBeNull();
    expect(Math.round(filledSet(ex, 0).weightKg! / 0.45359237)).toBe(70);
    useWorkout.getState().acceptSuggestion(ex.id);
    ex = useWorkout.getState().draft!.exercises[0];
    expect(ex.sets[0].targetWeightKg).toBeCloseTo(ex.suggestion!.weightKg!, 5);
    expect(Math.round(filledSet(ex, 0).weightKg! / 0.45359237)).toBe(75);
    useWorkout.getState().discard();
    expect(listPrs({ exerciseId: mts }).length).toBe(0); // first session establishes baselines, no PR spam
  });

  it('undo restores the previous draft', () => {
    useWorkout.getState().startEmpty();
    useWorkout.getState().addExercises([mts]);
    const ex = useWorkout.getState().draft!.exercises[0];
    useWorkout.getState().removeSet(ex.id, ex.sets[0].id);
    expect(useWorkout.getState().draft!.exercises[0].sets).toHaveLength(2);
    useWorkout.getState().undo();
    expect(useWorkout.getState().draft!.exercises[0].sets).toHaveLength(3);
  });
});
