import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));
vi.mock('@/services/supabase', () => ({ supabase: () => null, currentSession: async () => null, backendConfigured: () => false }));

import { emptyDraft, newSet, type DraftExercise } from '@/core/workout';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { invalidateExerciseIndex, saveCustomExercise, seedExercises } from '@/db/repos/exercises';
import { getProgram, saveProgram } from '@/db/repos/programs';
import { deleteSession, listPrs, recomputePrs, saveWorkout } from '@/db/repos/sessions';
import { getTemplate, listTemplates, saveTemplate } from '@/db/repos/templates';
import { friendlyError, setSocialApi } from '@/features/social/api';
import { isPosted, markPosted, rememberSettings, runAutoPost } from '@/features/social/autopost';
import { exerciseShare } from '@/features/social/exerciseShare';
import { createDemoSocialApi, createMemorySocialWorld } from '@/features/social/memoryApi';
import { importSnapshot, previewSnapshot, programSnapshot, templateSnapshot } from '@/features/social/share';
import { parseSnapshot } from '@/features/social/shareSchema';
import { prPost, prShareable, prSourceId, sessionPrs, workoutPost } from '@/features/social/summary';
import { DEFAULT_SETTINGS } from '@/features/social/types';
import { buildDraftExercise, currentBuildContext } from '@/features/workout/build';

import { freshDb } from './helpers/db';

const BENCH = 'bench-press-barbell';
const PULLUP = EXERCISES.find((e) => /^pull-?up$/i.test(e.name) || e.id === 'pull-up')?.id ?? EXERCISES.find((e) => /pull-?up/i.test(e.name) && e.loadType !== 'assisted')!.id;

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
  setSocialApi(null);
});

function ex(id: string, sets: { w: number | null; r: number; warm?: boolean }[], loadType?: DraftExercise['loadType']): DraftExercise {
  const base = buildDraftExercise(id, currentBuildContext({ gymId: null }))!;
  return { ...base, loadType: loadType ?? base.loadType, sets: sets.map((s, i) => newSet({ setType: s.warm ? 'warmup' : 'normal', weightKg: s.w, reps: s.r, completed: true, completedAt: Date.now() + i })) };
}

function logWorkout(name: string, at: number, exercises: DraftExercise[], bodyweightKg: number | null = null) {
  const d = { ...emptyDraft(name, at), bodyweightKg, exercises };
  return saveWorkout(d, { endedAt: at + 3600_000 });
}

