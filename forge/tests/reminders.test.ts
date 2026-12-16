/**
 * Reminders (HH-3, HH-15): what each platform really does, the extra reminder settings, the
 * recurring list (quiet hours respected), the .ics calendar file, and "due now".
 * Expected values are written out by hand.
 */
import { describe, expect, it } from 'vitest';

import {
  backupReminderDays,
  buildIcs,
  DEFAULT_EXTRA_REMINDERS,
  describeRecurrence,
  dueReminders,
  firstOccurrence,
  foldLine,
  icsText,
  intervalTimes,
  parseExtraReminders,
  recurringReminders,
  REMINDER_SUPPORT,
  reminderSummary,
  type DueFacts,
  type ExtraReminders,
  type ReminderSettings,
} from '@/core/health/reminders';
import { setClockFormatSource } from '@/core/timeFormat';
import { DEFAULT_NOTIFICATIONS } from '@/db/repos/settings';

const OFF: ReminderSettings & { workouts: { enabled: boolean; time: string } } = {
  workouts: { enabled: false, time: '08:00' },
  water: { enabled: false, everyMin: 120, start: '09:00', end: '20:00' },
  weigh_in: { enabled: false, time: '07:30' },
  meals: { enabled: false, times: ['08:00', '12:30', '18:30'] },
  bedtime: { enabled: false, minutesBefore: 30 },
  steps: { enabled: false, time: '18:00' },
  weekly_checkin: { enabled: false, weekday: 0, time: '09:00' },
  quiet_hours: { enabled: false },
};

describe('what reminders do on each platform', () => {
  it('only the phone apps schedule reminders', () => {
    expect(REMINDER_SUPPORT.browser.scheduled).toBe(false);
    expect(REMINDER_SUPPORT.installed.scheduled).toBe(false);
    expect(REMINDER_SUPPORT.ios.scheduled).toBe(true);
    expect(REMINDER_SUPPORT.android.scheduled).toBe(true);
  });

  it('never claims the web app reminds you when it is closed', () => {
    for (const p of ['browser', 'installed'] as const) {
      expect(REMINDER_SUPPORT[p].closed).toMatch(/^Nothing/);
      expect(REMINDER_SUPPORT[p].open).toMatch(/No reminder pop-ups/);
      expect(REMINDER_SUPPORT[p].background).toMatch(/^No reminders/);
      expect(reminderSummary(p)).toMatch(/can’t pop up/);
      expect(reminderSummary(p)).toMatch(/no push server/);
    }
    expect(reminderSummary('ios')).toMatch(/even when Forge is closed/);
    expect(REMINDER_SUPPORT.android.closed).toMatch(/if notifications are allowed/);
  });
});

describe('extra reminder settings', () => {
  it('are off by default and read leniently', () => {
    expect(parseExtraReminders(undefined)).toEqual(DEFAULT_EXTRA_REMINDERS);
    expect(parseExtraReminders(DEFAULT_NOTIFICATIONS)).toEqual(DEFAULT_EXTRA_REMINDERS);
    expect(DEFAULT_EXTRA_REMINDERS.readiness_checkin.enabled).toBe(false);
    expect(DEFAULT_EXTRA_REMINDERS.backup.enabled).toBe(false);
    expect(
      parseExtraReminders({
        readiness_checkin: { enabled: true, time: '25:00' },
        backup: { enabled: 'yes', everyWeeks: 3, weekday: 9, time: '19:45' },
      }),
    ).toEqual({
      readiness_checkin: { enabled: true, time: '08:00' },
      backup: { enabled: false, everyWeeks: 2, weekday: 6, time: '19:45' },
    });
    expect(parseExtraReminders({ backup: { enabled: true, everyWeeks: 4, weekday: 0, time: '07:05' } }).backup).toEqual({ enabled: true, everyWeeks: 4, weekday: 0, time: '07:05' });
  });
});

