/**
 * Restore modes (AW-2): merge (default), replace everything with an undo copy, selective import
 * by category, duplicate detection and the preview. Expected numbers are counted from the
 * fixtures each test builds, never taken from the code under test.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/db/driver';
import { now } from '@/db/helpers';
import { exportBackup, parseBackup, previewRestore, restoreBackup, type Backup, type CategoryPreview } from '@/db/repos/backup';
import { logMeasurement } from '@/db/repos/body';
import { EXERCISE_LIBRARY_VERSION, EXERCISES } from '@/data/exercises';
import { invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { quickAdd } from '@/db/repos/nutrition/entries';
import { getPreferences, getProfile, updatePreferences, updateProfile } from '@/db/repos/settings';
import { changedSince, checkSnapshotSpace, forgetSnapshot, MAX_SNAPSHOT_CHARS, memorySnapshotStore, restoreWithUndo, snapshotInfo, undoRestore } from '@/features/settings/restoreSafety';

import { freshDb } from './helpers/db';

const count = (table: string, where = 'deleted_at IS NULL') => db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)!.n;
const weights = () =>
  db()
    .all<{ value: number }>("SELECT value FROM body_measurements WHERE kind = 'weight' AND deleted_at IS NULL ORDER BY value")
    .map((r) => r.value);
const foods = () =>
  db()
    .all<{ name: string }>('SELECT name FROM food_entries WHERE deleted_at IS NULL ORDER BY name')
    .map((r) => r.name);
const cat = (p: { categories: CategoryPreview[] }, c: CategoryPreview['category']) => p.categories.find((x) => x.category === c)!;

function insertSession(id: string, startedAt: number, name: string) {
  const t = now();
  const ex = db().get<{ id: string; name: string }>('SELECT id, name FROM exercises LIMIT 1')!;
  db().run(`INSERT INTO workout_sessions (id, name, date, started_at, ended_at, created_at, updated_at) VALUES (?, ?, '2026-12-01', ?, ?, ?, ?)`, [id, name, startedAt, startedAt + 3_600_000, t, t]);
  db().run(`INSERT INTO exercise_logs (id, session_id, exercise_id, exercise_name, performed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, [`${id}-log`, id, ex.id, ex.name, startedAt, t, t]);
  db().run(`INSERT INTO sets (id, exercise_log_id, session_id, exercise_id, weight_kg, reps, performed_at, created_at, updated_at) VALUES (?, ?, ?, ?, 60, 8, ?, ?, ?)`, [`${id}-set`, `${id}-log`, id, ex.id, startedAt, t, t]);
}

/** The file: made on "another device" (a fresh database), then this device gets its own data. */
async function otherDeviceFile(): Promise<Backup> {
  updateProfile({ display_name: 'From file' });
  logMeasurement({ kind: 'weight', value: 81, at: Date.UTC(2026, 11, 1, 7) });
  quickAdd({ date: '2026-12-01', meal: 'breakfast', name: 'Oats', kcal: 350 });
  quickAdd({ date: '2026-12-01', meal: 'lunch', name: 'Soup', kcal: 200 });
  insertSession('file-session', Date.UTC(2026, 11, 1, 17), 'Push A');
  const b = parseBackup(JSON.stringify(exportBackup()));
  if ('error' in b) throw new Error(b.error);
  await fresh();
  return b;
}

async function fresh() {
  await freshDb();
  invalidateExerciseIndex();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
}

beforeEach(fresh);

