/**
 * Runs schema migrations with a safety net: before an existing database is migrated, the
 * platform keeps a full copy of it (web: IndexedDB `backup:v<N>`, native: a SQLite backup
 * file). If any migration throws, the copy is put back so the database is exactly as it was
 * before the update, and a MigrationError explains what happened.
 */
import type { Db } from './driver';
import { currentVersion, MIGRATIONS, type Migration } from './migrations';

export interface MigrationHooks {
  /** Keep a copy of the database as it is now (schema `fromVersion`). Must finish before migrating. */
  backup(fromVersion: number): Promise<void> | void;
  /** Put the copy back after a failed migration. */
  restore(fromVersion: number): Promise<void> | void;
  /** Called before/after migrating (the web build pauses saving in between). */
  before?(): void;
  after?(ok: boolean): void;
}

export class MigrationError extends Error {
  readonly fromVersion: number;
  readonly failedVersion: number;
  readonly restored: boolean;
  readonly cause: unknown;
  constructor(fromVersion: number, failedVersion: number, restored: boolean, cause: unknown) {
    super(
      restored
        ? `Updating your data to the new version failed (step ${failedVersion}). Your data was restored to how it was before the update — nothing was lost.`
        : `Updating your data to the new version failed (step ${failedVersion}), and restoring the copy taken before the update also failed. Don’t clear this site’s data; download the raw database below and contact support.`,
    );
    this.name = 'MigrationError';
    this.fromVersion = fromVersion;
    this.failedVersion = failedVersion;
    this.restored = restored;
    this.cause = cause;
  }
}

export class MigrationBackupError extends Error {
  readonly cause: unknown;
  constructor(cause: unknown) {
    super('Forge needs to update your data but could not first save a safety copy (the device may be out of storage). Your data has not been changed. Free up some space and reload.');
    this.name = 'MigrationBackupError';
    this.cause = cause;
  }
}

export interface SafeMigrateResult {
  from: number;
  to: number;
  backedUp: boolean;
  /**
   * The data was saved by a NEWER version of Forge than this one (e.g. after a rollback to an
   * earlier release). Nothing is migrated or rewritten: migrations only ever add tables and
   * columns (see tests/migrationsAdditive.test.ts), so an older build can keep working with the
   * newer data, and the newer build picks up where it left off once it is deployed again.
   */
  newerThanApp: boolean;
}

/** What start-up found, for diagnostics (Install & offline, bug reports). */
let lastResult: SafeMigrateResult | null = null;
export const lastMigration = () => lastResult;

export async function migrateSafely(db: Db, hooks: MigrationHooks, migrations: readonly Migration[] = MIGRATIONS): Promise<SafeMigrateResult> {
  const from = currentVersion(db);
  const known = migrations.reduce((n, m) => Math.max(n, m.version), 0);
  if (from > known) return (lastResult = { from, to: from, backedUp: false, newerThanApp: true });
  const pending = migrations.filter((m) => m.version > from).sort((a, b) => a.version - b.version);
  if (!pending.length) return (lastResult = { from, to: from, backedUp: false, newerThanApp: false });
  // A brand-new database has nothing to protect.
  const existing = from > 0;
  if (existing) {
    try {
      await hooks.backup(from);
    } catch (e) {
      throw new MigrationBackupError(e);
    }
  }
  hooks.before?.();
  let failed = 0;
  try {
    for (const m of pending) {
      failed = m.version;
      db.tx(() => {
        m.up(db);
        db.exec(`PRAGMA user_version = ${m.version}`);
      });
    }
  } catch (e) {
    let restored = !existing;
    if (existing) {
      try {
        await hooks.restore(from);
        restored = true;
      } catch {
        restored = false;
      }
    }
    hooks.after?.(false);
    throw new MigrationError(from, failed, restored, e);
  }
  hooks.after?.(true);
  return (lastResult = { from, to: currentVersion(db), backedUp: existing, newerThanApp: false });
}
