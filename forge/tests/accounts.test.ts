/**
 * Accounts on a device: linking a guest's data to an account, a second device downloading it,
 * keeping two accounts' data apart on one device, the sync status line, and email-link parsing.
 * The server is an in-memory stand-in for sync_push / sync_rows with per-user rows (the SQL itself
 * is tested against PostgreSQL in supabase/tests; the real stack in e2e/accounts.cjs).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));
// Platform storage the device wipe clears (progress photo files, pre-update safety copies).
const wiped = vi.hoisted(() => ({ photos: 0, copies: 0 }));
vi.mock('@/features/body/photoStore', () => ({ deleteAllPhotoFiles: () => void wiped.photos++ }));
vi.mock('@/db/open', () => ({ wipeLocalCopies: async () => void wiped.copies++ }));

type Push = { tbl: string; row_id: string; data: Record<string, unknown> | null; updated_at: number; deleted: boolean };
type ServerRow = Push & { seq: number; user: string };
const server = {
  rows: [] as ServerRow[],
  seq: 0,
  user: { id: 'alice', email: 'alice@example.com', is_anonymous: false } as { id: string; email: string; is_anonymous: boolean } | null,
  pushes: 0,
  /** Interruptions: fail push call number N, either before storing ('refused') or after ('lost': the
   * server stored the rows but the reply never arrived); fail the next pull. */
  failPush: null as { call: number; how: 'refused' | 'lost' } | null,
  failPull: false,
  /** Runs before each push call is stored (to switch accounts mid-round). */
  beforePush: null as (() => void) | null,
};
const rowsOf = (uid: string | null | undefined) => server.rows.filter((r) => r.user === uid);
const mine = () => rowsOf(server.user?.id);
/**
 * A client acting as `who()`. The app's global client follows whoever is signed in at each request;
 * clientFor(token) is fixed to the token's user, like a real access token.
 */
