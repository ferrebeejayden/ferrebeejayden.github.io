import { describe, expect, it } from 'vitest';

import { parseVideoLink } from '@/core/videoLinks';
import { EXERCISES } from '@/data/exercises';
import { VERIFIED_VIDEOS, verifiedVideoFor } from '@/data/exercises/videos';

const IDS = new Set(EXERCISES.map((e) => e.id));

describe('verified exercise videos', () => {
  it('ships empty until videos have been checked by hand', () => {
    // When entries are added, update docs/14-EXERCISE-EDUCATION.md (coverage) and this count.
    expect(Object.keys(VERIFIED_VIDEOS)).toHaveLength(0);
    expect(verifiedVideoFor('bench-press-barbell')).toBeNull();
    // Inherited object keys are never "videos".
    expect(verifiedVideoFor('toString')).toBeNull();
    expect(verifiedVideoFor('__proto__')).toBeNull();
  });

  it('has every field on every entry (if any), for a real built-in exercise', () => {
    for (const [exerciseId, v] of Object.entries(VERIFIED_VIDEOS)) {
      expect(IDS.has(exerciseId), `${exerciseId} is a built-in exercise`).toBe(true);
      expect(v.videoId, exerciseId).toMatch(/^[A-Za-z0-9_-]{11}$/);
      expect(v.title.trim().length, `${exerciseId} title`).toBeGreaterThan(0);
      expect(v.channel.trim().length, `${exerciseId} channel`).toBeGreaterThan(0);
      expect(v.verifiedOn, `${exerciseId} verifiedOn`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(v.verifiedOn)), `${exerciseId} verifiedOn is a date`).toBe(false);
      expect(parseVideoLink(`https://www.youtube.com/watch?v=${v.videoId}`)).toMatchObject({ kind: 'youtube', id: v.videoId });
    }
  });

  it('keeps entries sorted by exercise id', () => {
    const keys = Object.keys(VERIFIED_VIDEOS);
    expect(keys).toEqual([...keys].sort());
  });
});
