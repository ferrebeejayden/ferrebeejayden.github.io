/**
 * Which account the data on this device belongs to.
 *
 * Forge keeps one local database per browser (or app install). The first account that signs in
 * on a device becomes its owner (kv `account.owner`, never synced); from then on only that account
 * syncs here, so one person's data can never be pushed into someone else's account. To use a
 * different account on the same device, the owner's data is removed from it first (after checking
 * it has reached the cloud), which also clears the owner.
 *
 * Linking an account to a device that already has data (the guest who creates an account, or a
 * second device) is decided once, when signing in:
 *   fresh   — nothing on this device yet: download the account's data;
 *   move    — data here, empty account: upload this device's data into the account;
 *   choose  — data on both: combine them (nothing is lost; for one-per-day items the newest wins)
 *             or replace this device's data with the account's (an undo copy is kept);
 *   same    — this device already belongs to the account;
 *   other   — this device belongs to another account: refuse until that data is removed.
 */
import { db } from '@/db/driver';
import { kvDelete, kvGet, kvSet, now } from '@/db/helpers';
import { BACKUP_FORMAT, BACKUP_VERSION, PORTABLE_TABLES, type Backup } from '@/db/repos/backup';
import { LATEST_VERSION } from '@/db/migrations';
import { getProfile, updatePreferences } from '@/db/repos/settings';
import { restoreWithUndo } from '@/features/settings/restoreSafety';
import { snapshotStore } from '@/features/settings/snapshotStore';
import { wipeDevice } from '@/features/settings/wipeDevice';
import { cancelSync, FIRST_DOWNLOAD_KEY } from '@/services/sync';
import { supabase } from '@/services/supabase';

export interface Owner {
  id: string;
  email: string;
  linkedAt: number;
}

export const OWNER_KEY = 'account.owner';
export const CURSOR_KEY = 'sync.cursor';

export const getOwner = (): Owner | null => kvGet<Owner | null>(OWNER_KEY, null);

export function setOwner(user: { id: string; email: string }): void {
  const prev = getOwner();
  kvSet(OWNER_KEY, { id: user.id, email: user.email, linkedAt: prev?.id === user.id ? prev.linkedAt : now() } satisfies Owner);
}

/** Keeps the email shown for the owner current after an email change. */
export function refreshOwnerEmail(user: { id: string; email: string }): void {
  const o = getOwner();
  if (o && o.id === user.id && o.email !== user.email) kvSet(OWNER_KEY, { ...o, email: user.email });
}

export function clearOwner(): void {
  kvDelete(OWNER_KEY);
  kvSet(CURSOR_KEY, null);
  kvSet(FIRST_DOWNLOAD_KEY, null);
}

/** True while this device is waiting for its first full download of the owner's data. */
export function firstDownloadPending(): boolean {
  const p = kvGet<{ userId: string } | null>(FIRST_DOWNLOAD_KEY, null);
  return !!p && p.userId === getOwner()?.id;
}

/** Tables whose rows are settings rather than things the person logged or made. */
const SETTINGS_TABLES = new Set(['profile', 'preferences']);

/**
 * True when the person has made or logged anything on this device. Defaults created on first run
 * carry updated_at 0, so a fresh device has none.
 */
export function hasLocalData(): boolean {
  if (getProfile().onboarded_at) return true;
  for (const t of PORTABLE_TABLES) {
    if (SETTINGS_TABLES.has(t)) continue;
    const where = t === 'exercises' ? 'is_builtin = 0 AND updated_at > 0' : 'updated_at > 0';
    if (db().get(`SELECT 1 AS x FROM ${t} WHERE ${where} LIMIT 1`)) return true;
  }
  return false;
}

