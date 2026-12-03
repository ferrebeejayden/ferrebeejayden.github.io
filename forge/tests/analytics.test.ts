import { beforeEach, describe, expect, it } from 'vitest';

import { startOfDayMs } from '@/core/dates';
import { e1rm, e1rmEstimate } from '@/core/training/e1rm';
import { effectiveLoadKg, setVolumeKg, summarizeSets, type LoadContext } from '@/core/training/load';
import { detectPrs } from '@/core/training/prs';
import type { LoadType } from '@/core/types';
import { db } from '@/db/driver';
import { contextSets, exerciseSeries, filterOptions, filteredPrs, muscleVolume, rangeTotals, trainedExercises, weeklySeries } from '@/db/repos/analytics';
import { logMeasurement } from '@/db/repos/body';
import { invalidateExerciseIndex, saveCustomExercise, seedExercises } from '@/db/repos/exercises';
import { saveEquipment, saveGym } from '@/db/repos/gyms';
import { getSession, listPrs, recomputePrs, setsPerMuscle } from '@/db/repos/sessions';
import { updatePreferences } from '@/db/repos/settings';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const set = (w: number | null, reps: number, extra: Partial<{ side: 'both' | 'left' | 'right'; setType: 'normal' | 'warmup' }> = {}) => ({
  setType: extra.setType ?? ('normal' as const),
  weightKg: w,
  reps,
  completed: true,
  side: extra.side,
});

// ─────────────────────────── Load maths, per load type ───────────────────────────

/** [description, load type, entered kg, reps, context, expected load per rep, expected volume] */
const CASES: [string, LoadType, number | null, number, LoadContext, number | null, number][] = [
  ['total: barbell entered as total', 'total', 100, 5, {}, 100, 500],
  ['stack: pin weight', 'stack', 50, 10, {}, 50, 500],
  ['stack unilateral, both sides', 'stack', 30, 12, { unilateral: true }, 30, 720],
  ['per side, no base', 'per_side', 40, 10, {}, 80, 800],
  ['per side + 20 kg sled', 'per_side', 40, 10, { baseWeightKg: 20 }, 100, 1000],
  ['per side, unilateral machine, both sides', 'per_side', 40, 10, { baseWeightKg: 20, unilateral: true }, 50, 1000],
  ['per side, one side only', 'per_side', 40, 10, { baseWeightKg: 20, unilateral: true, side: 'left' }, 50, 500],
  ['per dumbbell, two dumbbells', 'per_dumbbell', 20, 10, {}, 40, 400],
  ['per dumbbell, unilateral, both sides', 'per_dumbbell', 20, 10, { unilateral: true }, 20, 400],
  ['per dumbbell, unilateral, left only', 'per_dumbbell', 20, 10, { unilateral: true, side: 'left' }, 20, 200],
  ['per dumbbell, bilateral exercise logged for one side', 'per_dumbbell', 20, 10, { side: 'right' }, 20, 200],
  ['added weight on bodyweight', 'bodyweight_added', 20, 5, { bodyweightKg: 80 }, 100, 500],
  ['bodyweight with no added weight entered', 'bodyweight_added', null, 5, { bodyweightKg: 80 }, 80, 400],
  ['added weight, bodyweight unknown', 'bodyweight_added', 20, 5, {}, null, 0],
  ['assisted', 'assisted', 30, 8, { bodyweightKg: 80 }, 50, 400],
  ['assisted, more assistance than bodyweight', 'assisted', 90, 8, { bodyweightKg: 80 }, 0, 0],
  ['assisted, bodyweight unknown', 'assisted', 30, 8, {}, null, 0],
  ['bodyweight', 'none', null, 12, { bodyweightKg: 80 }, 80, 960],
  ['bodyweight unilateral (pistol), both legs', 'none', null, 5, { bodyweightKg: 80, unilateral: true }, 80, 800],
  ['bodyweight unknown', 'none', null, 12, {}, null, 0],
];

describe('load and volume per load type', () => {
  it.each(CASES)('%s', (_d, loadType, w, reps, ctx, load, volume) => {
    expect(effectiveLoadKg(w, loadType, ctx)).toBe(load);
    expect(setVolumeKg(set(w, reps), loadType, ctx)).toBeCloseTo(volume, 6);
  });

  it('summarizeSets honours each set’s side', () => {
    const v = summarizeSets([set(20, 10, { side: 'left' }), set(20, 10, { side: 'right' })], 'per_dumbbell', { unilateral: true });
    expect(v.volumeKg).toBe(400);
  });
});

