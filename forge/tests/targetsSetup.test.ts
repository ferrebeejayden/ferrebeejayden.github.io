/**
 * "Set up your targets" (audit HH-6): with no saved targets and no body basics, Nutrition ›
 * Targets asks for them instead of inventing numbers. Saving them writes the profile and one
 * weigh-in, never targets, and never a duplicate weigh-in.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { ageFromBirthDate } from '@/core/dates';
import { latestWeightKg, listMeasurements, logMeasurement } from '@/db/repos/body';
import { getProfile, updateProfile } from '@/db/repos/settings';
import { currentTargetSet } from '@/features/nutrition/plan';
import { bodyBasicsValid, hasBodyBasics, saveBodyBasics } from '@/features/nutrition/bodyBasics';

import { freshDb } from './helpers/db';

beforeEach(async () => {
  await freshDb();
});

describe('body basics', () => {
  it('a fresh profile has none, so the targets screen asks for them', () => {
    expect(hasBodyBasics(getProfile(), latestWeightKg())).toBe(false);
    expect(currentTargetSet().all).toBeNull();
  });

  it('needs sex, a plausible age, height and weight; body fat is optional', () => {
    const ok = { sex: 'female' as const, age: 34, heightCm: 165, weightKg: 64, bodyFat: null };
    expect(bodyBasicsValid(ok)).toBe(true);
    expect(bodyBasicsValid({ ...ok, bodyFat: 24 })).toBe(true);
    expect(bodyBasicsValid({ ...ok, sex: null })).toBe(false);
    expect(bodyBasicsValid({ ...ok, age: 9 })).toBe(false);
    expect(bodyBasicsValid({ ...ok, heightCm: null })).toBe(false);
    expect(bodyBasicsValid({ ...ok, weightKg: 12 })).toBe(false);
    expect(bodyBasicsValid({ ...ok, bodyFat: 80 })).toBe(false);
  });

  it('saving writes the profile and one weigh-in, and no targets', () => {
    saveBodyBasics({ sex: 'male', age: 30, heightCm: 178, weightKg: 80, bodyFat: null }, null);
    const p = getProfile();
    expect([p.sex, p.height_cm, ageFromBirthDate(p.birth_date!)]).toEqual(['male', 178, 30]);
    expect(listMeasurements('weight')).toHaveLength(1);
    expect(listMeasurements('body_fat')).toHaveLength(0);
    expect(hasBodyBasics(p, latestWeightKg())).toBe(true);
    expect(currentTargetSet().all).toBeNull();
  });

  it('keeps an exact birth date with the same age and never adds a duplicate weigh-in', () => {
    updateProfile({ sex: 'male', birth_date: '1996-03-14', height_cm: 178 });
    logMeasurement({ kind: 'weight', value: 80 });
    const age = ageFromBirthDate('1996-03-14');
    saveBodyBasics({ sex: 'male', age, heightCm: 179, weightKg: 80.02, bodyFat: 18 }, '1996-03-14');
    const p = getProfile();
    expect(p.birth_date).toBe('1996-03-14');
    expect(p.height_cm).toBe(179);
    expect(listMeasurements('weight')).toHaveLength(1);
    expect(listMeasurements('body_fat')).toHaveLength(1);
  });
});
