/**
 * Device-local state behind the Home notices ("What's new" after an update, backup reminders).
 * Kept in the `kv` table, which is not part of backups or sync: it describes this device.
 */
import { backupReminder, snoozeUntil, type BackupReminder } from '@/core/app/backupReminder';
import { initialSeenVersion, unseenReleases, type Release } from '@/core/app/release';
import { RELEASES } from '@/data/releases';
import { db } from '@/db/driver';
import { kvDelete, kvGet, kvSet, now } from '@/db/helpers';

export const SEEN_KEY = 'app.lastSeenVersion';
export const BACKUP_AT_KEY = 'backup.lastAt';
export const BACKUP_SNOOZE_KEY = 'backup.snoozeUntil';
/** Tables that count as "data worth backing up" (and whose changes re-arm the reminder). */
export const BACKUP_DATA_TABLES = ['workout_sessions', 'food_entries', 'body_measurements', 'sleep_records', 'hydration_logs'] as const;

/**
 * Start-up (after migrations): the first time a version with release notes starts on this device,
 * record what has been "seen". `existingData` = the database existed before this start and has
 * finished onboarding (so the person was using an earlier version).
 */
export function seedSeenVersion(current: string, existingData: boolean): void {
  if (kvGet<string | null>(SEEN_KEY, null)) return;
  kvSet(SEEN_KEY, initialSeenVersion({ existingData, current }));
}

export function unseen(current: string): Release[] {
  return unseenReleases(RELEASES, kvGet<string | null>(SEEN_KEY, null), current);
}

export function markSeen(current: string): void {
  kvSet(SEEN_KEY, current);
}

export function lastBackupAt(): number | null {
  return kvGet<number | null>(BACKUP_AT_KEY, null);
}

/** A full backup was exported (or this device was restored from one made at `at`). */
export function recordBackup(at: number = now()): void {
  const prev = lastBackupAt();
  if (prev == null || at > prev) kvSet(BACKUP_AT_KEY, at);
  kvDelete(BACKUP_SNOOZE_KEY);
}

export function snoozeBackupReminder(at: number = now()): void {
  kvSet(BACKUP_SNOOZE_KEY, snoozeUntil(at));
}

export function backupDataStats(): { items: number; firstDataAt: number | null; lastDataAt: number | null } {
  const parts = BACKUP_DATA_TABLES.map((t) => `SELECT created_at, updated_at FROM ${t} WHERE deleted_at IS NULL${t === 'workout_sessions' ? ' AND ended_at IS NOT NULL' : ''}`);
  const r = db().get<{ n: number; first: number | null; last: number | null }>(
    `SELECT count(*) AS n, min(CASE WHEN created_at > 0 THEN created_at END) AS first, max(updated_at) AS last FROM (${parts.join(' UNION ALL ')})`,
  );
  return { items: r?.n ?? 0, firstDataAt: r?.first ?? null, lastDataAt: r?.last || null };
}

/** Cloud sync is on and has worked in the last week (then the cloud copy is the backup). */
export function syncLooksOn(syncEnabled: boolean, at: number = now()): boolean {
  if (!syncEnabled) return false;
  const s = kvGet<{ at: number; ok: boolean } | null>('sync.status', null);
  return !!s?.ok && at - s.at < 7 * 86_400_000;
}

export function currentBackupReminder(opts: { syncOn?: boolean; at?: number } = {}): BackupReminder {
  return backupReminder({
    now: opts.at ?? now(),
    lastBackupAt: lastBackupAt(),
    snoozedUntil: kvGet<number | null>(BACKUP_SNOOZE_KEY, null),
    syncOn: opts.syncOn,
    ...backupDataStats(),
  });
}
