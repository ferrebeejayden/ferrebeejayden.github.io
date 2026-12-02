import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { parseCsv } from '@/core/data/csv';
import { parseWorkoutCsv, type ImportResult } from '@/core/data/importers';
import { startOfDayMs } from '@/core/dates';
import { planImport, runImport } from '@/db/repos/backup';
import { logMeasurement } from '@/db/repos/body';
import { invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { logSleep, logWater } from '@/db/repos/health';
import { quickAdd } from '@/db/repos/nutrition';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { buildReport, periodBounds, reportCsv, reportText, shiftAnchor } from '@/features/reports/report';

import { freshDb } from './helpers/db';

const at = (day: string, h: number) => startOfDayMs(day) + h * 3600000;

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
});

describe('report periods', () => {
  it('computes week and month bounds', () => {
    expect(periodBounds('week', '2026-11-26', 0)).toMatchObject({ from: '2026-11-23', to: '2026-11-29' });
    expect(periodBounds('week', '2026-11-26', 6)).toMatchObject({ from: '2026-11-22', to: '2026-11-28' });
    expect(periodBounds('month', '2026-02-14')).toMatchObject({ from: '2026-02-01', to: '2026-02-28', label: 'February 2026' });
    expect(shiftAnchor('month', '2026-01-31', 1).slice(0, 7)).toBe('2026-02');
  });
});

describe('buildReport', () => {
  it('reports not-logged metrics as empty, never as zero intake', () => {
    const r = buildReport('week', '2026-11-26', 0, '2026-11-29');
    expect(r.nutrition.avg).toBeNull();
    expect(r.sleep.avgMin).toBeNull();
    expect(r.activity.avgSteps).toBeNull();
    expect(reportText(r, 'kg', 'km')).toMatch(/Not logged/);
  });

  it('summarises a week across training, nutrition, body, sleep and water', () => {
    const csv = `Date;Workout Name;Duration;Exercise Name;Set Order;Weight;Reps;Distance;Seconds;Notes;Workout Notes;RPE
2026-11-16 18:00:00;Push;1h;Bench Press (Barbell);1;80;8;0;0;;;
2026-11-24 18:00:00;Push;1h;Bench Press (Barbell);1;85;8;0;0;;;
2026-11-26 18:00:00;Push;50m;Bench Press (Barbell);1;85;9;0;0;;;`;
    runImport(planImport((parseWorkoutCsv(csv, { weightUnit: 'kg' }) as ImportResult).workouts), 'strong');
    quickAdd({ date: '2026-11-24', meal: 'lunch', name: 'Lunch', kcal: 2000, protein: 150, carbs: 200, fat: 60 });
    quickAdd({ date: '2026-11-25', meal: 'lunch', name: 'Lunch', kcal: 2400, protein: 170, carbs: 250, fat: 70 });
    logMeasurement({ kind: 'weight', value: 80, at: at('2026-11-23', 7) });
    logMeasurement({ kind: 'weight', value: 79.6, at: at('2026-11-27', 7) });
    logSleep({ bedAt: at('2026-11-24', -1), wakeAt: at('2026-11-24', 7) });
    logSleep({ bedAt: at('2026-11-25', 0), wakeAt: at('2026-11-25', 5) });
    logWater({ amountMl: 2000, at: at('2026-11-24', 12) });

    const r = buildReport('week', '2026-11-26', 0, '2026-11-29');
    expect(r.training.workouts).toBe(2);
    expect(r.training.minutes).toBe(110);
    expect(r.training.prs.length).toBeGreaterThan(0);
    expect(r.nutrition.loggedDays).toBe(2);
    expect(r.nutrition.days).toBe(7);
    expect(r.nutrition.avg!.kcal).toBe(2200);
    expect(r.body.weighIns).toBe(2);
    expect(r.body.changeKg!).toBeLessThan(0);
    expect(r.sleep.nights).toBe(2);
    expect(r.sleep.avgMin).toBe((8 * 60 + 5 * 60) / 2);
    expect(r.sleep.shortNights).toBe(1);
    expect(r.activity.avgWaterMl).toBe(2000);

    const text = reportText(r, 'kg', 'km');
    expect(text).toMatch(/Workouts: 2/);
    expect(text).toMatch(/Logged 2 of 7 days · avg 2,200 kcal/);
    expect(text).toMatch(/\(estimate\)/);
    const rows = parseCsv(reportCsv(r, 'kg'));
    expect(rows[0]).toEqual(['metric', 'value']);
    expect(rows.find((x) => x[0] === 'avg_kcal')?.[1]).toBe('2200');
  });

  it('averages only through today for the running period', () => {
    quickAdd({ date: '2026-11-24', meal: 'lunch', name: 'x', kcal: 1800 });
    const r = buildReport('week', '2026-11-24', 0, '2026-11-25');
    expect(r.through).toBe('2026-11-25');
    expect(r.nutrition.days).toBe(3);
  });
});
