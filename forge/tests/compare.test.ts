import { beforeEach, describe, expect, it } from 'vitest';

import { startOfDayMs } from '@/core/dates';
import { compareLogs, compareSessions, compareTopSet, machineKey, tally, type LogStats } from '@/core/training/compare';
import type { LoadType } from '@/core/types';
import { db } from '@/db/driver';
import { sessionComparison } from '@/db/repos/analytics';
import { logMeasurement } from '@/db/repos/body';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { saveEquipment, saveGym } from '@/db/repos/gyms';
import { updatePreferences } from '@/db/repos/settings';
import { deltaText, e1rmText, topSetText } from '@/features/analytics/compareText';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const st = (o: Partial<LogStats> & { loadType?: LoadType }): LogStats => ({
  topWeightKg: 100,
  topReps: 5,
  topLoadKg: 100,
  bestE1rm: 116.7,
  reps: 20,
  volumeKg: 2000,
  sets: 4,
  loadType: 'total',
  ...o,
});

describe('compare (pure)', () => {
  it('first time → no deltas', () => {
    expect(compareLogs(st({}), null)).toEqual([]);
    expect(compareSessions({ volumeKg: 1, sets: 1, reps: 1 }, null)).toEqual([]);
  });

  it('directions per metric', () => {
    const d = compareLogs(st({ topLoadKg: 102.5, topWeightKg: 102.5, bestE1rm: 119.6, reps: 18, volumeKg: 2000, sets: 4 }), st({}));
    const by = Object.fromEntries(d.map((x) => [x.key, x]));
    expect(by.top.direction).toBe('up');
    expect(by.top.diff).toBeCloseTo(2.5);
    expect(by.e1rm.direction).toBe('up');
    expect(by.reps.direction).toBe('down');
    expect(by.volume.direction).toBe('same');
    expect(by.sets.direction).toBe('same');
    expect(tally(d)).toEqual({ up: 2, down: 1, same: 2 });
  });

  it('same top load with more reps is up', () => {
    expect(compareTopSet(st({ topReps: 6 }), st({})).direction).toBe('up');
    expect(compareTopSet(st({ topReps: 4 }), st({})).direction).toBe('down');
    expect(compareTopSet(st({}), st({})).direction).toBe('same');
  });

  it('assisted: less assistance is up, also when bodyweight is unknown', () => {
    // Known bodyweight: effective load 80-20=60 vs 80-30=50.
    expect(compareTopSet(st({ loadType: 'assisted', topWeightKg: 20, topLoadKg: 60 }), st({ loadType: 'assisted', topWeightKg: 30, topLoadKg: 50 })).direction).toBe('up');
    // Unknown bodyweight: entered assistance inverted.
    expect(compareTopSet(st({ loadType: 'assisted', topWeightKg: 20, topLoadKg: null }), st({ loadType: 'assisted', topWeightKg: 30, topLoadKg: null })).direction).toBe('up');
    expect(compareTopSet(st({ loadType: 'assisted', topWeightKg: 40, topLoadKg: null }), st({ loadType: 'assisted', topWeightKg: 30, topLoadKg: null })).direction).toBe('down');
  });

  it('different load types: loads not compared, reps and sets still are', () => {
    const d = compareLogs(st({ loadType: 'per_side', topLoadKg: 120 }), st({}));
    const by = Object.fromEntries(d.map((x) => [x.key, x]));
    expect(by.top.direction).toBeNull();
    expect(by.e1rm.direction).toBeNull();
    expect(by.volume.direction).toBeNull();
    expect(by.reps.direction).toBe('same');
  });

  it('no estimate on either side → e1rm unknown', () => {
    const by = Object.fromEntries(compareLogs(st({ bestE1rm: 0 }), st({})).map((x) => [x.key, x]));
    expect(by.e1rm.direction).toBeNull();
  });

  it('session totals', () => {
    const d = compareSessions({ volumeKg: 11000, sets: 20, reps: 150, hardSets: 18, durationSec: 3600 }, { volumeKg: 10000, sets: 20, reps: 160, hardSets: 16, durationSec: 3000 });
    const by = Object.fromEntries(d.map((x) => [x.key, x]));
    expect(by.volume.direction).toBe('up');
    expect(by.volume.pct).toBeCloseTo(0.1);
    expect(by.sets.direction).toBe('same');
    expect(by.reps.direction).toBe('down');
    expect(by.hardSets.direction).toBe('up');
    expect(by.duration.direction).toBe('up');
  });

  it('machine identity', () => {
    expect(machineKey({ equipmentId: 'm1', gymId: 'g', loadType: 'stack', equipment: 'machine_selectorized' })).toBe('eq:m1');
    expect(machineKey({ equipmentId: null, gymId: 'g', loadType: 'stack', equipment: 'cable' })).toBe('gym:g');
    expect(machineKey({ equipmentId: null, gymId: 'g', loadType: 'per_side', equipment: 'machine_plate' })).toBe('gym:g');
    expect(machineKey({ equipmentId: null, gymId: 'g', loadType: 'total', equipment: 'barbell' })).toBeNull();
  });
});

