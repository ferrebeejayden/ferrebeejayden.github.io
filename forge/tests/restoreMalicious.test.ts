/**
 * Hostile and damaged backup files (AW-1, AW-3, AW-4): every case restores without throwing,
 * nothing outside the portable tables changes, bad values are refused or cleared (and counted),
 * and the screens' data functions still work afterwards, so a file can never blank Home,
 * Progress, Body weight or Report again. The same checks cover rows pulled by sync, which go
 * through the same applyRows.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));

import { normalizePriority } from '@/core/health/source';
import { db } from '@/db/driver';
import { now } from '@/db/helpers';
import { applyRows, applyRowsReport, exportBackup, parseBackup, restoreBackup, type Backup } from '@/db/repos/backup';
import { dailyWeighIns, logMeasurement } from '@/db/repos/body';
import { todaySummary } from '@/db/repos/health';
import { getExercisePrefs } from '@/db/repos/exercises';
import { getPreferences, getProfile, mergeDashboard, DEFAULT_DASHBOARD } from '@/db/repos/settings';
import { buildReport, reportText } from '@/features/reports/report';

import { freshDb } from './helpers/db';

const T = () => now();
const count = (sql: string, p: (string | number)[] = []) => db().get<{ n: number }>(sql, p)!.n;
const prefsRow = () => exportBackup().tables.preferences![0] as Record<string, unknown>;
const profileRow = () => exportBackup().tables.profile![0] as Record<string, unknown>;

/** A backup file as text, the way it arrives from the file picker. */
function file(tables: Record<string, unknown[]>, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ format: 'forge-backup', version: 1, schema: 12, exported_at: T(), tables, tombstones: [], ...extra });
}
function restoreText(text: string) {
  const b = parseBackup(text);
  if ('error' in b) throw new Error(b.error);
  return restoreBackup(b);
}
/** Everything Home, Progress, Body weight and Report read on open. */
function screensStillWork() {
  const p = getPreferences();
  expect(() => normalizePriority(p.health_priority).join(',')).not.toThrow();
  expect(Array.isArray(p.dashboard) && p.dashboard.length).toBeTruthy();
  expect(Number.isFinite(p.text_scale)).toBe(true);
  expect(() => todaySummary()).not.toThrow();
  expect(() => dailyWeighIns()).not.toThrow();
  const r = buildReport('week');
  expect(() => reportText(r, p.unit_weight, p.unit_distance)).not.toThrow();
  expect(reportText(r, p.unit_weight, p.unit_distance)).not.toMatch(/NaN|Infinity|e\+\d{3}/);
  expect(() => getProfile()).not.toThrow();
}

beforeEach(async () => {
  await freshDb();
});

describe('wrong-typed settings (AW-1)', () => {
  it('a wrong-typed health priority restores but falls back, so Home and Progress still open', () => {
    const res = restoreText(file({ preferences: [{ ...prefsRow(), health_priority_json: '"abc"', updated_at: T() }] }));
    // The value is the wrong kind for the column: it is cleared to the column default, and counted.
    expect(res.cleared).toBe(1);
    expect(getPreferences().health_priority).toEqual(['manual', 'apple_health', 'health_connect']);
    screensStillWork();
  });

  it('even if a wrong-typed value reaches the database (an older build wrote it), reading it is safe', () => {
    db().run(
      `UPDATE preferences SET health_priority_json = '"abc"', plates_json = '{}', dashboard_json = '{"a":1}', notifications_json = '[]', text_scale = 'abc', unit_weight = 'stone', accent = 'nope', theme = 'nope', week_start = 'x', ai_permissions_json = '{"training":"yes"}'`,
    );
    const p = getPreferences();
    expect(p.health_priority).toEqual(['manual', 'apple_health', 'health_connect']);
    expect(p.plates).toEqual([]);
    expect(p.dashboard).toEqual(mergeDashboard(null));
    expect(p.notifications.meals.times).toEqual(['08:00', '12:30', '18:30']);
    expect(p.text_scale).toBe(1);
    expect(p.unit_weight).toBe('lb');
    expect(p.accent).toBe('theme');
    expect(p.week_start).toBe(0);
    expect(p.ai_permissions.training).toBe(true);
    screensStillWork();
  });

  it('wrong shapes inside notification settings take each section’s default', () => {
    db().run(`UPDATE preferences SET notifications_json = ?`, [JSON.stringify({ meals: { enabled: true, times: 'noon' }, water: 'yes', progress_photos: { views: [1, 'front'] } })]);
    const n = getPreferences().notifications;
    expect(n.meals).toEqual({ enabled: true, times: ['08:00', '12:30', '18:30'] });
    expect(n.water.everyMin).toBe(120);
    expect(n.progress_photos.views).toEqual(['front']);
  });

  it('wrong-typed profile lists and an avatar pointing at a website are ignored', () => {
    db().run(`UPDATE profile SET training_days_json = '"mon"', equipment_access_json = '5', secondary_goals_json = '["fat_loss", 7, "not_a_goal"]', avatar_json = ?, height_cm = 'tall'`, [
      JSON.stringify({ kind: 'photo', photoUri: 'https://tracker.example/pixel.png' }),
    ]);
    const p = getProfile();
    expect(p.training_days).toEqual([]);
    expect(p.equipment_access).toEqual([]);
    expect(p.secondary_goals).toEqual(['fat_loss']);
    expect(p.avatar).toEqual({ kind: 'initials', photoUri: null });
    expect(p.height_cm).toBeNull();
  });

  it('text and number columns of the wrong type are cleared on restore', () => {
    const res = restoreText(file({ preferences: [{ ...prefsRow(), text_scale: 'abc', plates_json: '{}', dashboard_json: 7, updated_at: T() }] }));
    expect(res.cleared).toBe(3);
    const p = getPreferences();
    expect(p.text_scale).toBe(1);
    expect(p.plates).toEqual([]);
    expect(p.dashboard.map((w) => w.id)).toEqual(DEFAULT_DASHBOARD.map((w) => w.id));
  });
});

