/**
 * The workout summary's progression (Forge 1.4): what one saved workout earned, worked out as the
 * difference between history with and without it (engine workoutComparison,
 * achievementsEarnedBetween), the completion model the summary draws (filtered by every
 * progression switch), which level-up the celebration shows, and the cached database read.
 *
 * Dates: 2026-12-07 is a Monday.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, type DayKey } from '@/core/dates';
import { achievementsEarnedBetween, earnedAchievements, type EarnedAchievement } from '@/core/progression/achievements';
import { computeProgression, emptyProgressionData, withoutSession, workoutComparison, workoutXp, xpBetween } from '@/core/progression/engine';
import { DEFAULT_PROGRESSION_PREFS } from '@/core/progression/prefs';
import { XP_SOURCES } from '@/core/progression/rules';
import type { ProgressionData, ProgressionSession, ProgressionSet, WorkoutXp } from '@/core/progression/types';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { seedExercises } from '@/db/repos/exercises';
import { updatePreferences } from '@/db/repos/settings';
import type { LevelUp } from '@/features/progression/seen';
import { getWorkoutProgress, resetProgressionCache } from '@/features/progression/state';
import { chooseOverlay, completionModel, levelUpText, orderLevelUps, overlayProps, type CompletionInput } from '@/features/summary/progression';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const MON = '2026-12-07';
const day = (n: number) => addDays(MON, n);

let seq = 0;
function S(date: DayKey, exs: { id: string; sets: number | Partial<ProgressionSet>[]; score?: number }[], o: { id?: string; planned?: boolean } = {}): ProgressionSession {
  const startedAt = Date.parse(`${date}T18:00:00Z`);
  let t = startedAt;
  return {
    id: o.id ?? `s${++seq}`,
    date,
    startedAt,
    durationSec: 3600,
    planned: !!o.planned,
    exercises: exs.map((e) => ({
      exerciseId: e.id,
      name: e.id,
      category: 'strength',
      bucket: '',
      score: e.score ?? null,
      sets: (typeof e.sets === 'number' ? Array.from({ length: e.sets }, () => ({})) : e.sets).map((s) => ({ at: (t += 60_000), weightKg: 50, reps: 8, durationSec: null, distanceM: null, ...s })),
    })),
  };
}
const D = (today: DayKey, patch: Partial<ProgressionData> = {}): ProgressionData => ({ ...emptyProgressionData(today), ...patch });

const ALL_ON = { levels: true, attributes: true, mastery: true, achievements: true, levelUpAnimation: true };
const ALL_OFF = { levels: false, attributes: false, mastery: false, achievements: false, levelUpAnimation: false };

const UP_OVERALL: LevelUp = { kind: 'overall', level: 3, from: 2 };
const UP_ATTR: LevelUp = { kind: 'attribute', attribute: 'strength', label: 'Strength', level: 4, from: 3 };
const UP_RANK_D: LevelUp = { kind: 'rank', exerciseId: 'squat', name: 'Back Squat', rank: 'D', from: 'E' };
const UP_RANK_C: LevelUp = { kind: 'rank', exerciseId: 'bench', name: 'Bench Press', rank: 'C', from: 'D' };

// ───────────────────────── What this workout earned ─────────────────────────

describe('what this workout earned (with vs without)', () => {
  const history = [day(-14), day(-12), day(-9), day(-7)].map((d) => S(d, [{ id: 'squat', sets: 4, score: 100 }]));
  const today = S(day(1), [{ id: 'squat', sets: 5, score: 110 }, { id: 'bench', sets: 4, score: 80 }], { id: 'today', planned: true });
  const data = D(day(1), { sessions: [...history, today], records: [{ sessionId: 'today', exerciseId: 'squat', kind: 'e1rm' }] });

  it('the comparison is the state without the workout and the state with it, and its XP is workoutXp', () => {
    const cmp = workoutComparison(data, 'today');
    expect(cmp.after).toEqual(computeProgression(data));
    expect(cmp.before).toEqual(computeProgression(withoutSession(data, 'today')));
    expect(cmp.xp).toEqual(workoutXp(data, 'today'));
    expect(cmp.xp).toEqual(xpBetween(cmp.before, cmp.after, 'today'));
    expect(cmp.xp.xp).toBe(cmp.after.overall.xp - cmp.before.overall.xp);
    expect(cmp.xp.xp).toBeGreaterThan(0);
  });

  it('is deterministic: the same data in any order gives the same answer, however often it runs', () => {
    const a = workoutComparison(data, 'today');
    const b = workoutComparison(D(day(1), { ...data, sessions: [...data.sessions].reverse() }), 'today');
    expect(b.xp).toEqual(a.xp);
    expect(achievementsEarnedBetween(b.before, b.after)).toEqual(achievementsEarnedBetween(a.before, a.after));
    expect(workoutComparison(data, 'today').xp).toEqual(a.xp);
  });

  it('the first workout earns "first workout"; one that crosses no threshold earns nothing', () => {
    const first = D(day(0), { sessions: [S(day(0), [{ id: 'squat', sets: 3 }], { id: 'one' })] });
    const c1 = workoutComparison(first, 'one');
    expect(achievementsEarnedBetween(c1.before, c1.after).map((e) => e.id)).toContain('workouts_1');
    // The fifth workout here (counts 4 → 5) is past "first workout" and short of the next one.
    const c2 = workoutComparison(data, 'today');
    const ids = achievementsEarnedBetween(c2.before, c2.after).map((e) => e.id);
    expect(ids).not.toContain('workouts_1');
    for (const id of ids) expect(earnedAchievements(c2.before).map((e) => e.id)).not.toContain(id);
  });

  it('earned = met with the workout and not without it', () => {
    const c = workoutComparison(data, 'today');
    const before = new Set(earnedAchievements(c.before).map((e) => e.id));
    const expected = earnedAchievements(c.after).filter((e) => !before.has(e.id));
    expect(achievementsEarnedBetween(c.before, c.after)).toEqual(expected);
    // Nothing is earned between a state and itself.
    expect(achievementsEarnedBetween(c.after, c.after)).toEqual([]);
  });
});

// ───────────────────────── Completion model ─────────────────────────

const real = (() => {
  const history = [day(-14), day(-12), day(-9), day(-7)].map((d) => S(d, [{ id: 'squat', sets: 4, score: 100 }]));
  const today = S(day(1), [{ id: 'squat', sets: 5, score: 110 }, { id: 'bench', sets: 4, score: 80 }], { id: 'today', planned: true });
  const data = D(day(1), { sessions: [...history, today], records: [{ sessionId: 'today', exerciseId: 'squat', kind: 'e1rm' }] });
  return workoutComparison(data, 'today');
})();

const input = (patch: Partial<CompletionInput> = {}): CompletionInput => ({
  xp: real.xp,
  after: real.after,
  earned: achievementsEarnedBetween(real.before, real.after),
  levelUps: [],
  prefs: ALL_ON,
  motion: 'full',
  ...patch,
});

/** A hand-built WorkoutXp for ordering and edge cases. */
const fakeXp = (patch: Partial<WorkoutXp> = {}): WorkoutXp => ({
  sessionId: 'today',
  xp: 30,
  bySource: { rest_day: -10, training_day: 40 },
  overall: { before: 100, after: 130, levelBefore: 2, levelAfter: 2 },
  attributes: [],
  mastery: [],
  ...patch,
});

