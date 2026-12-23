import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

// In-memory stand-in for the Supabase sync_rows table + sync_push RPC (same LWW rule as the SQL).
type ServerRow = { user_id: string; tbl: string; row_id: string; data: unknown; updated_at: number; deleted: boolean; seq: number };
const server = { rows: [] as ServerRow[], seq: 0, user: { id: 'user-1', email: 'a@example.com', is_anonymous: false } };
const fakeClient = {
  rpc: async (name: string, args: { p_rows: { tbl: string; row_id: string; data: unknown; updated_at: number; deleted: boolean }[] }) => {
    if (name !== 'sync_push') return { error: { message: 'unknown rpc' } };
    for (const r of args.p_rows) {
      const ex = server.rows.find((x) => x.tbl === r.tbl && x.row_id === r.row_id);
      if (!ex) server.rows.push({ user_id: server.user.id, ...r, data: r.deleted ? null : r.data, seq: ++server.seq });
      else if (ex.updated_at < r.updated_at) Object.assign(ex, { data: r.deleted ? null : r.data, updated_at: r.updated_at, deleted: r.deleted, seq: ++server.seq });
    }
    return { error: null };
  },
  from: () => {
    let gt = 0;
    let lim = 1000;
    const q = {
      select: () => q,
      gt: (_c: string, v: number) => ((gt = v), q),
      order: () => q,
      limit: (n: number) => (
        (lim = n),
        Promise.resolve({
          data: server.rows
            .filter((r) => r.seq > gt)
            .sort((a, b) => a.seq - b.seq)
            .slice(0, lim),
          error: null,
        })
      ),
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

import { detectDelimiter, parseCsv, toCsv } from '@/core/data/csv';
import { parseDateTime, parseDuration, parseWorkoutCsv, type ImportResult } from '@/core/data/importers';
import { db } from '@/db/driver';
import { now, kvSet } from '@/db/helpers';

const weights = () =>
  db()
    .all<{ value: number }>("SELECT value FROM body_measurements WHERE kind = 'weight' AND deleted_at IS NULL ORDER BY value")
    .map((r) => r.value);
import { backupSummary, deleteAllData, exportBackup, matchExercise, newerOnDevice, parseBackup, planImport, restoreBackup, runImport, workoutsCsv } from '@/db/repos/backup';
import { logMeasurement } from '@/db/repos/body';
import { invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { listSessions } from '@/db/repos/sessions';
import { getPreferences, getProfile, updatePreferences, updateProfile } from '@/db/repos/settings';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { newerNote } from '@/features/settings/restoreBackup';
import { syncNow } from '@/services/sync';

import { freshDb } from './helpers/db';

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
});

const STRONG = `Date;Workout Name;Duration;Exercise Name;Set Order;Weight;Reps;Distance;Seconds;Notes;Workout Notes;RPE
2024-05-01 18:30:00;Push A;1h 5m;Bench Press (Barbell);W;95;10;0;0;;Felt good;
2024-05-01 18:30:00;Push A;1h 5m;Bench Press (Barbell);1;185;8;0;0;;Felt good;8
2024-05-01 18:30:00;Push A;1h 5m;Bench Press (Barbell);2;185;7;0;0;"tight, but ok";Felt good;9
2024-05-01 18:30:00;Push A;1h 5m;Rest Timer;Rest Timer;0;0;0;90;;;
2024-05-01 18:30:00;Push A;1h 5m;Zercher Wobble Thing;1;50;12;0;0;;;
2024-05-03 07:00:00;Legs;45m;Squat (Barbell);1;225;5;0;0;;;
2024-05-06 18:00:00;Push A;1h;Bench Press (Barbell);1;195;6;0;0;;;
`;

const HEVY = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"
"Upper","26 Nov 2024, 18:05","26 Nov 2024, 19:10","","Bench Press (Barbell)","","",0,"warmup",40,10,,,
"Upper","26 Nov 2024, 18:05","26 Nov 2024, 19:10","","Bench Press (Barbell)","","",1,"normal",80,8,,,8.5
"Upper","26 Nov 2024, 18:05","26 Nov 2024, 19:10","","Plank","","",0,"normal",,,,60,
`;

describe('csv', () => {
  it('parses quotes, escaped quotes, CRLF, BOM and other delimiters', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
    ]);
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(parseCsv('a;b\n1;"2;3"')).toEqual([
      ['a', 'b'],
      ['1', '2;3'],
    ]);
  });
  it('round-trips through toCsv', () => {
    const text = toCsv(['n', 'note'], [[1.23456, 'a, "b"']]);
    expect(parseCsv(text)).toEqual([
      ['n', 'note'],
      ['1.235', 'a, "b"'],
    ]);
  });
});

describe('date and duration parsing', () => {
  it('reads the formats Strong and Hevy use, in local time', () => {
    expect(parseDateTime('2024-05-01 18:30:00')).toBe(new Date(2024, 4, 1, 18, 30).getTime());
    expect(parseDateTime('26 Nov 2024, 18:05')).toBe(new Date(2024, 10, 26, 18, 5).getTime());
    expect(parseDateTime('Nov 26, 2024 6:05 PM')).toBe(new Date(2024, 10, 26, 18, 5).getTime());
    expect(parseDateTime('nonsense')).toBeNull();
  });
  it('reads durations', () => {
    expect(parseDuration('1h 5m')).toBe(3900);
    expect(parseDuration('45m')).toBe(2700);
    expect(parseDuration('1:05:00')).toBe(3900);
    expect(parseDuration('')).toBeNull();
  });
});

describe('workout import', () => {
  it('parses Strong exports: groups workouts, keeps set types, converts lb, skips rest rows', () => {
    const r = parseWorkoutCsv(STRONG, { weightUnit: 'lb' }) as ImportResult;
    expect(r.format).toBe('strong');
    expect(r.workouts).toHaveLength(3);
    const push = r.workouts[0];
    expect(push.durationSec).toBe(3900);
    expect(push.exercises.map((e) => e.name)).toEqual(['Bench Press (Barbell)', 'Zercher Wobble Thing']);
    expect(push.exercises[0].sets.map((s) => s.setType)).toEqual(['warmup', 'normal', 'normal']);
    expect(push.exercises[0].sets[1].weightKg).toBeCloseTo(83.91, 1);
    expect(push.exercises[0].sets[2].notes).toBe('tight, but ok');
    expect(r.skippedRows).toBe(1);
  });
  it('parses Hevy exports including timed sets', () => {
    const r = parseWorkoutCsv(HEVY, { weightUnit: 'lb' }) as ImportResult;
    expect(r.format).toBe('hevy');
    expect(r.workouts[0].durationSec).toBe(65 * 60);
    expect(r.workouts[0].exercises[0].sets[1]).toMatchObject({ weightKg: 80, reps: 8, rpe: 8.5, setType: 'normal' });
    expect(r.workouts[0].exercises[1].sets[0].durationSec).toBe(60);
  });
  it('rejects files it does not understand', () => {
    expect(parseWorkoutCsv('foo,bar\n1,2', { weightUnit: 'kg' })).toHaveProperty('error');
  });
  it('maps "Name (Equipment)" names onto the library and keeps unknown ones', () => {
    expect(matchExercise('Bench Press (Barbell)')?.name).toBe('Bench Press (Barbell)');
    expect(matchExercise('Barbell Bench Press')?.id).toBe('bench-press-barbell');
    expect(matchExercise('Bench Press (Dumbbell)')?.name).toBe('Bench Press (Dumbbell)');
    expect(matchExercise('Incline Bench Press (Dumbbell)')?.id).toBe('incline-press-dumbbell');
    expect(matchExercise('Zercher Wobble Thing')).toBeNull();
  });
  it('imports once, computes PRs, and never duplicates on re-import', () => {
    const r = parseWorkoutCsv(STRONG, { weightUnit: 'lb' }) as ImportResult;
    const plan = planImport(r.workouts);
    expect(plan.unmatched).toEqual(['Zercher Wobble Thing']);
    const res = runImport(plan, 'strong');
    expect(res).toEqual({ imported: 3, createdExercises: 1 });
    const sessions = listSessions();
    expect(sessions).toHaveLength(3);
    expect(sessions.every((s) => s.name === 'Push A' || s.name === 'Legs')).toBe(true);
    expect(db().get<{ n: number }>('SELECT COUNT(*) n FROM personal_records')!.n).toBeGreaterThan(0);
    const again = planImport(r.workouts);
    expect(again.duplicates).toBe(3);
    expect(runImport(again, 'strong').imported).toBe(0);
    expect(listSessions()).toHaveLength(3);
  });
  it('re-imports its own CSV export', () => {
    runImport(planImport((parseWorkoutCsv(STRONG, { weightUnit: 'lb' }) as ImportResult).workouts), 'strong');
    const csv = workoutsCsv('kg');
    const back = parseWorkoutCsv(csv, { weightUnit: 'lb' }) as ImportResult;
    expect(back.format).toBe('forge');
    expect(back.workouts.reduce((n, w) => n + w.exercises.reduce((m, e) => m + e.sets.length, 0), 0)).toBe(6);
    expect(back.workouts[0].exercises[0].sets[1].weightKg).toBeCloseTo(83.91, 1);
  });
});

describe('backup and delete', () => {
  it('exports, deletes everything, and restores', () => {
    updateProfile({ display_name: 'Sam' });
    logMeasurement({ kind: 'weight', value: 80 });
    runImport(planImport((parseWorkoutCsv(STRONG, { weightUnit: 'lb' }) as ImportResult).workouts), 'strong');
    const b = parseBackup(JSON.stringify(exportBackup()));
    if ('error' in b) throw new Error(b.error);
    expect(backupSummary(b)).toMatchObject({ workouts: 3, weighIns: 1 });
    expect(b.tables.exercises?.every((e) => e.is_builtin === 0)).toBe(true);

    deleteAllData();
    expect(listSessions()).toHaveLength(0);
    expect(getProfile().display_name).toBeNull();
    expect(db().get<{ n: number }>('SELECT COUNT(*) n FROM exercises WHERE is_builtin = 1')!.n).toBe(EXERCISES.length);

    restoreBackup(b);
    expect(listSessions()).toHaveLength(3);
    expect(getProfile().display_name).toBe('Sam');
    expect(weights()).toEqual([80]);
  });
  it('keeps local edits that are newer than the backup', () => {
    updateProfile({ display_name: 'Old' });
    const b = exportBackup();
    updateProfile({ display_name: 'Newer' });
    db().run('UPDATE profile SET updated_at = ? WHERE id IS NOT NULL', [now() + 1000]);
    restoreBackup(b);
    expect(getProfile().display_name).toBe('Newer');
  });
  it('restoring onto a fresh install (before setup) brings back the profile and settings', async () => {
    updateProfile({ display_name: 'Jordan', onboarded_at: 1_700_000_000_000 });
    updatePreferences({ unit_weight: 'lb', sleep_goal_min: 465 });
    const b = parseBackup(JSON.stringify(exportBackup()));
    if ('error' in b) throw new Error(b.error);
    await freshDb(); // a new phone: first-run screen, nothing set up yet
    expect(newerOnDevice(b).rows).toBe(0);
    restoreBackup(b);
    expect(getProfile()).toMatchObject({ display_name: 'Jordan', onboarded_at: 1_700_000_000_000 });
    expect(getPreferences()).toMatchObject({ unit_weight: 'lb', sleep_goal_min: 465 });
  });
  it('says which items on this device are newer than the backup (they are kept, not replaced)', async () => {
    updateProfile({ display_name: 'Jordan', onboarded_at: 1_700_000_000_000 });
    logMeasurement({ kind: 'weight', value: 84 });
    const b = parseBackup(JSON.stringify(exportBackup()));
    if ('error' in b) throw new Error(b.error);
    // Setting up again on the new device before restoring: newer profile and settings.
    await freshDb();
    updateProfile({ display_name: 'J', onboarded_at: now() });
    updatePreferences({ unit_weight: 'kg' });
    db().run('UPDATE profile SET updated_at = ?', [now() + 1000]);
    db().run('UPDATE preferences SET updated_at = ?', [now() + 1000]);
    const newer = newerOnDevice(b);
    expect(newer).toEqual({ rows: 2, tables: ['profile', 'preferences'] });
    expect(newerNote(newer)).toBe('2 items on this device are newer than the backup and will be kept, not replaced: your profile and settings.');
    expect(newerNote({ rows: 0, tables: [] })).toBeNull();
    restoreBackup(b);
    expect(getProfile().display_name).toBe('J');
    expect(weights()).toEqual([84]); // everything else in the backup was restored
  });
  it('refuses foreign or future files', () => {
    expect(parseBackup('{"hello":1}')).toHaveProperty('error');
    expect(parseBackup('not json')).toHaveProperty('error');
    expect(parseBackup(JSON.stringify({ ...exportBackup(), schema: 999 }))).toHaveProperty('error');
  });
});

describe('cloud sync (last writer wins)', () => {
  beforeEach(() => {
    server.rows = [];
    server.seq = 0;
    server.user.is_anonymous = false;
    // This device was linked to the account (Profile › Account & sync); since 1.8 a sync never claims an unlinked device.
    kvSet('account.owner', { id: server.user.id, email: server.user.email, linkedAt: now() });
  });

  it('pushes local rows, then pulls rows from another device', async () => {
    logMeasurement({ kind: 'weight', value: 80 });
    const first = await syncNow();
    expect(first.ok).toBe(true);
    expect(server.rows.some((r) => r.tbl === 'body_measurements')).toBe(true);
    expect(server.rows.some((r) => r.tbl === 'exercises')).toBe(false); // built-in library is not uploaded

    // Another device logs a weigh-in.
    const other = { ...(server.rows.find((r) => r.tbl === 'body_measurements')!.data as Record<string, unknown>), id: 'remote-1', value: 79, updated_at: now() + 5 };
    server.rows.push({ user_id: 'user-1', tbl: 'body_measurements', row_id: 'remote-1', data: other, updated_at: Number(other.updated_at), deleted: false, seq: ++server.seq });
    const second = await syncNow();
    expect(second.pulled).toBe(1);
    expect(weights()).toEqual([79, 80]);
  });

  it('does not let an older remote copy overwrite a newer local edit', async () => {
    updateProfile({ display_name: 'Local' });
    await syncNow();
    const remote = server.rows.find((r) => r.tbl === 'profile')!;
    server.rows.push({ ...remote, row_id: remote.row_id, data: { ...(remote.data as object), display_name: 'Stale', updated_at: 1 }, updated_at: 1, seq: ++server.seq });
    await syncNow();
    expect(getProfile().display_name).toBe('Local');
  });

  it('applies remote deletions', async () => {
    const id = logMeasurement({ kind: 'weight', value: 81 });
    await syncNow();
    server.rows.push({ user_id: 'user-1', tbl: 'body_measurements', row_id: id, data: null, updated_at: now() + 10_000, deleted: true, seq: ++server.seq });
    await syncNow();
    expect(weights()).toHaveLength(0);
  });

  it('requires an email account', async () => {
    server.user.is_anonymous = true;
    const s = await syncNow();
    expect(s.ok).toBe(false);
    expect(server.rows).toHaveLength(0);
  });
});
