/**
 * Optional cloud backup & sync (Supabase). Local SQLite stays the source of truth and the app
 * works fully offline; sync pushes rows changed since the last push and pulls rows other devices
 * pushed, resolving conflicts last-writer-wins on updated_at (per row). Requires an email
 * account; anonymous assistant sessions cannot sync.
 *
 * Clocks: LWW uses device clocks. The server caps timestamps at its own time + 5 min, pulled rows
 * are capped the same way, a device whose clock jumped backwards re-sends everything, and the
 * status reports a clock that is more than 2 minutes off so the person can fix it.
 * Progress photos and assistant chats are never synced (they are local only).
 *
 * Rows the server would refuse (over 60 KB) are kept on this device and reported, instead of
 * blocking every later sync.
 */
import { subscribe } from '@/db/bus';
import { db, hasDb } from '@/db/driver';
import { kvGet, kvSet, now } from '@/db/helpers';
import { applyRows, PORTABLE_TABLES, userRows } from '@/db/repos/backup';
import { getPreferences } from '@/db/repos/settings';
import { forgetSocialCache, startSocialAutoPost } from '@/features/social/autopost';
import { clientFor, currentSession, supabase } from '@/services/supabase';

const CURSOR_KEY = 'sync.cursor';
const STATUS_KEY = 'sync.status';
const OWNER_KEY = 'account.owner';
/** Set when a device is linked to download an account's data (fresh / replace); see ownership.ts. */
export const FIRST_DOWNLOAD_KEY = 'sync.firstDownload';
/**
 * Each download re-reads the last few rows before the cursor. Sequence numbers are taken before a
 * row commits, so two writers (two devices, or the Apple Health shortcut) can commit out of order;
 * the overlap picks up a row that committed just after a later one was read. Rows already here are
 * skipped by last-writer-wins, so they are not counted again.
 */
const PULL_OVERLAP = 200;
/** Returned when a device has no owner yet and must be linked on the Account screen first. */
export const NEEDS_LINK = 'Finish signing in on this device: choose how its data joins your account (Profile › Account & sync).';
const PUSH_CHUNK = 300;
const PULL_PAGE = 1000;
/** Server limit is 64 KiB per row (jsonb); stay safely under it. */
export const MAX_ROW_BYTES = 60_000;
/** Warn when the device clock differs from the server by more than this. */
export const CLOCK_WARN_MS = 2 * 60_000;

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
  /** Rows too large to sync (kept on this device). */
  tooLarge?: number;
  /** Device clock minus server clock, when it is off by more than CLOCK_WARN_MS. */
  clockSkewMs?: number;
}

/** Upper bound of a string's UTF-8 size. */
const utf8Bytes = (s: string) => {
  let n = s.length;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0x7f) n += 2;
  return n;
};

/** Plain-language versions of server refusals. */
function syncError(message: string, code?: string): string {
  if (code === '53400' || /quota/i.test(message)) return 'Your cloud storage is full. Your data is safe on this device.';
  if (code === '28000' || /sign in with email/i.test(message)) return 'Sign in with your email to sync.';
  if (/fetch|network|timed? ?out/i.test(message)) return 'You appear to be offline. Your data is safe on this device.';
  return message || 'Sync failed. Your data is safe on this device.';
}

export const lastSyncStatus = () => kvGet<SyncStatus | null>(STATUS_KEY, null);

export async function syncAccount(): Promise<{ email: string | null; anonymous: boolean } | null> {
  const s = await currentSession();
  if (!s) return null;
  return { email: s.user.email ?? null, anonymous: !!s.user.is_anonymous };
}

export async function signOut(): Promise<void> {
  await supabase()?.auth.signOut();
  forgetSocialCache();
}

let running: Promise<SyncStatus> | null = null;
const activity = new Set<(syncing: boolean) => void>();
/** Bumped by cancelSync(); a round that sees a different value stops before its next request. */
let generation = 0;

/**
 * Stops the running round before its next request or write (signing out, removing this device's
 * data). Resolves when it has stopped. Nothing already applied is undone; that is safe, because
 * every step is a whole page or batch and the cursor only moves after it.
 */
export async function cancelSync(): Promise<void> {
  generation++;
  if (running) await running.catch(() => undefined);
}

/** True while a sync round is running. */
export const isSyncing = () => running != null;

/** Called with true when a sync round starts and false when it ends. */
export function onSyncActivity(cb: (syncing: boolean) => void): () => void {
  activity.add(cb);
  return () => activity.delete(cb);
}
const notify = (v: boolean) => {
  for (const cb of activity) cb(v);
};

