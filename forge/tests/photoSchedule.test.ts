/** Progress photo schedule maths: next due day, reminders and the plain wording. */
import { describe, expect, it } from 'vitest';

import { weekday } from '@/core/dates';
import { DEFAULT_NOTIFICATIONS } from '@/db/repos/settings';
import { dayOfMonthIn, describeDue, describePhotoSchedule, nextPhotoDue, normalizePhotoSchedule, photoDue, reminderDays, type PhotoSchedule } from '@/features/body/photoSchedule';

const MON = 0;
const SAT = 5;
const SUN = 6;
const sched = (patch: Partial<PhotoSchedule>): PhotoSchedule => normalizePhotoSchedule({ ...DEFAULT_NOTIFICATIONS.progress_photos, enabled: true, ...patch });

describe('photo schedule', () => {
  it('knows its calendar (8 December 2026 is a Tuesday)', () => {
    expect(weekday('2026-12-08')).toBe(1);
    expect(weekday('2026-12-12')).toBe(SAT);
  });

  describe('weekly', () => {
    const s = sched({ schedule: 'weekly', weekday: SAT });
    it('with no photos yet: the next chosen weekday, today included', () => {
      expect(nextPhotoDue(s, null, '2026-12-08')).toBe('2026-12-12');
      expect(nextPhotoDue(s, null, '2026-12-12')).toBe('2026-12-12');
      expect(nextPhotoDue(s, null, '2026-12-13')).toBe('2026-12-19');
    });
    it('after photos on the day: a week later', () => {
      expect(nextPhotoDue(s, '2026-12-05', '2026-12-08')).toBe('2026-12-12');
    });
    it('photos up to 3 days late or early count for the nearest chosen day, so no week is skipped', () => {
      // A day late (Sunday) or three days late (Tuesday): still next Saturday.
      expect(nextPhotoDue(s, '2026-12-06', '2026-12-06')).toBe('2026-12-12');
      expect(nextPhotoDue(s, '2026-12-08', '2026-12-08')).toBe('2026-12-12');
      // A day or three early (Friday, Wednesday): that counts for this Saturday, so the next is a week on.
      expect(nextPhotoDue(s, '2026-12-11', '2026-12-11')).toBe('2026-12-19');
      expect(nextPhotoDue(s, '2026-12-09', '2026-12-09')).toBe('2026-12-19');
      // Whatever the day, the next session is 4 to 10 days after the last.
      for (let i = 0; i < 14; i++) {
        const last = `2026-12-${String(i + 1).padStart(2, '0')}`;
        const gap = (Date.parse(nextPhotoDue(s, last, last)) - Date.parse(last)) / 86_400_000;
        expect(gap).toBeGreaterThanOrEqual(4);
        expect(gap).toBeLessThanOrEqual(10);
        expect(weekday(nextPhotoDue(s, last, last))).toBe(SAT);
      }
    });
    it('a Sunday schedule works the same whether weeks start on Monday or Sunday', () => {
      // The week start only orders the weekday chips; it never moves a due date.
      const sun = sched({ schedule: 'weekly', weekday: SUN });
      expect(nextPhotoDue(sun, '2026-12-12', '2026-12-12')).toBe('2026-12-20');
      expect(nextPhotoDue(sun, '2026-12-14', '2026-12-14')).toBe('2026-12-20');
      expect(nextPhotoDue(sun, '2026-12-13', '2026-12-13')).toBe('2026-12-20');
    });
    it('says when it is overdue', () => {
      expect(photoDue(s, '2026-11-21', '2026-12-08')).toEqual({ due: '2026-11-28', days: -10, state: 'overdue' });
      expect(photoDue(s, '2026-12-05', '2026-12-12')).toEqual({ due: '2026-12-12', days: 0, state: 'today' });
      expect(photoDue(s, '2026-12-05', '2026-12-08')).toEqual({ due: '2026-12-12', days: 4, state: 'upcoming' });
    });
  });

  it('every 2 weeks: two weeks after the chosen weekday nearest the last photos', () => {
    const s = sched({ schedule: 'biweekly', weekday: SAT });
    expect(nextPhotoDue(s, '2026-12-05', '2026-12-08')).toBe('2026-12-19');
    // Tuesday 1 Dec counts for Saturday 28 Nov.
    expect(nextPhotoDue(s, '2026-12-01', '2026-12-08')).toBe('2026-12-12');
    expect(nextPhotoDue(s, '2026-12-26', '2026-12-26')).toBe('2027-01-09');
    expect(nextPhotoDue(s, null, '2026-12-08')).toBe('2026-12-12');
  });

  describe('monthly', () => {
    it('moves a late day to the end of shorter months', () => {
      expect(nextPhotoDue(sched({ schedule: 'monthly' }), '2026-01-31', '2026-02-01')).toBe('2026-02-28');
      expect(nextPhotoDue(sched({ schedule: 'monthly' }), '2028-01-31', '2028-02-01')).toBe('2028-02-29');
      expect(nextPhotoDue(sched({ schedule: 'monthly', monthDay: 31 }), '2026-03-31', '2026-04-01')).toBe('2026-04-30');
      expect(dayOfMonthIn('2026-11-15', 31)).toBe('2026-11-30');
      expect(dayOfMonthIn('2026-12-15', 31)).toBe('2026-12-31');
    });
    it('keeps the chosen day after a short month (no drift)', () => {
      expect(nextPhotoDue(sched({ schedule: 'monthly', monthDay: 31 }), '2026-04-30', '2026-05-01')).toBe('2026-05-31');
      // Without a chosen day it follows the last photos' day.
      expect(nextPhotoDue(sched({ schedule: 'monthly' }), '2026-02-28', '2026-03-01')).toBe('2026-03-28');
    });
    it('photos a few days early or late count for the nearest chosen day', () => {
      // Due on the 1st: 29 Nov (early) and 3 Dec (late) both count for 1 Dec, so next is 1 Jan.
      expect(nextPhotoDue(sched({ schedule: 'monthly', monthDay: 1 }), '2026-11-29', '2026-11-29')).toBe('2027-01-01');
      expect(nextPhotoDue(sched({ schedule: 'monthly', monthDay: 1 }), '2026-12-03', '2026-12-03')).toBe('2027-01-01');
      // Due on the 31st: 2 March counts for the end of February (28th), so next is 31 March.
      expect(nextPhotoDue(sched({ schedule: 'monthly', monthDay: 31 }), '2026-03-02', '2026-03-02')).toBe('2026-03-31');
    });
    it('rolls over the year and handles no photos yet', () => {
      expect(nextPhotoDue(sched({ schedule: 'monthly', monthDay: 1 }), '2026-12-15', '2026-12-16')).toBe('2027-01-01');
      expect(nextPhotoDue(sched({ schedule: 'monthly', monthDay: 20 }), null, '2026-12-08')).toBe('2026-12-20');
      expect(nextPhotoDue(sched({ schedule: 'monthly', monthDay: 5 }), null, '2026-12-08')).toBe('2027-01-05');
      expect(photoDue(sched({ schedule: 'monthly' }), null, '2026-12-08')).toEqual({ due: '2026-12-08', days: 0, state: 'first' });
    });
  });

  it('custom: every N days after the last photos, within 2–120 days', () => {
    expect(nextPhotoDue(sched({ schedule: 'custom', everyDays: 10 }), '2026-12-01', '2026-12-08')).toBe('2026-12-11');
    expect(nextPhotoDue(sched({ schedule: 'custom', everyDays: 10 }), '2026-12-25', '2026-12-26')).toBe('2027-01-04');
    expect(sched({ schedule: 'custom', everyDays: 1 }).everyDays).toBe(2);
    expect(sched({ schedule: 'custom', everyDays: 500 }).everyDays).toBe(120);
    expect(nextPhotoDue(sched({ schedule: 'custom', everyDays: 10 }), null, '2026-12-08')).toBe('2026-12-08');
  });

  describe('reminder days', () => {
    it('are the next sessions, strictly later each time', () => {
      expect(reminderDays(sched({ schedule: 'weekly', weekday: SAT }), null, '2026-12-08')).toEqual(['2026-12-12', '2026-12-19', '2026-12-26']);
      expect(reminderDays(sched({ schedule: 'monthly', monthDay: 31 }), '2027-01-31', '2027-02-01')).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
      expect(reminderDays(sched({ schedule: 'custom', everyDays: 14 }), '2026-12-01', '2026-12-08', 2)).toEqual(['2026-12-15', '2026-12-29']);
      for (const kind of ['weekly', 'biweekly', 'monthly', 'custom'] as const) {
        const days = reminderDays(sched({ schedule: kind, weekday: MON, everyDays: 3 }), '2026-12-01', '2026-12-08', 6);
        expect(days).toHaveLength(6);
        for (let i = 1; i < days.length; i++) expect(days[i] > days[i - 1]).toBe(true);
        expect(days[0] >= '2026-12-08').toBe(true);
      }
    });
    it('when overdue, nudge once a week on the same weekday as the missed day', () => {
      expect(reminderDays(sched({ schedule: 'weekly', weekday: SAT }), '2026-11-21', '2026-12-08')).toEqual(['2026-12-12', '2026-12-19', '2026-12-26']);
      // Due 11 Nov, missed: Wednesday nudges (9 Dec), then every 10 days from there.
      expect(reminderDays(sched({ schedule: 'custom', everyDays: 10 }), '2026-11-01', '2026-12-08')).toEqual(['2026-12-09', '2026-12-19', '2026-12-29']);
    });
    it('start tomorrow when today’s time has passed (the caller passes tomorrow)', () => {
      expect(reminderDays(sched({ schedule: 'weekly', weekday: 1 }), '2026-12-01', '2026-12-09')[0]).toBe('2026-12-15');
    });
  });

  it('reads older or partial saved values', () => {
    const d = normalizePhotoSchedule({});
    expect(d).toEqual({ ...DEFAULT_NOTIFICATIONS.progress_photos, monthDay: null });
    expect(normalizePhotoSchedule(null).enabled).toBe(false);
    const odd = normalizePhotoSchedule({ enabled: 'yes', schedule: 'yearly', time: '25:00', weekday: 9, views: ['back', 'x', 'front', 'back'], everyDays: 'ten', monthDay: 0 });
    expect(odd).toMatchObject({ enabled: false, schedule: 'monthly', time: '08:00', weekday: SUN, views: ['front', 'back'], everyDays: 28, monthDay: null });
    expect(normalizePhotoSchedule({ views: [] }).views).toEqual(['front', 'side', 'back']);
    expect(normalizePhotoSchedule({ time: '07:05', monthDay: 31 })).toMatchObject({ time: '07:05', monthDay: 31 });
  });

  it('describes itself in plain words', () => {
    expect(describePhotoSchedule(sched({ schedule: 'weekly', weekday: SAT }))).toBe('Every Saturday');
    expect(describePhotoSchedule(sched({ schedule: 'biweekly', weekday: SUN }))).toBe('Every other Sunday');
    expect(describePhotoSchedule(sched({ schedule: 'monthly', monthDay: 1 }))).toBe('Monthly on the 1st');
    expect(describePhotoSchedule(sched({ schedule: 'monthly', monthDay: 22 }))).toBe('Monthly on the 22nd');
    expect(describePhotoSchedule(sched({ schedule: 'monthly', monthDay: 13 }))).toBe('Monthly on the 13th');
    expect(describePhotoSchedule(sched({ schedule: 'monthly', monthDay: 31 }))).toBe('Monthly on the 31st (or the month’s last day)');
    expect(describePhotoSchedule(sched({ schedule: 'monthly' }), '2026-12-03')).toBe('Monthly on the 3rd');
    expect(describePhotoSchedule(sched({ schedule: 'monthly' }))).toBe('Monthly, from your first photos');
    expect(describePhotoSchedule(sched({ schedule: 'custom', everyDays: 10 }))).toBe('Every 10 days');
    expect(describeDue({ due: '2026-12-08', days: 0, state: 'today' })).toBe('Due today');
    expect(describeDue({ due: '2026-12-09', days: 1, state: 'upcoming' })).toBe('Due tomorrow');
    expect(describeDue({ due: '2026-12-12', days: 4, state: 'upcoming' })).toBe('Due in 4 days');
    expect(describeDue({ due: '2026-12-07', days: -1, state: 'overdue' })).toBe('1 day overdue');
    expect(describeDue({ due: '2026-11-28', days: -10, state: 'overdue' })).toBe('10 days overdue');
  });
});
