/**
 * Phase 12 W6 (HH-4, HH-18, HH-19): overlapping sleep entries stay visible, several periods in a
 * night add up with shared time counted once, the night's bedtime is the earliest one, merge and
 * keep-both work, and midnight, time zones and DST give real elapsed time.
 *
 * Expected minutes are worked out by hand from the clock times in each case (never by calling
 * the code under test).
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { dayKey } from '@/core/dates';
import { atMinutes, combineNight, mergedPeriod, nightFromClock, periodsOverlap, sleepStats } from '@/core/health/sleep';
import { dedupeIntervals } from '@/core/health/dedupe';
import { insert } from '@/db/helpers';
import { canMergeInto, getSleep, listSleep, logSleep, mergeSleep, overlappingSleep, sleepForDate, sleepHistory, sleepNights } from '@/db/repos/health';

import { freshDb } from './helpers/db';

const D = '2026-12-02';
const MIN = 60000;

beforeEach(async () => {
  await freshDb();
});

const tz = process.env.TZ;
afterAll(() => {
  if (tz === undefined) delete process.env.TZ;
  else process.env.TZ = tz;
});

describe('overlapping manual entries (HH-4)', () => {
  it('both stay in History, both count, and the shared time is counted once', () => {
    // The audit's case: 23:30–06:45 logged, then 00:15–07:00 on top of it.
    const a = logSleep(nightFromClock(D, 23 * 60 + 30, 6 * 60 + 45));
    const b = logSleep(nightFromClock(D, 15, 7 * 60));
    const hist = sleepHistory(D, D, ['manual']);
    expect(hist.map((h) => h.record.id).sort()).toEqual([a, b].sort());
    expect(hist.every((h) => h.status.counted)).toBe(true);
    // Shared: 00:15–06:45 = 6 h 30 = 390 min.
    expect(hist.find((h) => h.record.id === a)!.status.overlaps).toEqual([expect.objectContaining({ minutes: 390, counted: true })]);
    // Union 23:30 → 07:00 = 7 h 30 = 450 min (not 435 + 405 = 840).
    expect(sleepForDate(D)!.durationMin).toBe(450);
  });

  it('a device record that wins by priority marks the typed one "not counted" but keeps it listed', () => {
    const n = nightFromClock(D, 23 * 60, 7 * 60);
    const mine = logSleep(n);
    insert('sleep_records', { date: D, bed_at: n.bedAt + 10 * MIN, wake_at: n.wakeAt - 10 * MIN, duration_min: 440, source: 'apple_health', source_id: 'hk-1' });
    const hist = sleepHistory(D, D, ['apple_health', 'manual']);
    expect(hist).toHaveLength(2);
    const typed = hist.find((h) => h.record.id === mine)!;
    expect(typed.status.counted).toBe(false);
    expect(typed.status.replacedBy?.source).toBe('apple_health');
    expect(sleepForDate(D, ['apple_health', 'manual'])!.durationMin).toBe(440);
    // With manual first, the typed night is used and the device one is listed as replaced.
    expect(sleepForDate(D, ['manual', 'apple_health'])!.durationMin).toBe(480);
  });

  it('cross-source partial overlap is no longer counted twice', () => {
    // Manual 23:00–07:00 (480) and a file record 06:30–08:00 (90): 30 min shared (33 % of the
    // shorter one, under the 50 % duplicate threshold), so both count: 480 + 90 − 30 = 540.
    const n = nightFromClock(D, 23 * 60, 7 * 60);
    logSleep(n);
    insert('sleep_records', { date: D, bed_at: atMinutes(D, 6 * 60 + 30), wake_at: atMinutes(D, 8 * 60), duration_min: 90, source: 'file', source_id: 'f-1' });
    expect(sleepForDate(D, ['manual', 'file'])!.durationMin).toBe(540);
  });

  it('device duplicates from the same source are still collapsed (not summed)', () => {
    const n = nightFromClock(D, 23 * 60, 7 * 60);
    insert('sleep_records', { date: D, bed_at: n.bedAt, wake_at: n.wakeAt, duration_min: 420, source: 'apple_health', source_id: 'phone' });
    insert('sleep_records', { date: D, bed_at: n.bedAt + 5 * MIN, wake_at: n.wakeAt, duration_min: 415, source: 'apple_health', source_id: 'watch' });
    expect(sleepForDate(D, ['apple_health'])!.durationMin).toBe(420);
  });
});

describe('several periods in a night (HH-18)', () => {
  it('a split night adds up and its bedtime is the earliest period, not the longest', () => {
    // 22:00–01:30 (210) then 02:30–06:30 (240).
    logSleep(nightFromClock(D, 22 * 60, 90));
    logSleep({ bedAt: atMinutes(D, 150), wakeAt: atMinutes(D, 390) });
    const n = sleepNights(D, D)[0];
    expect(n.durationMin).toBe(450);
    expect(n.bedAt).toBe(atMinutes('2026-12-01', 22 * 60));
    expect(n.wakeAt).toBe(atMinutes(D, 390));
    // Two such nights average a 10 pm bedtime, not 1:00 am.
    const D2 = '2026-12-03';
    logSleep(nightFromClock(D2, 22 * 60, 90));
    logSleep({ bedAt: atMinutes(D2, 150), wakeAt: atMinutes(D2, 390) });
    expect(sleepStats(sleepNights(D, D2), 480).avgBedMin).toBe(22 * 60);
  });

  it('naps stay separate from the night total', () => {
    logSleep(nightFromClock(D, 23 * 60, 7 * 60));
    logSleep({ bedAt: atMinutes(D, 13 * 60), wakeAt: atMinutes(D, 13 * 60 + 45), isNap: true });
    expect(sleepNights(D, D)[0]).toMatchObject({ durationMin: 480, napMin: 45, naps: 1 });
  });

  it('combineNight: overlap once, quality from the longest period, earliest bed and latest wake', () => {
    const night = combineNight([
      { bedAt: 0, wakeAt: 300 * MIN, durationMin: 300, quality: 2 },
      { bedAt: 240 * MIN, wakeAt: 480 * MIN, durationMin: 240, quality: 4 },
      { bedAt: 600 * MIN, wakeAt: 630 * MIN, durationMin: 30, isNap: true },
    ]);
    // 0–300 and 240–480 share 60 min: 300 + 240 − 60 = 480.
    expect(night).toEqual({ bedAt: 0, wakeAt: 480 * MIN, durationMin: 480, quality: 2 });
    expect(combineNight([])).toEqual({ bedAt: null, wakeAt: null, durationMin: 0, quality: null });
    // A duration-only record (CSV) keeps its minutes.
    expect(combineNight([{ bedAt: null, wakeAt: null, durationMin: 400 }]).durationMin).toBe(400);
  });

  it('dedupeIntervals keepTogether leaves both overlapping samples', () => {
    const s = [
      { id: 'a', source: 'manual', start: 0, end: 100 },
      { id: 'b', source: 'manual', start: 10, end: 90 },
    ];
    expect(dedupeIntervals(s, ['manual']).map((x) => x.id)).toEqual(['a']);
    expect(dedupeIntervals(s, ['manual'], 0.5, () => true).map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('overlap warning, merge and keep both', () => {
  it('finds overlaps for a new period and ignores the record being edited', () => {
    const n = nightFromClock(D, 23 * 60 + 30, 6 * 60 + 45);
    const id = logSleep(n);
    const next = nightFromClock(D, 15, 7 * 60);
    expect(overlappingSleep(next.bedAt, next.wakeAt).map((r) => r.id)).toEqual([id]);
    expect(overlappingSleep(next.bedAt, next.wakeAt, id)).toEqual([]);
    // The night before doesn't overlap this one.
    const other = nightFromClock('2026-12-01', 23 * 60, 7 * 60);
    expect(overlappingSleep(other.bedAt, other.wakeAt)).toEqual([]);
  });

  it('merge makes one entry from the earlier start to the later end', () => {
    const id = logSleep({ ...nightFromClock(D, 23 * 60 + 30, 6 * 60 + 45), quality: null, notes: 'Late dinner' });
    mergeSleep(id, { ...nightFromClock(D, 15, 7 * 60), quality: 3, notes: 'Woke early' });
    const live = listSleep(D, D);
    expect(live).toHaveLength(1);
    // 23:30 → 07:00 = 450 min.
    expect(live[0]).toMatchObject({ id, bed_at: atMinutes('2026-12-01', 23 * 60 + 30), wake_at: atMinutes(D, 7 * 60), duration_min: 450, quality: 3, notes: 'Late dinner · Woke early' });
  });

  it('merging while editing deletes the edited record', () => {
    const a = logSleep(nightFromClock(D, 23 * 60, 6 * 60));
    const b = logSleep(nightFromClock(D, 5 * 60, 8 * 60));
    mergeSleep(a, { bedAt: atMinutes(D, 5 * 60), wakeAt: atMinutes(D, 8 * 60) }, b);
    expect(getSleep(b)).toBeNull();
    // 23:00 → 08:00 = 540 min.
    expect(getSleep(a)!.duration_min).toBe(540);
  });

  it('refuses to merge into a device record, or periods that do not touch', () => {
    const n = nightFromClock(D, 23 * 60, 7 * 60);
    const dev = insert('sleep_records', { date: D, bed_at: n.bedAt, wake_at: n.wakeAt, duration_min: 470, source: 'apple_health', source_id: 'hk' });
    expect(canMergeInto(getSleep(dev)!)).toBe(false);
    expect(() => mergeSleep(dev, { bedAt: n.bedAt, wakeAt: n.wakeAt })).toThrow();
    const mine = logSleep(nightFromClock('2026-11-30', 23 * 60, 7 * 60));
    expect(() => mergeSleep(mine, { bedAt: atMinutes(D, 13 * 60), wakeAt: atMinutes(D, 14 * 60) })).toThrow(/don’t overlap/);
    expect(mergedPeriod({ start: 0, end: 10 }, { start: 20, end: 30 })).toBeNull();
    expect(mergedPeriod({ start: 0, end: 20 }, { start: 20, end: 30 })).toEqual({ start: 0, end: 30 });
    expect(periodsOverlap({ start: 0, end: 20 * MIN }, { start: 20 * MIN, end: 30 * MIN })).toBe(false);
  });
});

describe('midnight, time zones and DST', () => {
  it.each([
    // zone, wake date, bed, wake, expected minutes (real elapsed time, by hand)
    ['Europe/London', '2026-03-29', 23 * 60 + 30, 7 * 60, 390], // clocks go forward at 01:00: 7 h 30 on the clock, 6 h 30 slept
    ['Europe/London', '2026-10-25', 23 * 60 + 30, 7 * 60, 510], // clocks go back at 02:00: 8 h 30 slept
    ['Europe/London', '2026-06-10', 23 * 60 + 30, 7 * 60, 450],
    ['Asia/Tokyo', '2026-03-29', 23 * 60 + 30, 7 * 60, 450], // no DST in Japan
    ['Australia/Sydney', '2026-04-05', 23 * 60, 7 * 60, 540], // southern hemisphere: back an hour at 03:00
    ['America/New_York', '2026-01-01', 23 * 60 + 45, 6 * 60 + 15, 390], // across New Year
  ])('%s, waking %s: %i → %i is %i min', (zone, date, bed, wake, expected) => {
    process.env.TZ = zone;
    const n = nightFromClock(date, bed, wake);
    expect(n.durationMin).toBe(expected);
    // Filed under the wake-up date; the bedtime is on the evening before.
    expect(dayKey(n.wakeAt)).toBe(date);
    expect(new Date(n.bedAt).getHours() * 60 + new Date(n.bedAt).getMinutes()).toBe(bed);
    const id = logSleep(n);
    expect(getSleep(id)!.date).toBe(date);
    expect(sleepForDate(date)!.durationMin).toBe(expected);
  });

  it('a bedtime after midnight belongs to the same night', () => {
    process.env.TZ = 'Europe/London';
    const n = nightFromClock(D, 30, 8 * 60);
    expect(dayKey(n.bedAt)).toBe(D);
    expect(n.durationMin).toBe(450);
  });

  it('overlap detection uses real time across the DST change', () => {
    process.env.TZ = 'Europe/London';
    const a = nightFromClock('2026-10-25', 23 * 60, 6 * 60); // 8 h real (an hour repeats)
    const id = logSleep(a);
    // 01:30 the second time round is still inside the night.
    const b = { bedAt: a.bedAt + 3.5 * 60 * MIN, wakeAt: a.wakeAt + 60 * MIN };
    expect(overlappingSleep(b.bedAt, b.wakeAt).map((r) => r.id)).toEqual([id]);
    expect(getSleep(id)!.duration_min).toBe(480);
  });
});