describe('completion model', () => {
  it('with every switch on: XP by source in the engine order, level before → after, attributes, mastery, disclaimer', () => {
    const m = completionModel(input());
    expect(m.visible).toBe(true);
    expect(m.xp!.total).toBe(real.xp.xp);
    expect(m.xp!.lines.reduce((a, l) => a + l.xp, 0)).toBe(real.xp.xp);
    const order = m.xp!.lines.map((l) => XP_SOURCES.indexOf(l.source));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(m.xp!.lines.every((l) => l.xp !== 0 && l.label.length > 0)).toBe(true);
    expect(m.level!.before.xp).toBe(real.xp.overall.before);
    expect(m.level!.after.xp).toBe(real.xp.overall.after);
    expect(m.attributes.length).toBeGreaterThan(0);
    expect(m.attributes.map((a) => a.xp)).toEqual([...m.attributes.map((a) => a.xp)].sort((a, b) => b - a));
    expect(m.mastery.map((x) => x.exerciseId).sort()).toEqual(['bench', 'squat']);
    expect(m.disclaimer).toBe(true);
    expect(m.xp!.duplicate).toBe(false);
  });

  it('with every switch off it is empty and invisible (the summary looks as it did in 1.3)', () => {
    const m = completionModel(input({ prefs: ALL_OFF, levelUps: [UP_OVERALL, UP_ATTR, UP_RANK_D] }));
    expect(m).toEqual({ visible: false, xp: null, level: null, attributes: [], mastery: [], moreMastery: 0, achievements: [], levelUps: [], overlay: null, disclaimer: false });
  });

  it('each switch shows only its own part', () => {
    const earned: EarnedAchievement[] = [{ id: 'workouts_1', on: day(1), detail: null }];
    const only = (k: keyof typeof ALL_ON) => completionModel(input({ prefs: { ...ALL_OFF, [k]: true }, earned, levelUps: [UP_OVERALL, UP_ATTR, UP_RANK_D] }));
    const levels = only('levels');
    expect(levels.xp && levels.level).toBeTruthy();
    expect([levels.attributes, levels.mastery, levels.achievements]).toEqual([[], [], []]);
    expect(levels.levelUps).toEqual([UP_OVERALL]);
    const attrs = only('attributes');
    expect(attrs.xp).toBeNull();
    expect(attrs.attributes.length).toBeGreaterThan(0);
    expect(attrs.levelUps).toEqual([UP_ATTR]);
    const mastery = only('mastery');
    expect(mastery.mastery.length).toBeGreaterThan(0);
    expect(mastery.levelUps).toEqual([UP_RANK_D]);
    const ach = only('achievements');
    expect(ach.visible).toBe(true);
    expect(ach.achievements.map((a) => a.id)).toEqual(['workouts_1']);
    expect(ach.disclaimer).toBe(false); // no level is shown
    expect(ach.levelUps).toEqual([]);
    // The animation switch alone shows nothing (it only decides the celebration).
    expect(only('levelUpAnimation').visible).toBe(false);
  });

  it('keeps negative XP lines (a workout on a planned rest day) and marks duplicates', () => {
    const after = { ...real.after, duplicateSessions: ['today'] };
    const m = completionModel(input({ xp: fakeXp(), after }));
    expect(m.xp!.lines).toEqual([
      { source: 'training_day', label: 'Training day', xp: 40 },
      { source: 'rest_day', label: expect.any(String), xp: -10 },
    ]);
    expect(m.xp!.duplicate).toBe(true);
    expect(m.level!.up).toBe(false);
  });

  it('mastery: rank-ups first (highest rank first), then most XP; unchanged exercises left out; capped', () => {
    const mk = (exerciseId: string, xp: number, rankBefore: 'E' | 'D' | 'C' | null, rankAfter: 'E' | 'D' | 'C' | 'B', lv: [number, number] = [3, 3]) => ({
      exerciseId,
      name: exerciseId,
      xp,
      levelBefore: lv[0],
      levelAfter: lv[1],
      rankBefore,
      rankAfter,
    });
    const xp = fakeXp({
      mastery: [
        mk('big', 40, 'E', 'E'),
        mk('toD', 10, 'E', 'D', [4, 5]),
        mk('toC', 5, 'D', 'C', [9, 10]),
        mk('none', 0, 'E', 'E'),
        mk('new', 12, null, 'E', [1, 1]),
        mk('mid', 20, 'E', 'E'),
      ],
    });
    const m = completionModel(input({ xp }));
    expect(m.mastery.map((x) => x.exerciseId)).toEqual(['toC', 'toD', 'big', 'mid', 'new']);
    expect(m.mastery.map((x) => x.rankUp)).toEqual([true, true, false, false, false]);
    expect(m.moreMastery).toBe(0);
    const capped = completionModel(input({ xp, maxMastery: 2 }));
    expect(capped.mastery.map((x) => x.exerciseId)).toEqual(['toC', 'toD']);
    expect(capped.moreMastery).toBe(3);
  });

  it('achievements already in the collection before this day are not shown as earned again; unknown ids are dropped', () => {
    const earned: EarnedAchievement[] = [
      { id: 'workouts_1', on: day(1), detail: null },
      { id: 'no_such_achievement', on: day(1), detail: null },
    ];
    expect(completionModel(input({ earned })).achievements.map((a) => a.id)).toEqual(['workouts_1']);
    expect(completionModel(input({ earned, storedBefore: new Set(['workouts_1']) })).achievements).toEqual([]);
  });

  it('a level-up with nothing else still shows the section', () => {
    const m = completionModel(input({ prefs: { ...ALL_OFF, attributes: true }, xp: fakeXp(), levelUps: [UP_ATTR] }));
    expect(m.attributes).toEqual([]);
    expect(m.levelUps).toEqual([UP_ATTR]);
    expect(m.visible).toBe(true);
  });
});

