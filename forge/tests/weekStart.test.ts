/**
 * Week start (Preferences.week_start: 0 = Monday, 6 = Sunday): the shared week helpers give
 * Sunday- and Monday-start weeks, across month and year boundaries, and stay on local calendar
 * days through daylight-saving changes. The training streak, the plan strip and the weekday
 * labels follow the same setting.
 */
import { afterAll, describe, expect, it } from 'vitest';

import { addDays, dayOfWeek, endOfWeek, monthGrid, normalizeWeekStart, sortWeekdays, startOfWeek, weekDays, weekday, weekdayOrder, WEEKDAY_SHORT } from '@/core/dates';
import { weeklyStreaks } from '@/core/training/stats';
import { scheduleText } from '@/features/health/format';
import { planStrip, stripWindow, type StripSource } from '@/features/training/planWeek';

const MON = 0;
const SUN = 6;

describe('week helpers', () => {
  it('start a Monday week on Monday and a Sunday week on Sunday', () => {
    // Tuesday 8 December 2026.
    expect(weekday('2026-12-08')).toBe(1);
    expect(startOfWeek('2026-12-08', MON)).toBe('2026-12-07');
    expect(endOfWeek('2026-12-08', MON)).toBe('2026-12-13');
    expect(startOfWeek('2026-12-08', SUN)).toBe('2026-12-06');
    expect(endOfWeek('2026-12-08', SUN)).toBe('2026-12-12');
    // The first and last day of a week map onto that same week.
    expect(startOfWeek('2026-12-06', SUN)).toBe('2026-12-06');
    expect(startOfWeek('2026-12-12', SUN)).toBe('2026-12-06');
    expect(startOfWeek('2026-12-13', SUN)).toBe('2026-12-13');
    expect(startOfWeek('2026-12-13', MON)).toBe('2026-12-07');
    expect(dayOfWeek('2026-12-13', MON)).toBe(6);
    expect(dayOfWeek('2026-12-13', SUN)).toBe(0);
  });

  it('cross month and year boundaries', () => {
    // Tuesday 1 December 2026.
    expect(startOfWeek('2026-12-01', MON)).toBe('2026-11-30');
    expect(startOfWeek('2026-12-01', SUN)).toBe('2026-11-29');
    // Friday 1 January 2027.
    expect(weekDays('2027-01-01', MON)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(weekDays('2027-01-01', SUN)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    // Leap day.
    expect(startOfWeek('2028-02-29', SUN)).toBe('2028-02-27');
    expect(endOfWeek('2028-02-29', MON)).toBe('2028-03-05');
  });

  it('order weekday labels from the first day of the week', () => {
    expect(weekdayOrder(MON).map((i) => WEEKDAY_SHORT[i])).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(weekdayOrder(SUN).map((i) => WEEKDAY_SHORT[i])).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    // Each grid column has the weekday its label says.
    for (const ws of [MON, SUN]) weekDays('2026-12-08', ws).forEach((d, i) => expect(weekday(d)).toBe(weekdayOrder(ws)[i]));
    expect(sortWeekdays([6, 2, 0, 2], SUN)).toEqual([6, 0, 2]);
    expect(sortWeekdays([6, 2, 0], MON)).toEqual([0, 2, 6]);
  });

  it('build whole-week month grids', () => {
    // February 2026 starts on a Sunday and has 28 days.
    expect(monthGrid('2026-02-14', SUN)).toEqual({ from: '2026-02-01', cells: 28 });
    expect(monthGrid('2026-02-14', MON)).toEqual({ from: '2026-01-26', cells: 35 });
    // August 2026 starts on a Saturday: six rows with Monday first, six with Sunday first.
    expect(monthGrid('2026-08-01', MON)).toEqual({ from: '2026-07-27', cells: 42 });
    expect(monthGrid('2026-08-01', SUN)).toEqual({ from: '2026-07-26', cells: 42 });
    for (const ws of [MON, SUN])
      for (let m = 1; m <= 12; m++) {
        const g = monthGrid(`2026-${String(m).padStart(2, '0')}-01`, ws);
        expect(dayOfWeek(g.from, ws)).toBe(0);
        expect(g.cells % 7).toBe(0);
        // The grid covers the whole month and ends on the last day of a week.
        const last = addDays(g.from, g.cells - 1);
        expect(dayOfWeek(last, ws)).toBe(6);
      }
  });

  it('treat unknown stored values as Monday', () => {
    expect(normalizeWeekStart(6)).toBe(6);
    expect(normalizeWeekStart('6')).toBe(6);
    for (const v of [null, undefined, NaN, 7, -1, 2.5, 'sun']) expect(normalizeWeekStart(v)).toBe(0);
    expect(startOfWeek('2026-12-08', 9)).toBe('2026-12-07');
  });
});

describe('week helpers in other time zones (DST-safe local dates)', () => {
  const original = process.env.TZ;
  afterAll(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });

  // [zone, a day in a week with a DST change, Monday-start week, Sunday-start week]
  const CASES: [string, string, string, string][] = [
    // US: clocks go forward on Sunday 8 March 2026 and back on Sunday 1 November 2026.
    ['America/New_York', '2026-03-08', '2026-03-02', '2026-03-08'],
    ['America/New_York', '2026-11-01', '2026-10-26', '2026-11-01'],
    // EU: Sunday 29 March and Sunday 25 October 2026.
    ['Europe/London', '2026-03-29', '2026-03-23', '2026-03-29'],
    ['Europe/London', '2026-10-25', '2026-10-19', '2026-10-25'],
    // Southern hemisphere: Sydney goes back on Sunday 5 April 2026.
    ['Australia/Sydney', '2026-04-05', '2026-03-30', '2026-04-05'],
    // Chile changes at midnight, so 00:00 on Sunday 6 September 2026 does not exist there.
    ['America/Santiago', '2026-09-06', '2026-08-31', '2026-09-06'],
  ];

  for (const [zone, day, monStart, sunStart] of CASES)
    it(`${zone}: the week of ${day}`, () => {
      process.env.TZ = zone;
      expect(startOfWeek(day, MON)).toBe(monStart);
      expect(startOfWeek(day, SUN)).toBe(sunStart);
      for (const ws of [MON, SUN]) {
        const days = weekDays(day, ws);
        // Seven different, consecutive local days, whatever the length of each day in hours.
        expect(new Set(days).size).toBe(7);
        days.forEach((d, i) => i && expect(d).toBe(addDays(days[i - 1], 1)));
        expect(days).toContain(day);
        // Every day of the week maps back to the same first day.
        for (const d of days) expect(startOfWeek(d, ws)).toBe(days[0]);
      }
    });
});

describe('weekly features follow the week start', () => {
  it('count a week streak in Sunday weeks or Monday weeks', () => {
    // A workout on Sunday 6 December and one on Tuesday 8 December 2026.
    const days = ['2026-12-06', '2026-12-08'];
    // Monday weeks: the Sunday belongs to the previous week, so both weeks count.
    expect(weeklyStreaks(days, '2026-12-08', MON)).toEqual({ current: 2, longest: 2 });
    // Sunday weeks: both are in the week of 6 December.
    expect(weeklyStreaks(days, '2026-12-08', SUN)).toEqual({ current: 1, longest: 1 });
  });

  it('show a weekly plan strip from the first day of the week', () => {
    const plan = { startDate: '2026-11-02', cycleDays: 7, lengthWeeks: 8 };
    const sun = stripWindow(plan, '2026-12-08', SUN);
    expect(sun).toEqual({ from: '2026-12-06', to: '2026-12-12', scope: 'week' });
    const mon = stripWindow(plan, '2026-12-08', MON);
    expect(mon.from).toBe('2026-12-07');
    const src: StripSource[] = weekDays('2026-12-08', SUN).map((date) => ({ date, status: 'none', sessions: [], scheduled: [] }));
    expect(planStrip(src, '2026-12-08', plan).days.map((d) => d.label)).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  });

  it('list habit and supplement days in week order', () => {
    expect(scheduleText([0, 2, 6], SUN)).toBe('Sun, Mon, Wed');
    expect(scheduleText([0, 2, 6], MON)).toBe('Mon, Wed, Sun');
    expect(scheduleText([5, 6], SUN)).toBe('Weekends');
    expect(scheduleText([0, 1, 2, 3, 4], SUN)).toBe('Weekdays');
    expect(scheduleText([], SUN)).toBe('Every day');
  });
});