/** Changes on this device the cloud doesn't have yet (counted up to `limit`). */
export function pendingChanges(limit = 1000): number {
  const since = kvGet<{ pushedAt?: number } | null>(CURSOR_KEY, null)?.pushedAt ?? 0;
  let n = 0;
  for (const t of PORTABLE_TABLES) {
    if (n >= limit) break;
    const where = t === 'exercises' ? 'is_builtin = 0 AND updated_at > ?' : 'updated_at > ?';
    n += db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM ${t} WHERE ${where} LIMIT ?)`, [since, limit - n])?.n ?? 0;
  }
  if (n < limit) n += db().get<{ n: number }>('SELECT COUNT(*) AS n FROM (SELECT 1 FROM tombstones WHERE deleted_at > ? LIMIT ?)', [since, limit - n])?.n ?? 0;
  return Math.min(n, limit);
}

export type LinkPlan = { kind: 'same' } | { kind: 'other'; owner: Owner } | { kind: 'fresh' } | { kind: 'move' } | { kind: 'choose'; cloudItems: number };

/** How many items the account already holds in the cloud (or an error message). */
export async function cloudItemCount(): Promise<{ n: number; error: string | null }> {
  const sb = supabase();
  if (!sb) return { n: 0, error: 'Accounts aren’t set up in this copy of Forge.' };
  try {
    const { count, error } = await sb.from('sync_rows').select('row_id', { count: 'exact', head: true }).eq('deleted', false);
    return error ? { n: 0, error: error.message } : { n: count ?? 0, error: null };
  } catch {
    return { n: 0, error: 'You appear to be offline. Try again when you’re connected.' };
  }
}

/** What signing in as `user` would do to this device's data. */
export async function planLink(user: { id: string }): Promise<LinkPlan | { error: string }> {
  const owner = getOwner();
  if (owner) return owner.id === user.id ? { kind: 'same' } : { kind: 'other', owner };
  // A device that synced with this account before 1.8 (no owner yet): its data is already there.
  if (kvGet<{ userId?: string } | null>(CURSOR_KEY, null)?.userId === user.id) return { kind: 'same' };
  const local = hasLocalData();
  if (!local) return { kind: 'fresh' };
  const cloud = await cloudItemCount();
  if (cloud.error) return { error: cloud.error };
  return cloud.n ? { kind: 'choose', cloudItems: cloud.n } : { kind: 'move' };
}

export type LinkMode = 'same' | 'fresh' | 'move' | 'combine' | 'replace';

const emptyBackup = (): Backup => ({ format: BACKUP_FORMAT, version: BACKUP_VERSION, schema: LATEST_VERSION, exported_at: 0, tables: {}, tombstones: [] });

/**
 * Links the account to this device and turns sync on. "replace" first clears this device's data,
 * keeping an undo copy (Profile › Data › Undo restore). The first sync runs afterwards (the
 * caller starts it, so it can show progress).
 */
export async function linkDevice(user: { id: string; email: string }, mode: LinkMode): Promise<string | null> {
  const owner = getOwner();
  if (owner && owner.id !== user.id) return `This device holds the data of ${owner.email}. Remove it from this device first.`;
  if (mode === 'replace') {
    const r = await restoreWithUndo(emptyBackup(), { mode: 'replace', file: 'This device before signing in', store: snapshotStore });
    if (!r.ok) return r.message;
  }
  if (mode !== 'same') kvSet(CURSOR_KEY, null);
  if (mode === 'fresh' || mode === 'replace') {
    // Downloading the account: this device's settings are only defaults (or a theme picked before
    // signing in), so the account's always win, and nothing is sent until the download is complete.
    db().run('UPDATE profile SET updated_at = 0');
    db().run('UPDATE preferences SET updated_at = 0');
    kvSet(FIRST_DOWNLOAD_KEY, { userId: user.id, at: now() });
  }
  setOwner(user);
  updatePreferences({ sync_enabled: true });
  return null;
}

/**
 * Removes everything personal from this device (signing out "and remove data", or before another
 * account uses it). The account's cloud copy is not touched.
 */
export async function removeDeviceData(): Promise<void> {
  await wipeDevice();
  clearOwner();
  updatePreferences({ sync_enabled: false });
}