describe('est. 1RM caps', () => {
  it.each([
    [100, 1, null, 100, 'high'],
    [100, 5, null, 116.667, 'high'],
    [100, 8, 2, 133.333, 'high'],
    [100, 12, null, 140, 'low'],
    [100, 10, 8, 150, 'low'], // RIR credited up to 5 → 15 reps to failure
  ] as const)('%s kg × %s @ %s RIR', (w, r, rir, value, conf) => {
    const est = e1rmEstimate(w, r, rir);
    expect(est?.value).toBeCloseTo(value, 2);
    expect(est?.confidence).toBe(conf);
  });
  it('gives no estimate above 15 reps to failure or without a load', () => {
    expect(e1rmEstimate(100, 16)).toBeNull();
    expect(e1rmEstimate(100, 12, 4)).toBeNull();
    expect(e1rm(100, 20)).toBe(0);
    expect(e1rmEstimate(0, 5)).toBeNull();
    expect(e1rmEstimate(null, 5)).toBeNull();
  });
});

describe('PR detection judges every set with its own context', () => {
  const P = (id: string, w: number, reps: number, bw: number) => ({ id, setType: 'normal' as const, weightKg: w, reps, completed: true, ctx: { bodyweightKg: bw } });
  it('heavier added weight at a lighter bodyweight is a weight PR but not an est. 1RM PR', () => {
    // Before: 90 kg + 10 kg × 5 (100 kg moved). Now: 80 kg + 15 kg × 5 (95 kg moved).
    const hits = detectPrs([P('c', 15, 5, 80)], [P('p', 10, 5, 90)], 'weight_reps', 'bodyweight_added');
    expect(hits.map((h) => h.kind)).toContain('weight');
    expect(hits.map((h) => h.kind)).not.toContain('e1rm');
  });
  it('ignores sets above the rep cap for est. 1RM records', () => {
    const hits = detectPrs([P('c', 60, 20, 80)], [P('p', 60, 8, 80)], 'weight_reps', 'total');
    expect(hits.map((h) => h.kind)).not.toContain('e1rm');
  });
});

// ─────────────────────────── SQL (database) side ───────────────────────────

let ids: Record<string, string>;

beforeEach(async () => {
  await freshDb();
  updatePreferences({ unit_weight: 'kg', bar_weight_kg: 20 });
  const mk = (name: string, loadType: LoadType, extra: Partial<Parameters<typeof saveCustomExercise>[0]> = {}) =>
    saveCustomExercise({ name, primary: ['chest'], secondary: ['triceps'], equipment: 'other', loadType, ...extra });
  ids = {
    total: mk('Bench', 'total', { equipment: 'barbell' }),
    barPerSide: mk('Bench plates per side', 'per_side', { equipment: 'barbell' }),
    stackUni: mk('Single-arm cable press', 'stack', { equipment: 'cable', unilateral: true }),
    perSide: mk('Leg press', 'per_side', { equipment: 'machine_plate', primary: ['quads'], secondary: ['glutes'] }),
    perSideUni: mk('Iso row', 'per_side', { equipment: 'hammer_strength', unilateral: true, primary: ['lats'], secondary: ['biceps'] }),
    db: mk('DB press', 'per_dumbbell', { equipment: 'dumbbell' }),
    dbUni: mk('One-arm DB row', 'per_dumbbell', { equipment: 'dumbbell', unilateral: true, primary: ['lats'], secondary: ['biceps'] }),
    added: mk('Weighted dip', 'bodyweight_added', { equipment: 'bodyweight' }),
    assisted: mk('Assisted pull-up', 'assisted', { equipment: 'assisted_machine', primary: ['lats'], secondary: ['biceps'] }),
    none: mk('Push-up', 'none', { equipment: 'bodyweight', metric: 'reps_only' }),
    run: mk('Treadmill', 'none', { equipment: 'cardio_machine', category: 'cardio', metric: 'duration', primary: ['quads'] }),
  };
  invalidateExerciseIndex();
});

