/**
 * Fair XP when goals change (audit HH-2, docs/13-PROGRESSION.md §3 "Goals that change" and
 * "Healthy floors"):
 *  - each day is scored against the step or sleep goal in force that day (goal history), so
 *    changing either goal never changes XP already earned, up or down;
 *  - a goal under the healthy floor can't pay out: a night needs 6 h 30 min (7 h less the
 *    30-minute grace) whatever the sleep goal, and a day needs 5,000 steps whatever the step goal;
 *  - "nights of good sleep" achievements count the same nights;
 *  - before any change is recorded, the current goal applies (older histories read as before);
 *  - the same holds through the real database: Settings changes, goal_history and the loader.
 * Expected numbers are written out from the docs (steps 5 XP, sleep 8 XP), not read back from
 * the constants under test.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays, type DayKey } from '@/core/dates';
import { earnedAchievements } from '@/core/progression/achievements';
import { computeProgression, emptyProgressionData } from '@/core/progression/engine';
import { sleepXpThreshold, stepXpThreshold, XP_FLOORS_FROM } from '@/core/progression/rules';
import type { ProgressionData, ProgressionGoalSpan } from '@/core/progression/types';
import { setManualSteps } from '@/db/repos/health/activity';
import { logSleep } from '@/db/repos/health/sleep';
import { goalTimeline } from '@/db/repos/goalHistory';
import { loadProgressionData, progressionSettings } from '@/db/repos/progression';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { dailyQuests, type QuestInput } from '@/features/home/quests';
import { getProgression, resetProgressionCache } from '@/features/progression/state';

import { freshDb, withPre18Goals } from './helpers/db';

const MON = '2026-12-07';
const day = (n: number) => addDays(MON, n);
const P = (todayKey: DayKey, patch: Partial<ProgressionData> = {}) => computeProgression({ ...emptyProgressionData(todayKey), ...patch });
const START = '0000-01-01';
/** A Monday after the healthy floors start (XP_FLOORS_FROM). */
const FLOORS_MON = '2027-02-15';

describe('healthy floors', () => {
  // From XP_FLOORS_FROM on; the 40 nights below all fall after it.
  const day = (n: number) => addDays(FLOORS_MON, n);
  it('thresholds: the goal, but never under 5,000 steps or 7 h of sleep (less the 30-minute grace)', () => {
    expect(stepXpThreshold(1000)).toBe(5000);
    expect(stepXpThreshold(5000)).toBe(5000);
    expect(stepXpThreshold(12000)).toBe(12000);
    expect(sleepXpThreshold(240)).toBe(390);
    expect(sleepXpThreshold(420)).toBe(390);
    expect(sleepXpThreshold(480)).toBe(450);
    expect(sleepXpThreshold(600)).toBe(570);
  });

  it('a 4 h sleep goal earns no sleep XP for 4 h nights, and no "good sleep" nights', () => {
    const sleep = Array.from({ length: 40 }, (_, i) => ({ date: day(-40 + i), minutes: 245 }));
    const s = P(day(0), { sleep, sleepGoalMin: 240 });
    expect(s.bySource.sleep).toBe(0);
    expect(s.counts.sleepGoalNights).toBe(0);
    expect(earnedAchievements(s).some((a) => a.id === 'sleep_goal_30')).toBe(false);
  });

  it('with a short goal, a healthy night still counts (6 h 30 min or more)', () => {
    const sleep = [
      { date: day(0), minutes: 389 },
      { date: day(1), minutes: 390 },
      { date: day(2), minutes: 480 },
    ];
    expect(P(day(2), { sleep, sleepGoalMin: 240 }).bySource.sleep).toBe(16);
    // The same nights with a 7 h goal earn the same: the floor is the goal.
    expect(P(day(2), { sleep, sleepGoalMin: 420 }).bySource.sleep).toBe(16);
  });

  it('a 1,000-step goal earns nothing on an ordinary 3,000-step day; 5,000 steps still count', () => {
    const steps = [
      { date: day(0), steps: 3000 },
      { date: day(1), steps: 4999 },
      { date: day(2), steps: 5000 },
    ];
    expect(P(day(2), { steps, stepGoal: 1000 }).bySource.steps).toBe(5);
    expect(P(day(2), { steps, stepGoal: 5000 }).bySource.steps).toBe(5);
    expect(P(day(2), { steps, stepGoal: 4000 }).bySource.steps).toBe(5);
  });

  it('a goal above the floor is used as set', () => {
    const steps = [
      { date: day(0), steps: 9999 },
      { date: day(1), steps: 10000 },
    ];
    expect(P(day(1), { steps, stepGoal: 10000 }).bySource.steps).toBe(5);
    expect(P(day(1), { sleep: [{ date: day(1), minutes: 569 }], sleepGoalMin: 600 }).bySource.sleep).toBe(0);
    expect(P(day(1), { sleep: [{ date: day(1), minutes: 570 }], sleepGoalMin: 600 }).bySource.sleep).toBe(8);
  });

  it('days before the floors started keep the XP they earned, so updating takes nothing away', () => {
    const before = addDays(XP_FLOORS_FROM, -1);
    const steps = [{ date: before, steps: 3000 }, { date: XP_FLOORS_FROM, steps: 3000 }];
    const sleep = [{ date: before, minutes: 245 }, { date: XP_FLOORS_FROM, minutes: 245 }];
    const s = P(XP_FLOORS_FROM, { steps, stepGoal: 3000, sleep, sleepGoalMin: 240 });
    expect(s.bySource.steps).toBe(5); // the day before only
    expect(s.bySource.sleep).toBe(8);
  });
});

