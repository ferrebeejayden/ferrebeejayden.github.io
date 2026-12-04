import { beforeEach, describe, expect, it } from 'vitest';

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { filterOptions, muscleLastTrained, muscleVolume, rangeTotals, totalsFromWeeks, trainedExercises, weeklySeries } from '@/db/repos/analytics';
import { invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { saveGym } from '@/db/repos/gyms';
import { updatePreferences } from '@/db/repos/settings';
import { activeFilterCount, clearDimensions, DEFAULT_FILTERS, dimensionFilters, filterChips, isDayKey, loadFilters, resolveRange, sanitizeFilters, saveFilters } from '@/features/analytics/filters';
import { bucketWeeks, loadProgress } from '@/features/analytics/progressData';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const T = '2026-12-03';

describe('filter model', () => {
  it('validates day keys', () => {
    expect(isDayKey('2026-02-28')).toBe(true);
    expect(isDayKey('2026-02-30')).toBe(false);
    expect(isDayKey('2026-2-3')).toBe(false);
    expect(isDayKey(null)).toBe(false);
  });
  it('sanitizes saved state (old, partial or corrupt)', () => {
    expect(sanitizeFilters(null)).toEqual(DEFAULT_FILTERS);
    expect(sanitizeFilters({ period: 'bogus', gymId: '', equipment: 'spaceship', from: '2026-13-01' })).toEqual(DEFAULT_FILTERS);
    expect(sanitizeFilters({ period: 'custom', from: '2026-01-01', to: '2026-02-01', equipment: 'dumbbell', family: 'bench-press' })).toMatchObject({
      period: 'custom',
      from: '2026-01-01',
      equipment: 'dumbbell',
      family: 'bench-press',
    });
  });
  it.each([
    ['28', '2026-11-06', 28, '2026-10-09', '2026-11-05'],
    ['84', '2026-09-11', 84, '2026-06-19', '2026-09-10'],
    ['365', '2025-12-04', 365, '2024-12-04', '2025-12-03'],
  ] as const)('preset %s days', (period, from, days, prevFrom, prevTo) => {
    const r = resolveRange({ ...DEFAULT_FILTERS, period }, T, null);
    expect([r.from, r.to, r.days, r.prev?.from, r.prev?.to]).toEqual([from, T, days, prevFrom, prevTo]);
  });
  it('all time starts at the first workout and has no prior period', () => {
    const r = resolveRange({ ...DEFAULT_FILTERS, period: 'all' }, T, '2023-01-15');
    expect([r.from, r.to, r.prev]).toEqual(['2023-01-15', T, null]);
    expect(r.label).toContain('All time');
  });
  it('custom range: swapped when backwards, open ends filled', () => {
    expect(resolveRange({ ...DEFAULT_FILTERS, period: 'custom', from: '2026-06-30', to: '2026-06-01' }, T, null)).toMatchObject({
      from: '2026-06-01',
      to: '2026-06-30',
      days: 30,
      prev: { from: '2026-05-02', to: '2026-05-31' },
    });
    expect(resolveRange({ ...DEFAULT_FILTERS, period: 'custom', from: null, to: null }, T, '2025-01-01')).toMatchObject({ from: '2025-01-01', to: T });
  });
  it('labels show the year only when it is not the current one', () => {
    expect(resolveRange({ ...DEFAULT_FILTERS, period: 'custom', from: '2025-01-01', to: '2025-12-31' }, T, null).label).toBe('Wed, Jan 1, 2025 – Wed, Dec 31, 2025');
    expect(resolveRange({ ...DEFAULT_FILTERS, period: 'custom', from: '2026-06-01', to: '2026-06-30' }, T, null).label).toBe('Mon, Jun 1 – Tue, Jun 30');
    expect(resolveRange({ ...DEFAULT_FILTERS, period: 'all' }, T, '2023-01-15').label).toBe('All time (since Sun, Jan 15, 2023)');
  });
  it('a specific variation wins over its family; counting and clearing', () => {
    const f = { ...DEFAULT_FILTERS, gymId: 'g', family: 'bench-press', exerciseId: 'bench-press-dumbbell' };
    expect(dimensionFilters(f)).toMatchObject({ gymId: 'g', family: null, exerciseId: 'bench-press-dumbbell' });
    expect(activeFilterCount(f)).toBe(2);
    expect(activeFilterCount(clearDimensions(f))).toBe(0);
    expect(clearDimensions(f).period).toBe(f.period);
  });
  it('labels chips, including removed items', () => {
    const chips = filterChips(
      { ...DEFAULT_FILTERS, gymId: 'gone', family: 'bench-press', equipment: 'cable' },
      { gyms: [], programs: [], templates: [], equipment: [], families: [{ family: 'bench-press', label: 'Bench press', sessions: 3, exercises: [] }] },
    );
    expect(chips.map((c) => c.value)).toEqual(['Removed gym', null, 'Cable', 'Bench press (all variations)']);
  });
  it('week buckets: weekly up to 16 weeks, then monthly, then quarterly (per-week averages)', () => {
    const weeks = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        week: `2026-${String(1 + Math.floor(i / 4.35)).padStart(2, '0')}-0${1 + (i % 4)}`,
        workouts: 2,
        seconds: 0,
        volumeKg: 100,
        sets: 10,
        hardSets: 8,
        reps: 50,
        bodyweightMissingSets: 0,
      }));
    expect(bucketWeeks(weeks(12)).bucket).toBe('week');
    const m = bucketWeeks(weeks(40));
    expect(m.bucket).toBe('month');
    expect(m.bars.every((b) => b.hardSets === 8 && b.workouts === 2)).toBe(true);
    expect(bucketWeeks(weeks(100)).bucket).toBe('quarter');
  });
});

