/**
 * 1.7 exercise scoring (selection.ts): each part of the score, the reasons it gives, and the
 * history trend. Plan-level behaviour is in engine.test.ts.
 */
import { describe, expect, it } from 'vitest';

import { generatePlan } from '@/core/training/planGenerator';
import { lockedIn, setLocked, swapExercise } from '@/core/training/planEdit';
import type { ExerciseInfo } from '@/core/training/planTypes';
import { historyTrend, isStretchLoaded, movementKey, rankExercises, roleReason, STRETCH_LOADED, type SelectionContext, type SelectionPrefs } from '@/core/training/selection';
import { exerciseLibrary } from '@/data/exercises';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const prefs: SelectionPrefs = { hypertrophy: true, beginner: false };
const press: SelectionContext = { slot: 'chest_press', role: 'main', muscles: ['chest'], isolation: false };
const PRESSES = ['bench-press-barbell', 'bench-press-dumbbell', 'bench-press-smith', 'bench-press-selectorized'];
const top = (c: readonly string[], ctx: SelectionContext, p: SelectionPrefs = prefs) => rankExercises(c, ctx, p, lookup)[0]!;
const DAY = 86_400_000;

describe('rankExercises', () => {
  it('keeps the coach’s order when nothing else is known', () => {
    expect(rankExercises(PRESSES, press, prefs, lookup).map((x) => x.id)).toEqual(PRESSES);
  });

  it('a kept exercise wins over the default, most in its own slot', () => {
    expect(top(PRESSES, { ...press, kept: new Map([['bench-press-smith', 'chest_press']]) }).id).toBe('bench-press-smith');
    const r = rankExercises(PRESSES, { ...press, kept: new Map([['bench-press-smith', 'chest_press'], ['bench-press-dumbbell', 'upper_chest_press']]) }, prefs, lookup);
    expect(r[0]!.id).toBe('bench-press-smith');
    expect(r[0]!.score - r[1]!.score).toBeGreaterThan(10);
    expect(r[0]!.reasons[0]).toBe('Kept from your current plan, so you keep building on the same numbers.');
  });

  it('a starred exercise beats the default, but not a kept one', () => {
    expect(top(PRESSES, press, { ...prefs, favorites: new Set(['bench-press-selectorized']) }).id).toBe('bench-press-selectorized');
    expect(top(PRESSES, { ...press, kept: new Map([['bench-press-smith', 'chest_press']]) }, { ...prefs, favorites: new Set(['bench-press-selectorized']) }).id).toBe('bench-press-smith');
  });

  it('history: more workouts, recent and improving count for more', () => {
    const score = (h: Parameters<typeof rankExercises>[2]['history']) => rankExercises(['bench-press-dumbbell'], press, { ...prefs, history: h }, lookup)[0]!.score;
    const none = score(null);
    const two = score(new Map([['bench-press-dumbbell', { sessions: 2, daysAgo: 200, trend: null }]]));
    const ten = score(new Map([['bench-press-dumbbell', { sessions: 10, daysAgo: 200, trend: null }]]));
    const recent = score(new Map([['bench-press-dumbbell', { sessions: 10, daysAgo: 5, trend: null }]]));
    const up = score(new Map([['bench-press-dumbbell', { sessions: 10, daysAgo: 5, trend: 'up' }]]));
    expect(none).toBeLessThan(two);
    expect(two).toBeLessThan(ten);
    expect(ten).toBeLessThan(recent);
    expect(recent).toBeLessThan(up);
    // Familiarity is capped well below a kept exercise.
    expect(up - none).toBeLessThanOrEqual(6);
  });

  it('a stalled lift loses its familiarity credit only when new exercises are wanted', () => {
    const flat = new Map([['bench-press-barbell', { sessions: 10, daysAgo: 2, trend: 'flat' as const }]]);
    // Rebuilding the same block: the stalled lift stays.
    expect(top(PRESSES, { ...press, kept: new Map([['bench-press-barbell', 'chest_press']]) }, { ...prefs, history: flat }).id).toBe('bench-press-barbell');
    // A new block: it gives way.
    expect(top(PRESSES, { ...press, kept: new Map([['bench-press-barbell', 'chest_press']]) }, { ...prefs, history: flat, rotateStalled: true }).id).not.toBe('bench-press-barbell');
    // A fresh plan: it gives way too; without that it is still a familiar first choice.
    expect(top(PRESSES, { ...press, fresh: true }, { ...prefs, history: flat }).id).not.toBe('bench-press-barbell');
    expect(top(PRESSES, press, { ...prefs, history: flat }).id).toBe('bench-press-barbell');
  });

  it('variety: an exercise used for the slot on another day gives way', () => {
    expect(top(PRESSES, { ...press, usedThisWeek: new Set(['bench-press-barbell']) }).id).toBe('bench-press-dumbbell');
  });

  it('long-length work is a small tie-breaker for hypertrophy only', () => {
    const curls = ['leg-curl-lying', 'leg-curl-seated'];
    const ctx: SelectionContext = { slot: 'hamstring_curl', role: 'accessory', muscles: ['hamstrings'], isolation: true };
    const r = rankExercises(curls, ctx, prefs, lookup);
    expect(r[0]!.id).toBe('leg-curl-seated');
    expect(r[0]!.reasons.some((t) => t.startsWith('Long-length work: sitting bends the hips'))).toBe(true);
    expect(top(curls, ctx, { ...prefs, hypertrophy: false }).id).toBe('leg-curl-lying');
    // Never more than a starred exercise is worth.
    expect(top(curls, ctx, { ...prefs, favorites: new Set(['leg-curl-lying']) }).id).toBe('leg-curl-lying');
  });

  it('the stretch list holds real exercises and no curls', () => {
    for (const id of Object.keys(STRETCH_LOADED)) expect(lookup(id), id).toBeTruthy();
    expect(Object.keys(STRETCH_LOADED).filter((id) => /curl/.test(id) && !/leg-curl/.test(id))).toEqual([]);
    expect(isStretchLoaded('overhead-triceps-extension-cable')).toBe(true);
    expect(isStretchLoaded('triceps-pushdown-rope')).toBe(false);
  });

  it('isolation slots favour machines and cables by one step', () => {
    const iso: SelectionContext = { slot: 'biceps', role: 'accessory', muscles: ['biceps'], isolation: true };
    const one = (id: string, ctx: SelectionContext) => rankExercises([id], ctx, prefs, lookup)[0]!;
    expect(one('biceps-curl-cable', iso).score - one('biceps-curl-cable', { ...iso, isolation: false }).score).toBe(1);
    expect(one('biceps-curl-cable', iso).reasons).toContain('Stable machine or cable setup: easy to push close to failure safely.');
    expect(one('biceps-curl-dumbbell', iso).score - one('biceps-curl-dumbbell', { ...iso, isolation: false }).score).toBe(0);
  });

  it('next to a heavy leg day, a supported row beats a bent-over row; flyes are not rows', () => {
    const rows = ['bent-over-row-barbell', 'chest-supported-row-dumbbell'];
    const ctx: SelectionContext = { slot: 'horizontal_row', role: 'main', muscles: ['upper_back'], isolation: false };
    expect(top(rows, ctx).id).toBe('bent-over-row-barbell');
    expect(top(rows, { ...ctx, backLoadedNextTo: true }).id).toBe('chest-supported-row-dumbbell');
    const fly = rankExercises(['rear-delt-fly-reverse-pec-deck'], { slot: 'rear_delts', role: 'accessory', muscles: ['rear_delts'], isolation: true, backLoadedNextTo: true }, prefs, lookup)[0]!;
    expect(fly.reasons.join(' ')).not.toMatch(/supported row/);
  });

  it('redundancy: a second exercise for a slot is a different movement when one ranks well', () => {
    const curls = ['biceps-curl-dumbbell', 'biceps-curl-cable', 'preacher-curl-ez-bar', 'incline-curl-dumbbell'];
    const ctx: SelectionContext = { slot: 'biceps', role: 'accessory', muscles: ['biceps'], isolation: true };
    expect(top(curls, ctx).id).toBe('biceps-curl-dumbbell');
    // The engine never offers an exercise already in the workout.
    const second = top(curls.filter((id) => id !== 'biceps-curl-cable'), { ...ctx, inSession: [{ id: 'biceps-curl-cable', slot: 'biceps' }] });
    expect(second.id).toBe('preacher-curl-ez-bar');
    expect(second.reasons).toContain('A different movement from the Biceps Curl (Cable) in this workout, so the two complement each other.');
    // Another slot's push-up doesn't count against a decline push-up for the upper chest.
    const decline = rankExercises(['push-up-decline'], { slot: 'upper_chest_press', role: 'main', muscles: ['chest'], isolation: false }, prefs, lookup)[0]!.score;
    expect(rankExercises(['push-up-decline'], { slot: 'upper_chest_press', role: 'main', muscles: ['chest'], isolation: false, inSession: [{ id: 'push-up', slot: 'chest_press' }] }, prefs, lookup)[0]!.score).toBe(decline);
  });

  it('movementKey: families, with leg curls by hip position and calf raises by knee angle', () => {
    const key = (id: string) => movementKey(lookup(id));
    expect(key('biceps-curl-cable')).toBe(key('biceps-curl-dumbbell'));
    expect(key('biceps-curl-cable')).not.toBe(key('preacher-curl-ez-bar'));
    expect(key('leg-curl-seated')).toBe(key('leg-curl-single-leg-seated'));
    expect(key('leg-curl-seated')).not.toBe(key('leg-curl-lying'));
    expect(key('standing-calf-raise-selectorized')).toBe(key('leg-press-calf-raise-45-degree'));
    expect(key('standing-calf-raise-selectorized')).not.toBe(key('seated-calf-raise-plate-loaded'));
    expect(movementKey(null)).toBeNull();
  });

  it('ties keep the given order and the result is deterministic', () => {
    const a = rankExercises(PRESSES, press, prefs, lookup);
    expect(rankExercises(PRESSES, press, prefs, lookup)).toEqual(a);
  });
});

