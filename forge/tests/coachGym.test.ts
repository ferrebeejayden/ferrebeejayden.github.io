import { beforeEach, describe, expect, it } from 'vitest';

import { addDays } from '@/core/dates';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { seedExercises, setExerciseHidden } from '@/db/repos/exercises';
import { saveGym, setEquipmentUnavailable } from '@/db/repos/gyms';
import { updatePreferences } from '@/db/repos/settings';
import { gatherCoachData } from '@/features/coach/data';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const T = '2026-12-03';

describe('coach data and the substitution engine', () => {
  beforeEach(async () => {
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    updatePreferences({ unit_weight: 'kg' });
  });

  it('leaves out equipment marked unavailable at the active gym and hidden exercises', () => {
    const gym = saveGym({ name: 'Garage' });
    updatePreferences({ active_gym_id: gym });
    for (let i = 0; i < 3; i++)
      logSession({
        date: addDays(T, -9 + i * 3),
        gymId: gym,
        exercises: [
          { id: 'incline-press-dumbbell', sets: [{ w: 30, r: 10, rir: 2, rest: 120 }] },
          { id: 'incline-press-smith', sets: [{ w: 60, r: 10, rir: 2, rest: 120 }] },
        ],
      });
    const before = gatherCoachData(T);
    expect(before.gym?.available).toContain('smith_machine');

    setEquipmentUnavailable(gym, 'smith_machine');
    setExerciseHidden('incline-press-barbell', true);
    const d = gatherCoachData(T);
    // Used there before, but marked "Not available here" now.
    expect(d.gym?.available).not.toContain('smith_machine');
    const db = d.exercises.find((e) => e.exerciseId === 'incline-press-dumbbell')!;
    const alts = db.alternatives.map((a) => a.id);
    expect(alts.length).toBeGreaterThan(0);
    expect(alts).not.toContain('incline-press-smith');
    expect(alts).not.toContain('incline-press-barbell');
    expect(db.alternatives.every((a) => a.equipment !== 'smith_machine')).toBe(true);
  });
});