describe('comparison text', () => {
  it('top set per load type', () => {
    expect(topSetText(st({ topWeightKg: 100, topReps: 5 }), 'kg')).toBe('100 kg × 5');
    expect(topSetText(st({ loadType: 'per_side', topWeightKg: 20, topReps: 8 }), 'kg')).toBe('20 kg/side × 8');
    expect(topSetText(st({ loadType: 'per_dumbbell', topWeightKg: 22.5, topReps: 10, topSide: 'left' }), 'kg')).toBe('22.5 kg each × 10 (L)');
    expect(topSetText(st({ loadType: 'bodyweight_added', topWeightKg: 10, topReps: 6 }), 'kg')).toBe('BW + 10 kg × 6');
    expect(topSetText(st({ loadType: 'bodyweight_added', topWeightKg: 0, topReps: 12 }), 'kg')).toBe('BW × 12');
    expect(topSetText(st({ loadType: 'assisted', topWeightKg: 25, topReps: 8 }), 'kg')).toBe('25 kg assist × 8');
    expect(topSetText(st({ loadType: 'none', topWeightKg: null, topReps: 15 }), 'kg')).toBe('15 reps');
    expect(topSetText(st({ topWeightKg: 100, topReps: 5 }), 'lb')).toBe('220.46 lb × 5');
  });

  it('est. 1RM says what it covers', () => {
    expect(e1rmText(st({ bestE1rm: 116.7 }), 'kg')).toBe(' · est. 1RM 116.7 kg');
    expect(e1rmText(st({ loadType: 'per_dumbbell', bestE1rm: 62.9, e1rmLowConfidence: true }), 'kg')).toBe(' · est. 1RM 62.9 kg (both dumbbells) (low confidence)');
    expect(e1rmText(st({ loadType: 'per_dumbbell', bestE1rm: 31, topSide: 'right' }), 'kg')).toBe(' · est. 1RM 31 kg');
    expect(e1rmText(st({ loadType: 'bodyweight_added', bestE1rm: 113.1 }), 'kg')).toBe(' · est. 1RM 113.1 kg (incl. body weight)');
    expect(e1rmText(st({ bestE1rm: 0 }), 'kg')).toBe('');
    expect(e1rmText(st({ bestE1rm: 90, e1rmLowConfidence: true }), 'kg', false)).toBe(' · est. 1RM 90 kg');
  });

  it('delta text', () => {
    const by = (cur: Partial<LogStats>, prev: Partial<LogStats> = {}) => Object.fromEntries(compareLogs(st(cur), st(prev)).map((x) => [x.key, deltaText(x, 'kg')]));
    expect(by({ topLoadKg: 102.5, topWeightKg: 102.5 }).top).toBe('+2.5 kg');
    expect(by({ topReps: 6 }).top).toBe('more reps');
    expect(by({ volumeKg: 2200 }).volume).toBe('+10%');
    expect(by({ reps: 18 }).reps).toBe('−2');
    expect(by({}).sets).toBe('same');
    expect(by({ loadType: 'per_side' }).top).toBe('—');
  });
});

