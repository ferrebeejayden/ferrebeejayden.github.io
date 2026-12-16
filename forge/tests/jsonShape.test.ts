/**
 * Shape-checked readers for JSON columns (AW-1): a stored value of the wrong shape falls back to
 * a default instead of reaching code that would crash on it. Covers the helpers and the readers
 * in the repositories that use them.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/db/driver';
import { hasUnsafeKeys, jsonArray, jsonDepth, jsonNumbers, jsonObject, jsonStringRecord, jsonStrings, jsonValue, withoutUnsafeKeys, finiteOr, oneOf } from '@/db/jsonShape';
import { listAchievements } from '@/db/repos/achievements';
import { listHabits } from '@/db/repos/health/habits';
import { listSupplements } from '@/db/repos/health/supplements';
import { getCheckin } from '@/db/repos/health/recovery';
import { getFood } from '@/db/repos/nutrition/common';

import { freshDb } from './helpers/db';

describe('JSON shape helpers', () => {
  it('fall back when the value is not JSON or the wrong kind', () => {
    expect(jsonStrings('"abc"', ['d'])).toEqual(['d']);
    expect(jsonStrings('["a", 1, null, "b"]')).toEqual(['a', 'b']);
    expect(jsonStrings('["a", "x"]', [], { allowed: ['a'] })).toEqual(['a']);
    expect(jsonNumbers('[1, "2", 3.5, null, 1e400]', [], { int: true })).toEqual([1]);
    expect(jsonNumbers('{"0":1}', [9])).toEqual([9]);
    expect(jsonObject('[1]', { d: 1 })).toEqual({ d: 1 });
    expect(jsonObject('not json', { d: 1 })).toEqual({ d: 1 });
    expect(jsonArray('{}', ['x'])).toEqual(['x']);
    expect(jsonStringRecord('{"a":"1","b":2}')).toEqual({ a: '1' });
    expect(jsonValue(null, 'fallback')).toBe('fallback');
    expect(jsonValue(42, 'fallback')).toBe('fallback'); // only strings hold JSON
  });

  it('remove prototype keys at every level and measure depth without recursion', () => {
    const parsed = JSON.parse('{"a":{"__proto__":{"x":1},"constructor":{"prototype":{}},"b":[{"__proto__":1}]}}');
    expect(hasUnsafeKeys(parsed)).toBe(true);
    const clean = withoutUnsafeKeys(parsed);
    expect(JSON.stringify(clean)).toBe('{"a":{"b":[{}]}}');
    expect(hasUnsafeKeys(clean)).toBe(false);
    let deep: unknown = 1;
    for (let i = 0; i < 100_000; i++) deep = [deep];
    expect(jsonDepth(deep)).toBe(33); // stops counting just past the limit (32)
    expect(jsonValue(JSON.stringify(JSON.parse('[[[[1]]]]')), null)).toEqual([[[[1]]]]);
  });

  it('read numbers and choices defensively', () => {
    expect(finiteOr('abc', 1)).toBe(1);
    expect(finiteOr('1.25', 1)).toBe(1.25);
    expect(finiteOr(Infinity, 1)).toBe(1);
    expect(finiteOr(5, 1, { max: 3 })).toBe(1);
    expect(oneOf('kg', ['kg', 'lb'] as const, 'lb')).toBe('kg');
    expect(oneOf(5, ['kg', 'lb'] as const, 'lb')).toBe('lb');
  });
});

describe('repository readers survive wrong shapes', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('habits, supplements and recovery check-ins', () => {
    db().run(`INSERT INTO habits (id, name, days_json, created_at, updated_at) VALUES ('h1', 'Stretch', '"weekdays"', 1, 1), ('h2', 'Walk', '[1, 9, "2", 3]', 1, 1)`);
    expect(
      listHabits()
        .map((h) => h.days)
        .sort(),
    ).toEqual([[0, 1, 2, 3, 4, 5, 6], [1, 3]].sort());
    db().run(`INSERT INTO supplements (id, name, days_json, times_json, created_at, updated_at) VALUES ('s1', 'Creatine', '{}', '"08:00"', 1, 1)`);
    expect(listSupplements()[0]).toMatchObject({ days: [0, 1, 2, 3, 4, 5, 6], times: [] });
    db().run(`INSERT INTO recovery_checkins (id, date, sore_muscles_json, created_at, updated_at) VALUES ('r1', '2026-12-01', '["quads", "not_a_muscle", 3]', 1, 1)`);
    expect(getCheckin('2026-12-01')!.sore_muscles).toEqual(['quads']);
  });

  it('food servings of the wrong shape are dropped', () => {
    db().run(`INSERT INTO foods (id, name, servings_json, created_at, updated_at) VALUES ('f1', 'Oats', ?, 1, 1)`, [JSON.stringify([{ label: 'cup', grams: 80 }, { label: 'bad', grams: 'x' }, 'slice', { label: 'zero', grams: 0 }])]);
    expect(getFood('f1')!.servings).toEqual([{ label: 'cup', grams: 80 }]);
    db().run(`UPDATE foods SET servings_json = '"cup"'`);
    expect(getFood('f1')!.servings).toEqual([]);
  });

  it('achievement details keep only text values', () => {
    db().run(`INSERT INTO achievements (id, earned_on, earned_at, detail, created_at, updated_at) VALUES ('workouts_10', '2026-12-01', 1, '{"lift":"Bench","n":3}', 1, 1), ('workouts_25', '2026-12-02', 2, '"oops"', 1, 1)`);
    const byId = new Map(listAchievements().map((a) => [a.id, a.detail]));
    expect(byId.get('workouts_10')).toEqual({ lift: 'Bench' });
    expect(byId.get('workouts_25')).toBeNull();
  });
});