describe('hostile structure', () => {
  it('__proto__ keys pollute nothing, at table, row or JSON level', () => {
    const text = `{"format":"forge-backup","version":1,"schema":12,"exported_at":1,"tombstones":[],"tables":{"__proto__":{"polluted":true},"body_measurements":[{"__proto__":{"polluted":true},"id":"w1","kind":"weight","value":80,"date":"2026-12-01","measured_at":${T()},"updated_at":${T()}}],"profile":[{"id":"me","training_prefs_json":"{\\"__proto__\\":{\\"polluted\\":true},\\"style\\":\\"bodybuilding\\"}","updated_at":${T()}}]}}`;
    const b = parseBackup(text);
    if ('error' in b) throw new Error(b.error);
    restoreBackup(b);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
    expect(count('SELECT COUNT(*) n FROM body_measurements')).toBe(1);
    const stored = db().get<{ training_prefs_json: string }>('SELECT training_prefs_json FROM profile')!.training_prefs_json;
    expect(stored).not.toContain('__proto__');
    expect(getProfile().training_prefs).toEqual({ style: 'bodybuilding' });
  });

  it('unknown tables and columns are ignored, including names that look like SQL', () => {
    const b = parseBackup(
      file({
        sqlite_master: [{ id: 'x' }],
        kv: [{ id: 'k', key: 'active_workout', value: '{}' }],
        'sets; DROP TABLE sets': [{ id: 'y' }],
        body_measurements: [{ id: 'w1', kind: 'weight', value: 80, date: '2026-12-01', measured_at: T(), updated_at: T(), 'value) VALUES (1); DROP TABLE sets; --': 1, from_the_future: 'x' }],
      }),
    );
    if ('error' in b) throw new Error(b.error);
    expect(b.ignored.sort()).toEqual(['kv', 'sets; DROP TABLE sets', 'sqlite_master']);
    expect(restoreBackup(b).written).toBe(1);
    expect(count(`SELECT COUNT(*) n FROM sqlite_master WHERE name = 'sets'`)).toBe(1);
    expect(count(`SELECT COUNT(*) n FROM kv WHERE key = 'active_workout'`)).toBe(0);
  });

  it('refuses files from a future version, and damaged structure, before writing anything', () => {
    expect(parseBackup(file({}, { schema: 99 }))).toEqual({ error: 'This backup was made by a newer version of Forge. Update the app first.' });
    expect(parseBackup(file({}, { version: 2 }))).toHaveProperty('error');
    expect(parseBackup(file({}, { format: 'something-else' }))).toHaveProperty('error');
    expect(parseBackup('[1,2,3]')).toHaveProperty('error');
    expect(parseBackup('{"format":"forge-backup","tables":{"sets":"nope"}}')).toHaveProperty('error');
    expect(parseBackup('x'.repeat(10))).toHaveProperty('error');
  });

  it('deeply nested JSON is refused without overflowing the stack', () => {
    const deep = '['.repeat(5000) + ']'.repeat(5000);
    const res = restoreText(file({ preferences: [{ ...prefsRow(), dashboard_json: deep, updated_at: T() }] }));
    expect(res.cleared).toBe(1);
    expect(getPreferences().dashboard.length).toBe(DEFAULT_DASHBOARD.length);
    // A whole file nested 200,000 levels deep: either refused or reduced to nothing to restore; never a crash.
    const r = parseBackup('{"format":"forge-backup","tables":' + '{"a":'.repeat(200_000) + '1' + '}'.repeat(200_001));
    if (!('error' in r)) expect([Object.keys(r.tables), r.ignored]).toEqual([[], ['a']]);
  });

  it('huge strings: an optional note is cleared, a row whose required name is huge is skipped', () => {
    const base = { kind: 'weight', value: 80, date: '2026-12-01', measured_at: T(), updated_at: T() };
    const res = restoreText(
      file({
        body_measurements: [{ ...base, id: 'w1', notes: 'x'.repeat(200_000) }],
        gyms: [{ id: 'g1', name: 'y'.repeat(200_000), updated_at: T() }],
      }),
    );
    expect(res.written).toBe(1);
    expect(res.invalid).toBe(1);
    expect(db().get<{ notes: string | null }>('SELECT notes FROM body_measurements')!.notes).toBeNull();
    expect(count('SELECT COUNT(*) n FROM gyms')).toBe(0);
  });

  it('duplicate ids in one file make one record: the newest version wins', () => {
    const base = { id: 'w1', kind: 'weight', date: '2026-12-01', measured_at: T() };
    restoreText(file({ body_measurements: [{ ...base, value: 80, updated_at: T() - 1000 }, { ...base, value: 81, updated_at: T() }, { ...base, value: 79, updated_at: T() - 2000 }] }));
    expect(db().all('SELECT value FROM body_measurements')).toEqual([{ value: 81 }]);
  });

  it('control characters are removed from text; tabs and line breaks are kept', () => {
    restoreText(file({ gyms: [{ id: 'g1', name: 'City\u0000 Gym\u0007\u001b[31m', notes: 'Line 1\nLine 2\tend', updated_at: T() }] }));
    expect(db().get('SELECT name, notes FROM gyms')).toEqual({ name: 'City Gym[31m', notes: 'Line 1\nLine 2\tend' });
  });

  it('rows that are not objects, or have no usable id, are skipped and counted', () => {
    const res = applyRowsReport({ gyms: [null, 'text', 5, [], { name: 'no id' }, { id: '', name: 'empty id' }, { id: 'x'.repeat(200), name: 'long id' }, { id: 'ok', name: 'Fine', updated_at: T() }] as never });
    expect(res).toMatchObject({ written: 1, invalid: 7, skipped: 7 });
  });
});

