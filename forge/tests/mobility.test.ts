/**
 * Mobility, stretching and yoga log (HH-17). Sessions live in cardio_sessions but are kept apart
 * from cardio: not in cardio lists or totals, no calorie estimate, no endurance progression,
 * and a day with only mobility isn't a cardio day on the calendar. Values worked out by hand.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { MOBILITY_MAX_MIN, isMobilityActivity, mobilityWeeks, validateMobility } from '@/core/health/mobility';
import { db } from '@/db/driver';
import { insert } from '@/db/helpers';
import { cardioTotals, getCardio, listCardio, listMobility, saveCardio, saveMobility } from '@/db/repos/health';
import { calendarRange } from '@/db/repos/programs';
import { loadProgressionData } from '@/db/repos/progression';

import { freshDb } from './helpers/db';

/** Local time on a December 2026 day. */
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime();

describe('validateMobility', () => {
  it('accepts the three activities and sensible minutes', () => {
    expect(validateMobility({ activity: 'yoga', durationMin: 30 })).toBeNull();
    expect(validateMobility({ activity: 'stretching', durationMin: 1 })).toBeNull();
    expect(validateMobility({ activity: 'mobility', durationMin: 300 })).toBeNull();
    expect(MOBILITY_MAX_MIN).toBe(300);
  });

  it('rejects other activities, missing, zero, negative and too-long durations', () => {
    expect(validateMobility({ activity: 'running', durationMin: 30 })).toBe('Choose mobility, stretching or yoga.');
    expect(validateMobility({ activity: 'yoga', durationMin: null })).toBe('Enter how many minutes.');
    expect(validateMobility({ activity: 'yoga', durationMin: 0 })).toBe('Enter how many minutes.');
    expect(validateMobility({ activity: 'yoga', durationMin: -5 })).toBe('Enter how many minutes.');
    expect(validateMobility({ activity: 'yoga', durationMin: Number.NaN })).toBe('Enter how many minutes.');
    expect(validateMobility({ activity: 'yoga', durationMin: 301 })).toBe('Enter up to 300 minutes.');
  });

  it('knows which activities are mobility', () => {
    expect(['mobility', 'stretching', 'yoga'].every(isMobilityActivity)).toBe(true);
    expect(isMobilityActivity('walking')).toBe(false);
    expect(isMobilityActivity(null)).toBe(false);
  });
});

describe('mobilityWeeks', () => {
  // 2026-12-16 is a Wednesday. weekStart follows the preference: 0 = Monday, 6 = Sunday.
  // With Monday weeks its week starts 2026-12-14.
  const rows = [
    { date: '2026-11-29', duration_sec: 3000 }, // before the first week shown
    { date: '2026-12-08', duration_sec: 900 },
    { date: '2026-12-14', duration_sec: 600 },
    { date: '2026-12-14', duration_sec: 1200 },
    { date: '2026-12-16', duration_sec: 1800 },
    { date: '2026-12-21', duration_sec: 600 }, // after the current week
  ];

  it('counts sessions, minutes and days per week, oldest first', () => {
    expect(mobilityWeeks(rows, '2026-12-16', 0, 3)).toEqual([
      { from: '2026-11-30', sessions: 0, minutes: 0, days: 0 },
      { from: '2026-12-07', sessions: 1, minutes: 15, days: 1 },
      // 10 + 20 + 30 minutes on Monday and Wednesday.
      { from: '2026-12-14', sessions: 3, minutes: 60, days: 2 },
    ]);
  });

  it('follows the week start (Sunday weeks)', () => {
    // Sunday weeks: 2026-12-13 to 2026-12-19, and 2026-11-29 starts the week two back.
    const weeks = mobilityWeeks(rows, '2026-12-16', 6, 3);
    expect(weeks.map((w) => w.from)).toEqual(['2026-11-29', '2026-12-06', '2026-12-13']);
    expect(weeks.map((w) => w.minutes)).toEqual([50, 15, 60]);
  });
});

