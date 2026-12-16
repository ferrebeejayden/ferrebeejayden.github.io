/**
 * Strength charts and history (1.6): one line per machine (the records' rule), no line or trend
 * from fewer than three sessions, the exercise History tab with its machine and gym, the
 * Workout history exercise filter and month counts, and the fixed row heights of the history list.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { addDays } from '@/core/dates';
import { exerciseSeries } from '@/db/repos/analytics';
import { saveCustomExercise } from '@/db/repos/exercises';
import { exercisePlaces, exerciseSessionCount, exerciseSessions } from '@/db/repos/exerciseLog';
import { saveEquipment, saveGym } from '@/db/repos/gyms';
import { countHistory, historyMonths, listHistory } from '@/db/repos/history';
import { chartState, currentSeries, MIN_TREND_POINTS, placeIndex, seriesChange, splitSeries } from '@/features/analytics/strengthSeries';
import { CARD_GAP, historyMetrics, historyRows, rowOffsets } from '@/features/training/history/historyLayout';
import { summarizeLift } from '@/features/training/strength';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const START = '2026-09-01';
let press: string;
let squat: string;
let cityGym: string;
let riverside: string;
let hammer: string;
let cybex: string;

beforeEach(async () => {
  await freshDb();
  press = saveCustomExercise({ name: 'Sled Press', primary: ['quads'], equipment: 'machine_plate' });
  squat = saveCustomExercise({ name: 'Bar Squat', primary: ['quads'], equipment: 'barbell' });
  cityGym = saveGym({ name: 'City Gym' });
  riverside = saveGym({ name: 'Riverside' });
  hammer = saveEquipment({ gym_id: cityGym, name: 'Hammer sled', increment_kg: 5 });
  cybex = saveEquipment({ gym_id: riverside, name: 'Cybex sled', increment_kg: 5 });
  // Four weeks on the Hammer sled at City Gym, then two on the lighter Cybex sled at Riverside.
  // The squat is done at both gyms and is free weight, so it stays one line.
  for (let w = 0; w < 6; w++) {
    const atRiverside = w >= 4;
    logSession({
      date: addDays(START, w * 7),
      name: w % 2 ? 'Lower B' : 'Lower A',
      gymId: atRiverside ? riverside : cityGym,
      exercises: [
        { id: press, loadType: 'total', equipmentId: atRiverside ? cybex : hammer, sets: [{ w: atRiverside ? 200 : 150 + w * 5, r: 10 }] },
        { id: squat, sets: [{ w: 100 + w * 2.5, r: 5 }] },
      ],
    });
  }
});

describe('strength lines follow the machine', () => {
  it('splits a machine lift into one line per machine, in first-use order', () => {
    const places = placeIndex(exercisePlaces(press), 'machine_plate');
    const series = splitSeries(exerciseSeries(press), { equipment: 'machine_plate', places });
    expect(series.map((s) => [s.label, s.sub, s.slot, s.points.length, s.trend])).toEqual([
      ['Hammer sled', 'City Gym', 0, 4, true],
      ['Cybex sled', 'Riverside', 1, 2, false],
    ]);
    // The current line is the machine of the latest session, however short it is.
    expect(currentSeries(series)?.label).toBe('Cybex sled');
    expect(chartState(series)).toEqual({ kind: 'ok' });
  });

  it('keeps free weights as one line across gyms', () => {
    const places = placeIndex(exercisePlaces(squat), 'barbell');
    const series = splitSeries(exerciseSeries(squat), { equipment: 'barbell', places });
    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({ label: 'All sessions', kind: 'all', trend: true });
    expect(series[0].points).toHaveLength(6);
  });

  it('draws no line and no change from fewer than three sessions', () => {
    expect(MIN_TREND_POINTS).toBe(3);
    const places = placeIndex(exercisePlaces(press), 'machine_plate');
    const recent = exerciseSeries(press, { from: addDays(START, 28) });
    const series = splitSeries(recent, { equipment: 'machine_plate', places });
    expect(chartState(series)).toEqual({ kind: 'few', sessions: 2, needed: 1 });
    expect(seriesChange([100, 110])).toBeNull();
    expect(seriesChange([100, 105, 110])).toMatchObject({ delta: 10, pct: 0.1 });
    expect(chartState([])).toEqual({ kind: 'empty' });
  });

  it('Strength progress trends the latest machine only, and not from two sessions', () => {
    const info = { id: press, name: 'Sled Press', equipment: 'machine_plate' as const, unilateral: false };
    const lift = summarizeLift(info, exerciseSeries(press), [], 'kg', addDays(START, 40));
    // Two sessions on the Cybex sled: too few for a trend, and the Hammer sled is not mixed in.
    expect(lift.trend).toEqual([]);
    expect(lift.note).toBe('Trend: latest machine only (4 sessions elsewhere).');
    const squatLift = summarizeLift({ id: squat, name: 'Bar Squat', equipment: 'barbell', unilateral: false }, exerciseSeries(squat), [], 'kg', addDays(START, 40));
    expect(squatLift.trend).toHaveLength(6);
    expect(squatLift.note).toBeNull();
  });
});

describe('exercise history', () => {
  it('lists each workout with its machine, gym and sets, newest first', () => {
    expect(exerciseSessionCount(press)).toBe(6);
    const rows = exerciseSessions(press, 2);
    expect(rows.map((r) => [r.date, r.name, r.equipmentName, r.gymName])).toEqual([
      [addDays(START, 35), 'Lower B', 'Cybex sled', 'Riverside'],
      [addDays(START, 28), 'Lower A', 'Cybex sled', 'Riverside'],
    ]);
    expect(rows[0].sets.map((s) => [s.weightKg, s.reps])).toEqual([[200, 10]]);
    expect(exerciseSessions(press, 10, 4).map((r) => r.equipmentName)).toEqual(['Hammer sled', 'Hammer sled']);
  });
});

describe('workout history filters', () => {
  it('filters by exercise and counts workouts per month', () => {
    const other = saveCustomExercise({ name: 'Curl', primary: ['biceps'], equipment: 'dumbbell' });
    logSession({ date: '2026-10-20', name: 'Arms', exercises: [{ id: other, sets: [{ w: 12, r: 10 }] }] });
    expect(countHistory({})).toBe(7);
    expect(countHistory({ exerciseId: press })).toBe(6);
    expect(listHistory({ exerciseId: other }, 10).map((s) => s.name)).toEqual(['Arms']);
    expect(Object.fromEntries(historyMonths({}))).toEqual({ '2026-09': 5, '2026-10': 2 });
    expect(Object.fromEntries(historyMonths({ exerciseId: other }))).toEqual({ '2026-10': 1 });
  });
});

describe('history list rows have fixed heights', () => {
  it('computes card and month heights from the type scale', () => {
    const m = historyMetrics(1);
    expect(m).toEqual({ card: 113, cardRow: 113 + CARD_GAP, month: 36 });
    const big = historyMetrics(1.3);
    expect(big.card).toBeGreaterThan(m.card);
    expect(big.month).toBeGreaterThan(m.month);
  });

  it('puts a month heading before each month and offsets rows after the header', () => {
    const s = (id: string, date: string) => ({ id, date });
    const rows = historyRows([s('a', '2026-12-10'), s('b', '2026-12-02'), s('c', '2026-11-28')], 1);
    expect(rows.map((r) => (r.kind === 'month' ? r.label : r.rows.map((x) => x.id).join()))).toEqual(['December 2026', 'a', 'b', 'November 2026', 'c']);
    const m = historyMetrics(1);
    expect(rowOffsets(rows, m, 200)).toEqual([200, 200 + m.month, 200 + m.month + m.cardRow, 200 + m.month + 2 * m.cardRow, 200 + 2 * m.month + 2 * m.cardRow]);
    // Two columns on wide screens: two sessions of a month share a row.
    expect(historyRows([s('a', '2026-12-10'), s('b', '2026-12-02'), s('c', '2026-12-01')], 2).filter((r) => r.kind === 'cards')).toHaveLength(2);
  });
});

describe('history names exercises as they are called now', () => {
  it('lists and finds a workout by the current name of an exercise renamed since it was logged', async () => {
    const { db } = await import('@/db/driver');
    // The library renames an exercise (as 1.5 did: "Barbell Back Squat" → "Back Squat (Barbell)").
    db().run(`UPDATE exercises SET name = 'Back Squat (Bar)' WHERE id = ?`, [squat]);
    const rows = listHistory({}, 50);
    expect(rows[0]!.exercise_names).toBe('Sled Press · Back Squat (Bar)');
    expect(countHistory({ query: 'Back Squat' })).toBe(6);
    // The name it was logged under still finds it.
    expect(countHistory({ query: 'Bar Squat' })).toBe(6);
  });
});
