/**
 * Optional water and step goals (1.8): "no goal" is stored as 0. New installs start without these
 * two goals; an existing install keeps the goals it has (no migration, no rewrite), and a synced or
 * restored copy still wins over a new install's defaults. Everything that reads the goal handles
 * "no goal" without dividing by it and without counting the day as missed.
 */
import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { goalPercent, goalProgress, hasGoal, NEW_INSTALL_GOALS, NO_GOAL, STEP_GOAL_RANGE, suggestedStepGoal } from '@/core/health/goals';
import { DEFAULT_EXTRA_REMINDERS, dueReminders, recurringReminders, stepReminderText, type DueFacts } from '@/core/health/reminders';
import { db, setDb } from '@/db/driver';
import { kvGet } from '@/db/helpers';
import { goalTimeline } from '@/db/repos/goalHistory';
import { applyRows } from '@/db/repos/backup';
import { migrate, V12_DEFAULT_HOME } from '@/db/migrations';
import { DEFAULT_DASHBOARD, ensureSingletons, getPreferences, STATUS_NOTICE_KEY, updatePreferences } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';
import { dailyQuests, type QuestInput } from '@/features/home/quests';
import { showStatusNotice } from '@/features/home/progressionWidgets';
import { isDefaultLayout, matchesLayout, visibleWidgets } from '@/features/home/layout';
import { healthTiles } from '@/features/health/summary';
import { DEFAULT_PROGRESSION_PREFS } from '@/core/progression/prefs';

import { freshDb } from './helpers/db';

