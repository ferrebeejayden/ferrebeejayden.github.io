/**
 * Quick log (1.8): the day choice (today, yesterday or an earlier day) that every entry uses,
 * the workout action for that day, and the Steps entry it shares with the Steps screen, which
 * replaces nothing and is never added to a device's count.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays } from '@/core/dates';
import { upsertActivityDay, listActivity, manualActivity, setManualActivity } from '@/db/repos/health';
import { getPreferences } from '@/db/repos/settings';
import { dayPhrase } from '@/features/health/format';
import { saveManualSteps, savedStepsMessage, stepsForDay, stepsSourceLine } from '@/features/health/manualSteps';
import { clampEarlier, earliestQuickLogDay, latestEarlierDay, QUICK_LOG_DAYS, quickLogDate, quickWorkout } from '@/features/home/quickLogDate';

import { freshDb } from './helpers/db';

const T = '2026-12-23';

describe('the day Quick log saves to', () => {
  it('is today, yesterday, or an earlier day picked under "Earlier" (never later than the day before yesterday)', () => {
    expect(QUICK_LOG_DAYS.map((d) => d.label)).toEqual(['Today', 'Yesterday', 'Earlier']);
    expect(quickLogDate('today', T)).toBe(T);
    expect(quickLogDate('yesterday', T)).toBe('2026-12-22');
    expect(quickLogDate('earlier', T)).toBe('2026-12-21');
    expect(quickLogDate('earlier', T, '2026-12-01')).toBe('2026-12-01');
    // The choices never overlap, and "Earlier" stops a year back.
    expect(quickLogDate('earlier', T, T)).toBe('2026-12-21');
    expect(quickLogDate('earlier', T, '2026-12-22')).toBe('2026-12-21');
    expect(quickLogDate('earlier', T, '2020-01-01')).toBe(earliestQuickLogDay(T));
    expect(earliestQuickLogDay(T)).toBe(addDays(T, -365));
    expect(latestEarlierDay(T)).toBe('2026-12-21');
    expect(clampEarlier(null, T)).toBe('2026-12-21');
  });

  it('starts a workout now for today and logs a past workout for an earlier day; an open workout is always resumed', () => {
    const w = (date: string, o: { inProgress?: boolean; plannedTemplate?: boolean } = {}) => quickWorkout({ date, today: T, inProgress: !!o.inProgress, plannedTemplate: !!o.plannedTemplate });
    expect(w(T)).toBe('freestyle');
    expect(w(T, { plannedTemplate: true })).toBe('start_planned');
    expect(w('2026-12-22')).toBe('log_past');
    expect(w('2026-12-22', { plannedTemplate: true })).toBe('log_past');
    expect(w('2026-12-22', { inProgress: true })).toBe('resume');
    expect(w(T, { inProgress: true, plannedTemplate: true })).toBe('resume');
  });

  it('names the day in messages', () => {
    expect(dayPhrase(T, T)).toBe('today');
    expect(dayPhrase('2026-12-22', T)).toBe('yesterday');
    expect(dayPhrase('2026-12-20', T)).toMatch(/Dec 20/);
  });
});

describe('steps for a day (Quick log and the Steps screen)', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${T}T12:00:00`));
  });
  afterAll(() => vi.useRealTimers());
  beforeEach(async () => {
    await freshDb();
  });
  const pr = () => getPreferences().health_priority;
  const Y = '2026-12-22';

  it('saves a count for yesterday, on yesterday, with an undo that puts the previous entry back', () => {
    const first = saveManualSteps(Y, 7400, pr());
    expect(first.after).toMatchObject({ value: 7400, source: 'manual', manual: 7400 });
    expect(first.after.updatedAt).toBeGreaterThan(0);
    expect(manualActivity(Y)?.steps).toBe(7400);
    expect(manualActivity(T)).toBeNull();
    expect(savedStepsMessage(Y, 7400, first.after, T)).toBe('Saved 7,400 steps for yesterday');

    const second = saveManualSteps(Y, 9100, pr());
    expect(second.after.value).toBe(9100);
    second.undo();
    expect(manualActivity(Y)?.steps).toBe(7400);
    first.undo();
    expect(manualActivity(Y)).toBeNull();
    expect(stepsForDay(listActivity(Y, Y), Y, pr()).value).toBeNull();
  });

  it('keeps the active energy typed in for that day', () => {
    setManualActivity(Y, { steps: 5000, active_kcal: 320 });
    saveManualSteps(Y, 6000, pr());
    expect(manualActivity(Y)).toMatchObject({ steps: 6000, active_kcal: 320 });
    saveManualSteps(Y, null, pr());
    expect(manualActivity(Y)).toMatchObject({ steps: null, active_kcal: 320 });
  });

  it('never adds a typed-in count to a device’s count: the day uses one source, by priority', () => {
    upsertActivityDay(T, 'apple_health', { steps: 8000 });
    expect(stepsForDay(listActivity(T, T), T, pr())).toMatchObject({ value: 8000, source: 'apple_health', manual: null });
    // Manual is first by default, so a correction replaces the device count for the day (8,000 is kept on its own row).
    const { after } = saveManualSteps(T, 8500, pr());
    expect(after).toMatchObject({ value: 8500, source: 'manual', manual: 8500 });
    expect(listActivity(T, T).reduce((n, r) => n + (r.steps ?? 0), 0)).toBe(16500);
    // With the device first in Source priority, its count is used and the message says so.
    const deviceFirst = ['apple_health', 'manual', 'health_connect', 'file'];
    const d = stepsForDay(listActivity(T, T), T, deviceFirst);
    expect(d).toMatchObject({ value: 8000, source: 'apple_health', manual: 8500 });
    expect(savedStepsMessage(T, 8500, d, T)).toBe('Saved 8,500 steps for today · Apple Health is used (higher in Source priority)');
    // Clearing yours falls back to the device's count, and says which.
    const cleared = saveManualSteps(T, null, pr()).after;
    expect(cleared).toMatchObject({ value: 8000, source: 'apple_health', manual: null });
    expect(savedStepsMessage(T, null, cleared, T)).toBe('Cleared your entry · today uses Apple Health (8,000)');
  });

  it('says where the count came from and when it was last updated', () => {
    const at = new Date(`${T}T07:42:00`).getTime();
    expect(stepsSourceLine({ source: 'apple_health', updatedAt: at }, T)).toMatch(/^Apple Health · updated 7:42/);
    const yesterday = new Date(`${Y}T21:10:00`).getTime();
    expect(stepsSourceLine({ source: 'manual', updatedAt: yesterday }, T)).toMatch(/^Manual · updated yesterday (9:10|21:10)/);
    expect(stepsSourceLine({ source: 'file', updatedAt: null }, T)).toBe('File import');
    expect(stepsSourceLine({ source: null, updatedAt: null }, T)).toBeNull();
  });
});