describe('workout posts never reveal body weight', () => {
  it('builds a summary from training facts only', () => {
    const bw = 83.7;
    const r = logWorkout(
      'Upper A',
      Date.now() - 7200_000,
      [
        ex(BENCH, [
          { w: 40, r: 10, warm: true },
          { w: 100, r: 5 },
          { w: 100, r: 5 },
        ]),
        ex(
          PULLUP,
          [
            { w: null, r: 10 },
            { w: null, r: 8 },
          ],
          'none',
        ),
      ],
      bw,
    );
    const p = workoutPost(r.sessionId)!;
    expect(p).toMatchObject({ kind: 'workout', title: 'Upper A', duration_sec: 3600, exercise_count: 2, set_count: 4 });
    // 2 × 100 × 5 on the bar; the pull-ups (body weight only) add nothing; warm-ups excluded.
    expect(p.volume_kg).toBe(1000);
    expect(p.exercises).toEqual([
      { name: 'Bench Press (Barbell)', sets: 2, reps: 10 },
      { name: expect.any(String), sets: 2, reps: 18 },
    ]);
    const json = JSON.stringify(p);
    expect(json).not.toContain('83.7');
    expect(json).not.toMatch(/bodyweight|notes|rating|gym/i);
    expect(Object.keys(p).sort()).toEqual(['duration_sec', 'exercise_count', 'exercises', 'kind', 'performed_on', 'set_count', 'source_id', 'title', 'volume_kg']);
  });

  it('only shares PR kinds that do not depend on body weight', () => {
    expect(prShareable('weight', 'bodyweight_added')).toBe(true);
    expect(prShareable('e1rm', 'total')).toBe(true);
    expect(prShareable('e1rm', 'bodyweight_added')).toBe(false);
    expect(prShareable('set_volume', 'none')).toBe(false);
    expect(prShareable('session_volume', 'assisted')).toBe(false);
    expect(prShareable('reps', 'none')).toBe(true);
  });

  it('builds PR posts from stored PRs', () => {
    logWorkout('A', Date.now() - 5 * 86400_000, [ex(BENCH, [{ w: 80, r: 5 }])]);
    const s = logWorkout('B', Date.now() - 86400_000, [ex(BENCH, [{ w: 90, r: 5 }])]);
    const prs = sessionPrs(s.sessionId);
    expect(prs.length).toBeGreaterThan(0);
    const weight = prs.find((p) => p.kind === 'weight')!;
    expect(prPost(weight, weight.exercise_name)).toMatchObject({ kind: 'pr', pr_kind: 'weight', pr_value: 90, pr_weight_kg: 90, pr_reps: 5, title: 'Bench Press (Barbell)' });
    expect(listPrs().length).toBe(prs.length);

    // Recomputing history keeps PR row ids (deterministic), so synced devices update the same row
    // instead of gaining a duplicate, and the post id stays the same (auto-sharing never posts a
    // PR twice).
    const key = prSourceId(weight);
    recomputePrs([BENCH]);
    const again = sessionPrs(s.sessionId).find((p) => p.kind === 'weight')!;
    expect(again.id).toBe(weight.id);
    expect(prSourceId(again)).toBe(key);
    const tomb = () => db().get<{ n: number }>("SELECT COUNT(*) AS n FROM tombstones WHERE table_name = 'personal_records' AND row_id = ?", [weight.id])!.n;
    expect(tomb()).toBe(0);
    // Deleting the workout soft-deletes its PR rows; the deletion syncs with the row itself.
    deleteSession(s.sessionId);
    expect(db().get<{ deleted_at: number | null }>('SELECT deleted_at FROM personal_records WHERE id = ?', [weight.id])!.deleted_at).not.toBeNull();
  });
});