// ───────────────────────── The celebration ─────────────────────────

describe('which level-up the celebration shows', () => {
  const ups = [UP_ATTR, UP_RANK_C, UP_RANK_D, UP_OVERALL];

  it('orders by significance: overall, then ranks (in the engine order), then attributes', () => {
    expect(orderLevelUps(ups, ALL_ON)).toEqual([UP_OVERALL, UP_RANK_C, UP_RANK_D, UP_ATTR]);
    expect(orderLevelUps(ups, { ...ALL_ON, levels: false })).toEqual([UP_RANK_C, UP_RANK_D, UP_ATTR]);
    expect(orderLevelUps(ups, { ...ALL_ON, levels: false, mastery: false })).toEqual([UP_ATTR]);
  });

  it('shows the most significant one, only with level-up animations on and full motion', () => {
    expect(chooseOverlay(ups, ALL_ON, 'full')).toEqual(UP_OVERALL);
    expect(chooseOverlay(ups, { ...ALL_ON, levels: false }, 'full')).toEqual(UP_RANK_C);
    expect(chooseOverlay([UP_ATTR], ALL_ON, 'full')).toEqual(UP_ATTR);
    expect(chooseOverlay(ups, { ...ALL_ON, levelUpAnimation: false }, 'full')).toBeNull();
    expect(chooseOverlay(ups, ALL_ON, 'reduced')).toBeNull();
    expect(chooseOverlay(ups, ALL_ON, 'off')).toBeNull();
    expect(chooseOverlay([], ALL_ON, 'full')).toBeNull();
    expect(chooseOverlay([UP_ATTR], { ...ALL_ON, attributes: false }, 'full')).toBeNull();
  });

  it('with reduced motion the section still lists every level-up', () => {
    const m = completionModel(input({ levelUps: ups, motion: 'reduced' }));
    expect(m.overlay).toBeNull();
    expect(m.levelUps).toEqual([UP_OVERALL, UP_RANK_C, UP_RANK_D, UP_ATTR]);
    expect(completionModel(input({ levelUps: ups })).overlay).toEqual(UP_OVERALL);
  });

  it('says what changed in plain words', () => {
    expect(levelUpText(UP_OVERALL)).toBe('Level 3');
    expect(levelUpText(UP_RANK_C)).toBe('Rank C · Bench Press');
    expect(levelUpText(UP_ATTR)).toBe('Strength level 4');
    expect(overlayProps(UP_OVERALL, 1234)).toEqual({ kind: 'level', level: 3, detail: '+1,234 XP from this workout' });
    expect(overlayProps(UP_OVERALL, 0)).toEqual({ kind: 'level', level: 3, detail: undefined });
    expect(overlayProps(UP_RANK_C, 50)).toEqual({ kind: 'rank', rank: 'C', subject: 'Bench Press', detail: 'Rank D → C' });
    expect(overlayProps(UP_ATTR, 50)).toEqual({ kind: 'attribute', level: 4, subject: 'Strength', detail: 'Level 3 → 4' });
  });

  it('the default switches show the celebration', () => {
    expect(chooseOverlay([UP_OVERALL], DEFAULT_PROGRESSION_PREFS, 'full')).toEqual(UP_OVERALL);
  });
});