describe('interval times', () => {
  it('lists water times from start to end', () => {
    expect(intervalTimes('09:00', '20:00', 120)).toEqual(['09:00', '11:00', '13:00', '15:00', '17:00', '19:00']);
    expect(intervalTimes('22:00', '01:00', 60)).toEqual(['22:00', '23:00', '00:00', '01:00']);
    // Never more often than every 30 minutes, never more than 24.
    expect(intervalTimes('00:00', '23:59', 5)).toHaveLength(24);
  });
});

describe('recurring reminders', () => {
  const o = { today: '2026-12-16', quiet: { start: '22:00', end: '07:00' }, bedtime: '23:00', stepGoal: 8000 };
  const extra: ExtraReminders = {
    readiness_checkin: { enabled: true, time: '08:15' },
    backup: { enabled: true, everyWeeks: 2, weekday: 5, time: '10:00' },
  };

  it('lists only what is switched on', () => {
    expect(recurringReminders(OFF, DEFAULT_EXTRA_REMINDERS, o)).toEqual([]);
  });

  it('builds daily and weekly rules and skips times in quiet hours', () => {
    const n: ReminderSettings = {
      ...OFF,
      water: { enabled: true, everyMin: 180, start: '06:00', end: '12:00' },
      weigh_in: { enabled: true, time: '06:30' },
      meals: { enabled: true, times: ['08:00', '12:30'] },
      bedtime: { enabled: true, minutesBefore: 30 },
      steps: { enabled: true, time: '18:00' },
      weekly_checkin: { enabled: true, weekday: 0, time: '09:00' },
      quiet_hours: { enabled: true },
    };
    const list = recurringReminders(n, extra, o);
    // In quiet hours (22:00–07:00): 06:00 water, 06:30 weigh-in, and the 22:30 wind-down
    // (bedtime 23:00 minus 30 minutes).
    expect(list.map((r) => `${r.key}@${r.hm}`)).toEqual(['water-0900@09:00', 'water-1200@12:00', 'meal-1@08:00', 'meal-2@12:30', 'steps@18:00', 'readiness-checkin@08:15', 'weekly-checkin@09:00', 'backup@10:00']);
    expect(list.find((r) => r.key === 'meal-2')?.title).toBe('Log lunch');
    expect(list.find((r) => r.key === 'weekly-checkin')?.rule).toEqual({ freq: 'WEEKLY', weekday: 0 });
    expect(list.find((r) => r.key === 'backup')?.rule).toEqual({ freq: 'WEEKLY', weekday: 5, interval: 2 });
    expect(list.find((r) => r.key === 'steps')?.body).toBe('Your goal is 8,000 steps.');
  });

  it('keeps everything when quiet hours are off', () => {
    const n: ReminderSettings = { ...OFF, bedtime: { enabled: true, minutesBefore: 30 }, quiet_hours: { enabled: false } };
    expect(recurringReminders(n, DEFAULT_EXTRA_REMINDERS, o).map((r) => r.hm)).toEqual(['22:30']);
    // No bedtime in the sleep schedule: no wind-down reminder.
    expect(recurringReminders(n, DEFAULT_EXTRA_REMINDERS, { ...o, bedtime: null })).toEqual([]);
  });

  it('describes the rule in words, in the chosen clock', () => {
    setClockFormatSource(() => '24h');
    try {
      expect(describeRecurrence({ key: 'a', title: 'A', body: '', hm: '09:00', from: o.today, rule: { freq: 'DAILY' } })).toBe('Every day at 09:00');
      expect(describeRecurrence({ key: 'b', title: 'B', body: '', hm: '10:00', from: o.today, rule: { freq: 'WEEKLY', weekday: 5, interval: 2 } })).toBe('Saturdays every 2 weeks at 10:00');
      expect(describeRecurrence({ key: 'c', title: 'C', body: '', hm: '07:30', from: o.today, rule: { freq: 'WEEKLY', weekday: 0 } })).toBe('Mondays at 07:30');
      setClockFormatSource(() => '12h');
      expect(describeRecurrence({ key: 'a', title: 'A', body: '', hm: '21:05', from: o.today, rule: { freq: 'DAILY', interval: 3 } })).toBe('Every 3 days at 9:05 PM');
    } finally {
      setClockFormatSource(null);
    }
  });
});

