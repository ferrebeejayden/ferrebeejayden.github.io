/**
 * Untrusted input to backup restore and cloud sync: hostile or damaged files, rows pushed by a
 * misbehaving device, bad clocks and server refusals. (The server side is tested against real
 * PostgreSQL in supabase/tests.)
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

type Push = { tbl: string; row_id: string; data: Record<string, unknown> | null; updated_at: number; deleted: boolean };
type ServerRow = Push & { seq: number };
const server = {
  rows: [] as ServerRow[],
  seq: 0,
  pushes: [] as Push[][],
  clockOffsetMs: 0,
  pushError: null as null | { message: string; code?: string },
  user: { id: 'user-1', email: 'a@example.com', is_anonymous: false },
};
// Mirrors the SQL sync_push: 64 KiB row limit, timestamps capped at server time + 5 min, LWW.
const fakeClient = {
  rpc: async (name: string, args: { p_rows: Push[] }) => {
    if (name === 'server_time_ms') return { data: Date.now() + server.clockOffsetMs, error: null };
    if (name !== 'sync_push') return { data: null, error: { message: 'unknown rpc' } };
    if (server.pushError) return { data: null, error: server.pushError };
    server.pushes.push(args.p_rows);
    const keys = args.p_rows.map((r) => `${r.tbl}/${r.row_id}`);
    if (new Set(keys).size !== keys.length) return { data: null, error: { message: 'ON CONFLICT DO UPDATE command cannot affect row a second time' } };
    if (args.p_rows.some((r) => JSON.stringify(r.data ?? {}).length > 65536)) return { data: null, error: { message: 'sync row too large', code: '22023' } };
    for (const r of args.p_rows) {
      const updated_at = Math.min(r.updated_at, Date.now() + server.clockOffsetMs + 300_000);
      const ex = server.rows.find((x) => x.tbl === r.tbl && x.row_id === r.row_id);
      if (!ex) server.rows.push({ ...r, updated_at, data: r.deleted ? null : r.data, seq: ++server.seq });
      else if (ex.updated_at < updated_at) Object.assign(ex, { data: r.deleted ? null : r.data, updated_at, deleted: r.deleted, seq: ++server.seq });
    }
    return { data: null, error: null };
  },
  from: () => {
    let gt = 0;
    const q = {
      select: () => q,
      gt: (_c: string, v: number) => ((gt = v), q),
      order: () => q,
      limit: (n: number) =>
        Promise.resolve({
          data: server.rows
            .filter((r) => r.seq > gt)
            .sort((a, b) => a.seq - b.seq)
            .slice(0, n),
          error: null,
        }),
    };
    return q;
  },
};
vi.mock('@/services/supabase', () => ({
  supabase: () => fakeClient,
  clientFor: () => fakeClient,
  currentSession: async () => ({ user: server.user, access_token: 't' }),
  backendConfigured: () => true,
}));

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { kvGet, kvSet, now } from '@/db/helpers';
import { applyRows, exportBackup, parseBackup, restoreBackup } from '@/db/repos/backup';
import { logMeasurement } from '@/db/repos/body';
import { invalidateExerciseIndex, saveCustomExercise, seedExercises } from '@/db/repos/exercises';
import { getPreferences, getProfile, updatePreferences, updateProfile } from '@/db/repos/settings';
import { CLOCK_WARN_MS, syncNow } from '@/services/sync';

import { freshDb } from './helpers/db';

const BENCH = 'bench-press-barbell';
const count = (sql: string, p: (string | number)[] = []) => db().get<{ n: number }>(sql, p)!.n;
const addPhoto = (id: string) => db().run('INSERT INTO progress_photos (id, date, uri, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [id, '2026-12-01', 'file:///photos/a.jpg', now(), now()]);

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
  Object.assign(server, { rows: [], seq: 0, pushes: [], clockOffsetMs: 0, pushError: null });
  server.user.is_anonymous = false;
  // This device was linked to the account (Profile › Account & sync); since 1.8 a sync never claims an unlinked device.
  kvSet('account.owner', { id: server.user.id, email: server.user.email, linkedAt: now() });
});

describe('restoring a backup file is safe', () => {
  it('never touches progress photos or assistant chats, and ignores unknown tables', () => {
    addPhoto('p1');
    const b = exportBackup();
    expect(Object.keys(b.tables)).not.toContain('progress_photos');
    const hostile = {
      ...b,
      tables: { ...b.tables, progress_photos: [{ id: 'p2', date: '2026-12-01', uri: 'https://tracker.example/x.png', updated_at: now() }], ai_messages: [{ id: 'm1' }], sqlite_master: [{ id: 'x' }] },
      tombstones: [{ table_name: 'progress_photos', row_id: 'p1', deleted_at: now() + 1000 }],
    };
    const parsed = parseBackup(JSON.stringify(hostile));
    if ('error' in parsed) throw new Error(parsed.error);
    expect(parsed.ignored.sort()).toEqual(['ai_messages', 'progress_photos', 'sqlite_master']);
    expect(parsed.tombstones).toHaveLength(0);
    restoreBackup(parsed);
    // Even when applyRows is called directly with those tables:
    applyRows(hostile.tables as never, hostile.tombstones);
    expect(
      db()
        .all<{ id: string }>('SELECT id FROM progress_photos')
        .map((r) => r.id),
    ).toEqual(['p1']);
  });

  it('cannot overwrite or delete built-in exercises', () => {
    const r = applyRows({ exercises: [{ id: BENCH, name: 'Hacked', is_builtin: 0, updated_at: now() + 1000 } as never] }, [{ table_name: 'exercises', row_id: BENCH, deleted_at: now() + 1000 }]);
    expect(r.written).toBe(0);
    expect(db().get<{ name: string; is_builtin: number }>('SELECT name, is_builtin FROM exercises WHERE id = ?', [BENCH])).toEqual({ name: 'Bench Press (Barbell)', is_builtin: 1 });
    // A custom exercise can still be restored and deleted.
    const id = saveCustomExercise({ name: 'Mine', primary: ['chest'], equipment: 'barbell' });
    applyRows({}, [{ table_name: 'exercises', row_id: id, deleted_at: now() + 1000 }]);
    expect(count('SELECT COUNT(*) n FROM exercises WHERE id = ?', [id])).toBe(0);
  });

  it('skips rows it cannot store instead of failing the whole restore', () => {
    const good = { id: 'w-good', kind: 'weight', value: 80, date: '2026-12-01', measured_at: now(), updated_at: now() };
    const res = applyRows({
      body_measurements: [good as never, { ...good, id: 'w-object', value: { $gt: 1 } } as never, { ...good, id: 'w-missing', kind: null } as never, { ...good, id: { evil: 1 } } as never, null as never, 'text' as never],
    });
    expect(res).toEqual({ written: 1, skipped: 5 });
    expect(count('SELECT COUNT(*) n FROM body_measurements')).toBe(1);
  });

  it('caps timestamps from the future so a bad clock cannot win every later edit', () => {
    updateProfile({ display_name: 'Before' });
    applyRows({ profile: [{ ...(exportBackup().tables.profile![0] as object), display_name: 'From the future', updated_at: 9e15 } as never] });
    expect(getProfile().display_name).toBe('From the future');
    expect(db().get<{ updated_at: number }>('SELECT updated_at FROM profile')!.updated_at).toBeLessThanOrEqual(now() + 5 * 60_000);
  });

  it('keeps this device’s assistant and sync consent, never deletes settings rows, and drops remote media URLs', () => {
    const prefs = exportBackup().tables.preferences![0];
    applyRows({ preferences: [{ ...(prefs as object), ai_enabled: 1, sync_enabled: 1, ai_permissions_json: '{"nutrition":true}', theme: 'light', updated_at: now() + 1000 } as never] });
    expect(getPreferences()).toMatchObject({ ai_enabled: false, sync_enabled: false, theme: 'light' });
    updatePreferences({ ai_enabled: true });
    applyRows({ preferences: [{ ...(prefs as object), ai_enabled: 0, updated_at: now() + 2000 } as never] }, [
      { table_name: 'preferences', row_id: String((prefs as { id: string }).id), deleted_at: now() + 3000 },
      { table_name: 'profile', row_id: 'me', deleted_at: now() + 3000 },
    ]);
    expect(getPreferences().ai_enabled).toBe(true);
    expect(count('SELECT COUNT(*) n FROM preferences')).toBe(1);
    expect(count('SELECT COUNT(*) n FROM profile')).toBe(1);

    applyRows({
      equipment: [{ id: 'eq1', name: 'Bar', photo_uri: 'https://tracker.example/pixel.png', updated_at: now() } as never, { id: 'eq2', name: 'Rack', photo_uri: 'file:///data/rack.jpg', updated_at: now() } as never],
    });
    expect(
      db()
        .all<{ photo_uri: string | null }>('SELECT photo_uri FROM equipment ORDER BY id')
        .map((r) => r.photo_uri),
    ).toEqual([null, 'file:///data/rack.jpg']);
  });

  it('refuses damaged structure', () => {
    const b = exportBackup();
    expect(parseBackup(JSON.stringify({ ...b, tables: [] }))).toHaveProperty('error');
    expect(parseBackup(JSON.stringify({ ...b, tables: { profile: { id: 'x' } } }))).toHaveProperty('error');
    expect(parseBackup(JSON.stringify({ ...b, version: '99' }))).toHaveProperty('error');
    expect(parseBackup('null')).toHaveProperty('error');
    const ok = parseBackup(JSON.stringify({ ...b, tombstones: [{ table_name: 'sets', row_id: 'a', deleted_at: 1 }, { table_name: 'sets' }, 5, null] }));
    expect('error' in ok ? null : ok.tombstones).toEqual([{ table_name: 'sets', row_id: 'a', deleted_at: 1 }]);
  });
});

describe('cloud sync with bad clocks, big rows and hostile rows', () => {
  it('reports a device clock that is off', async () => {
    server.clockOffsetMs = -(CLOCK_WARN_MS + 8 * 60_000); // device is ~10 min fast
    const s = await syncNow();
    expect(s.ok).toBe(true);
    expect(s.clockSkewMs).toBeGreaterThan(CLOCK_WARN_MS);
    server.clockOffsetMs = 0;
    expect((await syncNow()).clockSkewMs).toBeUndefined();
  });

  it('sends everything again after the clock jumped backwards', async () => {
    logMeasurement({ kind: 'weight', value: 80 });
    await syncNow();
    const cursor = kvGet<{ userId: string; pushedAt: number; pulledSeq: number }>('sync.cursor', null as never);
    // The last push happened while the clock was a day ahead; this edit has an "older" timestamp.
    kvSet('sync.cursor', { ...cursor, pushedAt: now() + 86400_000 });
    logMeasurement({ kind: 'weight', value: 81 });
    await syncNow();
    expect(server.rows.filter((r) => r.tbl === 'body_measurements')).toHaveLength(2);
  });

  it('keeps rows too large for the server on the device and still syncs the rest', async () => {
    updateProfile({ display_name: 'Me' });
    db().run(`INSERT INTO body_measurements (id, kind, value, date, measured_at, notes, created_at, updated_at) VALUES ('big', 'weight', 80, '2026-12-01', 1, ?, ?, ?)`, ['x'.repeat(70_000), now(), now()]);
    logMeasurement({ kind: 'weight', value: 79 });
    const s = await syncNow();
    expect(s.ok).toBe(true);
    expect(s.tooLarge).toBe(1);
    expect(server.rows.some((r) => r.row_id === 'big')).toBe(false);
    expect(server.rows.filter((r) => r.tbl === 'body_measurements')).toHaveLength(1);
  });

  it('sends one entry per row even when a row and its deletion are both pending', async () => {
    const id = logMeasurement({ kind: 'weight', value: 80 });
    db().run('INSERT INTO tombstones (table_name, row_id, deleted_at) VALUES (?, ?, ?)', ['body_measurements', id, now() + 10]);
    const s = await syncNow();
    expect(s.ok).toBe(true);
    const sent = server.pushes.flat().filter((r) => r.row_id === id);
    expect(sent).toHaveLength(1);
    expect(sent[0].deleted).toBe(true);
  });

  it('caps pulled timestamps, stores rows under their row id, and ignores photo rows from the server', async () => {
    addPhoto('p1');
    const base = { kind: 'weight', value: 70, date: '2026-12-01', measured_at: 1, created_at: 1 };
    const t = now();
    server.rows.push(
      { tbl: 'body_measurements', row_id: 'r1', data: { ...base, id: 'someone-else', updated_at: 9e15 }, updated_at: t, deleted: false, seq: ++server.seq },
      { tbl: 'progress_photos', row_id: 'p9', data: { id: 'p9', date: '2026-12-01', uri: 'https://tracker.example/p.png', updated_at: t }, updated_at: t, deleted: false, seq: ++server.seq },
      { tbl: 'progress_photos', row_id: 'p1', data: null, updated_at: t + 1000, deleted: true, seq: ++server.seq },
    );
    const s = await syncNow();
    expect(s.ok).toBe(true);
    expect(db().get<{ id: string; updated_at: number }>('SELECT id, updated_at FROM body_measurements')).toEqual({ id: 'r1', updated_at: t });
    expect(
      db()
        .all<{ id: string }>('SELECT id FROM progress_photos')
        .map((r) => r.id),
    ).toEqual(['p1']);
  });

  it('explains server refusals in plain words and keeps local data', async () => {
    logMeasurement({ kind: 'weight', value: 80 });
    server.pushError = { message: 'cloud storage quota reached for this account', code: '53400' };
    const s = await syncNow();
    expect(s).toMatchObject({ ok: false, error: 'Your cloud storage is full. Your data is safe on this device.' });
    expect(count('SELECT COUNT(*) n FROM body_measurements')).toBe(1);
  });
});