describe('SQL load maths match core/training/load.ts', () => {
  it('per-set load and volume agree for every load type', () => {
    const gym = saveGym({ name: 'Home' });
    const sled = saveEquipment({ gym_id: gym, name: 'Leg press', kind: 'machine_plate', base_weight_kg: 50 });
    logMeasurement({ kind: 'weight', value: 80, at: startOfDayMs('2026-11-01') + 7 * 3600000 });
    logSession({
      date: '2026-11-03',
      gymId: gym,
      exercises: [
        {
          id: ids.total,
          sets: [
            { w: 100, r: 5 },
            { w: 60, r: 8, type: 'warmup' },
          ],
        },
        { id: ids.barPerSide, sets: [{ w: 40, r: 5 }] },
        {
          id: ids.stackUni,
          sets: [
            { w: 30, r: 12 },
            { w: 30, r: 12, side: 'left' },
          ],
        },
        { id: ids.perSide, equipmentId: sled, sets: [{ w: 40, r: 10 }] },
        {
          id: ids.perSideUni,
          sets: [
            { w: 40, r: 10 },
            { w: 40, r: 10, side: 'right' },
          ],
        },
        {
          id: ids.db,
          sets: [
            { w: 20, r: 10 },
            { w: 20, r: 10, side: 'right' },
          ],
        },
        {
          id: ids.dbUni,
          sets: [
            { w: 20, r: 10 },
            { w: 20, r: 10, side: 'left' },
          ],
        },
        {
          id: ids.added,
          sets: [
            { w: 20, r: 5 },
            { w: null, r: 5 },
          ],
        },
        {
          id: ids.assisted,
          sets: [
            { w: 30, r: 8 },
            { w: 95, r: 8 },
          ],
        },
        { id: ids.none, sets: [{ r: 12 }] },
      ],
    });
    const rows = contextSets();
    expect(rows.length).toBe(17);
    let total = 0;
    for (const r of rows) {
      const ctx: LoadContext = { bodyweightKg: r.bw, baseWeightKg: r.base, unilateral: !!r.unilateral, side: r.side };
      expect(r.bw).toBe(80); // no session bodyweight → weigh-in two days earlier
      const js = effectiveLoadKg(r.weight_kg, r.load_type, ctx);
      expect(r.load).toBeCloseTo(js ?? NaN, 9);
      const vol = r.set_type === 'warmup' ? 0 : setVolumeKg({ setType: r.set_type, weightKg: r.weight_kg, reps: r.reps, completed: true }, r.load_type, ctx);
      expect(r.vol).toBeCloseTo(vol, 9);
      total += vol;
    }
    // Spot checks: bar weight from preferences for plates-per-side barbell; machine base weight from Gyms.
    expect(rows.find((r) => r.exercise_id === ids.barPerSide)!.load).toBe(100);
    expect(rows.find((r) => r.exercise_id === ids.perSide)!.load).toBe(130);
    expect(rows.filter((r) => r.exercise_id === ids.assisted).map((r) => r.load)).toEqual([50, 0]);
    const t = rangeTotals({});
    expect(t.volumeKg).toBeCloseTo(total, 6);
    expect(t.bodyweightMissingSets).toBe(0);
    // Session detail volume uses the same working-set maths.
    expect(getSession(rows[0].session_id)!.volumeKg).toBeCloseTo(total, 6);
  });

  it('resolves bodyweight on the day: recorded, else latest before, else first after; unknown stays unknown', () => {
    logSession({ date: '2026-10-01', exercises: [{ id: ids.none, sets: [{ r: 10 }] }] }); // before any weigh-in
    logMeasurement({ kind: 'weight', value: 82, at: startOfDayMs('2026-10-05') + 7 * 3600000 });
    logMeasurement({ kind: 'weight', value: 81, at: startOfDayMs('2026-10-20') + 7 * 3600000 });
    logSession({ date: '2026-10-21', exercises: [{ id: ids.none, sets: [{ r: 10 }] }] });
    logSession({ date: '2026-10-22', bodyweightKg: 79.5, exercises: [{ id: ids.none, sets: [{ r: 10 }] }] });
    expect(contextSets().map((r) => [r.date, r.bw])).toEqual([
      ['2026-10-01', 82],
      ['2026-10-21', 81],
      ['2026-10-22', 79.5],
    ]);
    db().run(`UPDATE body_measurements SET deleted_at = 1`);
    const t = rangeTotals({ from: '2026-10-01', to: '2026-10-21' });
    expect(t.volumeKg).toBe(0);
    expect(t.bodyweightMissingSets).toBe(2);
  });
});

