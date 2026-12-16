/**
 * HH-13: readiness never silently holds back progression. Off by default (readiness is only a
 * suggestion); the user can opt in on the Recovery screen, and then a low score keeps the
 * suggested numbers at last time's. An explicit readiness passed by a caller still applies.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { today } from '@/core/dates';
import { readinessWorkoutText, READINESS_HOLD_BELOW } from '@/core/health/readiness';
import { nightFromClock } from '@/core/health/sleep';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { seedExercises, setExercisePrefs } from '@/db/repos/exercises';
import { logSleep, readinessHoldsProgression, saveCheckin, setReadinessHoldsProgression, todayReadiness } from '@/db/repos/health';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { buildDraftExercise, currentBuildContext } from '@/features/workout/build';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const lift = EXERCISES.find((e) => e.loadType === 'external' && e.metric === 'weight_reps' && e.equipment === 'dumbbell') ?? EXERCISES.find((e) => e.metric === 'weight_reps')!;

/** A poor night and a rough check-in today, so the readiness estimate is low. */
function roughDay() {
  const d = today();
  const n = nightFromClock(d, 2 * 60, 5 * 60);
  logSleep({ bedAt: n.bedAt, wakeAt: Math.min(n.wakeAt, Date.now()) });
  saveCheckin(d, { sleepQuality: 1, soreness: 5, stress: 5, energy: 1, motivation: 1 });
}

describe('readiness and progression', () => {
  beforeEach(async () => {
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(noon);
    await freshDb();
    updatePreferences({ unit_weight: 'kg' });
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is off by default', () => {
    expect(readinessHoldsProgression()).toBe(false);
  });

  it('does not pass readiness to progression unless the user opted in', () => {
    roughDay();
    const score = todayReadiness()?.score;
    expect(score).not.toBeNull();
    expect(score!).toBeLessThan(READINESS_HOLD_BELOW);
    // Off: the estimate shows, but the workout builder gets no readiness.
    expect(currentBuildContext().readiness).toBeNull();
    // On: today's score goes in.
    setReadinessHoldsProgression(true);
    expect(currentBuildContext().readiness).toBe(score);
    // Off again.
    setReadinessHoldsProgression(false);
    expect(currentBuildContext().readiness).toBeNull();
  });

  it('a caller that passes readiness explicitly still gets it', () => {
    expect(currentBuildContext({ readiness: 25 }).readiness).toBe(25);
  });

  it('low readiness changes the suggested numbers only after opting in', () => {
    setExercisePrefs(lift.id, { progression: 'double', rep_min: 8, rep_max: 12 });
    // Top of the range with reps in reserve: due an increase.
    logSession({
      date: '2026-11-02',
      exercises: [
        {
          id: lift.id,
          sets: [
            { w: 60, r: 12, rir: 2 },
            { w: 60, r: 12, rir: 2 },
          ],
        },
      ],
    });
    roughDay();
    const prefs = getPreferences();

    const off = buildDraftExercise(lift.id, { ...currentBuildContext(), gymId: null, prefs })?.suggestion;
    expect(off).toBeTruthy();
    expect(off!.hold).not.toBe('readiness');
    // 60 kg × 12 at the top of 8–12: the next step adds weight.
    expect(off!.action).toBe('increase');
    expect(off!.weightKg).toBeGreaterThan(60);

    setReadinessHoldsProgression(true);
    const on = buildDraftExercise(lift.id, { ...currentBuildContext(), gymId: null, prefs })?.suggestion;
    expect(on!.hold).toBe('readiness');
    expect(on!.action).toBe('maintain');
    expect(on!.weightKg).toBe(60);
  });
});

describe('what the readiness card says about the workout', () => {
  it('says nothing without a score', () => {
    expect(readinessWorkoutText(null, false)).toBeNull();
    expect(readinessWorkoutText(null, true)).toBeNull();
  });
  it('off: a low score is a suggestion only', () => {
    expect(readinessWorkoutText(30, false)).toMatch(/won’t change/);
    expect(readinessWorkoutText(44, false)).toMatch(/won’t change/);
    expect(readinessWorkoutText(45, false)).toBeNull();
  });
  it('on: says the numbers stay when the score is under 40', () => {
    expect(readinessWorkoutText(39, true)).toMatch(/stay at last time’s/);
    expect(readinessWorkoutText(40, true)).toBeNull();
    expect(READINESS_HOLD_BELOW).toBe(40);
  });
});