describe('sessionComparison', () => {
  let bench: string;
  let press: string;
  let assisted: string;
  beforeEach(async () => {
    await freshDb();
    updatePreferences({ unit_weight: 'kg', bar_weight_kg: 20 });
    bench = saveCustomExercise({ name: 'Bench', primary: ['chest'], secondary: ['triceps'], equipment: 'barbell', loadType: 'total' });
    press = saveCustomExercise({ name: 'Machine press', primary: ['chest'], secondary: ['triceps'], equipment: 'machine_selectorized', loadType: 'stack' });
    assisted = saveCustomExercise({ name: 'Assisted pull-up', primary: ['lats'], secondary: ['biceps'], equipment: 'assisted_machine', loadType: 'assisted' });
    invalidateExerciseIndex();
    const t = Date.now();
    db().run(`INSERT INTO workout_templates (id, name, created_at, updated_at) VALUES ('tpl', 'Push', ?, ?)`, [t, t]);
  });

  it('names the template as the workout was logged, even after the template is renamed', () => {
    const id = logSession({ date: '2026-11-02', name: 'Push', templateId: 'tpl', exercises: [{ id: bench, sets: [{ w: 100, r: 5 }] }] }).sessionId;
    db().run(`UPDATE workout_templates SET name = 'Push (edited)' WHERE id = 'tpl'`);
    expect(sessionComparison(id)!.template?.name).toBe('Push');
  });

  it('first session: everything is "first time"', () => {
    const id = logSession({ date: '2026-11-02', templateId: 'tpl', exercises: [{ id: bench, sets: [{ w: 100, r: 5 }] }] }).sessionId;
    const c = sessionComparison(id)!;
    expect(c.template?.previous).toBeNull();
    expect(c.template?.deltas).toEqual([]);
    expect(c.exercises).toHaveLength(1);
    expect(c.exercises[0].previous).toBeNull();
  });

  it('compares with the previous session of the template and the last time of each exercise', () => {
    logMeasurement({ kind: 'weight', value: 80, at: startOfDayMs('2026-11-01') + 7 * 3600000 });
    logSession({
      date: '2026-11-02',
      templateId: 'tpl',
      minutes: 50,
      exercises: [
        {
          id: bench,
          sets: [
            { w: 60, r: 5, type: 'warmup' },
            { w: 100, r: 5 },
            { w: 100, r: 5 },
          ],
        },
        { id: assisted, sets: [{ w: 30, r: 8 }] },
      ],
    });
    // Bench done in between outside the template: the exercise comparison uses this one.
    logSession({ date: '2026-11-04', exercises: [{ id: bench, sets: [{ w: 102.5, r: 5 }] }] });
    const id = logSession({
      date: '2026-11-06',
      templateId: 'tpl',
      minutes: 60,
      exercises: [
        {
          id: bench,
          sets: [
            { w: 105, r: 4 },
            { w: 100, r: 5 },
          ],
        },
        { id: assisted, sets: [{ w: 25, r: 8 }] },
      ],
    }).sessionId;
    const c = sessionComparison(id)!;
    expect(c.template?.previous?.date).toBe('2026-11-02');
    expect(c.template?.prior?.volumeKg).toBeCloseTo(100 * 5 * 2 + 50 * 8); // warm-up excluded, assisted = 80 − 30
    expect(c.template?.current.volumeKg).toBeCloseTo(105 * 4 + 100 * 5 + 55 * 8);
    const b = c.exercises.find((e) => e.exerciseId === bench)!;
    expect(b.previous?.date).toBe('2026-11-04');
    const top = b.previous!.deltas.find((d) => d.key === 'top')!;
    expect(top.direction).toBe('up');
    expect(top.diff).toBeCloseTo(2.5);
    const a = c.exercises.find((e) => e.exerciseId === assisted)!;
    expect(a.previous?.date).toBe('2026-11-02');
    expect(a.previous!.deltas.find((d) => d.key === 'top')!.direction).toBe('up'); // less assistance
    expect(c.exercises.map((e) => e.exerciseId)).toEqual([bench, assisted]); // session order
  });

  it('labels a different machine and compares with the last time on the same machine', () => {
    const g1 = saveGym({ name: 'Main' });
    const g2 = saveGym({ name: 'Hotel' });
    const m1 = saveEquipment({ gym_id: g1, name: 'Chest press A', kind: 'machine_selectorized' });
    const m2 = saveEquipment({ gym_id: g2, name: 'Chest press B', kind: 'machine_selectorized' });
    logSession({ date: '2026-11-02', gymId: g1, exercises: [{ id: press, equipmentId: m1, sets: [{ w: 50, r: 10 }] }] });
    logSession({ date: '2026-11-04', gymId: g2, exercises: [{ id: press, equipmentId: m2, sets: [{ w: 70, r: 10 }] }] });
    const id = logSession({ date: '2026-11-06', gymId: g1, exercises: [{ id: press, equipmentId: m1, sets: [{ w: 52.5, r: 10 }] }] }).sessionId;
    const p = sessionComparison(id)!.exercises[0];
    expect(p.machineChanged).toBe(true);
    expect(p.previous?.equipmentName).toBe('Chest press B');
    expect(p.sameMachine?.date).toBe('2026-11-02');
    expect(p.sameMachine?.deltas.find((d) => d.key === 'top')?.direction).toBe('up');

    // First time on a new machine: flagged, no like-for-like comparison.
    const m3 = saveEquipment({ gym_id: g1, name: 'Chest press C', kind: 'machine_selectorized' });
    const id2 = logSession({ date: '2026-11-08', gymId: g1, exercises: [{ id: press, equipmentId: m3, sets: [{ w: 40, r: 10 }] }] }).sessionId;
    const q = sessionComparison(id2)!.exercises[0];
    expect(q.machineChanged).toBe(true);
    expect(q.sameMachine).toBeNull();
  });

  it('same machine → no machine label', () => {
    const g1 = saveGym({ name: 'Main' });
    logSession({ date: '2026-11-02', gymId: g1, exercises: [{ id: press, sets: [{ w: 50, r: 10 }] }] });
    const id = logSession({ date: '2026-11-04', gymId: g1, exercises: [{ id: press, sets: [{ w: 50, r: 11 }] }] }).sessionId;
    const p = sessionComparison(id)!.exercises[0];
    expect(p.machineChanged).toBe(false);
    expect(p.previous?.deltas.find((d) => d.key === 'top')?.direction).toBe('up');
  });
});
