/** Friends reads the user's own progression from the real engine, with events, and nothing when it's all off. */
import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, today } from '@/core/dates';
import { DEFAULT_PROGRESSION_PREFS } from '@/core/progression/prefs';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { seedExercises } from '@/db/repos/exercises';
import { updatePreferences } from '@/db/repos/settings';
import { resetProgressionCache } from '@/features/progression/state';
import { achievementTitle } from '@/features/social/progression';
import { localProgression, setProgressionSource } from '@/features/social/progressionSource';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  updatePreferences({ unit_weight: 'kg', bar_weight_kg: 20 });
  resetProgressionCache();
  setProgressionSource(null);
});

describe('the engine as the Friends source', () => {
  it('returns the computed state with its events', () => {
    logSession({ date: addDays(today(), -1), exercises: [{ id: 'back-squat-barbell', sets: [{ w: 100, r: 5 }, { w: 100, r: 5 }, { w: 100, r: 5 }] }] });
    const s = localProgression();
    expect(s?.counts.workouts).toBe(1);
    expect(s?.events?.some((e) => e.source === 'training_day')).toBe(true);
    expect(s?.events?.find((e) => e.source === 'working_sets')?.sessionId).toBeTruthy();
    // Cached: the same object until a table it reads changes.
    expect(localProgression()).toBe(s);
  });

  it('is null when every progression switch is off', () => {
    updatePreferences({ progression: { ...DEFAULT_PROGRESSION_PREFS, levels: false, attributes: false, mastery: false, achievements: false } });
    expect(localProgression()).toBeNull();
  });

  it('names achievements from the catalogue, not only milestones', () => {
    expect(achievementTitle('workouts_10')).not.toBe('Achievement');
    expect(achievementTitle('no-such-id')).toBe('Achievement');
  });
});
