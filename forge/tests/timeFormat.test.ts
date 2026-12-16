/**
 * Phase 12 W6 (HH-14): one 12/24-hour helper behind every clock time, following
 * preferences.time_format ('12h', '24h', or NULL for the device).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { formatClock } from '@/core/dates';
import { formatClockMin, readHm } from '@/core/health/time';
import { clockFormat, deviceClockFormat, formatHm, formatHmText, parseClockFormatPref, setClockFormatSource } from '@/core/timeFormat';
import { getHealthPrefs, savedTimeFormat, setTimeFormat } from '@/db/repos/health';

import { freshDb } from './helpers/db';

describe('formatting', () => {
  it.each([
    [0, '12:00 AM', '00:00'],
    [5, '12:05 AM', '00:05'],
    [7 * 60 + 15, '7:15 AM', '07:15'],
    [12 * 60, '12:00 PM', '12:00'],
    [13 * 60 + 5, '1:05 PM', '13:05'],
    [23 * 60 + 30, '11:30 PM', '23:30'],
    [-30, '11:30 PM', '23:30'], // wraps
    [1440 + 60, '1:00 AM', '01:00'],
  ])('%i min → %s / %s', (min, h12, h24) => {
    expect(formatHm(min, '12h')).toBe(h12);
    expect(formatHm(min, '24h')).toBe(h24);
    expect(formatClockMin(min, '12h')).toBe(h12);
    expect(formatClockMin(min, '24h')).toBe(h24);
  });

  it('stored HH:MM text and epoch times', () => {
    expect(formatHmText('07:05', '12h')).toBe('7:05 AM');
    expect(formatHmText('19:05', '24h')).toBe('19:05');
    const ms = new Date(2026, 5, 1, 21, 4).getTime();
    expect(formatClock(ms, '24h')).toBe('21:04');
    expect(formatClock(ms, '12h')).toBe('9:04 PM');
  });

  it('device default comes from the locale', () => {
    expect(deviceClockFormat('en-US')).toBe('12h');
    expect(deviceClockFormat('en-GB')).toBe('24h');
    expect(deviceClockFormat('de-DE')).toBe('24h');
    expect(deviceClockFormat('ja-JP')).toBe('24h');
  });

  it('reads saved values leniently', () => {
    expect(parseClockFormatPref('24h')).toBe('24h');
    expect(parseClockFormatPref('12h')).toBe('12h');
    expect(parseClockFormatPref('')).toBeNull();
    expect(parseClockFormatPref('am/pm')).toBeNull();
    expect(parseClockFormatPref(24)).toBeNull();
  });

  it.each([
    ['23:30', '23:30'],
    ['7:05', '07:05'],
    ['0730', '07:30'],
    ['7.15', '07:15'],
    ['11:30 pm', '23:30'],
    ['11:30PM', '23:30'],
    ['12 am', '00:00'],
    ['7', '07:00'],
    ['24:00', null],
    ['13 pm', null],
    ['soon', null],
  ])('time input "%s" → %s', (text, hm) => {
    expect(readHm(text)).toBe(hm);
  });
});

describe('the saved preference', () => {
  beforeEach(async () => {
    await freshDb();
  });
  afterEach(() => {
    // Leave the registered reader in place (it is the app's); just make sure the setting is unset.
    setTimeFormat(null);
  });

  it('is NULL (follow the device) for every existing user', () => {
    expect(getHealthPrefs().timeFormat).toBeNull();
    expect(savedTimeFormat()).toBeNull();
    expect(clockFormat()).toBe(deviceClockFormat());
  });

  it('24-hour applies to every formatter, and back to the device on NULL', () => {
    const ms = new Date(2026, 5, 1, 23, 30).getTime();
    setTimeFormat('24h');
    expect(clockFormat()).toBe('24h');
    expect(formatClock(ms)).toBe('23:30');
    expect(formatClockMin(23 * 60 + 30)).toBe('23:30');
    expect(formatHmText('06:00')).toBe('06:00');
    setTimeFormat('12h');
    expect(formatClock(ms)).toBe('11:30 PM');
    setTimeFormat(null);
    expect(clockFormat()).toBe(deviceClockFormat());
  });

  it('a reader that throws falls back to the device', () => {
    setClockFormatSource(() => {
      throw new Error('no db');
    });
    expect(clockFormat()).toBe(deviceClockFormat());
    setClockFormatSource(savedTimeFormat);
  });
});