describe('muscle volume: direct vs secondary', () => {
  it('counts hard working sets, keeps roles apart, halves one-sided sets and skips cardio', () => {
    logSession({
      date: '2026-11-03',
      exercises: [
        {
          id: ids.total,
          sets: [
            { w: 60, r: 8, type: 'warmup' },
            { w: 100, r: 5 },
            { w: 100, r: 5, rir: 2 },
            { w: 90, r: 8, rir: 5 },
            { w: 90, r: 8, rpe: 5 },
          ],
        },
        {
          id: ids.dbUni,
          sets: [
            { w: 20, r: 10, side: 'left' },
            { w: 20, r: 10, side: 'right' },
          ],
        },
        { id: ids.run, sets: [{ r: null, w: null }] },
      ],
    });
    const m = muscleVolume({});
    expect(m.get('chest')).toEqual({ muscle: 'chest', direct: 2, secondary: 0 });
    expect(m.get('triceps')).toEqual({ muscle: 'triceps', direct: 0, secondary: 2 });
    expect(m.get('lats')?.direct).toBe(1);
    expect(m.get('biceps')?.secondary).toBe(1);
    expect(m.has('quads')).toBe(false);
    // Legacy map: primary 1 + secondary ½.
    const legacy = setsPerMuscle(0, Date.now() + 1e9);
    expect(legacy.get('triceps')).toBe(1);
    expect(legacy.get('chest')).toBe(2);
  });
});

describe('filters and series', () => {
  beforeEach(() => {
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    invalidateExerciseIndex();
  });
  it('combines gym, program, equipment, family, exercise and dates', () => {
    const a = saveGym({ name: 'A' });
    const b = saveGym({ name: 'B' });
    db().run(`INSERT INTO programs (id, name, created_at, updated_at) VALUES ('p1', 'Block', 0, 0)`);
    logSession({
      date: '2026-11-02',
      gymId: a,
      programId: 'p1',
      exercises: [
        { id: 'bench-press-barbell', sets: [{ w: 100, r: 5 }] },
        { id: 'bench-press-dumbbell', sets: [{ w: 30, r: 10 }] },
      ],
    });
    logSession({
      date: '2026-11-09',
      gymId: b,
      exercises: [
        { id: 'bench-press-barbell', sets: [{ w: 105, r: 5 }] },
        { id: 'lat-pulldown-wide-grip', sets: [{ w: 60, r: 10 }] },
      ],
    });
    logSession({ date: '2026-11-16', gymId: a, exercises: [{ id: 'chest-fly-dumbbell', sets: [{ w: 14, r: 12 }] }] });
    expect(rangeTotals({}).workouts).toBe(3);
    expect(rangeTotals({ gymId: a }).workouts).toBe(2);
    expect(rangeTotals({ programId: 'p1' }).volumeKg).toBe(500 + 600);
    expect(rangeTotals({ equipment: 'dumbbell' }).volumeKg).toBe(600 + 14 * 2 * 12);
    expect(rangeTotals({ family: 'bench-press' }).workouts).toBe(2);
    expect(rangeTotals({ family: 'bench-press' }).volumeKg).toBe(500 + 600 + 525);
    expect(rangeTotals({ exerciseId: 'bench-press-barbell', gymId: b }).volumeKg).toBe(525);
    expect(rangeTotals({ family: 'bench-press', equipment: 'dumbbell', from: '2026-11-01', to: '2026-11-08' }).volumeKg).toBe(600);
    expect(rangeTotals({ gymId: b, equipment: 'kettlebell' })).toMatchObject({ workouts: 0, volumeKg: 0 });
    expect(
      trainedExercises({ family: 'bench-press' })
        .map((e) => e.exerciseId)
        .sort(),
    ).toEqual(['bench-press-barbell', 'bench-press-dumbbell']);
    const opts = filterOptions();
    expect(opts.gyms.map((g) => g.name)).toEqual(['A', 'B']);
    expect(opts.programs.map((p) => p.id)).toEqual(['p1']);
    const bench = opts.families.find((f) => f.family === 'bench-press')!;
    expect(bench.label).toBe('Bench press');
    expect(bench.exercises.map((e) => e.id).sort()).toEqual(['bench-press-barbell', 'bench-press-dumbbell']);
    expect(opts.equipment.map((e) => e.value)).toContain('dumbbell');
  });

  it('buckets weeks by the chosen week start and fills empty weeks', () => {
    logSession({ date: '2026-11-08', exercises: [{ id: 'bench-press-barbell', sets: [{ w: 100, r: 5 }] }] }); // a Sunday
    const mon = weeklySeries({ from: '2026-11-02', to: '2026-11-22' }, 0);
    expect(mon.map((w) => [w.week, w.workouts])).toEqual([
      ['2026-11-02', 1],
      ['2026-11-09', 0],
      ['2026-11-16', 0],
    ]);
    const sun = weeklySeries({ from: '2026-11-02', to: '2026-11-22' }, 6);
    expect(sun.find((w) => w.week === '2026-11-08')?.workouts).toBe(1);
  });

  it('exercise series: est. 1RM with confidence, top set by load (assisted = least assistance)', () => {
    logMeasurement({ kind: 'weight', value: 80, at: startOfDayMs('2026-11-01') });
    logSession({
      date: '2026-11-02',
      exercises: [
        {
          id: 'bench-press-barbell',
          sets: [
            { w: 100, r: 5 },
            { w: 80, r: 12 },
          ],
        },
      ],
    });
    logSession({
      date: '2026-11-04',
      exercises: [
        {
          id: 'bench-press-barbell',
          sets: [
            { w: 70, r: 12 },
            { w: 60, r: 20 },
          ],
        },
      ],
    });
    logSession({
      date: '2026-11-05',
      exercises: [
        {
          id: 'pull-up-assisted-machine',
          sets: [
            { w: 30, r: 8 },
            { w: 20, r: 6 },
          ],
        },
      ],
    });
    const [s1, s2] = exerciseSeries('bench-press-barbell');
    expect(s1.bestE1rm).toBeCloseTo(116.667, 2);
    expect(s1.e1rmLowConfidence).toBe(false);
    expect([s1.topWeightKg, s1.topReps]).toEqual([100, 5]);
    expect(s2.bestE1rm).toBeCloseTo(98, 2); // 70 × 12 counts (low confidence), 60 × 20 is ignored
    expect(s2.e1rmLowConfidence).toBe(true);
    const [a] = exerciseSeries('pull-up-assisted-machine');
    expect([a.topWeightKg, a.topReps, a.topLoadKg]).toEqual([20, 6, 60]);
  });

  it('filters records by gym and variation', () => {
    const a = saveGym({ name: 'A' });
    logSession({ date: '2026-11-02', gymId: a, exercises: [{ id: 'bench-press-barbell', sets: [{ w: 100, r: 5 }] }] });
    logSession({ date: '2026-11-09', gymId: a, exercises: [{ id: 'bench-press-barbell', sets: [{ w: 105, r: 5 }] }] });
    logSession({ date: '2026-11-10', exercises: [{ id: 'lat-pulldown-wide-grip', sets: [{ w: 60, r: 10 }] }] });
    logSession({ date: '2026-11-17', exercises: [{ id: 'lat-pulldown-wide-grip', sets: [{ w: 65, r: 10 }] }] });
    expect(filteredPrs({ gymId: a }).every((p) => p.exercise_id === 'bench-press-barbell')).toBe(true);
    expect(filteredPrs({ family: 'lat-pulldown' }).length).toBeGreaterThan(0);
    expect(filteredPrs({ family: 'lat-pulldown' }).every((p) => p.exercise_id === 'lat-pulldown-wide-grip')).toBe(true);
  });
});

