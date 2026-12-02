/**
 * Optional cloud backup & sync (Supabase). Local SQLite stays the source of truth and the app
 * works fully offline; sync pushes rows changed since the last push and pulls rows other devices
 * pushed, resolving conflicts last-writer-wins on updated_at (per row). Requires an email
 * account; anonymous assistant sessions cannot sync.
 *
 * Known limitation: LWW uses device clocks, so a device with a badly wrong clock can win
 * conflicts it should lose. Progress photos are not synced (they are local files).
 */
import { subscribe } from '@/db/bus';
import { db, hasDb } from '@/db/driver';
import { kvGet, kvSet, now } from '@/db/helpers';
import { applyRows, PORTABLE_TABLES, userRows } from '@/db/repos/backup';
import { getPreferences } from '@/db/repos/settings';
import { currentSession, supabase } from '@/services/supabase';

const CURSOR_KEY = 'sync.cursor';
const STATUS_KEY = 'sync.status';
const PUSH_CHUNK = 300;
const PULL_PAGE = 1000;

interface Cursor {
  userId: string;
  pushedAt: number;
  pulledSeq: number;
}

export interface SyncStatus {
  at: number;
  ok: boolean;
  pushed: number;
  pulled: number;
  error?: string;
}

export const lastSyncStatus = () => kvGet<SyncStatus | null>(STATUS_KEY, null);

export async function syncAccount(): Promise<{ email: string | null; anonymous: boolean } | null> {
  const s = await currentSession();
  if (!s) return null;
  return { email: s.user.email ?? null, anonymous: !!s.user.is_anonymous };
}

export async function sendCode(email: string): Promise<string | null> {
  const sb = supabase();
  if (!sb) return 'Sync is not configured in this build.';
  const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } });
  return error ? error.message : null;
}

export async function verifyCode(email: string, token: string): Promise<string | null> {
  const sb = supabase();
  if (!sb) return 'Sync is not configured in this build.';
  const { error } = await sb.auth.verifyOtp({ email: email.trim(), token: token.trim(), type: 'email' });
  return error ? error.message : null;
}

export async function signOut(): Promise<void> {
  await supabase()?.auth.signOut();
}

let running: Promise<SyncStatus> | null = null;

/** One push + pull round. Concurrent calls share the same run. */
export function syncNow(): Promise<SyncStatus> {
  if (!running) running = run().finally(() => (running = null));
  return running;
}

async function run(): Promise<SyncStatus> {
  const sb = supabase();
  const session = await currentSession();
  const fail = (error: string): SyncStatus => {
    const s = { at: now(), ok: false, pushed: 0, pulled: 0, error };
    kvSet(STATUS_KEY, s);
    return s;
  };
  if (!sb) return fail('Sync is not configured in this build.');
  if (!session || session.user.is_anonymous) return fail('Sign in with your email to sync.');

  let cursor = kvGet<Cursor | null>(CURSOR_KEY, null);
  if (!cursor || cursor.userId !== session.user.id) cursor = { userId: session.user.id, pushedAt: 0, pulledSeq: 0 };

  try {
    // Push local changes.
    const pushStart = now();
    const out: { tbl: string; row_id: string; data: unknown; updated_at: number; deleted: boolean }[] = [];
    for (const t of PORTABLE_TABLES) for (const r of userRows(t, { since: cursor.pushedAt, includeDeleted: true })) out.push({ tbl: t, row_id: String(r.id), data: r, updated_at: Number(r.updated_at), deleted: false });
    for (const tb of db().all<{ table_name: string; row_id: string; deleted_at: number }>('SELECT * FROM tombstones WHERE deleted_at > ?', [cursor.pushedAt])) {
      if ((PORTABLE_TABLES as readonly string[]).includes(tb.table_name)) out.push({ tbl: tb.table_name, row_id: tb.row_id, data: null, updated_at: tb.deleted_at, deleted: true });
    }
    for (let i = 0; i < out.length; i += PUSH_CHUNK) {
      const { error } = await sb.rpc('sync_push', { p_rows: out.slice(i, i + PUSH_CHUNK) });
      if (error) throw new Error(error.message);
    }
    cursor = { ...cursor, pushedAt: pushStart };
    kvSet(CURSOR_KEY, cursor);

    // Pull everything newer than our cursor (including our own pushes, which LWW skips).
    let pulled = 0;
    for (;;) {
      const { data, error } = await sb.from('sync_rows').select('tbl,row_id,data,updated_at,deleted,seq').gt('seq', cursor.pulledSeq).order('seq', { ascending: true }).limit(PULL_PAGE);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as { tbl: string; row_id: string; data: Record<string, unknown> | null; updated_at: number; deleted: boolean; seq: number }[];
      if (!page.length) break;
      const byTable: Record<string, Record<string, never>[]> = {};
      const tombstones: { table_name: string; row_id: string; deleted_at: number }[] = [];
      for (const r of page) {
        if (r.deleted || !r.data) tombstones.push({ table_name: r.tbl, row_id: r.row_id, deleted_at: Number(r.updated_at) });
        else (byTable[r.tbl] ??= []).push(r.data as Record<string, never>);
      }
      pulled += applyRows(byTable, tombstones).written;
      cursor = { ...cursor, pulledSeq: Number(page[page.length - 1].seq) };
      kvSet(CURSOR_KEY, cursor);
      if (page.length < PULL_PAGE) break;
    }
    const status: SyncStatus = { at: now(), ok: true, pushed: out.length, pulled };
    kvSet(STATUS_KEY, status);
    return status;
  } catch (e) {
    return fail((e as Error).message || 'Sync failed. Your data is safe on this device.');
  }
}

/** Deletes this account's cloud copy (local data is untouched). */
export async function deleteCloudData(): Promise<string | null> {
  const sb = supabase();
  const s = await currentSession();
  if (!sb || !s || s.user.is_anonymous) return 'Not signed in.';
  const { error } = await sb.from('sync_rows').delete().eq('user_id', s.user.id);
  if (error) return error.message;
  kvSet(CURSOR_KEY, null);
  return null;
}

/** Background sync: on start, when the app returns to the foreground, and 30 s after local changes. */
export function startAutoSync(onForeground: (cb: () => void) => () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const kick = (delay: number) => {
    if (!hasDb() || !getPreferences().sync_enabled) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), delay);
  };
  kick(1500);
  const offBus = subscribe(PORTABLE_TABLES, () => kick(30_000));
  const offFg = onForeground(() => kick(500));
  return () => {
    if (timer) clearTimeout(timer);
    offBus();
    offFg();
  };
}