// ───────────────────────── On a real database ─────────────────────────

describe('getWorkoutProgress on a real database', () => {
  const TODAY = '2026-12-08';
  beforeEach(async () => {
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    updatePreferences({ unit_weight: 'kg', bar_weight_kg: 20, week_start: 0 });
    resetProgressionCache();
  });

  it('the first saved workout: XP, a level-up from 1 and "first workout", cached until the data changes', () => {
    const id = logSession({ date: TODAY, exercises: [{ id: 'back-squat-barbell', sets: [{ w: 100, r: 5 }, { w: 100, r: 5 }, { w: 100, r: 5 }] }] }).sessionId;
    const p = getWorkoutProgress(id, TODAY)!;
    expect(p.xp.sessionId).toBe(id);
    expect(p.xp.xp).toBeGreaterThan(0);
    expect(p.before.overall.xp).toBe(0);
    expect(p.after.overall.xp).toBe(p.xp.xp);
    expect(p.xp.overall).toMatchObject({ levelBefore: 1, levelAfter: 2 });
    expect(p.earned.map((e) => e.id)).toContain('workouts_1');
    expect(getWorkoutProgress(id, TODAY)).toBe(p);

    const second = logSession({ date: TODAY, exercises: [{ id: 'bench-press-barbell', sets: [{ w: 60, r: 8 }, { w: 60, r: 8 }, { w: 60, r: 8 }] }] }).sessionId;
    const p2 = getWorkoutProgress(second, TODAY)!;
    expect(p2).not.toBe(p);
    expect(p2.earned.map((e) => e.id)).not.toContain('workouts_1');
    // With vs without is marginal, like the workout's XP: once a second workout the same day would
    // meet "first workout" on its own, neither workout is the one that made the difference. (The
    // achievement stays in the collection; the summary just no longer credits it to either.)
    const again = getWorkoutProgress(id, TODAY)!;
    expect(again.earned.map((e) => e.id)).not.toContain('workouts_1');
    expect(earnedAchievements(again.after).map((e) => e.id)).toContain('workouts_1');
  });

  it('returns a zero comparison for a session it does not know', () => {
    const p = getWorkoutProgress('missing', TODAY)!;
    expect(p.xp.xp).toBe(0);
    expect(p.earned).toEqual([]);
  });
});