describe('historyTrend', () => {
  const pts = (bests: number[], gapDays = 7) => bests.map((best, n) => ({ at: n * gapDays * DAY, best }));
  it('needs three workouts', () => {
    expect(historyTrend(pts([100, 110]))).toBeNull();
  });
  it('up when one of the last two beats every earlier one by more than 1%', () => {
    expect(historyTrend(pts([100, 100, 103]))).toBe('up');
    expect(historyTrend(pts([100, 100, 100.5]))).toBeNull();
  });
  it('flat after six workouts over four weeks with no gain in the last three', () => {
    expect(historyTrend(pts([100, 102, 104, 104, 103, 104]))).toBe('flat');
    // Six workouts in under four weeks is too soon to call.
    expect(historyTrend(pts([100, 102, 104, 104, 103, 104], 3))).toBeNull();
  });
  it('ignores empty points', () => {
    expect(historyTrend(pts([0, 0, 100]))).toBeNull();
  });
});

describe('roleReason', () => {
  it('names the job and the muscles', () => {
    expect(roleReason('main', ['chest'], false)).toBe("Main lift for chest: a heavy compound done first, while you're fresh.");
    expect(roleReason('secondary', ['side_delts'], true)).toBe('Second exercise for side delts, after the heavy work.');
    expect(roleReason('accessory', ['biceps'], true)).toMatch(/^Isolation work for biceps/);
    expect(roleReason('accessory', ['quads', 'glutes'], false)).toBe('Extra compound work for quads and glutes.');
  });
});

describe('plan edits and locks', () => {
  const d = generatePlan({ daysPerWeek: 3, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar' }, lookup);
  const s = d.sessions[0]!;

  it('setLocked marks one exercise and lockedIn lists it with its workout', () => {
    const locked = setLocked(d, s.key, 1, true);
    expect(locked.sessions[0]!.exercises[1]!.locked).toBe(true);
    expect(lockedIn(locked)).toEqual([{ exerciseId: s.exercises[1]!.exerciseId, session: s.name }]);
    expect(lockedIn(setLocked(locked, s.key, 1, false))).toEqual([]);
  });

  it('a swap drops the old exercise’s reasons and lock', () => {
    const locked = setLocked(d, s.key, 0, true);
    expect(locked.sessions[0]!.exercises[0]!.why?.length).toBeGreaterThan(0);
    const other = exerciseLibrary().find((e) => e.id !== s.exercises[0]!.exerciseId && !s.exercises.some((x) => x.exerciseId === e.id))!.id;
    const swapped = swapExercise(locked, s.key, 0, other, lookup);
    expect(swapped.sessions[0]!.exercises[0]).toMatchObject({ exerciseId: other, why: null, locked: false });
    expect(lockedIn(swapped)).toEqual([]);
  });
});
