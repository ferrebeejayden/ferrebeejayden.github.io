import { beforeEach, describe, expect, it } from 'vitest';

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { logMeasurement } from '@/db/repos/body';
import { seedExercises, setExercisePrefs } from '@/db/repos/exercises';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { buildDraftExercise } from '@/features/workout/build';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

// Percentage-based suggestions convert the target load back to the number you enter, so the
// workout builder must hand the progression engine the same bodyweight and bar/sled weight
// that analytics and PRs use. Without bodyweight, weighted dips got no suggestion at all.
const added = EXERCISES.find((e) => e.loadType === 'bodyweight_added' && e.metric === 'weight_reps')!;
const perSideBarbell = EXERCISES.find((e) => e.loadType === 'per_side' && e.equipment === 'barbell' && e.metric === 'weight_reps');

describe('workout builder → percentage progression load context', () => {
  beforeEach(async () => {
    await freshDb();
    updatePreferences({ unit_weight: 'kg', bar_weight_kg: 20 });
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  });

  it('uses the latest bodyweight for added-weight work', () => {
    expect(added).toBeTruthy();
    setExercisePrefs(added.id, { progression: 'percentage', rep_min: 5, rep_max: 5 });
    logSession({ date: '2026-11-02', exercises: [{ id: added.id, sets: [{ w: 20, r: 5, rir: 2 }] }] });
    const ctx = { gymId: null, prefs: getPreferences() };

    // No weigh-in yet: no number is invented.
    expect(buildDraftExercise(added.id, ctx)?.suggestion ?? null).toBeNull();

    logMeasurement({ kind: 'weight', value: 80, at: Date.parse('2026-11-01T08:00:00Z') });
    const s = buildDraftExercise(added.id, ctx)?.suggestion;
    expect(s).toBeTruthy();
    // 80 kg bodyweight + 20 kg for 5 at RIR 2 → a 5-rep target near the same 100 kg total,
    // i.e. an added weight around 20 kg, not around 100 kg (what bodyweight 0 would give).
    expect(s!.weightKg).toBeGreaterThan(10);
    expect(s!.weightKg).toBeLessThan(30);
  });

  it('counts the bar for plates-per-side barbell work', () => {
    if (!perSideBarbell) return; // library has none: nothing to check
    setExercisePrefs(perSideBarbell.id, { progression: 'percentage', rep_min: 5, rep_max: 5 });
    // 40 kg a side on a 20 kg bar = 100 kg total.
    logSession({ date: '2026-11-02', exercises: [{ id: perSideBarbell.id, sets: [{ w: 40, r: 5, rir: 2 }] }] });
    const s = buildDraftExercise(perSideBarbell.id, { gymId: null, prefs: getPreferences() })?.suggestion;
    expect(s).toBeTruthy();
    // Regression guard: with the bar in the estimate (as analytics counts it) the per-side
    // number you enter stays near 40.
    expect(s!.weightKg).toBeGreaterThan(35);
    expect(s!.weightKg).toBeLessThan(45);
  });
});
