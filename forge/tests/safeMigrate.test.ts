/**
 * Migrations with a safety copy (src/db/safeMigrate.ts) wired the way the web build does it
 * (src/db/open.web.ts): backup to IndexedDB `backup:v<N>`, restore on failure.
 */
import 'fake-indexeddb/auto';

import { IDBFactory } from 'fake-indexeddb';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';

import { currentVersion, LATEST_VERSION, migrate, MIGRATIONS, type Migration } from '@/db/migrations';
import { lastMigration, MigrationBackupError, MigrationError, migrateSafely } from '@/db/safeMigrate';
import { createSqlJsDb, type SqlJsDb } from '@/db/sqljs';
import { backupKey, claimAndLoad, getBackup, openIdb, putBackup, readSnapshot, restoreSnapshot, writeSnapshot } from '@/db/webStore';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

function withData(db: SqlJsDb) {
  db.run("INSERT INTO workout_sessions (id, name, started_at, date) VALUES ('w1', 'Push', 1, '2026-11-30')");
  db.run("INSERT INTO exercise_logs (id, session_id, exercise_id, exercise_name, performed_at) VALUES ('l1', 'w1', 'bench', 'Bench Press', 1)");
  db.run("INSERT INTO sets (id, exercise_log_id, session_id, exercise_id, weight_kg, reps, performed_at) VALUES ('s1', 'l1', 'w1', 'bench', 100, 5, 1)");
  db.run("INSERT INTO food_entries (id, date, meal, name, kcal, logged_at) VALUES ('f1', '2026-11-30', 'lunch', 'Oats', 380, 1)");
}

const count = (db: SqlJsDb, t: string) => db.get<{ n: number }>(`SELECT count(*) AS n FROM ${t}`)?.n ?? 0;

/** Stored database + the same hooks open.web.ts uses. */
async function webSetup(db: SqlJsDb) {
  const d = await openIdb(new IDBFactory());
  const { epoch } = await claimAndLoad(d);
  await writeSnapshot(d, { epoch, bytes: db.raw.export(), base: null, baseGeneration: null });
  const hooks = {
    backup: async (from: number) => putBackup(d, from, db.raw.export(), `before updating from schema ${from}`),
    restore: async (from: number) => {
      const b = await getBackup(d, backupKey(from));
      if (!b) throw new Error('missing');
      await restoreSnapshot(d, epoch, b.bytes);
    },
  };
  return { d, epoch, hooks };
}