describe('each day is scored against the goal in force that day', () => {
  // 20 days of 8,000 steps and 7 h 40 min nights, from day(-19) to day(0).
  const steps = Array.from({ length: 20 }, (_, i) => ({ date: day(-19 + i), steps: 8000 }));
  const sleep = Array.from({ length: 20 }, (_, i) => ({ date: day(-19 + i), minutes: 460 }));
  const base = (stepGoals: ProgressionGoalSpan[], sleepGoals: ProgressionGoalSpan[], now: { step: number | null; sleep: number | null }) =>
    P(day(0), { steps, sleep, stepGoal: now.step, sleepGoalMin: now.sleep, stepGoals, sleepGoals });

  // Before: goals of 9,000 steps and 8 h for every day. Nothing reaches the step goal; every night is within 30 min of 8 h.
  const before = base([{ from: START, value: 9000 }], [{ from: START, value: 480 }], { step: 9000, sleep: 480 });

  it('the starting point: no step XP, 20 nights of sleep XP', () => {
    expect(before.bySource.steps).toBe(0);
    expect(before.bySource.sleep).toBe(160);
    expect(before.counts.sleepGoalNights).toBe(20);
  });

  it('lowering the step goal today changes only today', () => {
    const after = base(
      [
        { from: START, value: 9000 },
        { from: day(0), value: 6000 },
      ],
      [{ from: START, value: 480 }],
      { step: 6000, sleep: 480 },
    );
    expect(after.bySource.steps).toBe(5);
    // Past days are untouched: everything up to yesterday is identical.
    expect(after.overall.xp - before.overall.xp).toBe(5);
  });

  it('lowering the sleep goal to 4 h today adds nothing, and raising it to 10 h takes nothing away', () => {
    const lower = base(
      [{ from: START, value: 9000 }],
      [
        { from: START, value: 480 },
        { from: day(0), value: 240 },
      ],
      { step: 9000, sleep: 240 },
    );
    expect(lower.bySource.sleep).toBe(160);
    expect(lower.overall.xp).toBe(before.overall.xp);

    const raise = base(
      [{ from: START, value: 9000 }],
      [
        { from: START, value: 480 },
        { from: day(0), value: 600 },
      ],
      { step: 9000, sleep: 600 },
    );
    // Only today's night is judged by the 10 h goal (and misses it).
    expect(raise.bySource.sleep).toBe(152);
    expect(raise.counts.sleepGoalNights).toBe(19);
  });

  it('a goal changed several times: each span scores its own days', () => {
    const s = base(
      [
        { from: START, value: 10000 },
        { from: day(-14), value: 7000 },
        { from: day(-7), value: 12000 },
      ],
      [{ from: START, value: 480 }],
      { step: 12000, sleep: 480 },
    );
    // Only day(-14) … day(-8) (7 days at a 7,000 goal) reach it.
    expect(s.bySource.steps).toBe(35);
  });

  it('removing a goal stops XP from that day on, and earlier days keep theirs', () => {
    const s = base(
      [
        { from: START, value: 7000 },
        { from: day(-4), value: null },
      ],
      [{ from: START, value: 480 }],
      { step: null, sleep: 480 },
    );
    expect(s.bySource.steps).toBe(15 * 5);
  });

  it('with no history recorded, the current goal applies to every day (as before 1.6)', () => {
    const s = P(day(0), { steps, sleep, stepGoal: 7000, sleepGoalMin: 480 });
    expect(s.bySource.steps).toBe(100);
    expect(s.bySource.sleep).toBe(160);
    // History that starts later than a day: the current goal for the days before it.
    const later = P(day(0), { steps, stepGoal: 7000, stepGoals: [{ from: day(-9), value: 9000 }] });
    expect(later.bySource.steps).toBe(10 * 5);
  });

  it('the order of the history does not matter, and odd entries are ignored', () => {
    const spans: ProgressionGoalSpan[] = [
      { from: day(-7), value: 12000 },
      { from: 'not a day', value: 1 },
      { from: START, value: 10000 },
      { from: day(-14), value: 7000 },
    ];
    expect(P(day(0), { steps, stepGoal: 12000, stepGoals: spans }).bySource.steps).toBe(35);
  });

  it('streaks and achievements that depend on sleep goals do not move when the goal changes', () => {
    const nights = Array.from({ length: 35 }, (_, i) => ({ date: day(-34 + i), minutes: 460 }));
    const kept = P(day(0), { sleep: nights, sleepGoalMin: 480, sleepGoals: [{ from: START, value: 480 }] });
    const changed = P(day(0), {
      sleep: nights,
      sleepGoalMin: 540,
      sleepGoals: [
        { from: START, value: 480 },
        { from: day(0), value: 540 },
      ],
    });
    expect(kept.counts.sleepGoalNights).toBe(35);
    expect(changed.counts.sleepGoalNights).toBe(34);
    // "30 nights of good sleep" was earned before the change and stays earned on the same day.
    const at = (s: typeof kept) => earnedAchievements(s).find((a) => a.id === 'sleep_goal_30');
    expect(at(kept)).toBeTruthy();
    expect(at(changed)?.on).toBe(at(kept)?.on);
  });
});