describe('preview', () => {
  it('counts per category without writing anything, and finds the same food logged under another id', async () => {
    const b = await otherDeviceFile();
    logMeasurement({ kind: 'weight', value: 79 });
    // The same breakfast, logged on this device in the same minute under its own id.
    const oats = b.tables.food_entries!.find((r) => r.name === 'Oats')!;
    db().run(
      `INSERT INTO food_entries (id, date, meal, name, quantity, unit, kcal, protein, carbs, fat, fiber, source, is_estimate, logged_at, created_at, updated_at) VALUES ('mine', '2026-12-01', 'breakfast', 'Oats', 1, 'serving', 350, 0, 0, 0, 0, 'quick', 0, ?, 1, 1)`,
      [oats.logged_at as number],
    );
    const before = { weights: weights(), foods: foods() };
    const p = previewRestore(b);
    expect(p.mode).toBe('merge');
    // Body: one weigh-in in the file, new here.
    expect(cat(p, 'body')).toMatchObject({ inFile: 1, add: 1, update: 0, keep: 0, duplicates: 0, invalid: 0 });
    // Nutrition: Oats is a duplicate, Soup is new.
    expect(cat(p, 'nutrition')).toMatchObject({ inFile: 2, add: 1, duplicates: 1 });
    expect(p.duplicates.counts.food_entries).toBe(1);
    expect(p.duplicates.examples).toContain('Oats on 2026-12-01');
    // Training: one workout, one exercise log, one set.
    expect(cat(p, 'training').add).toBeGreaterThanOrEqual(3);
    expect({ weights: weights(), foods: foods() }).toEqual(before); // nothing written

    const r = restoreBackup(b);
    expect(r.duplicates).toBe(1);
    expect(weights()).toEqual([79, 81]);
    expect(foods()).toEqual(['Oats', 'Soup']); // Oats once
  });

  it('says when this device is newer: newer wins and the file’s version is kept out', async () => {
    const b = await otherDeviceFile();
    updateProfile({ display_name: 'Mine' });
    db().run('UPDATE profile SET updated_at = ?', [now() + 60_000]);
    const p = previewRestore(b);
    expect(p.newer.tables).toContain('profile');
    expect(cat(p, 'settings').keep).toBeGreaterThanOrEqual(1);
    restoreBackup(b);
    expect(getProfile().display_name).toBe('Mine');
  });

  it('a workout already on this device under another id is skipped with its sets', async () => {
    const b = await otherDeviceFile();
    insertSession('my-session', Date.UTC(2026, 11, 1, 17) + 400, 'push a'); // same second, same name
    const p = previewRestore(b);
    expect(p.duplicates.counts.workout_sessions).toBe(1);
    expect(p.duplicates.examples).toContain('Workout “Push A” on 2026-12-01');
    restoreBackup(b);
    expect(count('workout_sessions')).toBe(1);
    expect(count('sets')).toBe(1);
    expect(count('exercise_logs')).toBe(1);
  });

  it('replace preview counts what this device loses', async () => {
    const b = await otherDeviceFile();
    logMeasurement({ kind: 'weight', value: 79 });
    logMeasurement({ kind: 'weight', value: 78 });
    quickAdd({ date: '2026-12-02', meal: 'dinner', name: 'Rice', kcal: 400 });
    const p = previewRestore(b, { mode: 'replace' });
    expect(cat(p, 'body').remove).toBe(2);
    expect(cat(p, 'nutrition').remove).toBe(1);
    expect(cat(p, 'body').add).toBe(1);
    expect(p.newer.rows).toBe(0);
  });
});

describe('selective import', () => {
  it('restores only the chosen categories', async () => {
    const b = await otherDeviceFile();
    const p = previewRestore(b, { categories: ['nutrition'] });
    expect(cat(p, 'body').inFile).toBe(0);
    expect(cat(p, 'nutrition').add).toBe(2);
    const r = restoreBackup(b, { categories: ['nutrition'] });
    expect(foods()).toEqual(['Oats', 'Soup']);
    expect(weights()).toEqual([]);
    expect(count('workout_sessions')).toBe(0);
    expect(getProfile().display_name).toBeNull();
    expect(r.written).toBe(2);
  });

  it('settings only: profile comes back, logs do not', async () => {
    const b = await otherDeviceFile();
    restoreBackup(b, { categories: ['settings'] });
    expect(getProfile().display_name).toBe('From file');
    expect(foods()).toEqual([]);
  });
});

describe('replace everything', () => {
  it('removes what is not in the file and keeps this device’s sync and assistant choices', async () => {
    const b = await otherDeviceFile();
    logMeasurement({ kind: 'weight', value: 79 });
    quickAdd({ date: '2026-12-02', meal: 'dinner', name: 'Rice', kcal: 400 });
    updatePreferences({ sync_enabled: true, ai_enabled: true });
    restoreBackup(b, { mode: 'replace' });
    expect(weights()).toEqual([81]);
    expect(foods()).toEqual(['Oats', 'Soup']);
    expect(getProfile().display_name).toBe('From file');
    expect(getPreferences()).toMatchObject({ sync_enabled: true, ai_enabled: true });
    expect(count('exercises', 'is_builtin = 1')).toBeGreaterThan(100); // the library stays
  });

  it('is all or nothing: a failure part-way changes nothing', async () => {
    const b = await otherDeviceFile();
    logMeasurement({ kind: 'weight', value: 79 });
    b.tombstones.push({ table_name: 'food_entries', row_id: 'deleted-elsewhere', deleted_at: 1 });
    const d = db();
    const run = d.run;
    d.run = (sql, params) => {
      // Rows that break a constraint are skipped one by one, so fail on the last step instead:
      // recording the file's deletions, after this device was cleared and the rows were written.
      if (/INTO tombstones/.test(sql)) throw new Error('disk full');
      return run.call(d, sql, params);
    };
    try {
      expect(() => restoreBackup(b, { mode: 'replace' })).toThrow('disk full');
    } finally {
      d.run = run;
    }
    expect(weights()).toEqual([79]);
    expect(getProfile().display_name).toBeNull();
  });
});