describe('goal helpers', () => {
  it('treat 0, null and junk as no goal and never divide by it', () => {
    expect(NO_GOAL).toBe(0);
    for (const g of [0, null, undefined, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(hasGoal(g), String(g)).toBe(false);
      expect(goalProgress(500, g), String(g)).toBeNull();
      expect(goalPercent(500, g), String(g)).toBeNull();
    }
    expect(hasGoal(2000)).toBe(true);
    expect(goalProgress(1500, 2000)).toBe(0.75);
    expect(goalPercent(1500, 2000)).toBe(75);
    // Nothing logged is not 0 %: it is no value.
    expect(goalProgress(null, 2000)).toBeNull();
  });

  it('start a first step goal from the person’s usual steps, rounded to 500 and inside the range', () => {
    expect(suggestedStepGoal(null)).toBe(7500);
    expect(suggestedStepGoal(0)).toBe(7500);
    expect(suggestedStepGoal(6240)).toBe(6000);
    expect(suggestedStepGoal(6260)).toBe(6500);
    expect(suggestedStepGoal(200)).toBe(STEP_GOAL_RANGE[0]);
    expect(suggestedStepGoal(90_000)).toBe(STEP_GOAL_RANGE[1]);
  });
});

/** A database as Forge 1.7 left it: migrated, with the preferences row 1.7 created (column defaults, the 1.6 Home). */
async function v17Db(extra: Record<string, unknown> = {}) {
  const SQL = await initSqlJs();
  const d = createSqlJsDb(SQL);
  setDb(d);
  migrate(d);
  const row = { id: 'me', theme: 'graphite', accent: 'theme', dashboard_json: V12_DEFAULT_HOME, updated_at: 1000, ...extra };
  const cols = Object.keys(row);
  d.run(`INSERT INTO preferences (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, Object.values(row) as never[]);
  ensureSingletons();
  return d;
}

describe('new installs and existing installs', () => {
  it('a new install starts with the daily-essentials Home, no water or step goal, the sleep goal, and no status notice', async () => {
    await freshDb();
    const p = getPreferences();
    expect(p).toMatchObject({ step_goal: 0, water_goal_ml: 0, sleep_goal_min: 480 });
    expect(NEW_INSTALL_GOALS).toEqual({ water_goal_ml: 0, step_goal: 0 });
    expect(goalTimeline('step_goal')).toEqual([]);
    expect(goalTimeline('water_goal_ml')).toEqual([]);
    expect(isDefaultLayout(p.dashboard)).toBe(true);
    expect(p.dashboard).toEqual(DEFAULT_DASHBOARD);
    // The Home was set up without the status window on purpose: the notice is already answered.
    expect(kvGet(STATUS_NOTICE_KEY, false)).toBe(true);
    // The default row never wins last-writer-wins against a synced or restored copy.
    expect(db().get<{ updated_at: number }>('SELECT updated_at FROM preferences')?.updated_at).toBe(0);
  });

  it('an install from 1.7 keeps its goals, its Home exactly as saved and its status notice', async () => {
    const d = await v17Db();
    const p = getPreferences();
    expect(p).toMatchObject({ step_goal: 10000, water_goal_ml: 2957, sleep_goal_min: 480 });
    expect(d.get<{ dashboard_json: string }>('SELECT dashboard_json FROM preferences')?.dashboard_json).toBe(V12_DEFAULT_HOME);
    expect(p.dashboard).toEqual(JSON.parse(V12_DEFAULT_HOME));
    expect(matchesLayout(p.dashboard, 'balanced')).toBe(true);
    expect(isDefaultLayout(p.dashboard)).toBe(false);
    expect(ids(visibleWidgets(p.dashboard))[0]).toBe('status');
    expect(kvGet(STATUS_NOTICE_KEY, null)).toBeNull();
    // Running the start-up again changes nothing.
    ensureSingletons();
    expect(d.get<{ dashboard_json: string; step_goal: number; water_goal_ml: number; updated_at: number }>('SELECT dashboard_json, step_goal, water_goal_ml, updated_at FROM preferences')).toEqual({
      dashboard_json: V12_DEFAULT_HOME,
      step_goal: 10000,
      water_goal_ml: 2957,
      updated_at: 1000,
    });
  });

  it('an install from 1.7 with its own goals and Home keeps them too', async () => {
    const mine = JSON.parse(V12_DEFAULT_HOME).reverse();
    await v17Db({ step_goal: 8000, water_goal_ml: 2500, dashboard_json: JSON.stringify(mine) });
    const p = getPreferences();
    expect(p).toMatchObject({ step_goal: 8000, water_goal_ml: 2500 });
    expect(p.dashboard).toEqual(mine);
  });

  it('a synced copy from another device wins over a new install’s defaults (goals and Home)', async () => {
    await freshDb();
    applyRows({ preferences: [{ id: 'me', theme: 'graphite', accent: 'theme', appearance_json: '{}', progression_json: '{}', nutrition_json: '{}', step_goal: 9000, water_goal_ml: 3000, dashboard_json: V12_DEFAULT_HOME, updated_at: Date.now() }] });
    const p = getPreferences();
    expect(p).toMatchObject({ step_goal: 9000, water_goal_ml: 3000 });
    expect(matchesLayout(p.dashboard, 'balanced')).toBe(true);
  });

  it('"No goal" saves 0 from today and keeps the earlier goal for earlier days', async () => {
    await v17Db();
    updatePreferences({ water_goal_ml: NO_GOAL });
    expect(getPreferences().water_goal_ml).toBe(0);
    const t = goalTimeline('water_goal_ml');
    expect(t.at(-1)?.value).toBe(0);
    expect(t[0]?.value).toBe(2957);
  });
});

const ids = (l: readonly { id: string }[]) => l.map((w) => w.id);

describe('the status notice on the default Home', () => {
  it('is not shown on the 1.8 default Home, even before it is answered', () => {
    expect(showStatusNotice({ dashboard: DEFAULT_DASHBOARD, prefs: DEFAULT_PROGRESSION_PREFS, dismissed: false })).toBe(false);
  });
});

describe('everything that reads a goal handles "no goal"', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('the Health tab tiles: no "goal 0", no progress bar, the amount only', () => {
    const p = getPreferences();
    const tiles = healthTiles(
      { steps: 6400, stepsSource: 'manual', sleepMin: null, sleepSources: [], waterMl: 750, waterSources: ['manual'], weightKg: null, trendKg: null, weightSource: null, restingHr: null, restingHrSource: null },
      p,
    );
    const steps = tiles.find((t) => t.key === 'steps')!;
    const water = tiles.find((t) => t.key === 'water')!;
    for (const t of [steps, water]) {
      expect(t.progress, t.key).toBeNull();
      expect(t.caption, t.key).not.toMatch(/goal/i);
      expect(t.accessibilityLabel, t.key).not.toMatch(/goal|NaN|Infinity/i);
    }
    expect(steps.value).toBe('6,400');
  });

  it('daily quests: no step or water quest without a goal (0 is no goal, as a new install has)', () => {
    const input: QuestInput = {
      training: { kind: 'planned', name: 'Upper A' },
      steps: 4200,
      stepGoal: 0,
      sleepMin: 487,
      sleepGoalMin: 480,
      habits: { due: 0, done: 0 },
      checkin: { done: false, regular: false },
      waterMl: 1080,
      waterGoalMl: 0,
      protein: 92,
      proteinTarget: 160,
      xpOn: true,
      todayEvents: [],
    };
    expect(dailyQuests(input).map((q) => q.key)).toEqual(['train', 'sleep', 'protein']);
    expect(dailyQuests({ ...input, stepGoal: getPreferences().step_goal, waterGoalMl: getPreferences().water_goal_ml }).map((q) => q.key)).toEqual(['train', 'sleep', 'protein']);
  });

  it('reminders: the step text names no goal, and nothing is due because a goal was missed', () => {
    expect(stepReminderText(0)).not.toMatch(/goal/i);
    expect(stepReminderText(8000)).toBe('Your goal is 8,000 steps.');
    const n = getPreferences().notifications;
    const on = { ...n, steps: { enabled: true, time: '12:00' }, water: { enabled: true, everyMin: 120, start: '09:00', end: '20:00' } };
    const calendar = recurringReminders(on, DEFAULT_EXTRA_REMINDERS, { today: '2026-12-23', quiet: null, bedtime: null, stepGoal: 0 });
    expect(calendar.find((r) => r.key === 'steps')?.body).toBe(stepReminderText(0));
    const facts: DueFacts = {
      nowMin: 13 * 60,
      weekday: 2,
      plannedWorkout: null,
      weighedInToday: true,
      lastFoodMin: 12 * 60,
      lastDrinkMin: 13 * 60,
      waterMl: 300,
      waterGoalMl: 0,
      steps: 3000,
      stepGoal: 0,
      checkedInToday: true,
      weeklyCheckinDone: true,
      bedtime: null,
      photosDueToday: false,
      backupDue: false,
    };
    const due = (f: Partial<DueFacts>) => dueReminders({ ...on, workouts: { enabled: false, time: '08:00' } }, DEFAULT_EXTRA_REMINDERS, { ...facts, ...f }).map((d) => d.key);
    // Steps logged, no goal: nothing to chase.
    expect(due({})).toEqual([]);
    // No steps yet: a nudge to log them, not a missed goal.
    expect(due({ steps: null })).toEqual(['steps']);
    // Water follows the reminder times alone (like the phone's water reminders), never a goal.
    expect(due({ lastDrinkMin: 9 * 60 })).toEqual(['water']);
    // With goals, as before.
    expect(due({ stepGoal: 10000 })).toEqual(['steps']);
    expect(due({ waterGoalMl: 2000, lastDrinkMin: 9 * 60 })).toEqual(['water']);
    expect(due({ waterGoalMl: 250, lastDrinkMin: 9 * 60 })).toEqual([]);
  });
});
