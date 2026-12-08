/** Progress photo sessions and comparisons (grouping, choosing days, numbers beside them). */
import { describe, expect, it } from 'vitest';

import type { PhotoPose, ProgressPhoto } from '@/db/repos/body';
import { comparableViews, compareStats, datesWithView, groupSessions, pickPair, previousOfView, stepSlider, swapPair, type MeasureValue } from '@/features/body/photoCompare';

let n = 0;
const photo = (date: string, pose: PhotoPose, weight: number | null = null): ProgressPhoto => ({ id: `p${++n}`, date, uri: `idb:${n}`, pose, weight_kg: weight, notes: null });

// Newest first, as listPhotos returns them.
const PHOTOS = [
  photo('2026-12-08', 'front', 84.2),
  photo('2026-12-08', 'side', 84.2),
  photo('2026-12-08', 'back', 84.2),
  photo('2026-11-24', 'front'),
  photo('2026-11-24', 'back'),
  photo('2026-11-10', 'front', 86),
  photo('2026-11-10', 'side', 86),
  photo('2026-11-10', 'front', 86), // a retake the same day
];

describe('photo sessions', () => {
  const sessions = groupSessions(PHOTOS);
  it('groups photos by day, newest day first, with one photo per view', () => {
    expect(sessions.map((s) => s.date)).toEqual(['2026-12-08', '2026-11-24', '2026-11-10']);
    expect(Object.keys(sessions[0].views)).toEqual(['front', 'side', 'back']);
    expect(sessions[2].photos).toHaveLength(3);
    // The first listed (newest) of the retakes is the one shown.
    expect(sessions[2].views.front!.id).toBe(PHOTOS[5].id);
    expect(sessions[0].weightKg).toBe(84.2);
    expect(sessions[1].weightKg).toBeNull();
    expect(groupSessions([])).toEqual([]);
  });

  it('lists the days per view and the views that can be compared', () => {
    expect(datesWithView(sessions, 'front')).toEqual(['2026-11-10', '2026-11-24', '2026-12-08']);
    expect(datesWithView(sessions, 'side')).toEqual(['2026-11-10', '2026-12-08']);
    expect(comparableViews(sessions)).toEqual(['front', 'side', 'back']);
    expect(comparableViews(groupSessions([photo('2026-12-01', 'front'), photo('2026-12-01', 'side')]))).toEqual([]);
  });

  it('picks the oldest and newest days by default, or the days asked for', () => {
    expect(pickPair(sessions, 'front')).toEqual({ before: '2026-11-10', after: '2026-12-08' });
    expect(pickPair(sessions, 'front', { before: '2026-11-24' })).toEqual({ before: '2026-11-24', after: '2026-12-08' });
    // Asked the "wrong" way round: before is always the earlier day.
    expect(pickPair(sessions, 'front', { before: '2026-12-08', after: '2026-11-10' })).toEqual({ before: '2026-11-10', after: '2026-12-08' });
    // A day without that view is ignored.
    expect(pickPair(sessions, 'side', { before: '2026-11-24' })).toEqual({ before: '2026-11-10', after: '2026-12-08' });
    expect(pickPair(sessions, 'other')).toBeNull();
  });

  it('never compares a day with itself', () => {
    expect(pickPair(sessions, 'front', { before: '2026-12-08', after: '2026-12-08' })).toEqual({ before: '2026-11-24', after: '2026-12-08' });
    expect(pickPair(sessions, 'front', { before: '2026-11-10', after: '2026-11-10' })).toEqual({ before: '2026-11-10', after: '2026-11-24' });
    expect(pickPair(sessions, 'front', { before: '2026-11-24', after: '2026-11-24' })).toEqual({ before: '2026-11-10', after: '2026-11-24' });
  });

  it('swaps', () => {
    expect(swapPair({ before: 'a', after: 'b' })).toEqual({ before: 'b', after: 'a' });
  });
});

describe('comparison numbers', () => {
  const tape: Record<string, MeasureValue[]> = {
    '2026-11-10': [
      { kind: 'waist', value: 90, date: '2026-11-09' },
      { kind: 'hips', value: 101, date: '2026-11-01' },
    ],
    '2026-12-08': [
      { kind: 'waist', value: 87.5, date: '2026-12-07' },
      { kind: 'hips', value: 101, date: '2026-11-01' },
      { kind: 'chest', value: 104, date: '2026-12-07' },
    ],
  };
  const on = (d: string) => tape[d] ?? [];

  it('gives days apart, the weight change and tape changes logged for both days', () => {
    const s = compareStats({ before: '2026-11-10', after: '2026-12-08' }, { before: 86, after: 84.2 }, on);
    expect(s.days).toBe(28);
    expect(s.weightDeltaKg).toBe(-1.8);
    // Hips is the same old entry on both sides, chest has nothing to compare with.
    expect(s.measures).toEqual([{ kind: 'waist', before: tape['2026-11-10'][0], after: tape['2026-12-08'][0], delta: -2.5 }]);
  });

  it('is the same whichever way round the days are given', () => {
    const a = compareStats({ before: '2026-11-10', after: '2026-12-08' }, { before: 86, after: 84.2 }, on);
    const b = compareStats({ before: '2026-12-08', after: '2026-11-10' }, { before: 84.2, after: 86 }, on);
    expect(b).toEqual(a);
  });

  it('leaves the weight change empty when a weight is missing', () => {
    expect(compareStats({ before: '2026-11-10', after: '2026-12-08' }, { before: null, after: 84 }, on).weightDeltaKg).toBeNull();
  });

  it('keeps the slider inside the frame', () => {
    expect(stepSlider(0.5, 0.1)).toBe(0.6);
    expect(stepSlider(0.95, 0.1)).toBe(1);
    expect(stepSlider(0.05, -0.1)).toBe(0);
    expect(stepSlider(0.333, 0)).toBe(0.33);
  });
});

describe('positioning guide', () => {
  it('uses the most recent earlier photo of the same view', () => {
    expect(previousOfView(PHOTOS, 'front', '2026-12-08')!.date).toBe('2026-11-24');
    expect(previousOfView(PHOTOS, 'side', '2026-12-08')!.date).toBe('2026-11-10');
    expect(previousOfView(PHOTOS, 'back', '2026-11-20')).toBeNull();
    // Nothing older: the same day's photo (a retake) is used.
    expect(previousOfView(PHOTOS, 'back', '2026-11-24')!.date).toBe('2026-11-24');
    expect(previousOfView([photo('2026-12-08', 'back')], 'back', '2026-12-08')!.date).toBe('2026-12-08');
    // Backdating a session: only photos before that day.
    expect(previousOfView(PHOTOS, 'front', '2026-11-20')!.date).toBe('2026-11-10');
  });
});