describe('undo restore', () => {
  it('replace saves a copy first and undo puts everything back', async () => {
    const b = await otherDeviceFile();
    logMeasurement({ kind: 'weight', value: 79 });
    quickAdd({ date: '2026-12-02', meal: 'dinner', name: 'Rice', kcal: 400 });
    updateProfile({ display_name: 'Me' });
    const store = memorySnapshotStore(10 * 1024 ** 3);
    const out = await restoreWithUndo(b, { mode: 'replace', file: 'old.json', store, restorePhotos: async () => ['p1', 'p2'] });
    expect(out).toMatchObject({ ok: true, undo: true, photos: 2 });
    expect(weights()).toEqual([81]);
    expect(snapshotInfo()).toMatchObject({ mode: 'replace', file: 'old.json', photoIds: ['p1', 'p2'] });
    expect(store.text).not.toBeNull();

    // Something added after the restore is counted, so the undo warning can say so.
    const restoredAt = snapshotInfo()!.at;
    quickAdd({ date: '2026-12-03', meal: 'lunch', name: 'Pasta', kcal: 600 });
    db().run("UPDATE food_entries SET updated_at = ? WHERE name = 'Pasta'", [restoredAt + 1]);
    expect(changedSince(restoredAt)).toBe(1);

    const removed: string[] = [];
    const u = await undoRestore(store, (id) => removed.push(id));
    expect(u.ok).toBe(true);
    expect(weights()).toEqual([79]);
    expect(foods()).toEqual(['Rice']);
    expect(getProfile().display_name).toBe('Me');
    expect(removed).toEqual(['p1', 'p2']);
    expect(snapshotInfo()).toBeNull();
    expect(store.text).toBeNull();
    expect((await undoRestore(store)).ok).toBe(false);
  });

  it('undo after a merge removes what the merge added', async () => {
    const b = await otherDeviceFile();
    logMeasurement({ kind: 'weight', value: 79 });
    const store = memorySnapshotStore();
    await restoreWithUndo(b, { mode: 'merge', file: 'b.json', store });
    expect(weights()).toEqual([79, 81]);
    await undoRestore(store);
    expect(weights()).toEqual([79]);
  });

  it('replace never runs without a copy; a merge only when the user agrees', async () => {
    const b = await otherDeviceFile();
    logMeasurement({ kind: 'weight', value: 79 });
    const full = memorySnapshotStore(1024); // 1 KB free
    expect(await restoreWithUndo(b, { mode: 'replace', file: 'b.json', store: full })).toMatchObject({ ok: false, reason: 'no-space' });
    expect(weights()).toEqual([79]);
    expect(await restoreWithUndo(b, { mode: 'merge', file: 'b.json', store: full })).toMatchObject({ ok: false, reason: 'no-space' });
    expect(weights()).toEqual([79]);
    const r = await restoreWithUndo(b, { mode: 'merge', file: 'b.json', store: full, withoutUndo: true });
    expect(r).toMatchObject({ ok: true, undo: false });
    expect(weights()).toEqual([79, 81]);
    expect(snapshotInfo()).toBeNull();
  });

  it('a copy that fails to save stops the restore', async () => {
    const b = await otherDeviceFile();
    const broken = { ...memorySnapshotStore(), save: async () => Promise.reject(new Error('quota')) };
    expect(await restoreWithUndo(b, { mode: 'replace', file: 'b.json', store: broken })).toMatchObject({ ok: false, reason: 'save-failed' });
    expect(weights()).toEqual([]);
  });

  it('checks the size of the copy', async () => {
    const store = memorySnapshotStore(null);
    expect(await checkSnapshotSpace(MAX_SNAPSHOT_CHARS + 1, store)).toMatchObject({ ok: false, reason: 'too-large' });
    expect(await checkSnapshotSpace(1000, store)).toEqual({ ok: true });
    // 10 MB of text needs about 20 MB plus 20 MB spare.
    expect(await checkSnapshotSpace(10_000_000, memorySnapshotStore(30 * 1024 * 1024))).toMatchObject({ ok: false, reason: 'no-space' });
    expect(await checkSnapshotSpace(10_000_000, memorySnapshotStore(45 * 1024 * 1024))).toEqual({ ok: true });
  });

  it('only the latest copy is kept, and keeping the restored data deletes it', async () => {
    const b = await otherDeviceFile();
    const store = memorySnapshotStore();
    await restoreWithUndo(b, { mode: 'merge', file: 'one.json', store });
    const first = store.text;
    await restoreWithUndo(b, { mode: 'merge', file: 'two.json', store });
    expect(store.text).not.toBe(first);
    expect(snapshotInfo()!.file).toBe('two.json');
    await forgetSnapshot(store);
    expect(snapshotInfo()).toBeNull();
    expect(store.text).toBeNull();
  });

  it('a damaged undo record reads as nothing to undo', () => {
    db().run("INSERT INTO kv (key, value, updated_at) VALUES ('restore.snapshot', '\"x\"', 1)");
    expect(snapshotInfo()).toBeNull();
    db().run("UPDATE kv SET value = '{\"at\":5,\"mode\":\"evil\",\"categories\":[\"__proto__\"],\"photoIds\":\"x\"}' WHERE key = 'restore.snapshot'");
    expect(snapshotInfo()).toEqual({ at: 5, mode: 'merge', categories: [], file: 'backup', chars: 0, photoIds: [] });
  });
});
