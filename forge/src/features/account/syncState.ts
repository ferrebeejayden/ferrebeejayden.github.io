/**
 * The one-line save/sync state shown on Home and in Account:
 *   Saved on this device   — no account (guest), or sync turned off;
 *   Saved                  — changes are waiting for the next sync (within ~30 s);
 *   Saved offline          — changes are waiting and the device is offline;
 *   Syncing                — a sync round is running;
 *   Up to date             — the cloud has everything this device has;
 *   Sync failed            — the last round failed; it retries when connected.
 */
import { useEffect, useState } from 'react';

import { subscribe } from '@/db/bus';
import { kvGet } from '@/db/helpers';
import { PORTABLE_TABLES } from '@/db/repos/backup';
import { getOwner, pendingChanges, type Owner } from '@/features/account/ownership';
import { backendConfigured } from '@/services/supabase';
import { isSyncing, onSyncActivity, type SyncStatus } from '@/services/sync';

export type SyncStateKind = 'local' | 'saved' | 'offline' | 'syncing' | 'synced' | 'failed';

export const SYNC_TONE: Record<SyncStateKind, 'muted' | 'info' | 'success' | 'warning'> = { local: 'muted', saved: 'muted', offline: 'warning', syncing: 'info', synced: 'success', failed: 'warning' };
export const SYNC_ICON = {
  local: 'phone-portrait-outline',
  saved: 'checkmark-outline',
  offline: 'cloud-offline-outline',
  syncing: 'sync-outline',
  synced: 'checkmark-done-outline',
  failed: 'alert-circle-outline',
} as const satisfies Record<SyncStateKind, string>;

export interface SyncState {
  kind: SyncStateKind;
  label: string;
  detail: string;
  owner: Owner | null;
  pending: number;
  lastSyncAt: number | null;
  error: string | null;
}

export interface SyncInputs {
  configured: boolean;
  owner: Owner | null;
  syncEnabled: boolean;
  syncing: boolean;
  online: boolean;
  pending: number;
  status: SyncStatus | null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n >= 1000 ? '1000+' : n} ${n === 1 ? one : many}`;

export function describeSync(i: SyncInputs): SyncState {
  const base = { owner: i.owner, pending: i.pending, lastSyncAt: i.status?.ok ? i.status.at : null, error: i.status && !i.status.ok ? (i.status.error ?? null) : null };
  if (!i.configured || !i.owner || !i.syncEnabled)
    return { ...base, kind: 'local', label: 'Saved on this device', detail: i.owner && !i.syncEnabled ? 'Sync is off for this device.' : 'No account: your data stays on this device. Export a backup now and then.' };
  if (i.syncing) return { ...base, kind: 'syncing', label: 'Syncing', detail: i.pending ? `Sending ${plural(i.pending, 'change')}…` : 'Checking for changes from your other devices…' };
  if (!i.online) return { ...base, kind: 'offline', label: i.pending ? 'Saved offline' : 'Offline', detail: i.pending ? `${plural(i.pending, 'change')} saved on this device; they sync when you’re back online.` : 'Everything is saved on this device. Sync resumes when you’re back online.' };
  if (i.status && !i.status.ok)
    return { ...base, kind: 'failed', label: 'Sync failed', detail: `${i.status.error ?? 'The last sync didn’t finish.'} Your data is safe on this device; Forge retries when you’re connected.` };
  if (i.pending) return { ...base, kind: 'saved', label: 'Saved', detail: `${plural(i.pending, 'change')} will sync in a moment.` };
  if (!i.status) return { ...base, kind: 'saved', label: 'Saved', detail: 'Waiting for the first sync.' };
  return { ...base, kind: 'synced', label: 'Up to date', detail: 'Everything on this device is in your account.' };
}

const online = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

/** Reads everything describeSync needs (cheap: indexed counts, capped). */
export function readSync(syncEnabled: boolean): SyncInputs {
  return {
    configured: backendConfigured(),
    owner: getOwner(),
    syncEnabled,
    syncing: isSyncing(),
    online: online(),
    pending: getOwner() && syncEnabled ? pendingChanges(1000) : 0,
    status: kvGet<SyncStatus | null>('sync.status', null),
  };
}

const WATCHED = [...PORTABLE_TABLES, 'tombstones', 'kv:sync.status', 'kv:sync.cursor', 'kv:account.owner'];

/** Live sync state; refreshes on writes (debounced), sync activity and connectivity changes. */
export function useSyncState(syncEnabled: boolean): SyncState {
  const [state, setState] = useState(() => describeSync(readSync(syncEnabled)));
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => setState(describeSync(readSync(syncEnabled)));
    const soon = () => {
      if (t) clearTimeout(t);
      t = setTimeout(refresh, 400);
    };
    refresh();
    const offBus = subscribe(WATCHED, soon);
    const offAct = onSyncActivity(refresh);
    const w = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
    w?.addEventListener('online', refresh);
    w?.addEventListener('offline', refresh);
    return () => {
      if (t) clearTimeout(t);
      offBus();
      offAct();
      w?.removeEventListener('online', refresh);
      w?.removeEventListener('offline', refresh);
    };
  }, [syncEnabled]);
  return state;
}