describe('through the database: Settings changes never change past XP', () => {
  // A fixed day after the healthy floors start (XP_FLOORS_FROM), whatever the real date is.
  const T = '2027-02-15';
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${T}T12:00:00`));
  });
  afterAll(() => vi.useRealTimers());
  const d = (n: number) => addDays(T, n);
  const night = (wakeDay: DayKey, minutes: number) => {
    const wakeAt = Date.parse(`${wakeDay}T07:00:00`);
    logSleep({ bedAt: wakeAt - minutes * 60_000, wakeAt });
  };

  beforeEach(async () => {
    await freshDb();
    // An install from before 1.8, which has the 10,000-step default (1.8 installs start without one).
    withPre18Goals();
    resetProgressionCache();
    // Ten past days of 10,500 steps and 7 h 40 min nights; today has nothing yet. The goals are
    // the defaults (10,000 steps, 8 h), never changed, so they apply to every day.
    for (let i = 1; i <= 10; i++) {
      setManualSteps(d(-i), 10500);
      night(d(-i), 460);
    }
    expect(getPreferences()).toMatchObject({ step_goal: 10000, sleep_goal_min: 480 });
    expect(goalTimeline('step_goal')).toEqual([]);
  });

  it('lowering and raising either goal today leaves past XP exactly as it was', () => {
    const xp = () => getProgression(T)!.overall.xp;
    const start = getProgression(T)!;
    expect(start.bySource).toMatchObject({ steps: 50, sleep: 80 });
    const base = xp();
    for (const patch of [{ sleep_goal_min: 240 }, { sleep_goal_min: 600 }, { step_goal: 1000 }, { step_goal: 20000 }, { sleep_goal_min: 480, step_goal: 10000 }]) {
      updatePreferences(patch);
      expect(xp(), JSON.stringify(patch)).toBe(base);
    }
  });

  it('the loader passes the goal history, which Settings changes write', () => {
    updatePreferences({ sleep_goal_min: 240 });
    const s = progressionSettings();
    expect(s.sleepGoalMin).toBe(240);
    expect(s.sleepGoals).toEqual(goalTimeline('sleep_goal_min'));
    // The goal before the first change is kept for every earlier day.
    expect(s.sleepGoals).toEqual([
      { from: START, value: 480 },
      { from: T, value: 240 },
    ]);
    expect(loadProgressionData(T).sleepGoals).toEqual(s.sleepGoals);
  });

  it('a 4 h goal earns nothing for a short night today; a healthy night still counts', () => {
    updatePreferences({ sleep_goal_min: 240 });
    const before = getProgression(T)!.bySource.sleep;
    night(T, 250);
    expect(getProgression(T)!.bySource.sleep).toBe(before);
    expect(getPreferences().sleep_goal_min).toBe(240);
  });
});

describe('daily quests say where XP starts when a goal is under the floor', () => {
  const base: QuestInput = {
    training: { kind: 'none', name: null },
    steps: 3500,
    stepGoal: 3000,
    sleepMin: 250,
    sleepGoalMin: 240,
    habits: { due: 0, done: 0 },
    checkin: { done: false, regular: false },
    waterMl: 0,
    waterGoalMl: null,
    protein: 0,
    proteinTarget: null,
    xpOn: true,
    todayEvents: [],
  };
  const quest = (patch: Partial<QuestInput>, key: string) => dailyQuests({ ...base, ...patch }).find((q) => q.key === key)!;

  it('steps: the goal is reached, but no XP is shown until 5,000', () => {
    expect(quest({}, 'steps')).toMatchObject({ title: '3,000 steps', detail: '3,500 / 3,000 · XP at 5,000', done: true, reward: null });
    expect(quest({ steps: 5200 }, 'steps')).toMatchObject({ done: true, reward: '+5 XP' });
  });

  it('sleep: a 4 h goal is met by a 4 h night, with no XP until 7 h (less the grace)', () => {
    expect(quest({}, 'sleep')).toMatchObject({ title: 'Sleep 4h 00m', detail: '4h 10m last night · XP at 7h 00m', done: true, reward: null });
    expect(quest({ sleepMin: 395 }, 'sleep')).toMatchObject({ done: true, reward: '+8 XP' });
  });

  it('goals at or above the floor read exactly as before', () => {
    expect(quest({ stepGoal: 9000, steps: 4200 }, 'steps')).toMatchObject({ detail: '4,200 / 9,000', reward: '5 XP' });
    expect(quest({ sleepGoalMin: 480, sleepMin: 487 }, 'sleep')).toMatchObject({ detail: '8h 07m last night', reward: '+8 XP' });
  });
});