describe('unsafe links (AW-3)', () => {
  it('drops javascript:, data:, http: and other non-https video links on restore', () => {
    const urls = ['javascript:alert(document.domain)', 'JAVASCRIPT:alert(1)', ' javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'http://example.com/v', 'vbscript:msgbox', 'file:///etc/passwd', 'https://youtube.com@evil.example/x', 'https://127.0.0.1/x', 'https://ex ample.com'];
    const rows = urls.map((u, i) => ({ id: `bench-press-barbell-${i}`, video_url: u, updated_at: T() }));
    const res = restoreText(file({ exercise_prefs: [...rows, { id: 'squat-barbell', video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', updated_at: T() }] }));
    expect(res.cleared).toBe(urls.length);
    expect(db().all<{ video_url: string | null }>('SELECT video_url FROM exercise_prefs WHERE video_url IS NOT NULL')).toEqual([{ video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }]);
    expect(getExercisePrefs('squat-barbell')?.video_url).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  });

  it('drops remote and script URLs in machine videos and media paths', () => {
    restoreText(
      file({
        equipment: [
          { id: 'e1', name: 'Leg press', video_url: 'javascript:alert(1)', photo_uri: 'javascript:alert(1)', updated_at: T() },
          { id: 'e2', name: 'Rack', video_url: 'https://vimeo.com/76979871', photo_uri: 'https://tracker.example/p.png', updated_at: T() },
        ],
      }),
    );
    expect(db().all('SELECT id, video_url, photo_uri FROM equipment ORDER BY id')).toEqual([
      { id: 'e1', video_url: null, photo_uri: null },
      { id: 'e2', video_url: 'https://vimeo.com/76979871', photo_uri: null },
    ]);
  });
});

describe('impossible numbers (AW-4)', () => {
  it('refuses impossible weigh-ins, sets and food, and keeps the ordinary ones', () => {
    const at = T();
    const w = (id: string, value: unknown) => ({ id, kind: 'weight', value, date: '2026-12-01', measured_at: at, updated_at: at });
    const set = (id: string, weight_kg: unknown, reps: unknown) => ({ id, exercise_log_id: 'l1', session_id: 's1', exercise_id: 'bench-press-barbell', weight_kg, reps, performed_at: at, updated_at: at });
    const food = (id: string, kcal: unknown) => ({ id, date: '2026-12-01', meal: 'lunch', name: 'Rice', kcal, logged_at: at, updated_at: at });
    const res = restoreText(
      file({
        body_measurements: [w('ok', 80), w('huge', 1e308), w('neg', -5), w('nan', 'NaN'), w('inf', 1e309), w('str', 'heavy')],
        sets: [set('ok', 100, 5), set('w-huge', 1e300, 5), set('w-str', 'heavy', 5), set('r-neg', 100, -50), set('r-nan', 100, 'NaN')],
        food_entries: [food('ok', 650), food('huge', 1e15), food('neg', -200)],
      }),
    );
    expect(res.written).toBe(3);
    expect(res.invalid).toBe(5 + 4 + 2);
    expect(db().all('SELECT id FROM body_measurements')).toEqual([{ id: 'ok' }]);
    expect(db().all('SELECT id FROM sets')).toEqual([{ id: 'ok' }]);
    expect(db().all('SELECT id FROM food_entries')).toEqual([{ id: 'ok' }]);
    screensStillWork();
  });

  it('clears an impossible optional number instead of dropping the record', () => {
    restoreText(file({ workout_sessions: [{ id: 's1', name: 'Push', started_at: T() - 3600_000, date: '2026-12-01', duration_sec: -1e9, bodyweight_kg: 1e308, updated_at: T() }] }));
    expect(db().get('SELECT id, duration_sec, bodyweight_kg FROM workout_sessions')).toEqual({ id: 's1', duration_sec: null, bodyweight_kg: null });
  });

  it('refuses rows with impossible times or dates in required columns', () => {
    const res = restoreText(
      file({
        workout_sessions: [
          { id: 'a', name: 'A', started_at: 1e300, date: '2026-12-01', updated_at: T() },
          { id: 'b', name: 'B', started_at: T(), date: 'not a date', updated_at: T() },
          { id: 'c', name: 'C', started_at: -5, date: '2026-12-01', updated_at: T() },
          { id: 'd', name: 'D', started_at: T(), date: '2026-12-01', updated_at: T() },
        ],
      }),
    );
    expect(res.invalid).toBe(3);
    expect(db().all('SELECT id FROM workout_sessions')).toEqual([{ id: 'd' }]);
  });

  it('numeric strings from hand-edited files still restore as numbers', () => {
    restoreText(file({ body_measurements: [{ id: 'w', kind: 'weight', value: '80.5', date: '2026-12-01', measured_at: String(T()), updated_at: T() }] }));
    expect(db().get<{ value: number }>('SELECT value FROM body_measurements')!.value).toBe(80.5);
  });
});

describe('sync pulls get the same checks', () => {
  it('applyRows (the function sync uses) refuses the same bad rows', () => {
    logMeasurement({ kind: 'weight', value: 80 });
    const r = applyRows({ body_measurements: [{ id: 'evil', kind: 'weight', value: 1e308, date: '2026-12-01', measured_at: T(), updated_at: T() }] as never });
    expect(r).toEqual({ written: 0, skipped: 1 });
    expect(dailyWeighIns().map((w) => w.kg)).toEqual([80]);
  });

  it('a restored settings row never turns on the assistant or sync', () => {
    restoreText(file({ preferences: [{ ...prefsRow(), ai_enabled: 1, sync_enabled: 1, updated_at: T() }], profile: [{ ...profileRow(), updated_at: T() }] }));
    expect(getPreferences()).toMatchObject({ ai_enabled: false, sync_enabled: false });
  });
});

describe('the restored data is the data that was exported', () => {
  it('a normal backup round-trips with nothing cleared or refused', () => {
    logMeasurement({ kind: 'weight', value: 80 });
    const b = parseBackup(JSON.stringify(exportBackup())) as Backup;
    const res = restoreBackup(b);
    expect(res).toMatchObject({ invalid: 0, cleared: 0 });
  });
});
