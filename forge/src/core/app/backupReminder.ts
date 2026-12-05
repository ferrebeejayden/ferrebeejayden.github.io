/**
 * When to remind someone to export a backup (pure). Forge keeps data only on the device unless
 * cloud sync is on, so a lost phone or cleared browser data loses everything since the last
 * exported backup.
 *
 *  - Nothing worth backing up yet (fewer than MIN_ITEMS logged items): never.
 *  - Never backed up: once the oldest data is FIRST_AFTER_DAYS old.
 *  - Backed up before: when that backup is EVERY_DAYS old AND something changed since.
 *  - "Not now" snoozes for SNOOZE_DAYS. Cloud sync on: no reminders.
 */
export const MIN_ITEMS = 5;
export const FIRST_AFTER_DAYS = 7;
export const EVERY_DAYS = 14;
export const SNOOZE_DAYS = 7;
const DAY = 86_400_000;

export interface BackupReminderInput {
  now: number;
  lastBackupAt: number | null;
  snoozedUntil: number | null;
  /** Logged items (finished workouts, food entries, weigh-ins, sleep, water …). */
  items: number;
  /** created_at of the oldest / updated_at of the newest of those items. */
  firstDataAt: number | null;
  lastDataAt: number | null;
  syncOn?: boolean;
}

export interface BackupReminder {
  show: boolean;
  /** Whole days since the last backup (null: never backed up). */
  daysSince: number | null;
}

export function backupReminder(i: BackupReminderInput): BackupReminder {
  const daysSince = i.lastBackupAt == null ? null : Math.floor((i.now - i.lastBackupAt) / DAY);
  const no = { show: false, daysSince };
  if (i.syncOn || i.items < MIN_ITEMS || i.firstDataAt == null) return no;
  if (i.snoozedUntil != null && i.snoozedUntil > i.now) return no;
  if (i.lastBackupAt == null) return { show: i.now - i.firstDataAt >= FIRST_AFTER_DAYS * DAY, daysSince };
  const changedSince = i.lastDataAt != null && i.lastDataAt > i.lastBackupAt;
  return { show: changedSince && i.now - i.lastBackupAt >= EVERY_DAYS * DAY, daysSince };
}

export const snoozeUntil = (now: number) => now + SNOOZE_DAYS * DAY;