describe('calendar file (.ics)', () => {
  it('escapes commas, semicolons, backslashes and newlines (RFC 5545 3.3.11)', () => {
    expect(icsText('a,b;c')).toBe(String.raw`a\,b\;c`);
    expect(icsText(String.raw`back\slash`)).toBe(String.raw`back\\slash`);
    expect(icsText('line one\nline two')).toBe(String.raw`line one\nline two`);
  });

  it('folds long lines at 75 octets without splitting characters', () => {
    expect(foldLine('SUMMARY:short')).toBe('SUMMARY:short');
    const long = `DESCRIPTION:${'x'.repeat(100)}`; // 112 octets
    const folded = foldLine(long);
    const parts = folded.split('\r\n');
    expect(parts).toHaveLength(2);
    expect(parts[0]).toHaveLength(75);
    expect(parts[1]).toBe(` ${'x'.repeat(37)}`);
    // "é" is two octets in UTF-8: 74 ASCII octets + "é" would be 76, so it moves to the next line.
    const accented = foldLine(`${'a'.repeat(74)}éb`);
    expect(accented).toBe(`${'a'.repeat(74)}\r\n éb`);
  });

  it('finds the first matching day on or after the start', () => {
    // 2026-12-16 is a Wednesday.
    expect(firstOccurrence('2026-12-16', { freq: 'DAILY' })).toBe('2026-12-16');
    expect(firstOccurrence('2026-12-16', { freq: 'WEEKLY', weekday: 2 })).toBe('2026-12-16');
    expect(firstOccurrence('2026-12-16', { freq: 'WEEKLY', weekday: 0 })).toBe('2026-12-21');
    expect(firstOccurrence('2026-12-16', { freq: 'WEEKLY', weekday: 5 })).toBe('2026-12-19');
    expect(firstOccurrence('2026-12-16', { freq: 'MONTHLY', monthDay: 10 })).toBe('2027-01-10');
    // Day 31 in February falls back to the last day.
    expect(firstOccurrence('2027-02-01', { freq: 'MONTHLY', monthDay: 31 })).toBe('2027-02-28');
  });

  it('writes a valid calendar with one repeating event and alarm per reminder', () => {
    const now = Date.UTC(2026, 11, 16, 4, 5, 6);
    const ics = buildIcs(
      [
        { key: 'water-0900', title: 'Water', body: 'Log a drink, if you’ve had one.', hm: '09:00', from: '2026-12-16', rule: { freq: 'DAILY' } },
        { key: 'backup', title: 'Back up Forge', body: 'Export a backup.', hm: '10:00', from: '2026-12-16', rule: { freq: 'WEEKLY', weekday: 5, interval: 2 } },
        { key: 'photos', title: 'Photos', body: 'Monthly.', hm: '08:00', from: '2026-12-16', rule: { freq: 'MONTHLY', monthDay: 30 } },
      ],
      now,
    );
    expect(ics.endsWith('\r\n')).toBe(true);
    // Every line ends with CRLF (no bare LF).
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/\n/);
    const lines = ics.split('\r\n').slice(0, -1);
    expect(lines.slice(0, 6)).toEqual(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Forge//Reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Forge reminders']);
    expect(lines[lines.length - 1]).toBe('END:VCALENDAR');
    expect(lines.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(3);
    expect(lines.filter((l) => l === 'BEGIN:VALARM')).toHaveLength(3);
    expect(lines.filter((l) => l === 'TRIGGER:PT0M')).toHaveLength(3);
    expect(lines).toContain('UID:forge-reminder-water-0900');
    expect(lines).toContain('DTSTAMP:20261216T040506Z');
    // Floating local times on the first matching day.
    expect(lines).toContain('DTSTART:20261216T090000');
    expect(lines).toContain('RRULE:FREQ=DAILY');
    expect(lines).toContain('DTSTART:20261219T100000');
    expect(lines).toContain('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SA');
    expect(lines).toContain('DTSTART:20261230T080000');
    expect(lines).toContain('RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1');
    expect(lines).toContain(String.raw`DESCRIPTION:Log a drink\, if you’ve had one.`);
    expect(lines.filter((l) => l === 'END:VEVENT')).toHaveLength(3);
    // No time zone ids, no personal data fields.
    expect(ics).not.toMatch(/TZID|ATTENDEE|ORGANIZER/);
  });

  it('a day-of-month rule up to 28 is plain', () => {
    const ics = buildIcs([{ key: 'm', title: 'M', body: 'b', hm: '08:00', from: '2026-12-16', rule: { freq: 'MONTHLY', monthDay: 5 } }], 0);
    expect(ics).toContain('RRULE:FREQ=MONTHLY;BYMONTHDAY=5\r\n');
    expect(ics).toContain('DTSTART:20270105T080000');
  });
});

const FACTS: DueFacts = {
  nowMin: 13 * 60,
  weekday: 2,
  plannedWorkout: null,
  weighedInToday: true,
  lastFoodMin: null,
  lastDrinkMin: null,
  waterMl: 0,
  waterGoalMl: 2000,
  steps: null,
  stepGoal: 8000,
  checkedInToday: true,
  weeklyCheckinDone: true,
  bedtime: null,
  photosDueToday: false,
  backupDue: false,
};
const keys = (n: Parameters<typeof dueReminders>[0], extra: ExtraReminders, f: Partial<DueFacts>) => dueReminders(n, extra, { ...FACTS, ...f }).map((d) => d.key);

describe('due now', () => {
  it('shows nothing when every reminder is off', () => {
    expect(dueReminders(OFF, DEFAULT_EXTRA_REMINDERS, FACTS)).toEqual([]);
  });

  it('a planned workout once its reminder time has passed', () => {
    const n = { ...OFF, workouts: { enabled: true, time: '08:00' } };
    expect(dueReminders(n, DEFAULT_EXTRA_REMINDERS, { ...FACTS, plannedWorkout: 'Push A' })).toEqual([{ key: 'workout', title: 'Push A', detail: 'Planned for today' }]);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { plannedWorkout: 'Push A', nowMin: 7 * 60 })).toEqual([]);
    // Rest day (nothing planned): never.
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { plannedWorkout: null })).toEqual([]);
  });

  it('weigh-in only in the morning and only if not done', () => {
    const n = { ...OFF, weigh_in: { enabled: true, time: '07:30' } };
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { weighedInToday: false, nowMin: 8 * 60 })).toEqual(['weigh_in']);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { weighedInToday: true, nowMin: 8 * 60 })).toEqual([]);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { weighedInToday: false, nowMin: 12 * 60 })).toEqual([]);
  });

  it('the latest meal time that passed, unless food was logged after it', () => {
    const n = { ...OFF, meals: { enabled: true, times: ['08:00', '12:30', '18:30'] } };
    const at13 = dueReminders(n, DEFAULT_EXTRA_REMINDERS, { ...FACTS, lastFoodMin: 9 * 60 });
    expect(at13).toEqual([{ key: 'meal', title: 'Log lunch', detail: 'Nothing logged since then' }]);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { lastFoodMin: 12 * 60 + 45 })).toEqual([]);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { nowMin: 7 * 60 })).toEqual([]);
  });

  it('water: only below the goal, and only if nothing was logged since the last reminder time', () => {
    const n = { ...OFF, water: { enabled: true, everyMin: 120, start: '09:00', end: '20:00' } };
    // 13:00: the last reminder time is 13:00.
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { lastDrinkMin: 11 * 60 })).toEqual(['water']);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { lastDrinkMin: 13 * 60 })).toEqual([]);
    // At or over the goal: never asks for more.
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { waterMl: 2000 })).toEqual([]);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { waterMl: 3500 })).toEqual([]);
    // Before the first time, and long after the last: nothing.
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { nowMin: 8 * 60 })).toEqual([]);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { nowMin: 23 * 60 })).toEqual([]);
  });

  it('steps below the goal after the check time', () => {
    const n = { ...OFF, steps: { enabled: true, time: '12:00' } };
    expect(dueReminders(n, DEFAULT_EXTRA_REMINDERS, { ...FACTS, steps: 4200 })).toEqual([{ key: 'steps', title: 'Step check', detail: '4,200 of 8,000 so far' }]);
    expect(dueReminders(n, DEFAULT_EXTRA_REMINDERS, FACTS)[0].detail).toBe('No steps logged today');
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { steps: 9000 })).toEqual([]);
  });

  it('readiness check-in, weekly check-in, photos and backup', () => {
    const extra: ExtraReminders = { readiness_checkin: { enabled: true, time: '08:00' }, backup: { enabled: true, everyWeeks: 2, weekday: 6, time: '10:00' } };
    expect(keys(OFF, extra, { checkedInToday: false })).toEqual(['readiness_checkin']);
    expect(keys(OFF, extra, { checkedInToday: true })).toEqual([]);
    const weekly = { ...OFF, weekly_checkin: { enabled: true, weekday: 2, time: '09:00' } };
    expect(keys(weekly, DEFAULT_EXTRA_REMINDERS, { weeklyCheckinDone: false })).toEqual(['weekly_checkin']);
    expect(keys(weekly, DEFAULT_EXTRA_REMINDERS, { weeklyCheckinDone: false, weekday: 3 })).toEqual([]);
    expect(keys(OFF, DEFAULT_EXTRA_REMINDERS, { photosDueToday: true })).toEqual(['photos']);
    expect(keys(OFF, extra, { backupDue: true, checkedInToday: true })).toEqual(['backup']);
    // Backup reminder off: the due list leaves it to Home's own notice.
    expect(keys(OFF, DEFAULT_EXTRA_REMINDERS, { backupDue: true })).toEqual([]);
  });

  it('wind-down window, also across midnight', () => {
    const n = { ...OFF, bedtime: { enabled: true, minutesBefore: 60 } };
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { bedtime: '23:00', nowMin: 22 * 60 + 15 })).toEqual(['bedtime']);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { bedtime: '23:00', nowMin: 21 * 60 + 59 })).toEqual([]);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { bedtime: '23:00', nowMin: 23 * 60 })).toEqual([]);
    // Bedtime 00:15, an hour before: 23:15 to 00:15.
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { bedtime: '00:15', nowMin: 23 * 60 + 30 })).toEqual(['bedtime']);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { bedtime: '00:15', nowMin: 5 })).toEqual(['bedtime']);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { bedtime: '00:15', nowMin: 20 })).toEqual([]);
    expect(keys(n, DEFAULT_EXTRA_REMINDERS, { bedtime: '00:15', nowMin: 23 * 60 })).toEqual([]);
  });
});

describe('backup reminder days (phone apps)', () => {
  const b = { enabled: true, everyWeeks: 2 as const, weekday: 5, time: '10:00' };
  it('never backed up: the next chosen weekday, then weekly nudges', () => {
    // From Wednesday 16 December: Saturday 19, 26 December, 2 January.
    expect(backupReminderDays(b, null, '2026-12-16')).toEqual(['2026-12-19', '2026-12-26', '2027-01-02']);
  });
  it('counts from the last backup', () => {
    // Backed up on Monday 14 December: due 28 December (Monday), first Saturday on or after is 2 January.
    expect(backupReminderDays(b, '2026-12-14', '2026-12-16')).toEqual(['2027-01-02', '2027-01-09', '2027-01-16']);
    // Every week from a backup on Saturday 12 December: 19 December.
    expect(backupReminderDays({ ...b, everyWeeks: 1 }, '2026-12-12', '2026-12-16', 1)).toEqual(['2026-12-19']);
  });
  it('an overdue backup is reminded from today on', () => {
    expect(backupReminderDays(b, '2026-10-01', '2026-12-16', 2)).toEqual(['2026-12-19', '2026-12-26']);
  });
});
