/**
 * Home's progression slot: nothing is shown until something earns XP, the summary comes from the
 * real engine, the settings switches win, and anything without a basis or a valid level is left
 * out before it reaches Home.
 */
import { describe, expect, it } from 'vitest';

import { computeProgression, emptyProgressionData } from '@/core/progression/engine';
import { DEFAULT_PROGRESSION_PREFS } from '@/core/progression/prefs';
import type { ProgressionData, ProgressionSession } from '@/core/progression/types';
import { progressionLine, progressionSummary, showableProgression, type ProgressionSummary } from '@/features/home/progression';

const TODAY = '2026-12-08';
const prefs = DEFAULT_PROGRESSION_PREFS;

function session(id: string, date: string, exercises: [string, string, number][]): ProgressionSession {
  const startedAt = Date.parse(`${date}T18:00:00Z`);
  return {
    id,
    date,
    startedAt,
    durationSec: 3600,
    planned: false,
    exercises: exercises.map(([exerciseId, category, sets], i) => ({
      exerciseId,
      name: exerciseId.replace(/_/g, ' '),
      category,
      bucket: '',
      score: null,
      sets: Array.from({ length: sets }, (_, k) => ({ at: startedAt + (i * 10 + k) * 60_000, weightKg: 60, reps: 8, durationSec: null, distanceM: null })),
    })),
  };
}

const data = (sessions: ProgressionSession[]): ProgressionData => ({ ...emptyProgressionData(TODAY), sessions });

const trained = computeProgression(
  data([
    session('a', '2026-12-01', [
      ['back_squat', 'strength', 4],
      ['hip_stretch', 'mobility', 2],
    ]),
    session('b', '2026-12-03', [['bench_press', 'strength', 5]]),
  ]),
);

describe('Home progression summary', () => {
  it('shows nothing before anything is logged, or with levels turned off', () => {
    expect(progressionSummary(null, prefs)).toBeNull();
    expect(progressionSummary(computeProgression(emptyProgressionData(TODAY)), prefs)).toBeNull();
    expect(progressionSummary(trained, { ...prefs, levels: false })).toBeNull();
  });

  it('summarises the real state: level, attributes with XP, most practised exercises', () => {
    const s = progressionSummary(trained, prefs)!;
    expect(s.level).toBe(trained.overall.level);
    expect(s.toNext).toBeCloseTo(trained.overall.toNext);
    expect(s.basis).toBe('From 2 workouts over 2 training days, weekly targets and recovery habits you logged');
    expect(s.attributes.map((a) => a.key)).toEqual(['consistency', 'strength', 'mobility']);
    for (const a of s.attributes) expect(a.basis.length).toBeGreaterThan(10);
    expect(s.mastery.map((m) => m.exerciseId)).toEqual(trained.mastery.slice(0, 3).map((m) => m.exerciseId));
    expect(s.mastery[0].basis).toMatch(/^1 day and \d working sets? logged$/);
    expect(progressionLine(s)).toBe(`Level ${s.level} · ${s.attributes.map((a) => `${a.label} ${a.level}`).join(' · ')}`);
  });

  it('leaves out attributes or mastery when they are turned off', () => {
    const s = progressionSummary(trained, { ...prefs, attributes: false, mastery: false })!;
    expect(s.attributes).toEqual([]);
    expect(s.mastery).toEqual([]);
    expect(progressionLine(s)).toBe(`Level ${s.level}`);
  });

  it('rejects a summary without a basis or with a bad level, and drops unexplained entries', () => {
    const real: ProgressionSummary = progressionSummary(trained, prefs)!;
    expect(showableProgression(null)).toBeNull();
    expect(showableProgression({ ...real, basis: ' ' })).toBeNull();
    expect(showableProgression({ ...real, level: 0 })).toBeNull();
    expect(showableProgression({ ...real, level: 2.5 })).toBeNull();
    expect(showableProgression({ ...real, toNext: 1.4 })).toBeNull();
    const s = showableProgression({
      ...real,
      attributes: [...real.attributes, { key: 'recovery', label: 'Recovery habits', level: 0, basis: 'x' }, { key: 'endurance', label: 'Endurance', level: 2, basis: '' }],
      mastery: [{ exerciseId: 'e', name: 'Squat', level: 0, rank: 'E', basis: 'Best set' }],
    });
    expect(s?.attributes.map((a) => a.key)).toEqual(real.attributes.map((a) => a.key));
    expect(s?.mastery).toEqual([]);
  });
});
