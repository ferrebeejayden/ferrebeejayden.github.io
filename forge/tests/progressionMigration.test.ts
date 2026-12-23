/**
 * Migration v10 (Forge 1.4, progression) and the 1.3 → 1.4 upgrade rules:
 * - the achievements table and the two new columns exist, and nothing already saved changes;
 * - only a Home nobody customised in 1.3 moves to the 1.4 default (status window on top);
 * - a 1.3 backup or a synced row from a 1.3 device gets the same Home rule;
 * - progression settings parse safely, and achievements are part of backups.
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';

import { DEFAULT_PROGRESSION_PREFS, parseProgressionPrefs } from '@/core/progression/prefs';
import { setDb } from '@/db/driver';
import { isUntouched13Dashboard } from '@/db/legacy';
import { LATEST_VERSION, MIGRATIONS, migrate, SYNCED_TABLES, V12_DEFAULT_HOME } from '@/db/migrations';
import { applyRows, PORTABLE_TABLES } from '@/db/repos/backup';
import { DEFAULT_DASHBOARD, ensureSingletons, getPreferences, updatePreferences } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';

const V13_HOME = JSON.stringify(
  [
    ['steps', true, 'compact'],
    ['sleep', true, 'compact'],
    ['water', true, 'compact'],
    ['body_weight', true, 'compact'],
    ['today_workout', false, 'full'],
    ['nutrition', false, 'full'],
    ['quick_stats', false, 'full'],
    ['readiness', false, 'compact'],
    ['consistency', false, 'compact'],
    ['weight_trend', false, 'full'],
    ['goal_progress', false, 'compact'],
    ['upcoming', false, 'full'],
    ['habits', false, 'full'],
    ['prs', false, 'compact'],
    ['week_summary', false, 'compact'],
    ['coach', false, 'full'],
    ['plan_progress', false, 'full'],
    ['supplements', false, 'full'],
    ['yesterday', false, 'compact'],
    ['insight', false, 'full'],
    ['cardio', false, 'compact'],
    ['friends', false, 'full'],
  ].map(([id, visible, size]) => ({ id, visible, size })),
);

async function v9Db(prefs: Record<string, string | number | null> = {}) {
  const SQL = await initSqlJs();
  const db = createSqlJsDb(SQL);
  for (const m of [...MIGRATIONS].sort((a, b) => a.version - b.version).filter((m) => m.version <= 9)) {
    m.up(db);
    db.exec(`PRAGMA user_version = ${m.version}`);
  }
  const cols = { id: 'me', updated_at: 1000, theme: 'graphite', accent: 'theme', appearance_json: '{"density":"compact"}', ...prefs };
  db.run(`INSERT INTO preferences (${Object.keys(cols).join(',')}) VALUES (${Object.keys(cols).map(() => '?').join(',')})`, Object.values(cols));
  db.run('INSERT INTO profile (id, updated_at, display_name) VALUES (?, ?, ?)', ['me', 1000, 'Sam']);
  db.run(`INSERT INTO exercise_prefs (id, rest_sec, created_at, updated_at) VALUES ('bench-press-barbell', 150, 1000, 1000)`);
  setDb(db);
  migrate(db);
  ensureSingletons();
  return db;
}

const columns = (db: Awaited<ReturnType<typeof v9Db>>, t: string) => db.all<{ name: string }>(`PRAGMA table_info(${t})`).map((c) => c.name);

describe('migration v10', () => {
  it('adds the achievements table and the new columns without changing saved values', async () => {
    const db = await v9Db();
    expect(LATEST_VERSION).toBeGreaterThanOrEqual(10);
    expect(columns(db, 'achievements')).toEqual(expect.arrayContaining(['id', 'earned_on', 'earned_at', 'detail', 'seen_at', 'pinned_at', 'created_at', 'updated_at', 'deleted_at']));
    expect(columns(db, 'preferences')).toContain('progression_json');
    expect(columns(db, 'exercise_prefs')).toContain('video_url');
    expect(columns(db, 'equipment')).toContain('video_url');
    expect(db.get<{ rest_sec: number; video_url: string | null }>(`SELECT rest_sec, video_url FROM exercise_prefs`)).toEqual({ rest_sec: 150, video_url: null });
    const p = db.get<Record<string, unknown>>('SELECT * FROM preferences');
    expect(p).toMatchObject({ theme: 'graphite', accent: 'theme', appearance_json: '{"density":"compact"}', updated_at: 1000, progression_json: null });
    expect(getPreferences().progression).toEqual(DEFAULT_PROGRESSION_PREFS);
  });

  // v10 moves it to the 1.4 default; v12 then moves that (still untouched) to the 1.6 default.
  it('moves an untouched 1.3 Home (either form 1.3 saved) on to the current default', async () => {
    for (const home of [V13_HOME, JSON.stringify(JSON.parse(V13_HOME).slice(0, 20)), '[]']) {
      const db = await v9Db({ dashboard_json: home });
      expect(db.get<{ dashboard_json: string }>('SELECT dashboard_json FROM preferences')?.dashboard_json).toBe(V12_DEFAULT_HOME);
    }
  });

  it('keeps a Home the user arranged', async () => {
    const mine = JSON.parse(V13_HOME);
    mine[0].visible = false;
    mine[5].visible = true;
    const db = await v9Db({ dashboard_json: JSON.stringify(mine) });
    expect(db.get<{ dashboard_json: string }>('SELECT dashboard_json FROM preferences')?.dashboard_json).toBe(JSON.stringify(mine));
    expect(getPreferences().dashboard.find((w) => w.id === 'nutrition')?.visible).toBe(true);
  });

  it('is idempotent', async () => {
    const db = await v9Db({ dashboard_json: V13_HOME });
    expect(migrate(db)).toEqual({ from: LATEST_VERSION, to: LATEST_VERSION });
  });
});

describe('1.3 backups and devices', () => {
  it('gives an untouched 1.3 Home from a backup the Home its migrations give it (the 1.6 default), and keeps an arranged one', async () => {
    await v9Db();
    applyRows({ preferences: [{ id: 'me', theme: 'graphite', accent: 'theme', appearance_json: '{}', dashboard_json: V13_HOME, updated_at: Date.now() }] });
    // 1.8: the frozen 1.6 default (migration v12's copy), not the new default for new installs.
    expect(getPreferences().dashboard).toEqual(JSON.parse(V12_DEFAULT_HOME));
    expect(getPreferences().dashboard.map((w) => w.id).sort()).toEqual(DEFAULT_DASHBOARD.map((w) => w.id).sort());
    const mine = JSON.parse(V13_HOME);
    mine.reverse();
    applyRows({ preferences: [{ id: 'me', theme: 'graphite', accent: 'theme', appearance_json: '{}', dashboard_json: JSON.stringify(mine), updated_at: Date.now() + 1000 }] });
    expect(getPreferences().dashboard[0].id).toBe('friends');
  });

  it('leaves a 1.4 row alone even when its Home looks like the 1.3 default', async () => {
    await v9Db();
    applyRows({ preferences: [{ id: 'me', theme: 'graphite', accent: 'theme', appearance_json: '{}', progression_json: '{}', dashboard_json: V13_HOME, updated_at: Date.now() }] });
    expect(getPreferences().dashboard[0].id).toBe('steps');
  });

  it('backs up and restores achievements', async () => {
    expect(SYNCED_TABLES).toContain('achievements');
    expect(PORTABLE_TABLES).toContain('achievements');
    const db = await v9Db();
    applyRows({ achievements: [{ id: 'workouts_10', earned_on: '2026-11-02', earned_at: 1000, detail: null, seen_at: null, pinned_at: null, created_at: 1000, updated_at: 1000, deleted_at: null }] });
    expect(db.get<{ earned_on: string }>(`SELECT earned_on FROM achievements WHERE id = 'workouts_10'`)?.earned_on).toBe('2026-11-02');
  });
});

describe('progression settings', () => {
  it('parse safely with defaults and round-trip', async () => {
    expect(parseProgressionPrefs(null)).toEqual(DEFAULT_PROGRESSION_PREFS);
    expect(parseProgressionPrefs('{bad')).toEqual(DEFAULT_PROGRESSION_PREFS);
    expect(parseProgressionPrefs({ levels: false, statusStyle: 'expanded', future: 1 })).toMatchObject({ levels: false, statusStyle: 'expanded', mastery: true });
    const breaks = parseProgressionPrefs({
      breaks: [
        { id: 'b2', from: '2026-11-10', to: null, reason: 'injury' },
        { id: 'b1', from: '2026-10-01', to: '2026-09-01', reason: 'nope' },
        { id: '', from: '2026-10-01' },
        { id: 'b3', from: 'yesterday' },
      ],
    }).breaks;
    expect(breaks).toEqual([
      { id: 'b1', from: '2026-10-01', to: null, reason: 'other' },
      { id: 'b2', from: '2026-11-10', to: null, reason: 'injury' },
    ]);
    await v9Db();
    updatePreferences({ progression: { ...DEFAULT_PROGRESSION_PREFS, minigames: false } });
    expect(getPreferences().progression.minigames).toBe(false);
  });

  it('recognises only untouched 1.3 Homes', () => {
    expect(isUntouched13Dashboard(V13_HOME)).toBe(true);
    expect(isUntouched13Dashboard(null)).toBe(true);
    expect(isUntouched13Dashboard('nope')).toBe(false);
    const moved = JSON.parse(V13_HOME);
    [moved[0], moved[1]] = [moved[1], moved[0]];
    expect(isUntouched13Dashboard(moved)).toBe(false);
  });
});
