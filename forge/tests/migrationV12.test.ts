/**
 * Migration v12 (Forge 1.6) and goal history:
 * - the six new tables and the new columns exist, and nothing already saved changes;
 * - each current goal is seeded as the goal for every earlier day (updated_at 0);
 * - changing a goal applies from today on, and past days keep the goal they had;
 * - a goal changed on a fresh install (no seed) keeps the old value for earlier days;
 * - the new tables are part of backups and sync, and a 1.5 backup restores without them;
 * - an untouched 1.4/1.5 Home moves to the 1.6 default; an arranged Home is kept exactly.
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';

import { addDays, today } from '@/core/dates';
import { setDb } from '@/db/driver';
import { GOAL_HISTORY_START, LATEST_VERSION, MIGRATIONS, migrate, SYNCED_TABLES, V10_DEFAULT_HOME, V12_DEFAULT_HOME } from '@/db/migrations';
import { applyRows, PORTABLE_TABLES } from '@/db/repos/backup';
import { goalAt, goalOn, goalTimeline, recordGoalChange } from '@/db/repos/goalHistory';
import { ensureSingletons, getPreferences, updatePreferences } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';

const NEW_TABLES = ['goal_history', 'routine_blocks', 'bookmarks', 'nutrition_days', 'food_prices', 'pantry_items'];

async function dbAt(version: number) {
  const SQL = await initSqlJs();
  const db = createSqlJsDb(SQL);
  for (const m of [...MIGRATIONS].sort((a, b) => a.version - b.version).filter((m) => m.version <= version)) {
    m.up(db);
    db.exec(`PRAGMA user_version = ${m.version}`);
  }
  setDb(db);
  return db;
}

async function v11WithPrefs() {
  const db = await dbAt(11);
  db.run(`INSERT INTO preferences (id, created_at, updated_at, step_goal, sleep_goal_min, water_goal_ml, dashboard_json) VALUES ('me', 500, 1000, 9000, 450, 2600, '[{"id":"steps","visible":true,"size":"compact"}]')`);
  db.run(`INSERT INTO profile (id, updated_at, display_name, current_sessions_per_week) VALUES ('me', 1000, 'Sam', 3)`);
  db.run(`INSERT INTO nutrition_targets (id, created_at, updated_at, effective_from, day_type, kcal, protein, carbs, fat, fiber, source) VALUES ('t1', 1000, 1000, '2026-01-01', 'all', 2500, 160, 280, 80, 35, 'custom')`);
  return db;
}

describe('migration v12', () => {
  it('is the latest version and adds the new tables and columns', async () => {
    expect(LATEST_VERSION).toBeGreaterThanOrEqual(12);
    const db = await v11WithPrefs();
    migrate(db);
    const tables = new Set(db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name));
    for (const t of NEW_TABLES) expect(tables.has(t), t).toBe(true);
    const cols = (t: string) => new Set(db.all<{ name: string }>(`PRAGMA table_info(${t})`).map((c) => c.name));
    expect(cols('profile').has('current_activity_json')).toBe(true);
    for (const c of ['nutrition_json', 'water_containers_json', 'health_visible_json', 'time_format', 'measurement_kinds_json', 'meal_planner_json']) expect(cols('preferences').has(c), c).toBe(true);
    for (const c of ['weekday', 'basis_json', 'extras_json']) expect(cols('nutrition_targets').has(c), c).toBe(true);
    expect(cols('scheduled_workouts').has('gym_id')).toBe(true);
    expect(cols('program_days').has('gym_id')).toBe(true);
    expect(cols('workout_templates').has('warmup_block_id')).toBe(true);
  });

  it('keeps everything already saved, including updated_at', async () => {
    const db = await v11WithPrefs();
    migrate(db);
    const p = db.get<Record<string, unknown>>("SELECT * FROM preferences WHERE id = 'me'")!;
    expect(p.updated_at).toBe(1000);
    expect(p.step_goal).toBe(9000);
    expect(p.dashboard_json).toBe('[{"id":"steps","visible":true,"size":"compact"}]');
    expect(p.nutrition_json).toBeNull();
    const t = db.get<Record<string, unknown>>("SELECT * FROM nutrition_targets WHERE id = 't1'")!;
    expect([t.kcal, t.updated_at, t.weekday]).toEqual([2500, 1000, null]);
    expect(db.get<Record<string, unknown>>("SELECT current_sessions_per_week AS n, current_activity_json AS a FROM profile")).toEqual({ n: 3, a: null });
  });

  it('seeds each current goal as the goal for every earlier day', async () => {
    const db = await v11WithPrefs();
    migrate(db);
    const rows = db.all<{ id: string; metric: string; value: number; effective_from: string; updated_at: number }>('SELECT id, metric, value, effective_from, updated_at FROM goal_history ORDER BY metric');
    expect(rows).toEqual([
      { id: `goal:sleep_goal_min:${GOAL_HISTORY_START}`, metric: 'sleep_goal_min', value: 450, effective_from: GOAL_HISTORY_START, updated_at: 0 },
      { id: `goal:step_goal:${GOAL_HISTORY_START}`, metric: 'step_goal', value: 9000, effective_from: GOAL_HISTORY_START, updated_at: 0 },
      { id: `goal:water_goal_ml:${GOAL_HISTORY_START}`, metric: 'water_goal_ml', value: 2600, effective_from: GOAL_HISTORY_START, updated_at: 0 },
    ]);
    // Running it again (a retried upgrade) adds nothing.
    MIGRATIONS.find((m) => m.version === 12)!.up(db);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM goal_history')!.n).toBe(3);
  });

  it('applies a goal change from today on and leaves earlier days alone', async () => {
    const db = await v11WithPrefs();
    migrate(db);
    ensureSingletons();
    const yesterday = addDays(today(), -1);
    updatePreferences({ sleep_goal_min: 240 });
    expect(getPreferences().sleep_goal_min).toBe(240);
    expect(goalOn('sleep_goal_min', yesterday)).toBe(450);
    expect(goalOn('sleep_goal_min', today())).toBe(240);
    expect(goalOn('sleep_goal_min', addDays(today(), 30))).toBe(240);
    // Two changes on one day leave one row: the last value.
    updatePreferences({ sleep_goal_min: 480 });
    expect(goalTimeline('sleep_goal_min')).toEqual([
      { from: GOAL_HISTORY_START, value: 450 },
      { from: today(), value: 480 },
    ]);
    // Unchanged values and other settings record nothing.
    updatePreferences({ step_goal: 9000, week_start: 6 });
    expect(goalTimeline('step_goal')).toHaveLength(1);
  });

  it('keeps the old goal for earlier days when nothing was seeded (fresh install)', async () => {
    const db = await dbAt(12);
    ensureSingletons();
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM goal_history')!.n).toBe(0);
    const before = getPreferences().step_goal;
    expect(goalOn('step_goal', '2020-01-01')).toBe(before);
    updatePreferences({ step_goal: before + 2000 });
    expect(goalOn('step_goal', '2020-01-01')).toBe(before);
    expect(goalOn('step_goal', today())).toBe(before + 2000);
  });

  it('records a change dated in the past only from that day', async () => {
    await dbAt(12);
    ensureSingletons();
    recordGoalChange('water_goal_ml', 3000, 2000, '2026-03-10');
    const tl = goalTimeline('water_goal_ml');
    expect(goalAt(tl, '2026-03-09', 9999)).toBe(2000);
    expect(goalAt(tl, '2026-03-10', 9999)).toBe(3000);
  });

  it('goalAt falls back to the current goal when history starts later', () => {
    expect(goalAt([], '2026-01-01', 8000)).toBe(8000);
    expect(goalAt([{ from: '2026-05-01', value: 10000 }], '2026-04-30', 8000)).toBe(8000);
    expect(goalAt([{ from: '2026-05-01', value: 10000 }], '2026-05-01', 8000)).toBe(10000);
  });

  it('includes the new tables in sync and backups', () => {
    for (const t of NEW_TABLES) {
      expect(SYNCED_TABLES as readonly string[]).toContain(t);
      expect(PORTABLE_TABLES as readonly string[]).toContain(t);
    }
  });

  it('restores new-table rows and ignores them in a backup without them', async () => {
    await dbAt(12);
    ensureSingletons();
    const r = applyRows({
      bookmarks: [{ id: 'b1', kind: 'premade_plan', ref_id: 'ppl', collection: null, position: 0, created_at: 1, updated_at: 1 } as never],
      nutrition_days: [{ id: '2026-05-01', date: '2026-05-01', status: 'complete', created_at: 1, updated_at: 1 } as never],
    });
    expect(r.written).toBe(2);
    // A 1.5 backup has none of these tables: nothing to write, nothing fails.
    expect(applyRows({ goals: [] }).written).toBe(0);
  });
});

describe('migration v12: Home', () => {
  type W = { id: string; visible: boolean; size: 'compact' | 'full' };
  // What 1.5 saved for an untouched Home: the 1.4 default, written out with every 1.4 widget.
  const V15_HOME: W[] = [
    ...(JSON.parse(V10_DEFAULT_HOME) as W[]),
    ...['avatar', 'attr_strength', 'attr_endurance', 'attr_consistency', 'attr_mobility', 'attr_recovery'].map((id) => ({ id, visible: false, size: 'compact' as const })),
    ...['exercise_ranks', 'achievements'].map((id) => ({ id, visible: false, size: 'full' as const })),
  ];
  const visible = (l: W[]) => l.filter((w) => w.visible).map((w) => w.id);

  async function homeAfter(home: W[]) {
    const db = await dbAt(11);
    db.run(`INSERT INTO preferences (id, created_at, updated_at, dashboard_json) VALUES ('me', 500, 1000, ?)`, [JSON.stringify(home)]);
    migrate(db);
    return db.get<{ dashboard_json: string }>("SELECT dashboard_json FROM preferences WHERE id = 'me'")!.dashboard_json;
  }

  it('moves an untouched 1.4/1.5 Home to the 1.6 default, whatever order the hidden widgets are in', async () => {
    expect(visible(JSON.parse(V12_DEFAULT_HOME))).toEqual(['status', 'today_workout', 'quests', 'nutrition', 'body_weight', 'consistency']);
    expect(await homeAfter(V15_HOME)).toBe(V12_DEFAULT_HOME);
    const hiddenShuffled = [...V15_HOME.filter((w) => w.visible), ...V15_HOME.filter((w) => !w.visible).reverse()];
    expect(await homeAfter(hiddenShuffled)).toBe(V12_DEFAULT_HOME);
  });

  it('also moves the untouched Home that Forge itself gave today’s workout when a plan was activated', async () => {
    const withToday = V15_HOME.map((w) => (w.id === 'today_workout' ? { ...w, visible: true } : w));
    const ordered = [withToday[0], withToday.find((w) => w.id === 'today_workout')!, ...withToday.filter((w, i) => i > 0 && w.id !== 'today_workout')];
    expect(visible(ordered)).toEqual(['status', 'today_workout', 'steps', 'sleep', 'water', 'body_weight']);
    expect(await homeAfter(ordered)).toBe(V12_DEFAULT_HOME);
  });

  it('keeps an arranged Home exactly: moved, resized, added or removed widgets', async () => {
    const moved = [V15_HOME[1], V15_HOME[0], ...V15_HOME.slice(2)];
    const resized = V15_HOME.map((w) => (w.id === 'steps' ? { ...w, size: 'full' as const } : w));
    const added = V15_HOME.map((w) => (w.id === 'habits' ? { ...w, visible: true } : w));
    const removed = V15_HOME.map((w) => (w.id === 'water' ? { ...w, visible: false } : w));
    for (const home of [moved, resized, added, removed]) expect(await homeAfter(home)).toBe(JSON.stringify(home));
  });

  it('restoring a 1.5 backup does the same: an untouched Home becomes the 1.6 default, an arranged one is kept', async () => {
    const restoredHome = async (home: W[]) => {
      await dbAt(12);
      ensureSingletons();
      // A 1.5 preferences row: progression_json but none of the 1.6 settings columns. Newer than the local row, so it is written.
      applyRows({ preferences: [{ id: 'me', created_at: 1, updated_at: Date.now(), appearance_json: '{}', progression_json: null, dashboard_json: JSON.stringify(home) } as never] });
      return getPreferences().dashboard.filter((w) => w.visible).map((w) => w.id);
    };
    expect(await restoredHome(V15_HOME)).toEqual(['status', 'today_workout', 'quests', 'nutrition', 'body_weight', 'consistency']);
    const arranged = [V15_HOME[2], V15_HOME[0], V15_HOME[1], ...V15_HOME.slice(3)];
    expect(await restoredHome(arranged)).toEqual(['sleep', 'status', 'steps', 'water', 'body_weight']);
  });
});