function clientAs(who: () => string | null) {
  const mineNow = () => rowsOf(who());
  return {
  rpc: async (name: string, args: { p_rows: Push[] }) => {
    if (name === 'server_time_ms') return { data: Date.now(), error: null };
    if (name !== 'sync_push') return { data: null, error: { message: 'unknown rpc' } };
    server.beforePush?.();
    const uid = who();
    if (!uid) return { data: null, error: { message: 'sign in with email', code: '28000' } };
    server.pushes++;
    const fail = server.failPush?.call === server.pushes ? server.failPush.how : null;
    if (fail === 'refused') return { data: null, error: { message: 'Failed to fetch' } };
    for (const r of args.p_rows) {
      const ex = mineNow().find((x) => x.tbl === r.tbl && x.row_id === r.row_id);
      if (!ex) server.rows.push({ ...r, data: r.deleted ? null : r.data, seq: ++server.seq, user: uid });
      else if (ex.updated_at < r.updated_at) Object.assign(ex, { data: r.deleted ? null : r.data, updated_at: r.updated_at, deleted: r.deleted, seq: ++server.seq });
    }
    if (fail === 'lost') return { data: null, error: { message: 'Failed to fetch' } };
    return { data: null, error: null };
  },
  from: () => {
    let gt = 0;
    let head = false;
    const q = {
      select: (_c: string, o?: { head?: boolean }) => ((head = !!o?.head), q),
      eq: () => Promise.resolve(head ? { count: mineNow().filter((r) => !r.deleted).length, error: null } : { data: null, error: null }),
      gt: (_c: string, v: number) => ((gt = v), q),
      order: () => q,
      limit: (n: number) =>
        server.failPull ? ((server.failPull = false), Promise.resolve({ data: null, error: { message: 'Failed to fetch' } })) : Promise.resolve({
          data: mineNow()
            .filter((r) => r.seq > gt)
            .sort((a, b) => a.seq - b.seq)
            .slice(0, n),
          error: null,
        }),
    };
    return q;
  },
  };
}
const fakeClient = clientAs(() => server.user?.id ?? null);
vi.mock('@/services/supabase', () => ({
  supabase: () => fakeClient,
  clientFor: (token: string) => {
    const uid = token.replace(/^tok:/, '');
    return clientAs(() => uid);
  },
  currentSession: async () => (server.user ? { user: server.user, access_token: `tok:${server.user.id}` } : null),
  backendConfigured: () => true,
}));
vi.mock('@/features/settings/snapshotStore', async () => {
  const { memorySnapshotStore } = await import('@/features/settings/restoreSafety');
  return { snapshotStore: memorySnapshotStore() };
});

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { now } from '@/db/helpers';
import { deleteMeasurement, logMeasurement } from '@/db/repos/body';
import { invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { getPreferences, getProfile, updatePreferences, updateProfile } from '@/db/repos/settings';
import { firstDownloadPending, getOwner, hasLocalData, linkDevice, pendingChanges, planLink, removeDeviceData } from '@/features/account/ownership';
import { describeSync, type SyncInputs } from '@/features/account/syncState';
import { SNAPSHOT_KEY } from '@/features/settings/restoreSafety';
import { authMessage, callbackUrl, parseAuthCallback, passwordProblem } from '@/services/auth';
import { NEEDS_LINK, syncNow } from '@/services/sync';
import { kvGet, kvSet } from '@/db/helpers';

import { freshDb } from './helpers/db';

const ALICE = { id: 'alice', email: 'alice@example.com' };
const BOB = { id: 'bob', email: 'bob@example.com' };
const as = (u: { id: string; email: string } | null) => (server.user = u ? { ...u, is_anonymous: false } : null);
const weights = () => db().all<{ value: number }>("SELECT value FROM body_measurements WHERE kind = 'weight' AND deleted_at IS NULL ORDER BY value").map((r) => r.value);
// A deletion in Forge is a soft delete: the row syncs with deleted_at set (hard deletes sync as
// tombstones, deleted = true).
const live = (tbl: string) => mine().filter((r) => r.tbl === tbl && !r.deleted && r.data?.deleted_at == null);
const prefsUpdatedAt = () => db().get<{ t: number }>("SELECT updated_at AS t FROM preferences WHERE id = 'me'")!.t;

/** A new device: an empty local database, as on first launch. */
async function newDevice() {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
}

beforeEach(async () => {
  server.rows = [];
  server.seq = 0;
  server.pushes = 0;
  server.failPush = null;
  server.failPull = false;
  server.beforePush = null;
  wiped.photos = 0;
  wiped.copies = 0;
  as(ALICE);
  await newDevice();
});

describe('device-only switches', () => {
  it('turning sync on does not make the settings row newer (a fresh device never overwrites the account’s settings)', () => {
    const before = prefsUpdatedAt();
    updatePreferences({ sync_enabled: true });
    expect(getPreferences().sync_enabled).toBe(true);
    expect(prefsUpdatedAt()).toBe(before);
    updatePreferences({ theme: 'light' });
    expect(prefsUpdatedAt()).toBeGreaterThan(before);
  });
});

describe('linking an account to a device', () => {
  it('a brand-new device has no data of its own', async () => {
    expect(hasLocalData()).toBe(false);
    expect(await planLink(ALICE)).toEqual({ kind: 'fresh' });
  });

  it('guest data moves into an empty account, then a second device downloads it with the same settings', async () => {
    updateProfile({ display_name: 'Alice', onboarded_at: now() });
    updatePreferences({ theme: 'light', unit_weight: 'kg' });
    logMeasurement({ kind: 'weight', value: 80.4 });
    expect(hasLocalData()).toBe(true);
    expect(await planLink(ALICE)).toEqual({ kind: 'move' });
    expect(await linkDevice(ALICE, 'move')).toBeNull();
    expect(getOwner()?.id).toBe('alice');
    const s = await syncNow();
    expect(s.ok).toBe(true);
    expect(pendingChanges()).toBe(0);
    expect(mine().some((r) => r.tbl === 'body_measurements')).toBe(true);

    // Phone → computer: a fresh device signs in.
    await newDevice();
    expect(await planLink(ALICE)).toEqual({ kind: 'fresh' });
    await linkDevice(ALICE, 'fresh');
    const s2 = await syncNow();
    expect(s2.ok).toBe(true);
    expect(weights()).toEqual([80.4]);
    expect(getProfile().display_name).toBe('Alice');
    expect(getProfile().onboarded_at).not.toBeNull();
    // The fresh device's default settings did not win over the account's.
    expect(getPreferences().theme).toBe('light');
    expect(getPreferences().unit_weight).toBe('kg');
    expect(getPreferences().sync_enabled).toBe(true);
  });

  it('an edit on one device reaches the other, without duplicates', async () => {
    logMeasurement({ kind: 'weight', value: 80 });
    await linkDevice(ALICE, 'move');
    await syncNow();
    await newDevice();
    await linkDevice(ALICE, 'fresh');
    await syncNow();
    const id = db().get<{ id: string }>("SELECT id FROM body_measurements WHERE kind = 'weight'")!.id;
    db().run('UPDATE body_measurements SET value = ?, updated_at = ? WHERE id = ?', [79.5, now() + 1, id]);
    await syncNow();
    await syncNow();
    expect(mine().filter((r) => r.tbl === 'body_measurements' && !r.deleted)).toHaveLength(1);
    expect(mine().find((r) => r.tbl === 'body_measurements')!.data!.value).toBe(79.5);
  });

  it('data on both sides: combine keeps both; replace takes the account’s and keeps an undo copy', async () => {
    logMeasurement({ kind: 'weight', value: 81 });
    await linkDevice(ALICE, 'move');
    await syncNow();
    await newDevice();
    logMeasurement({ kind: 'weight', value: 70 });
    const plan = await planLink(ALICE);
    expect(plan).toMatchObject({ kind: 'choose' });
    await linkDevice(ALICE, 'combine');
    await syncNow();
    expect(weights()).toEqual([70, 81]);

    await newDevice();
    logMeasurement({ kind: 'weight', value: 60 });
    await linkDevice(ALICE, 'replace');
    expect(kvGet(SNAPSHOT_KEY, null)).not.toBeNull();
    await syncNow();
    expect(weights()).toEqual([70, 81]);
  });
});

describe('interrupted syncs and deletions', () => {

  it('a reply lost after the server stored the rows: the next sync finishes, with no duplicates', async () => {
    logMeasurement({ kind: 'weight', value: 80 });
    logMeasurement({ kind: 'weight', value: 79.6 });
    await linkDevice(ALICE, 'move');
    server.failPush = { call: server.pushes + 1, how: 'lost' };
    const s = await syncNow();
    expect(s.ok).toBe(false);
    expect(pendingChanges()).toBeGreaterThan(0); // not marked as sent
    expect(weights()).toEqual([79.6, 80]); // nothing lost on the device
    expect((await syncNow()).ok).toBe(true);
    expect(pendingChanges()).toBe(0);
    expect(live('body_measurements')).toHaveLength(2);
    await newDevice();
    await linkDevice(ALICE, 'fresh');
    await syncNow();
    expect(weights()).toEqual([79.6, 80]);
  });

  it('a push cut off after the first of several batches: the next sync sends the rest, each row once', async () => {
    for (let i = 0; i < 340; i++) logMeasurement({ kind: 'weight', value: 60 + i / 10, at: now() - i * 86_400_000 });
    await linkDevice(ALICE, 'move');
    server.failPush = { call: server.pushes + 2, how: 'refused' };
    expect((await syncNow()).ok).toBe(false);
    const partial = live('body_measurements').length;
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(340);
    expect((await syncNow()).ok).toBe(true);
    expect(live('body_measurements')).toHaveLength(340);
    expect(new Set(live('body_measurements').map((r) => r.row_id)).size).toBe(340);
  });

  it('a download cut off: nothing is half-applied twice, and the retry brings everything', async () => {
    logMeasurement({ kind: 'weight', value: 75 });
    await linkDevice(ALICE, 'move');
    await syncNow();
    await newDevice();
    await linkDevice(ALICE, 'fresh');
    server.failPull = true;
    expect((await syncNow()).ok).toBe(false);
    expect((await syncNow()).ok).toBe(true);
    expect(weights()).toEqual([75]);
    expect((await syncNow()).ok).toBe(true);
    expect(weights()).toEqual([75]);
  });

  it('a deletion on one device removes the item everywhere and it does not come back', async () => {
    logMeasurement({ kind: 'weight', value: 82 });
    const keep = logMeasurement({ kind: 'weight', value: 81.5 });
    await linkDevice(ALICE, 'move');
    await syncNow();
    // Computer: downloads both, deletes one.
    await newDevice();
    await linkDevice(ALICE, 'fresh');
    await syncNow();
    const gone = db().get<{ id: string }>("SELECT id FROM body_measurements WHERE value = 82")!.id;
    deleteMeasurement(gone);
    expect((await syncNow()).ok).toBe(true);
    expect(live('body_measurements').map((r) => r.row_id)).toEqual([keep]);
    expect(mine().find((r) => r.row_id === gone)?.data?.deleted_at).toBeTruthy();
    // A third device sees only the one that was kept, also after more syncs.
    await newDevice();
    await linkDevice(ALICE, 'fresh');
    await syncNow();
    await syncNow();
    expect(weights()).toEqual([81.5]);
  });
});

describe('two accounts on one device', () => {
  it('never pushes one account’s data into another, and asks to remove it first', async () => {
    logMeasurement({ kind: 'weight', value: 80 });
    await linkDevice(ALICE, 'move');
    await syncNow();
    const aliceRows = server.rows.length;

    // Bob signs in on Alice's device.
    as(BOB);
    expect(await planLink(BOB)).toMatchObject({ kind: 'other' });
    expect(await linkDevice(BOB, 'fresh')).toMatch(/alice@example.com/);
    const s = await syncNow();
    expect(s.ok).toBe(false);
    expect(s.error).toMatch(/alice@example.com/);
    expect(server.rows.filter((r) => r.user === 'bob')).toHaveLength(0);
    expect(server.rows).toHaveLength(aliceRows);

    // Removing Alice's data lets Bob use the device; Alice's cloud copy is untouched.
    await removeDeviceData();
    expect(weights()).toEqual([]);
    expect(getOwner()).toBeNull();
    expect(await linkDevice(BOB, 'fresh')).toBeNull();
    logMeasurement({ kind: 'weight', value: 90 });
    await syncNow();
    expect(server.rows.filter((r) => r.user === 'bob' && r.tbl === 'body_measurements')).toHaveLength(1);
    expect(server.rows.filter((r) => r.user === 'alice')).toHaveLength(aliceRows);
    expect(weights()).toEqual([90]);
  });

  it('a device that synced with this account before 1.8 (no owner yet) is claimed by it on the first sync', async () => {
    updatePreferences({ sync_enabled: true });
    logMeasurement({ kind: 'weight', value: 75 });
    kvSet('sync.cursor', { userId: 'alice', pushedAt: 0, pulledSeq: 0 }); // what 1.7 left behind
    expect(getOwner()).toBeNull();
    expect(await planLink(ALICE)).toEqual({ kind: 'same' });
    await syncNow();
    expect(getOwner()).toMatchObject(ALICE);
    expect(live('body_measurements')).toHaveLength(1);
  });

  it('any other device without an owner is never claimed by a sync: it must be linked first', async () => {
    // e.g. the app was closed while "combine or replace?" was open, or 1.7 synced another account.
    updatePreferences({ sync_enabled: true });
    logMeasurement({ kind: 'weight', value: 75 });
    kvSet('sync.cursor', { userId: 'bob', pushedAt: 0, pulledSeq: 0 });
    const s = await syncNow();
    expect(s.ok).toBe(false);
    expect(s.error).toBe(NEEDS_LINK);
    expect(getOwner()).toBeNull();
    expect(server.rows).toHaveLength(0);
  });

  it('switching accounts in the middle of a sync never sends the rest to the new account', async () => {
    for (let i = 0; i < 650; i++) logMeasurement({ kind: 'waist', value: 80 + i / 100 });
    await linkDevice(ALICE, 'move');
    // Bob signs in (another tab) while Alice's second batch is on its way.
    server.beforePush = () => {
      if (server.pushes === 1) as(BOB);
    };
    const s = await syncNow();
    expect(s.ok).toBe(true);
    expect(rowsOf('bob')).toHaveLength(0);
    expect(rowsOf('alice').filter((r) => r.tbl === 'body_measurements')).toHaveLength(650);
    // Bob's own next sync is refused: the device holds Alice's data.
    const s2 = await syncNow();
    expect(s2.error).toMatch(/alice@example.com/);
    expect(rowsOf('bob')).toHaveLength(0);
  });

  it('removing this device’s data during a sync stops the sync before it writes anything back', async () => {
    for (let i = 0; i < 650; i++) logMeasurement({ kind: 'waist', value: 80 + i / 100 });
    await linkDevice(ALICE, 'move');
    let removal: Promise<void> | null = null;
    server.beforePush = () => {
      removal ??= removeDeviceData();
    };
    const s = await syncNow();
    await removal;
    expect(s.ok).toBe(false);
    expect(s.error).toBe('Sync stopped.');
    expect(server.pushes).toBe(1); // the batch in flight; nothing after it
    expect(db().get<{ n: number }>('SELECT COUNT(*) AS n FROM body_measurements')!.n).toBe(0);
    expect(getOwner()).toBeNull();
    expect(kvGet('sync.cursor', null)).toBeNull();
    // The same wipe as Delete everything: photo files and safety copies too.
    expect(wiped.photos).toBeGreaterThan(0);
    expect(wiped.copies).toBeGreaterThan(0);
  });
});

describe('a new device downloading an account', () => {
  async function accountWithSettings() {
    updateProfile({ display_name: 'Alice', onboarded_at: now() });
    updatePreferences({ theme: 'light', unit_weight: 'lb' });
    logMeasurement({ kind: 'weight', value: 80.4 });
    await linkDevice(ALICE, 'move');
    await syncNow();
    await newDevice();
  }

  it('a theme picked before signing in, and a failed first download, never overwrite the account’s settings', async () => {
    await accountWithSettings();
    updatePreferences({ theme: 'dark' }); // chosen on the welcome screen, before signing in
    expect(await planLink(ALICE)).toEqual({ kind: 'fresh' });
    await linkDevice(ALICE, 'fresh');
    expect(firstDownloadPending()).toBe(true);
    server.failPull = true;
    const failed = await syncNow();
    expect(failed.ok).toBe(false);
    expect(firstDownloadPending()).toBe(true);
    // Nothing was sent while the download was incomplete.
    expect(rowsOf('alice').find((r) => r.tbl === 'preferences')!.data!.theme).toBe('light');
    expect(server.pushes).toBe(1); // only the first device's upload

    const ok = await syncNow();
    expect(ok.ok).toBe(true);
    expect(firstDownloadPending()).toBe(false);
    expect(getPreferences().theme).toBe('light');
    expect(getPreferences().unit_weight).toBe('lb');
    expect(getProfile().display_name).toBe('Alice');
    expect(weights()).toEqual([80.4]);
    // What was downloaded isn't sent back.
    expect(ok.pushed).toBe(0);
  });

  it('what is recorded after linking is sent in the same round, once the download is done', async () => {
    await accountWithSettings();
    await linkDevice(ALICE, 'fresh');
    logMeasurement({ kind: 'weight', value: 79.9 });
    const s = await syncNow();
    expect(s.ok).toBe(true);
    expect(weights()).toEqual([79.9, 80.4]);
    expect(live('body_measurements')).toHaveLength(2);
    expect(rowsOf('alice').find((r) => r.tbl === 'preferences')!.data!.theme).toBe('light');
  });

  it('re-reading the last rows each sync (rows can commit out of order) adds nothing twice', async () => {
    await accountWithSettings();
    await linkDevice(ALICE, 'fresh');
    await syncNow();
    const again = await syncNow();
    expect(again.ok).toBe(true);
    expect(again.pulled).toBe(0);
    expect(again.pushed).toBe(0);
    expect(weights()).toEqual([80.4]);
  });
});

describe('sync status line', () => {
  const base: SyncInputs = { configured: true, owner: { ...ALICE, linkedAt: 1 }, syncEnabled: true, syncing: false, online: true, pending: 0, status: { at: 1, ok: true, pushed: 0, pulled: 0 } };
  it.each([
    [{ owner: null }, 'local', 'Saved on this device'],
    [{ configured: false }, 'local', 'Saved on this device'],
    [{ syncing: true }, 'syncing', 'Syncing'],
    [{ online: false, pending: 3 }, 'offline', 'Saved offline'],
    [{ online: false }, 'offline', 'Offline'],
    [{ status: { at: 1, ok: false, pushed: 0, pulled: 0, error: 'You appear to be offline.' } }, 'failed', 'Sync failed'],
    [{ pending: 2 }, 'saved', 'Saved'],
    [{}, 'synced', 'Up to date'],
  ] as const)('%o → %s', (patch, kind, label) => {
    const s = describeSync({ ...base, ...patch } as SyncInputs);
    expect(s.kind).toBe(kind);
    expect(s.label).toBe(label);
  });

  it('counts changes waiting to sync, and none after a sync', async () => {
    await linkDevice(ALICE, 'fresh');
    await syncNow();
    expect(pendingChanges()).toBe(0);
    logMeasurement({ kind: 'weight', value: 80 });
    expect(pendingChanges()).toBeGreaterThan(0);
    await syncNow();
    expect(pendingChanges()).toBe(0);
  });

  it('offline: nothing is sent and the data stays on the device', async () => {
    await linkDevice(ALICE, 'fresh');
    const nav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
    try {
      logMeasurement({ kind: 'weight', value: 80 });
      const s = await syncNow();
      expect(s.ok).toBe(false);
      expect(s.error).toMatch(/offline/i);
      expect(server.pushes).toBe(0);
      expect(weights()).toEqual([80]);
    } finally {
      Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
    }
    expect((await syncNow()).ok).toBe(true);
    expect(mine().filter((r) => r.tbl === 'body_measurements')).toHaveLength(1);
  });
});

describe('auth helpers', () => {
  it('reads email links (fragment), errors (query or fragment) and two-step email changes', () => {
    const signup = parseAuthCallback('https://x.test/forge/account/callback/#access_token=a&refresh_token=r&expires_in=3600&token_type=bearer&type=signup');
    expect(signup).toMatchObject({ kind: 'signup', accessToken: 'a', refreshToken: 'r', error: null });
    expect(parseAuthCallback('https://x.test/forge/account/callback/#access_token=a&refresh_token=r&type=recovery').kind).toBe('recovery');
    const expired = parseAuthCallback('https://x.test/forge/account/callback/?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
    expect(expired.error).toMatch(/expired or was already used/);
    const halfway = parseAuthCallback('https://x.test/forge/account/callback/#message=Confirmation+link+accepted.+Please+proceed+to+confirm+link+sent+to+the+other+email');
    expect(halfway.message).toMatch(/other email/);
    expect(halfway.error).toBeNull();
  });

  it('sends email links to a real file with a trailing slash', () => {
    expect(callbackUrl()).toMatch(/\/account\/callback\/$/);
  });

  it('explains common errors plainly', () => {
    expect(authMessage({ name: 'AuthApiError', message: 'Invalid login credentials', code: 'invalid_credentials', status: 400 } as never)).toMatch(/don’t match/);
    expect(authMessage({ name: 'AuthApiError', message: 'Email not confirmed', code: 'email_not_confirmed', status: 400 } as never)).toMatch(/Confirm your email/);
    expect(authMessage(new Error('Failed to fetch'))).toMatch(/offline/);
    expect(authMessage({ name: 'AuthApiError', message: 'Email address not authorized', code: 'email_address_not_authorized', status: 400 } as never)).toMatch(/custom SMTP/);
  });

  it('checks passwords', () => {
    expect(passwordProblem('short')).toMatch(/at least 8/);
    expect(passwordProblem('alice@example.com', 'alice@example.com')).toMatch(/email/);
    expect(passwordProblem('correct horse battery')).toBeNull();
  });
});