describe('sharing templates and programs', () => {
  function makeTemplate() {
    const custom = saveCustomExercise({ name: 'Banded Wobble Press', primary: ['side_delts'], secondary: ['upper_back'], equipment: 'cable', mechanic: 'isolation', loadType: 'stack', cues: ['Thumbs up'] });
    invalidateExerciseIndex();
    const set = (n: number, w: number | null = 60) => ({ id: '', setType: 'normal' as const, targetReps: n, targetWeightKg: w, targetRir: 2, targetDurationSec: null, targetDistanceM: null });
    const id = saveTemplate({
      name: 'Push Day',
      folderId: null,
      notes: 'Heavy first',
      warmupNotes: null,
      color: null,
      exercises: [
        {
          id: '',
          exerciseId: BENCH,
          name: 'Barbell Bench Press',
          supersetGroup: null,
          repMin: 5,
          repMax: 8,
          targetRir: 2,
          restSec: 180,
          loadType: null,
          progression: 'double',
          notes: null,
          alternatives: [],
          sets: [set(8, 100), set(8, 100)],
        },
        {
          id: '',
          exerciseId: custom,
          name: 'Banded Wobble Press',
          supersetGroup: null,
          repMin: 12,
          repMax: 15,
          targetRir: 1,
          restSec: 60,
          loadType: null,
          progression: 'double',
          notes: 'Slow',
          alternatives: [],
          sets: [set(15, 7.5)],
        },
      ],
    });
    return { id, custom };
  }

  it('snapshots carry exercise definitions but no weights', () => {
    const { id, custom } = makeTemplate();
    const s = templateSnapshot(id)!;
    expect(s.kind).toBe('template');
    expect(s.template!.exercises.map((e) => e.exerciseId)).toEqual([BENCH, custom]);
    expect(JSON.stringify(s)).not.toContain('targetWeightKg');
    expect(s.exercises.find((d) => d.id === custom)).toMatchObject({ builtin: false, name: 'Banded Wobble Press', cues: ['Thumbs up'] });
    expect(s.exercises.find((d) => d.id === BENCH)).toMatchObject({ builtin: true, instructions: [] });
  });

  it('imports a friend’s template as a new copy, dedupes custom exercises and leaves history alone', async () => {
    const { id } = makeTemplate();
    const snapshot = JSON.parse(JSON.stringify(templateSnapshot(id)));
    // Recipient: a different device with their own history and template.
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    invalidateExerciseIndex();
    logWorkout('My workout', Date.now() - 86400_000, [ex(BENCH, [{ w: 70, r: 8 }])]);
    const mine = saveTemplate({ name: 'Push Day', folderId: null, notes: null, warmupNotes: null, color: null, exercises: [] });
    const sessionsBefore = JSON.stringify(db().all('SELECT * FROM workout_sessions ORDER BY id'));
    const setsBefore = JSON.stringify(db().all('SELECT * FROM sets ORDER BY id'));

    const parsed = parseSnapshot(snapshot, 'template');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const preview = previewSnapshot(parsed.snapshot);
    expect(preview.newExercises).toEqual(['Banded Wobble Press']);
    const r1 = importSnapshot(parsed.snapshot, { from: '@sam' });
    expect(r1.createdExercises).toBe(1);
    const t = getTemplate(r1.templateIds[0])!;
    expect(t.name).toBe('Push Day (2)');
    expect(t.notes).toContain('Shared by @sam');
    expect(t.exercises.map((e) => e.name)).toEqual(['Bench Press (Barbell)', 'Banded Wobble Press']);
    expect(t.exercises[0].exerciseId).toBe(BENCH);
    expect(t.exercises.flatMap((e) => e.sets.map((s) => s.targetWeightKg))).toEqual([null, null, null]);

    // Second import: the custom exercise is reused, not duplicated.
    const r2 = importSnapshot(parsed.snapshot);
    expect(r2.createdExercises).toBe(0);
    expect(getTemplate(r2.templateIds[0])!.exercises[1].exerciseId).toBe(t.exercises[1].exerciseId);
    expect(db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM exercises WHERE name = 'Banded Wobble Press'`)!.n).toBe(1);

    // History and the recipient's own template are untouched.
    expect(JSON.stringify(db().all('SELECT * FROM workout_sessions ORDER BY id'))).toBe(sessionsBefore);
    expect(JSON.stringify(db().all('SELECT * FROM sets ORDER BY id'))).toBe(setsBefore);
    expect(getTemplate(mine)!.name).toBe('Push Day');
  });

  it('maps a friend’s custom exercise to my built-in one with the same name, and never reuses their id', () => {
    const def = {
      id: 'their-id',
      builtin: false,
      name: 'cable y raise',
      aliases: [],
      primary: ['side_delts' as const],
      secondary: [],
      equipment: 'cable' as const,
      category: 'strength' as const,
      pattern: 'other' as const,
      mechanic: 'isolation' as const,
      level: 'intermediate' as const,
      metric: 'weight_reps' as const,
      loadType: 'stack' as const,
      unilateral: false,
      instructions: [],
      cues: [],
      repMin: 12,
      repMax: 15,
      restSec: 60,
    };
    const builtin = db().get<{ id: string }>(`SELECT id FROM exercises WHERE id = 'y-raise-cable' AND is_builtin = 1`)!.id;
    const r = exerciseShare.resolveOnImport([def, { ...def, id: BENCH, name: 'Something new', equipment: 'machine' as never }]);
    expect(r.ids.get('their-id')).toBe(builtin);
    expect(r.ids.get(BENCH)).not.toBe(BENCH); // a custom claiming a built-in id gets a fresh id
    expect(r.created).toBe(1);
    expect(db().get<{ name: string }>('SELECT name FROM exercises WHERE id = ?', [BENCH])!.name).toBe('Bench Press (Barbell)');
  });

  it('imports a program with its templates as a draft', () => {
    const { id } = makeTemplate();
    const pid = saveProgram({
      name: 'PPL',
      description: '3-day',
      goal: null,
      lengthWeeks: 6,
      cycleDays: 7,
      notes: null,
      days: [
        { id: '', dayIndex: 0, week: null, kind: 'workout', templateId: id, label: null, notes: null },
        { id: '', dayIndex: 1, week: null, kind: 'rest', templateId: null, label: null, notes: null },
      ],
      blocks: [{ id: '', name: 'Deload', kind: 'deload', startWeek: 6, endWeek: 6, volumeTargets: {}, intensityNote: null }],
    });
    const snap = JSON.parse(JSON.stringify(programSnapshot(pid)));
    const parsed = parseSnapshot(snap, 'program');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(previewSnapshot(parsed.snapshot).subtitle).toBe('6 weeks · 7-day cycle · 1 workout days');
    const r = importSnapshot(parsed.snapshot);
    const p = getProgram(r.programId!)!;
    expect(p.name).toBe('PPL (2)');
    expect(p.status).toBe('draft');
    expect(p.days.find((d) => d.kind === 'workout')!.templateId).toBe(r.templateIds[0]);
    expect(p.blocks).toHaveLength(1);
    expect(listTemplates().length).toBe(2);
  });

  it('rejects damaged or hostile snapshots and drops unknown fields', () => {
    expect(parseSnapshot(null).ok).toBe(false);
    expect(parseSnapshot({ format: 'forge-share', version: 1, kind: 'template' }).ok).toBe(false);
    expect(parseSnapshot({ format: 'forge-share', version: 99, kind: 'template', template: { ref: 'x', name: 'x', exercises: [] } }).ok).toBe(false);
    const big = { format: 'forge-share', version: 1, kind: 'template', template: { ref: 'x', name: 'x', exercises: Array.from({ length: 41 }, () => ({ exerciseId: BENCH, name: 'b', sets: [] })) }, exercises: [] };
    expect(parseSnapshot(big).ok).toBe(false);
    const badSet = { format: 'forge-share', version: 1, kind: 'template', template: { ref: 'x', name: 'x', exercises: [{ exerciseId: BENCH, name: 'b', sets: [{ setType: 'DROP TABLE' }] }] }, exercises: [] };
    expect(parseSnapshot(badSet).ok).toBe(false);
    const extra = parseSnapshot({ format: 'forge-share', version: 1, kind: 'template', bodyweight_kg: 80, template: { ref: 'x', name: 'Legs', exercises: [], weight: 90 }, exercises: [] });
    expect(extra.ok).toBe(true);
    if (extra.ok) expect(JSON.stringify(extra.snapshot)).not.toMatch(/bodyweight|weight"/);
    expect(parseSnapshot({ format: 'forge-share', version: 1, kind: 'program', template: { ref: 'x', name: 'x', exercises: [] } }, 'template').ok).toBe(false);
  });
});

describe('in-memory social world (mirrors the SQL rules)', () => {
  it('invites, visibility, privacy defaults and blocking', async () => {
    const w = createMemorySocialWorld();
    for (const u of ['a', 'b', 'c']) w.addUser(u, { handle: `user_${u}`, display_name: u.toUpperCase() });
    const a = w.as('a');
    const b = w.as('b');
    const c = w.as('c');
    expect((await a.getSettings()).ok && (await a.getSettings())).toMatchObject({ data: { share_workouts: false, share_prs: false, appear_in_challenges: false } });
    const inv = await a.createInvite(1, 7);
    expect(inv.ok).toBe(true);
    if (!inv.ok) return;
    expect(inv.data.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{12}$/);
    expect(await b.previewInvite(inv.data.code.toLowerCase())).toMatchObject({ ok: true, data: { status: 'ok', inviter: { handle: 'user_a' } } });
    expect(await b.redeemInvite(inv.data.code)).toMatchObject({ ok: true, data: { status: 'ok' } });
    expect(await c.redeemInvite(inv.data.code)).toMatchObject({ ok: true, data: { status: 'expired' } });

    const post = { kind: 'workout' as const, source_id: 's1', title: 'Push', performed_on: '2026-12-01', duration_sec: 3600, exercise_count: 1, set_count: 3, volume_kg: 1000, exercises: [] };
    expect((await a.post(post)).ok).toBe(false); // sharing is off by default
    await a.updateSettings({ share_workouts: true });
    expect(await a.post(post)).toMatchObject({ ok: true, data: { duplicate: false } });
    expect(await a.post(post)).toMatchObject({ ok: true, data: { duplicate: true } });
    expect((await b.feed()).ok && ((await b.feed()) as { data: unknown[] }).data).toHaveLength(1);
    expect(((await c.feed()) as { data: unknown[] }).data).toHaveLength(0);

    await a.block('b');
    expect(((await b.feed()) as { data: unknown[] }).data).toHaveLength(0);
    expect(((await a.friends()) as { data: unknown[] }).data).toHaveLength(0);
    expect(((await a.blocked()) as { data: { handle: string }[] }).data[0].handle).toBe('user_b');
    expect(await w.as(null).friends()).toMatchObject({ ok: false, code: 'signed_out' });
  });
});

describe('automatic posting', () => {
  it('posts only workouts finished after it was turned on, once, and retries when offline', async () => {
    const w = createMemorySocialWorld();
    w.addUser('me', { handle: 'me_me', display_name: 'Me' });
    const api = w.as('me');
    setSocialApi(api);
    logWorkout('Before', Date.now() - 3 * 86400_000, [ex(BENCH, [{ w: 60, r: 8 }])]);
    const settings = { ...DEFAULT_SETTINGS, share_workouts: true, share_prs: false, auto_post_workouts: true, auto_share_prs: false, appear_in_challenges: false };
    await api.updateSettings(settings);
    rememberSettings('me', settings, Date.now() - 1000);
    const after = logWorkout('After', Date.now() - 500, [ex(BENCH, [{ w: 65, r: 8 }])]);

    // Offline: nothing is marked posted, so the next run retries.
    const offline = { ...api, post: async () => ({ ok: false as const, error: 'You appear to be offline.' }) };
    setSocialApi(offline);
    expect(await runAutoPost()).toMatchObject({ posted: 0, failed: 1 });
    expect(isPosted('workout', after.sessionId)).toBe(false);

    setSocialApi(api);
    expect(await runAutoPost()).toMatchObject({ posted: 1, failed: 0 });
    expect(isPosted('workout', after.sessionId)).toBe(true);
    expect(await runAutoPost()).toMatchObject({ posted: 0 });
    const mine = await api.myPosts();
    expect(mine.ok && mine.data.map((p) => p.title)).toEqual(['After']);

    // Turning the switch off stops auto-posting.
    rememberSettings('me', { ...settings, auto_post_workouts: false });
    logWorkout('Later', Date.now(), [ex(BENCH, [{ w: 70, r: 8 }])]);
    expect(await runAutoPost()).toMatchObject({ skipped: 'off' });
    markPosted('workout', 'x');
    expect(isPosted('workout', 'x')).toBe(true);
  });
});

describe('seeded demo (stub web builds)', () => {
  it('has a shared template that imports cleanly', async () => {
    const api = createDemoSocialApi();
    expect(await api.saveProfile({ handle: 'me_me', display_name: 'Me', avatar_color: 'lime', avatar_initials: null })).toMatchObject({ ok: true });
    const inbox = await api.inbox();
    if (!inbox.ok) throw new Error(inbox.error);
    expect(inbox.data.map((i) => i.title)).toEqual(['Sam’s Push Day']);
    const item = await api.getShared(inbox.data[0].id);
    if (!item.ok || !item.data) throw new Error('missing');
    const parsed = parseSnapshot(item.data.snapshot, 'template');
    if (!parsed.ok) throw new Error(parsed.error);
    const r = importSnapshot(parsed.snapshot, { from: '@sam_lifts' });
    expect(r.createdExercises).toBe(1);
    expect(getTemplate(r.templateIds[0])!.exercises.map((e) => e.name)).toEqual(['Bench Press (Barbell)', 'Half-Kneeling Cable Y-Raise']);
  });
});

describe('error messages', () => {
  it('maps server errors to plain sentences', () => {
    expect(friendlyError({ code: '23505', message: 'duplicate key value violates unique constraint "profiles_handle_key"' })).toBe('That handle is taken. Try another.');
    expect(friendlyError({ code: '54000', message: 'too many requests' })).toMatch(/Too many/);
    expect(friendlyError({ code: 'P0001', message: 'create your Friends profile first' })).toBe('Create your Friends profile first');
    expect(friendlyError({ message: 'TypeError: Failed to fetch' })).toBe('You appear to be offline.');
  });
});