/** One push + pull round. Concurrent calls share the same run. */
export function syncNow(): Promise<SyncStatus> {
  if (!running) {
    running = run().finally(() => {
      running = null;
      notify(false);
    });
    notify(true);
  }
  return running;
}

async function run(): Promise<SyncStatus> {
  const session = await currentSession();
  const round = generation;
  const fail = (error: string): SyncStatus => {
    const s = { at: now(), ok: false, pushed: 0, pulled: 0, error };
    kvSet(STATUS_KEY, s);
    return s;
  };
  if (!supabase()) return fail('Sync is not configured in this build.');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return fail('You’re offline. Everything is saved on this device and syncs when you’re back online.');
  if (!session || session.user.is_anonymous) return fail('Sign in with your email to sync.');
  const userId = session.user.id;
  // The whole round runs as this session, even if someone signs out or in meanwhile.
  const sb = clientFor(session.access_token) ?? supabase()!;

  // This device's data belongs to one account (features/account/ownership.ts). Never push it into
  // another one. A device without an owner is claimed only when it synced with this same account
  // before 1.8 (its cursor names the account); any other device is linked on the Account screen,
  // where the person chooses how its data joins the account.
  const owner = kvGet<{ id: string; email: string; linkedAt: number } | null>(OWNER_KEY, null);
  let cursor = kvGet<Cursor | null>(CURSOR_KEY, null);
  if (owner && owner.id !== userId) return fail(`This device holds the data of ${owner.email}. Sign in with that account, or remove its data from this device first.`);
  if (!owner) {
    if (cursor?.userId !== userId) return fail(NEEDS_LINK);
    kvSet(OWNER_KEY, { id: userId, email: session.user.email ?? '', linkedAt: now() });
  }
  if (!cursor || cursor.userId !== userId) cursor = { userId, pushedAt: 0, pulledSeq: 0 };
  // Stop before any request or write once the round was cancelled, or the device changed hands.
  const still = () => {
    if (round !== generation || kvGet<{ id: string } | null>(OWNER_KEY, null)?.id !== userId) throw Object.assign(new Error('Sync stopped.'), { code: 'cancelled' });
  };
  // A device linked to download the account's data sends nothing until it has all of it, so its
  // own defaults (or anything set up meanwhile) never overwrite the account.
  const pendingDownload = kvGet<{ userId: string; at: number } | null>(FIRST_DOWNLOAD_KEY, null);
  const firstDownload = pendingDownload?.userId === userId;

  try {
    // Clock check (servers without server_time_ms just skip it).
    let clockSkewMs: number | undefined;
    const t0 = Date.now();
    still();
    const clock = await sb.rpc('server_time_ms');
    if (!clock.error && Number.isFinite(Number(clock.data))) {
      const skew = Math.round((t0 + Date.now()) / 2 - Number(clock.data));
      if (Math.abs(skew) > CLOCK_WARN_MS) clockSkewMs = skew;
    }

    // Push local changes. If the clock went backwards since the last push, edits made since
    // then carry older timestamps than the cursor, so send everything again (LWW makes it safe).
    let pushed = 0;
    let tooLarge = 0;
    const push = async () => {
      const pushStart = now();
      if (pushStart < cursor!.pushedAt - 60_000) cursor = { ...cursor!, pushedAt: 0 };
      const since = cursor!.pushedAt;
      const latest = new Map<string, { tbl: string; row_id: string; data: unknown; updated_at: number; deleted: boolean }>();
      const add = (r: { tbl: string; row_id: string; data: unknown; updated_at: number; deleted: boolean }) => {
        const k = `${r.tbl}\u0000${r.row_id}`;
        const prev = latest.get(k);
        if (!prev || r.updated_at > prev.updated_at || (r.updated_at === prev.updated_at && r.deleted)) latest.set(k, r);
      };
      for (const t of PORTABLE_TABLES)
        for (const r of userRows(t, { since, includeDeleted: true })) {
          if (utf8Bytes(JSON.stringify(r)) > MAX_ROW_BYTES) {
            tooLarge++;
            continue;
          }
          add({ tbl: t, row_id: String(r.id), data: r, updated_at: Number(r.updated_at), deleted: false });
        }
      for (const tb of db().all<{ table_name: string; row_id: string; deleted_at: number }>('SELECT * FROM tombstones WHERE deleted_at > ?', [since])) {
        if ((PORTABLE_TABLES as readonly string[]).includes(tb.table_name)) add({ tbl: tb.table_name, row_id: tb.row_id, data: null, updated_at: tb.deleted_at, deleted: true });
      }
      const out = [...latest.values()];
      for (let i = 0; i < out.length; i += PUSH_CHUNK) {
        still();
        const { error } = await sb.rpc('sync_push', { p_rows: out.slice(i, i + PUSH_CHUNK) });
        if (error) throw Object.assign(new Error(error.message), { code: (error as { code?: string }).code });
      }
      // 1 ms overlap: a row saved in the same millisecond as pushStart is sent next time.
      still();
      cursor = { ...cursor!, pushedAt: pushStart - 1 };
      kvSet(CURSOR_KEY, cursor);
      pushed = out.length;
    };

    // Pull everything newer than our cursor (including our own pushes, which LWW skips).
    let pulled = 0;
    const pull = async () => {
      let from = Math.max(0, cursor!.pulledSeq - PULL_OVERLAP);
      for (;;) {
        still();
        const { data, error } = await sb.from('sync_rows').select('tbl,row_id,data,updated_at,deleted,seq').gt('seq', from).order('seq', { ascending: true }).limit(PULL_PAGE);
        if (error) throw new Error(error.message);
        const page = (data ?? []) as { tbl: string; row_id: string; data: Record<string, unknown> | null; updated_at: number; deleted: boolean; seq: number }[];
        if (!page.length) break;
        const byTable: Record<string, Record<string, never>[]> = {};
        const tombstones: { table_name: string; row_id: string; deleted_at: number }[] = [];
        for (const r of page) {
          if (r.deleted || !r.data || typeof r.data !== 'object') tombstones.push({ table_name: r.tbl, row_id: r.row_id, deleted_at: Number(r.updated_at) });
          // The server's updated_at is capped at its clock; never let the copy inside data claim later.
          else (byTable[r.tbl] ??= []).push({ ...r.data, id: r.row_id, updated_at: Math.min(Number(r.data.updated_at) || 0, Number(r.updated_at)) } as unknown as Record<string, never>);
        }
        still();
        pulled += applyRows(byTable, tombstones).written;
        from = Number(page[page.length - 1].seq);
        cursor = { ...cursor!, pulledSeq: Math.max(cursor!.pulledSeq, from) };
        kvSet(CURSOR_KEY, cursor);
        if (page.length < PULL_PAGE) break;
      }
    };

    if (firstDownload) {
      // Download everything first; then send only what was recorded here since linking (the
      // downloaded rows aren't echoed back, and this device's defaults never win).
      await pull();
      still();
      cursor = { ...cursor, pushedAt: Math.max(cursor.pushedAt, (pendingDownload?.at ?? 1) - 1) };
      kvSet(CURSOR_KEY, cursor);
      kvSet(FIRST_DOWNLOAD_KEY, null);
      await push();
    } else {
      await push();
      await pull();
    }
    const status: SyncStatus = { at: now(), ok: true, pushed, pulled, ...(tooLarge ? { tooLarge } : {}), ...(clockSkewMs != null ? { clockSkewMs } : {}) };
    kvSet(STATUS_KEY, status);
    return status;
  } catch (e) {
    if ((e as { code?: string }).code === 'cancelled') return { at: now(), ok: false, pushed: 0, pulled: 0, error: 'Sync stopped.' };
    return fail(syncError((e as Error).message ?? '', (e as { code?: string }).code));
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

/**
 * Background sync: on start, when the app returns to the foreground, and 30 s after local changes.
 * Also starts Friends auto-posting (it does nothing unless the person switched it on).
 */
export function startAutoSync(onForeground: (cb: () => void) => () => void): () => void {
  const offSocial = startSocialAutoPost(onForeground);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const kick = (delay: number) => {
    if (!hasDb() || !getPreferences().sync_enabled) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void syncNow();
    }, delay);
  };
  kick(1500);
  const offBus = subscribe(PORTABLE_TABLES, () => kick(30_000));
  const offFg = onForeground(() => kick(500));
  // Back online: send what was saved offline. Leaving the app: send it now rather than in 30 s,
  // so a set logged just before closing the app reaches the other devices.
  const w = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
  const onOnline = () => kick(500);
  const onHidden = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && timer) kick(0);
  };
  w?.addEventListener('online', onOnline);
  if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', onHidden);
  return () => {
    if (timer) clearTimeout(timer);
    offBus();
    offFg();
    offSocial();
    w?.removeEventListener('online', onOnline);
    if (typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', onHidden);
  };
}
