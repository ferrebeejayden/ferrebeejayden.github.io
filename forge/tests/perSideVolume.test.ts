import { beforeEach, describe, expect, it } from 'vitest';

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { rangeTotals } from '@/db/repos/analytics';
import { getSession } from '@/db/repos/sessions';
import { seedExercises } from '@/db/repos/exercises';
import { updatePreferences } from '@/db/repos/settings';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

// Sets logged left/right separately (workout) must add the same volume in the SQL analytics
// (Progress, coach) as in the app's own session totals, and match a "both sides" set.
const uni = EXERCISES.find((e) => e.unilateral && e.loadType === 'per_dumbbell' && e.metric === 'weight_reps')!;

describe('per-side volume', () => {
  beforeEach(async () => {
    await freshDb();
    updatePreferences({ unit_weight: 'kg', bar_weight_kg: 20 });
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  });

  it('SQL analytics and the saved session agree, and per-side equals both-sides', () => {
    expect(uni).toBeTruthy();
    const a = logSession({ date: '2026-11-02', exercises: [{ id: uni.id, sets: [{ w: 20, r: 10, left: 10, right: 9 }] }] });
    const b = logSession({ date: '2026-11-03', exercises: [{ id: uni.id, sets: [{ w: 20, r: 10 }] }] });
    const c = logSession({ date: '2026-11-04', exercises: [{ id: uni.id, sets: [{ w: 18, r: 10, left: 10, right: 12, leftW: 18, rightW: 20 }] }] });
    // One dumbbell per hand: 20 × 10 + 20 × 9, a both-sides set 20 × 10 × 2, then 18 × 10 + 20 × 12.
    expect(a.volumeKg).toBe(380);
    expect(b.volumeKg).toBe(400);
    expect(c.volumeKg).toBe(420);
    expect(rangeTotals({ from: '2026-11-02', to: '2026-11-02' }).volumeKg).toBe(380);
    expect(rangeTotals({ from: '2026-11-03', to: '2026-11-03' }).volumeKg).toBe(400);
    expect(rangeTotals({ from: '2026-11-04', to: '2026-11-04' }).volumeKg).toBe(420);
    // The stored summary is the weaker side; the detail survives a round trip.
    const detail = getSession(a.sessionId)!;
    expect(detail.volumeKg).toBe(380);
    const set = detail.logs[0].sets[0];
    expect([set.weight_kg, set.reps, set.left_reps, set.right_reps]).toEqual([20, 9, 10, 9]);
  });
});
