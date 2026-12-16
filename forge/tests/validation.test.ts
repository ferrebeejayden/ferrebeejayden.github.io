/**
 * Plausibility ranges (AW-4) and the data layer's refusal of clearly impossible numbers.
 * Expected values are written out by hand from the ranges documented in core/validation.ts.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { isClearlyImpossible, isImpossible, MEASURES, plausibility, plausibilityNote } from '@/core/validation';
import { db } from '@/db/driver';
import { insert, update } from '@/db/helpers';
import { logMeasurement } from '@/db/repos/body';
import { impossibleWrite } from '@/db/repos/backupRules';

import { freshDb } from './helpers/db';

describe('plausibility ranges', () => {
  it('classifies body weight: impossible, unusual and ordinary', () => {
    expect(plausibility('bodyWeightKg', 80)).toBe('ok');
    expect(plausibility('bodyWeightKg', 35)).toBe('ok'); // soft minimum is inclusive
    expect(plausibility('bodyWeightKg', 30)).toBe('unusual');
    expect(plausibility('bodyWeightKg', 260)).toBe('unusual');
    expect(plausibility('bodyWeightKg', 700)).toBe('unusual'); // hard maximum is inclusive
    expect(plausibility('bodyWeightKg', 700.1)).toBe('impossible');
    expect(plausibility('bodyWeightKg', 0)).toBe('impossible'); // must be more than 0
    expect(plausibility('bodyWeightKg', -5)).toBe('impossible');
    expect(plausibility('bodyWeightKg', 1e308)).toBe('impossible');
    expect(plausibility('bodyWeightKg', NaN)).toBe('impossible');
    expect(plausibility('bodyWeightKg', Infinity)).toBe('impossible');
    expect(plausibility('bodyWeightKg', '80')).toBe('impossible'); // a string is not a number
  });

  it('classifies set weights, reps, calories, water and sleep', () => {
    expect(plausibility('setWeightKg', 0)).toBe('ok'); // bodyweight sets
    expect(plausibility('setWeightKg', 320)).toBe('ok');
    expect(plausibility('setWeightKg', 600)).toBe('unusual');
    expect(plausibility('setWeightKg', 1e300)).toBe('impossible');
    expect(plausibility('reps', 12)).toBe('ok');
    expect(plausibility('reps', 150)).toBe('unusual');
    expect(plausibility('reps', -50)).toBe('impossible');
    expect(plausibility('foodKcal', 650)).toBe('ok');
    expect(plausibility('foodKcal', 4500)).toBe('unusual');
    expect(plausibility('foodKcal', 1e15)).toBe('impossible');
    expect(plausibility('waterMl', 500)).toBe('ok');
    expect(plausibility('waterMl', 2500)).toBe('unusual');
    expect(plausibility('sleepMin', 450)).toBe('ok');
    expect(plausibility('sleepMin', 120)).toBe('unusual');
    expect(plausibility('sleepMin', 1441)).toBe('impossible'); // more than a day in one record
    expect(plausibility('workoutDurationSec', -1e9)).toBe('impossible');
  });

  it('keeps every soft range inside its hard range', () => {
    for (const [k, m] of Object.entries(MEASURES)) {
      expect(m.soft.min, k).toBeGreaterThanOrEqual(m.hard.min);
      expect(m.soft.max, k).toBeLessThanOrEqual(m.hard.max);
    }
  });

  it('gives a short note only for unusual or impossible values', () => {
    expect(plausibilityNote('bodyWeightKg', 80)).toBeNull();
    expect(plausibilityNote('bodyWeightKg', null)).toBeNull();
    expect(plausibilityNote('bodyWeightKg', 300)).toBe('That’s an unusual body weight. Check the number and unit.');
    expect(plausibilityNote('reps', -1)).toBe('That number of reps isn’t possible. Check the number.');
  });

  it('the data layer’s check lets "not recorded" zeros through but not negatives', () => {
    expect(isImpossible('heartRateBpm', 0)).toBe(true);
    expect(isClearlyImpossible('heartRateBpm', 0)).toBe(false);
    expect(isClearlyImpossible('heartRateBpm', -1)).toBe(true);
    expect(isClearlyImpossible('steps', 300_001)).toBe(true);
    expect(isClearlyImpossible('steps', 300_000)).toBe(false);
  });
});

describe('repositories refuse clearly impossible numbers', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('refuses impossible weigh-ins and keeps ordinary ones', () => {
    expect(() => logMeasurement({ kind: 'weight', value: NaN })).toThrow(/isn’t possible/);
    expect(() => logMeasurement({ kind: 'weight', value: -5 })).toThrow(/isn’t possible/);
    expect(() => logMeasurement({ kind: 'weight', value: 1e308 })).toThrow(/isn’t possible/);
    expect(() => logMeasurement({ kind: 'body_fat', value: 95 })).toThrow(/isn’t possible/);
    logMeasurement({ kind: 'weight', value: 82.4 });
    logMeasurement({ kind: 'waist', value: 84 });
    expect(db().get<{ n: number }>('SELECT COUNT(*) n FROM body_measurements')!.n).toBe(2);
  });

  it('checks updates too, and lets null (not recorded) through', () => {
    const id = insert('food_entries', { date: '2026-12-01', meal: 'lunch', name: 'Rice', kcal: 200, logged_at: Date.now() });
    expect(() => update('food_entries', id, { kcal: 1e15 })).toThrow(/calorie amount/);
    expect(() => update('food_entries', id, { protein: -3 })).toThrow(/nutrient/);
    update('food_entries', id, { grams: null, kcal: 210 });
    expect(db().get<{ kcal: number }>('SELECT kcal FROM food_entries WHERE id = ?', [id])!.kcal).toBe(210);
  });

  it('only checks the columns people log', () => {
    expect(impossibleWrite('sets', { weight_kg: 100, reps: 5, position: -1 })).toBeNull();
    expect(impossibleWrite('sets', { weight_kg: 'heavy' })).toMatch(/weight/);
    expect(impossibleWrite('kv', { value: NaN })).toBeNull();
  });
});

describe('saving a workout with an impossible number', () => {
  it('clears only that number to "not recorded" and keeps the rest', async () => {
    const { withoutImpossibleNumbers } = await import('@/db/repos/sessions');
    const { emptyDraft, newSet } = await import('@/core/workout');
    const d = emptyDraft('Push');
    const good = { ...newSet(), weightKg: 100, reps: 5, completed: true };
    const typo = { ...newSet(), weightKg: Number.POSITIVE_INFINITY, reps: 8, rpe: 42, completed: true };
    const draft = { ...d, bodyweightKg: -3, exercises: [{ ...(d.exercises[0] ?? ({} as never)), sets: [good, typo] }] } as typeof d;
    const out = withoutImpossibleNumbers(draft);
    expect(out.exercises[0].sets[0]).toEqual(good);
    expect(out.exercises[0].sets[1]).toMatchObject({ weightKg: null, reps: 8, rpe: null });
    expect(out.bodyweightKg).toBeNull();
    // Nothing to fix: the same object comes back.
    const clean = { ...d, exercises: [] };
    expect(withoutImpossibleNumbers(clean)).toBe(clean);
  });
});