describe('migrateSafely', () => {
  it('migrates a v1 database with data to the latest schema, keeping a backup and losing nothing', async () => {
    const db = createSqlJsDb(SQL);
    migrate(db); // current schema …
    const v1 = createSqlJsDb(SQL);
    // … and a genuine v1 database for the upgrade path.
    for (const m of MIGRATIONS.filter((x) => x.version === 1)) {
      v1.tx(() => {
        m.up(v1);
        v1.exec(`PRAGMA user_version = ${m.version}`);
      });
    }
    withData(v1);
    const { d, hooks } = await webSetup(v1);
    const r = await migrateSafely(v1, hooks);
    expect(r).toEqual({ from: 1, to: LATEST_VERSION, backedUp: LATEST_VERSION > 1, newerThanApp: false });
    for (const t of ['workout_sessions', 'exercise_logs', 'sets', 'food_entries']) expect(count(v1, t)).toBe(1);
    if (LATEST_VERSION > 1) {
      const b = await getBackup(d, backupKey(1));
      expect(b?.userVersion).toBe(1);
      const copy = createSqlJsDb(SQL, b!.bytes);
      expect(currentVersion(copy)).toBe(1);
      expect(count(copy, 'sets')).toBe(1);
    }
    db.close?.();
  });

  it('restores the pre-update copy when a migration throws', async () => {
    const db = createSqlJsDb(SQL);
    migrate(db);
    withData(db);
    const { d, hooks } = await webSetup(db);
    const extra: Migration[] = [
      ...MIGRATIONS,
      { version: 900, name: 'adds a table', up: (x) => x.exec('CREATE TABLE half_done (x INTEGER)') },
      {
        version: 901,
        name: 'breaks',
        up: (x) => {
          x.exec("DELETE FROM sets WHERE id = 's1'");
          throw new Error('boom');
        },
      },
    ];
    const err = await migrateSafely(db, hooks, extra).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MigrationError);
    expect((err as MigrationError).restored).toBe(true);
    expect((err as MigrationError).failedVersion).toBe(901);
    expect((err as MigrationError).message).toMatch(/nothing was lost/);

    // What a reload sees: the database exactly as before the update.
    const stored = createSqlJsDb(SQL, await readSnapshot(d));
    expect(currentVersion(stored)).toBe(LATEST_VERSION);
    expect(stored.get("SELECT name FROM sqlite_master WHERE name = 'half_done'")).toBeUndefined();
    expect(count(stored, 'sets')).toBe(1);
    expect(count(stored, 'food_entries')).toBe(1);
  });

  it('does not touch the database when the safety copy cannot be written', async () => {
    const db = createSqlJsDb(SQL);
    migrate(db);
    withData(db);
    const extra: Migration[] = [...MIGRATIONS, { version: 900, name: 'x', up: (x) => x.exec('CREATE TABLE should_not_exist (x)') }];
    const err = await migrateSafely(
      db,
      {
        backup: () => {
          throw new DOMException('full', 'QuotaExceededError');
        },
        restore: () => {},
      },
      extra,
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MigrationBackupError);
    expect(currentVersion(db)).toBe(LATEST_VERSION);
    expect(db.get("SELECT name FROM sqlite_master WHERE name = 'should_not_exist'")).toBeUndefined();
  });

  it('skips the backup for a brand-new database and when nothing is pending', async () => {
    const calls: string[] = [];
    const hooks = { backup: () => void calls.push('backup'), restore: () => void calls.push('restore') };
    const db = createSqlJsDb(SQL);
    expect((await migrateSafely(db, hooks)).backedUp).toBe(false);
    expect(await migrateSafely(db, hooks)).toEqual({ from: LATEST_VERSION, to: LATEST_VERSION, backedUp: false, newerThanApp: false });
    expect(calls).toEqual([]);
  });

  it('rollback: an older build opens data saved by a newer one without migrating or rewriting it', async () => {
    // The data was last saved by a newer release (schema LATEST + 1, with a table and a column
    // this build has never heard of). Then the site was rolled back to the current build.
    const db = createSqlJsDb(SQL);
    migrate(db);
    withData(db);
    const newer: Migration = {
      version: LATEST_VERSION + 1,
      name: 'a future release',
      up: (d) => d.exec("CREATE TABLE future_things (id TEXT PRIMARY KEY); ALTER TABLE sets ADD COLUMN future_note TEXT NOT NULL DEFAULT ''; INSERT INTO future_things VALUES ('x');"),
    };
    await migrateSafely(db, { backup: () => {}, restore: () => {} }, [...MIGRATIONS, newer]);
    expect(currentVersion(db)).toBe(LATEST_VERSION + 1);
    const before = db.raw.export();

    const calls: string[] = [];
    const r = await migrateSafely(db, { backup: () => void calls.push('backup'), restore: () => void calls.push('restore') });
    expect(r).toEqual({ from: LATEST_VERSION + 1, to: LATEST_VERSION + 1, backedUp: false, newerThanApp: true });
    expect(calls).toEqual([]);
    expect(Buffer.from(db.raw.export()).equals(Buffer.from(before))).toBe(true); // byte-for-byte unchanged
    expect(lastMigration()?.newerThanApp).toBe(true);

    // The older build's own reads and writes still work against the newer schema.
    db.run("INSERT INTO sets (id, exercise_log_id, session_id, exercise_id, weight_kg, reps, performed_at) VALUES ('s2', 'l1', 'w1', 'bench', 100, 4, 2)");
    expect(count(db, 'sets')).toBe(2);
    expect(count(db, 'future_things')).toBe(1);
    expect(db.get<{ future_note: string }>("SELECT future_note FROM sets WHERE id = 's2'")?.future_note).toBe('');

    // Rolling forward again: the newer build finds nothing pending and keeps everything.
    const again = await migrateSafely(db, { backup: () => {}, restore: () => {} }, [...MIGRATIONS, newer]);
    expect(again).toEqual({ from: LATEST_VERSION + 1, to: LATEST_VERSION + 1, backedUp: false, newerThanApp: false });
    expect(count(db, 'sets')).toBe(2);
  });
});