describe('progress data with combined filters', () => {
  let a: string;
  let b: string;
  beforeEach(async () => {
    await freshDb();
    updatePreferences({ unit_weight: 'kg', bar_weight_kg: 20 });
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    invalidateExerciseIndex();
    a = saveGym({ name: 'Main' });
    b = saveGym({ name: 'Hotel' });
    db().run(`INSERT INTO programs (id, name, created_at, updated_at) VALUES ('p1', 'Block', 0, 0)`);
    logSession({
      date: '2026-11-02',
      gymId: a,
      programId: 'p1',
      exercises: [
        {
          id: 'bench-press-barbell',
          sets: [
            { w: 100, r: 5 },
            { w: 100, r: 5 },
          ],
        },
        { id: 'lat-pulldown-wide-grip', sets: [{ w: 60, r: 10 }] },
      ],
    });
    logSession({ date: '2026-11-20', gymId: b, exercises: [{ id: 'bench-press-dumbbell', sets: [{ w: 30, r: 10 }] }] });
    logSession({ date: '2026-12-01', gymId: a, exercises: [{ id: 'back-squat-barbell', sets: [{ w: 120, r: 5 }] }] });
  });

  it('weekly rows add up to the range totals', () => {
    for (const f of [
      { from: '2026-10-01', to: T },
      { from: '2026-11-01', to: '2026-11-25', gymId: a },
      { from: '2026-10-01', to: T, family: 'bench-press' },
    ]) {
      expect(totalsFromWeeks(weeklySeries(f))).toEqual(rangeTotals(f));
    }
  });

  it('every filter combines (AND) and the empty case is clean', () => {
    const p = (o: object) => loadProgress({ ...DEFAULT_FILTERS, period: '84', ...o }, T, 0);
    expect(p({}).cur.workouts).toBe(3);
    expect(p({ gymId: a }).cur.workouts).toBe(2);
    expect(p({ gymId: a, family: 'bench-press' }).cur.volumeKg).toBe(1000);
    expect(p({ family: 'bench-press' }).cur.workouts).toBe(2);
    expect(p({ family: 'bench-press', exerciseId: 'bench-press-dumbbell' }).cur.volumeKg).toBe(600);
    expect(p({ programId: 'p1', equipment: 'cable' }).exercises.map((e) => e.exerciseId)).toEqual(['lat-pulldown-wide-grip']);
    expect(p({ period: 'custom', from: '2026-11-15', to: '2026-11-25' }).cur.workouts).toBe(1);
    const none = p({ gymId: b, equipment: 'barbell' });
    expect(none.cur).toMatchObject({ workouts: 0, volumeKg: 0, sets: 0 });
    expect(none.exercises).toEqual([]);
    expect(none.bars.every((x) => x.hardSets === 0)).toBe(true);
  });

  it('all time starts at the first matching workout', () => {
    const d = loadProgress({ ...DEFAULT_FILTERS, period: 'all', gymId: b }, T, 0);
    expect(d.range.from).toBe('2026-11-20');
    expect(d.prev).toBeNull();
  });

  it('muscle volume per week and last-trained honour the filters', () => {
    const d = loadProgress({ ...DEFAULT_FILTERS, period: '28' }, T, 0);
    // 28 days = 4 weeks: chest got 1 hard set (dumbbell bench on 20 Nov) → 0.25/week direct.
    expect(d.musclesAvg.get('chest')?.direct).toBeCloseTo(0.25);
    expect(d.muscles7.get('quads')?.direct).toBe(1);
    expect(muscleVolume({ gymId: b }).get('quads')).toBeUndefined();
    const last = muscleLastTrained({ gymId: a });
    expect(last.has('lats')).toBe(true);
    expect(muscleLastTrained({ gymId: b }).has('lats')).toBe(false);
    expect(
      trainedExercises({ gymId: a, equipment: 'barbell' })
        .map((e) => e.exerciseId)
        .sort(),
    ).toEqual(['back-squat-barbell', 'bench-press-barbell']);
  });

  it('filters persist on the device', () => {
    saveFilters({ ...DEFAULT_FILTERS, gymId: a, period: '365' });
    expect(loadFilters()).toMatchObject({ gymId: a, period: '365' });
    const opts = filterOptions();
    expect(filterChips(loadFilters(), opts)[0].value).toBe('Main');
  });
});