describe('PR recomputation', () => {
  it('rebuilds the same records in one pass, with stable ids', () => {
    logMeasurement({ kind: 'weight', value: 90, at: startOfDayMs('2026-10-01') });
    logSession({
      date: '2026-10-02',
      exercises: [
        { id: ids.added, sets: [{ w: 10, r: 5 }] },
        { id: ids.total, sets: [{ w: 100, r: 5 }] },
      ],
    });
    logMeasurement({ kind: 'weight', value: 80, at: startOfDayMs('2026-10-08') });
    logSession({
      date: '2026-10-09',
      exercises: [
        { id: ids.added, sets: [{ w: 15, r: 5 }] },
        { id: ids.total, sets: [{ w: 102.5, r: 5 }] },
      ],
    });
    logSession({ date: '2026-10-16', exercises: [{ id: ids.total, sets: [{ w: 100, r: 8 }] }] });
    const before = listPrs({ limit: 100 })
      .map((p) => `${p.id}|${p.kind}|${p.value.toFixed(3)}`)
      .sort();
    // The dip session at the lighter bodyweight: heavier added weight is a record, est. 1RM is not.
    const dip = listPrs({ exerciseId: ids.added });
    expect(dip.map((p) => p.kind)).toContain('weight');
    expect(dip.map((p) => p.kind)).not.toContain('e1rm');
    recomputePrs();
    const after = listPrs({ limit: 100 })
      .map((p) => `${p.id}|${p.kind}|${p.value.toFixed(3)}`)
      .sort();
    expect(after).toEqual(before);
    expect(after.every((x) => x.startsWith('pr:'))).toBe(true);
    // Removing a record leaves a tombstone so sync deletes it elsewhere.
    db().run(`DELETE FROM sets WHERE exercise_id = ? AND weight_kg = 102.5`, [ids.total]);
    recomputePrs([ids.total]);
    expect(db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM tombstones WHERE table_name = 'personal_records'`)!.n).toBeGreaterThan(0);
  });
});
