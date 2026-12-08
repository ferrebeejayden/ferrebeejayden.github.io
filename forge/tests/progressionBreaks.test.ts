/**
 * Recovery breaks: one ongoing at a time, starting a new one ends the old one the day before,
 * ending one before it started removes it, and the engine sees breaks from the settings.
 */
import { describe, expect, it } from 'vitest';

import { breakOn, endBreak, ongoingBreak, removeBreak, startBreak } from '@/core/progression/breaks';
import { DEFAULT_PROGRESSION_PREFS, parseProgressionPrefs } from '@/core/progression/prefs';

const P = DEFAULT_PROGRESSION_PREFS;

describe('recovery breaks', () => {
  it('starts, ends and removes a break', () => {
    const a = startBreak(P, { id: 'a', from: '2026-12-01', reason: 'injury' });
    expect(ongoingBreak(a)).toMatchObject({ id: 'a', from: '2026-12-01', to: null, reason: 'injury' });
    expect(breakOn(a, '2026-12-20')?.id).toBe('a');
    expect(breakOn(a, '2026-11-30')).toBeNull();
    const ended = endBreak(a, 'a', '2026-12-08');
    expect(ongoingBreak(ended)).toBeNull();
    expect(breakOn(ended, '2026-12-08')?.id).toBe('a');
    expect(breakOn(ended, '2026-12-09')).toBeNull();
    expect(removeBreak(ended, 'a').breaks).toEqual([]);
  });

  it('keeps one break at a time', () => {
    const a = startBreak(P, { id: 'a', from: '2026-12-01', reason: 'illness' });
    // A day already inside a break (an ongoing one covers every later day) starts nothing new.
    expect(startBreak(a, { id: 'b', from: '2026-12-05', reason: 'travel' })).toBe(a);
    const b = startBreak(endBreak(a, 'a', '2026-12-04'), { id: 'b', from: '2026-12-05', reason: 'travel' });
    expect(b.breaks).toEqual([
      { id: 'a', from: '2026-12-01', to: '2026-12-04', reason: 'illness' },
      { id: 'b', from: '2026-12-05', to: null, reason: 'travel' },
    ]);
    // A break before an existing one ends the day before it, so they never overlap.
    const early = startBreak(b, { id: 'c', from: '2026-11-20', reason: 'other' });
    expect(early.breaks[0]).toEqual({ id: 'c', from: '2026-11-20', to: '2026-11-30', reason: 'other' });
  });

  it('ending a break before it started removes it, and the result parses back unchanged', () => {
    const a = startBreak(P, { id: 'a', from: '2026-12-08', reason: 'injury' });
    expect(endBreak(a, 'a', '2026-12-07').breaks).toEqual([]);
    const one = endBreak(a, 'a', '2026-12-08');
    expect(parseProgressionPrefs(JSON.stringify(one))).toEqual(one);
  });
});
