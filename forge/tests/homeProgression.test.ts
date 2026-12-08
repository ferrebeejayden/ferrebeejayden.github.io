/**
 * Home's progression slot: nothing is shown until a provider computes real numbers, and a
 * provider's output is checked before Home may show it (no level without a basis, no
 * attribute outside its scale).
 */
import { afterEach, describe, expect, it } from 'vitest';

import { progressionFor, progressionLine, setProgressionProvider, showableProgression, type ProgressionSummary } from '@/features/home/progression';

const real: ProgressionSummary = {
  level: 4,
  toNext: 0.4,
  basis: 'Workouts logged and best lifts, last 12 weeks',
  attributes: [
    { key: 'strength', label: 'Strength', value: 62, max: 100, basis: 'Best lifts relative to body weight' },
    { key: 'consistency', label: 'Consistency', value: 80, max: 100, basis: 'Planned workouts done' },
  ],
  mastery: [],
};

afterEach(() => setProgressionProvider(null));

describe('progression', () => {
  it('shows nothing today (no provider computes it yet)', () => {
    expect(progressionFor('2026-12-08')).toBeNull();
  });

  it('shows a provider’s summary when it is complete', () => {
    setProgressionProvider(() => real);
    expect(progressionFor('2026-12-08')).toEqual(real);
    expect(progressionLine(real)).toBe('Level 4 · Strength 62/100 · Consistency 80/100');
  });

  it('rejects a summary without a basis or with a bad level, and drops unexplained attributes', () => {
    expect(showableProgression(null)).toBeNull();
    expect(showableProgression({ ...real, basis: ' ' })).toBeNull();
    expect(showableProgression({ ...real, level: 0 })).toBeNull();
    expect(showableProgression({ ...real, level: 2.5 })).toBeNull();
    expect(showableProgression({ ...real, toNext: 1.4 })).toBeNull();
    const s = showableProgression({
      ...real,
      attributes: [...real.attributes, { key: 'mobility', label: 'Mobility', value: 140, max: 100, basis: 'x' }, { key: 'recovery', label: 'Recovery', value: 50, max: 100, basis: '' }],
      mastery: [{ exerciseId: 'e', name: 'Squat', level: 0, basis: 'Best set' }],
    });
    expect(s?.attributes.map((a) => a.key)).toEqual(['strength', 'consistency']);
    expect(s?.mastery).toEqual([]);
  });

  it('a provider that throws shows nothing rather than breaking Home', () => {
    setProgressionProvider(() => {
      throw new Error('boom');
    });
    expect(progressionFor('2026-12-08')).toBeNull();
  });
});
