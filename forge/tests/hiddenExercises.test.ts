import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { invalidateExerciseIndex, saveCustomExercise, setExerciseHidden } from '@/db/repos/exercises';
import { updatePreferences } from '@/db/repos/settings';
import { resolveExercise, runReadTool } from '@/features/assistant/tools';
import { quickLog } from '@/features/workout/quickLog';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';

import { freshDb } from './helpers/db';

let zork: string;

beforeEach(async () => {
  await freshDb();
  updatePreferences({ unit_weight: 'kg' });
  zork = saveCustomExercise({ name: 'Zorkian Press', aliases: [], primary: ['chest'], secondary: ['triceps'], equipment: 'machine_selectorized', mechanic: 'compound', loadType: 'stack' });
  invalidateExerciseIndex();
  useWorkout.setState({ draft: null, undoStack: [] });
  useRestTimer.setState({ timer: null });
});

describe('hidden exercises stay out of search everywhere', () => {
  it('assistant search leaves a hidden exercise out, but history lookups still resolve it', () => {
    expect(runReadTool('search_exercises', { query: 'zorkian press' }, {}).content).toMatch(/Zorkian Press/);
    setExerciseHidden(zork, true);
    invalidateExerciseIndex();
    expect(runReadTool('search_exercises', { query: 'zorkian press' }, {}).content).not.toMatch(/Zorkian Press/);
    expect(resolveExercise('Zorkian Press')?.id).toBe(zork);
  });

  it('quick log does not pick a hidden exercise by name', () => {
    setExerciseHidden(zork, true);
    invalidateExerciseIndex();
    useWorkout.getState().startEmpty('Push');
    quickLog('Zorkian press, 50 for 8');
    expect(useWorkout.getState().draft!.exercises.some((e) => e.exerciseId === zork)).toBe(false);
  });

  it('quick log still logs to a hidden exercise that is already in the workout', () => {
    useWorkout.getState().startEmpty('Push');
    const first = quickLog('Zorkian press, 50 for 8');
    expect(first.ok, first.message).toBe(true);
    setExerciseHidden(zork, true);
    invalidateExerciseIndex();
    const again = quickLog('Zorkian press, 55 for 6');
    expect(again.ok, again.message).toBe(true);
    const ex = useWorkout.getState().draft!.exercises.find((e) => e.exerciseId === zork)!;
    expect(ex.sets.filter((s) => s.completed).map((s) => s.reps)).toEqual([8, 6]);
  });
});
