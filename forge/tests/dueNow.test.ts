/**
 * "Due now" from the database (features/health/due): the facts are read from what was logged
 * today, and the extra reminders are stored inside notifications_json without touching the
 * other notification settings.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/notifications', () => ({
  cancelByPrefix: async () => {},
  hasPermission: async () => false,
  inQuietHours: () => false,
  scheduleAt: async () => null,
  scheduleDaily: async () => null,
  scheduleWeekly: async () => null,
}));
vi.mock('@/services/files', () => ({ saveAndShare: async () => 'downloaded' }));

import { today } from '@/core/dates';
import { atMinutes } from '@/core/health/sleep';
import { logMeasurement } from '@/db/repos/body';
import { logWater, saveCheckin, setManualSteps } from '@/db/repos/health';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { dueFacts, dueNow } from '@/features/health/due';
import { calendarReminders, getExtraReminders, setExtraReminder } from '@/features/settings/reminders';

import { freshDb, withPre18Goals } from './helpers/db';

/** 13:00 today, local time. */
function at(h: number, m = 0): Date {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
}

describe('due now (database)', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(13));
    await freshDb();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads today’s facts', () => {
    const t = today();
    logWater({ amountMl: 300, at: atMinutes(t, 10 * 60) });
    logMeasurement({ kind: 'weight', value: 80, at: atMinutes(t, 7 * 60) });
    setManualSteps(t, 4200);
    const f = dueFacts(at(13));
    expect(f.nowMin).toBe(13 * 60);
    expect(f.lastDrinkMin).toBe(10 * 60);
    expect(f.waterMl).toBe(300);
    expect(f.weighedInToday).toBe(true);
    expect(f.steps).toBe(4200);
    expect(f.checkedInToday).toBe(false);
    expect(f.lastFoodMin).toBeNull();
  });

  it('lists what is due and drops it once done', () => {
    const t = today();
    // Someone with the pre-1.8 goals (a 1.8 install starts without step and water goals; see below).
    withPre18Goals();
    const n = getPreferences().notifications;
    updatePreferences({ notifications: { ...n, water: { enabled: true, everyMin: 120, start: '09:00', end: '20:00' }, steps: { enabled: true, time: '12:00' } } });
    setExtraReminder('readiness_checkin', { enabled: true, time: '08:00' });
    logWater({ amountMl: 300, at: atMinutes(t, 10 * 60) });
    setManualSteps(t, 4200);
    expect(dueNow(at(13)).map((d) => d.key)).toEqual(['readiness_checkin', 'water', 'steps']);
    // A drink at 13:00 and a check-in clear those two.
    logWater({ amountMl: 250, at: atMinutes(t, 13 * 60) });
    saveCheckin(t, { energy: 3 });
    expect(dueNow(at(13)).map((d) => d.key)).toEqual(['steps']);
  });

  it('without step and water goals (a new install), nothing counts as missed: steps only until some are logged, water by the reminder times', () => {
    const t = today();
    expect(getPreferences()).toMatchObject({ step_goal: 0, water_goal_ml: 0 });
    const n = getPreferences().notifications;
    updatePreferences({ notifications: { ...n, water: { enabled: true, everyMin: 120, start: '09:00', end: '20:00' }, steps: { enabled: true, time: '12:00' } } });
    expect(dueNow(at(13)).map((d) => d.key)).toEqual(['water', 'steps']);
    expect(dueNow(at(13)).find((d) => d.key === 'steps')?.detail).toBe('No steps logged today');
    logWater({ amountMl: 300, at: atMinutes(t, 13 * 60) });
    setManualSteps(t, 1200);
    expect(dueNow(at(13)).map((d) => d.key)).toEqual([]);
    // The calendar's step reminder doesn't name a goal there isn't.
    expect(calendarReminders().find((r) => r.key === 'steps')?.body).not.toMatch(/goal/i);
  });

  it('keeps the other notification settings when saving the extra reminders', () => {
    const before = getPreferences().notifications;
    setExtraReminder('backup', { enabled: true, everyWeeks: 4 });
    setExtraReminder('readiness_checkin', { time: '07:45' });
    const after = getPreferences().notifications;
    expect(after.water).toEqual(before.water);
    expect(after.workouts).toEqual(before.workouts);
    expect(after.progress_photos).toEqual(before.progress_photos);
    expect(getExtraReminders()).toEqual({
      readiness_checkin: { enabled: false, time: '07:45' },
      backup: { enabled: true, everyWeeks: 4, weekday: 6, time: '10:00' },
    });
    // An unrelated notification change keeps the extra reminders.
    updatePreferences({ notifications: { ...getPreferences().notifications, weigh_in: { enabled: true, time: '07:00' } } });
    expect(getExtraReminders().backup.everyWeeks).toBe(4);
  });

  it('the calendar list follows the settings', () => {
    // Defaults: the weekly check-in is on (Monday 09:00); workouts are on but not exported.
    expect(calendarReminders().map((r) => r.key)).toEqual(['weekly-checkin']);
    setExtraReminder('backup', { enabled: true });
    expect(calendarReminders().map((r) => r.key)).toEqual(['weekly-checkin', 'backup']);
  });
});

describe('Health’s Due now', () => {
  it('lists only health reminders; workouts, meals, the weekly check-in and backups show where they belong', async () => {
    const { HEALTH_DUE_KEYS } = await import('@/features/health/due');
    expect([...HEALTH_DUE_KEYS].sort()).toEqual(['bedtime', 'photos', 'readiness_checkin', 'steps', 'water', 'weigh_in']);
  });
});