describe('mobility sessions in the database', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('stores a session without a calorie estimate and lists it only under mobility', () => {
    const id = saveMobility({ activity: 'yoga', startedAt: at(16, 7), durationMin: 30, notes: '  Morning flow ' });
    const run = saveCardio({ activity: 'running', startedAt: at(16, 18), durationSec: 1800, distanceM: 5000 });
    const row = getCardio(id)!;
    expect(row).toMatchObject({ activity: 'yoga', date: '2026-12-16', duration_sec: 1800, kcal: null, kcal_estimated: 0, source: 'manual', notes: 'Morning flow' });
    expect(getCardio(run)!.kcal).not.toBeNull();

    expect(listMobility().map((r) => r.id)).toEqual([id]);
    expect(listCardio().map((r) => r.id)).toEqual([run]);
    expect(
      listCardio({ mobility: 'include' })
        .map((r) => r.id)
        .sort(),
    ).toEqual([id, run].sort());
    // Totals are cardio only: one 30-minute run, 5 km.
    expect(cardioTotals('2026-12-16', '2026-12-16')).toMatchObject({ sessions: 1, minutes: 30, distanceM: 5000 });
  });

  it('a yoga session sent through saveCardio (e.g. the assistant) gets no calorie estimate', () => {
    const id = saveCardio({ activity: 'yoga', startedAt: at(15, 19), durationSec: 2700 }, undefined, { source: 'assistant' });
    expect(getCardio(id)).toMatchObject({ activity: 'yoga', kcal: null, kcal_estimated: 0, source: 'assistant' });
  });

  it('edits a session, refuses bad input and non-mobility rows', () => {
    const id = saveMobility({ activity: 'stretching', startedAt: at(16, 7), durationMin: 10 });
    saveMobility({ activity: 'mobility', startedAt: at(15, 20), durationMin: 25, rpe: 3 }, id);
    expect(getCardio(id)).toMatchObject({ activity: 'mobility', date: '2026-12-15', duration_sec: 1500, rpe: 3 });

    expect(() => saveMobility({ activity: 'yoga', startedAt: at(16, 7), durationMin: 0 })).toThrow('Enter how many minutes.');
    expect(() => saveMobility({ activity: 'yoga', startedAt: at(16, 7), durationMin: 20, rpe: 11 })).toThrow('RPE is 1–10.');
    const run = saveCardio({ activity: 'running', startedAt: at(16, 18), durationSec: 1800 });
    expect(() => saveMobility({ activity: 'yoga', startedAt: at(16, 18), durationMin: 30 }, run)).toThrow('Session not found.');
    expect(getCardio(run)!.activity).toBe('running');
  });

  it('an imported session keeps its values; only notes and RPE change', () => {
    const id = insert('cardio_sessions', { activity: 'yoga', date: '2026-12-14', started_at: at(14, 6), duration_sec: 1200, kcal: null, kcal_estimated: 0, source: 'apple_health', source_id: 'ahx:workout:1' });
    saveMobility({ activity: 'stretching', startedAt: at(16, 9), durationMin: 90, notes: 'Felt good', rpe: 4 }, id);
    expect(getCardio(id)).toMatchObject({ activity: 'yoga', date: '2026-12-14', duration_sec: 1200, notes: 'Felt good', rpe: 4, source: 'apple_health' });
  });

  it('mobility is not endurance work for progression', () => {
    saveMobility({ activity: 'yoga', startedAt: at(14, 7), durationMin: 60 });
    const run = saveCardio({ activity: 'running', startedAt: at(15, 7), durationSec: 1800 });
    const cardio = loadProgressionData('2026-12-16').cardio;
    expect(cardio.map((c) => c.id)).toEqual([run]);
  });

  it('a day with only mobility is not a cardio day on the calendar', () => {
    saveMobility({ activity: 'stretching', startedAt: at(14, 7), durationMin: 20 });
    saveCardio({ activity: 'cycling', startedAt: at(15, 7), durationSec: 2400 });
    const days = calendarRange('2026-12-14', '2026-12-15');
    expect(days.map((d) => [d.date, d.status])).toEqual([
      ['2026-12-14', 'none'],
      ['2026-12-15', 'cardio'],
    ]);
  });

  it('deleted sessions drop out of the mobility list', () => {
    const id = saveMobility({ activity: 'yoga', startedAt: at(16, 7), durationMin: 30 });
    db().run(`UPDATE cardio_sessions SET deleted_at = 1 WHERE id = ?`, [id]);
    expect(listMobility()).toEqual([]);
  });
});
