/**
 * Progression on Friends: what leaves the device (built from a ProgressionState), how friends'
 * shared progression is read back, the in-memory server's parity with
 * supabase/migrations/20261208000100_progression_social.sql (the SQL itself is checked against
 * PostgreSQL by supabase/tests/60_progression_social.test.sql), the Supabase row mapping and
 * the background sync.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/supabase', () => ({ supabase: () => null, currentSession: async () => null, backendConfigured: () => false }));

import { addDays, today as todayKey, weekday, type DayKey } from '@/core/dates';
import { DEFAULT_PROGRESSION_PREFS, type ProgressionPrefs } from '@/core/progression/prefs';
import { ATTRIBUTE_LABELS, ATTRIBUTES, levelProgress, type Rank, type XpSource } from '@/core/progression/rules';
import type { MasteryState, ProgressionState, XpEvent } from '@/core/progression/types';
import { db } from '@/db/driver';
import { updatePreferences } from '@/db/repos/settings';
import { friendlyError, mapProgress, mapScore, NEEDS_UPDATE, needsServerUpdate, setSocialApi } from '@/features/social/api';
import { rememberSettings, runProgressSync } from '@/features/social/autopost';
import { createDemoSocialApi, createMemorySocialWorld, progressScores, validAvatarFigure, validSharedAchievements, validSharedMastery } from '@/features/social/memoryApi';
import {
  achievementTitle,
  buildProgressProfile,
  buildProgressWeeks,
  compareProgress,
  friendProgressView,
  hasAnyShared,
  leaderboardAccess,
  masteryTotals,
  mondayOf,
  prMasteryRank,
  progressChallengeDates,
  sanitizeFigure,
  scoreText,
  sharedAchievements,
  sharedMastery,
  sharedSummary,
  SHARE_LIMITS,
  type ShareContext,
} from '@/features/social/progression';
import { pinnedAchievements, setProgressionSource } from '@/features/social/progressionSource';
import { planProgressSync, PROGRESS_MEMO_KEY, type ProgressSyncInput } from '@/features/social/progressSync';
import { DEFAULT_SETTINGS, normalizeSettings, PROGRESSION_SWITCHES, type FeedPost, type ProgressWeek, type SocialSettings } from '@/features/social/types';
import { kvGet, kvSet } from '@/db/helpers';

import { freshDb } from './helpers/db';

// ───────────── Fixtures ─────────────

const TODAY = '2026-12-09'; // a Wednesday
const MON = '2026-12-07';
const PREV = '2026-11-30';

const mastery = (exerciseId: string, name: string, level: number, rank: Rank): MasteryState => ({
  ...levelProgress(level * 100, 'mastery'),
  level,
  exerciseId,
  name,
  category: 'strength',
  rank,
  next: null,
  days: 4,
  workingSets: 12,
  recordDays: 1,
  firstDate: '2026-10-01',
  lastDate: TODAY,
});

const ev = (day: DayKey, source: XpSource, sessionId?: string): XpEvent => ({ day, source, xp: 10, attribute: null, ...(sessionId ? { sessionId } : {}) });

function makeState(over: Partial<ProgressionState> = {}): ProgressionState {
  const attrs = ATTRIBUTES.map((key, i) => ({
    ...levelProgress(500, 'attribute'),
    key,
    label: ATTRIBUTE_LABELS[key],
    level: [6, 3, 5, 2, 1][i],
    xp: key === 'recovery' ? 0 : 500,
    last28Xp: 0,
    weekly: [],
    levelSince: null,
  }));
  return {
    asOf: TODAY,
    overall: { ...levelProgress(4000, 'overall'), level: 9, levelSince: null },
    attributes: attrs,
    mastery: [mastery('bench-press-barbell', 'Barbell Bench Press', 8, 'D'), mastery('back-squat-barbell', 'Barbell Back Squat', 11, 'C')],
    streak: { weeks: 4, best: 6, target: 3, thisWeek: 2, onBreak: false },
    bySource: {} as ProgressionState['bySource'],
    weekly: [],
    last28Xp: 0,
    milestones: [],
    counts: { workouts: 20, trainingDays: 20, workingSets: 200, records: 5, cardioMinutes: 0, mobilityDays: 0, restDays: 0, checkins: 0, sleepGoalNights: 0, habitsDone: 0 },
    duplicateSessions: [],
    events: [
      ev(PREV, 'training_day'),
      ev(PREV, 'working_sets', 'p1'),
      ev(PREV, 'plan', 'p1'),
      ev('2026-12-02', 'training_day'),
      ev('2026-12-02', 'working_sets', 'p2'),
      ev('2026-12-02', 'record', 'p2'),
      ev(MON, 'training_day'),
      ev(MON, 'working_sets', 's1'),
      ev(MON, 'plan', 's1'),
      ev(MON, 'improvement', 's1'),
      ev(MON, 'improvement', 's1'),
      ev(MON, 'working_sets', 'dup'),
      ev(TODAY, 'training_day'),
      ev(TODAY, 'working_sets', 's2'),
      ev(TODAY, 'record', 's2'),
      ev(TODAY, 'cardio'),
    ],
    ...over,
  };
}

const ALL_ON: SocialSettings = { ...DEFAULT_SETTINGS, share_level: true, share_mastery: true, share_streak: true, share_achievements: true, share_avatar_figure: true, appear_on_leaderboards: true };
const prefs = (p: Partial<ProgressionPrefs> = {}): ProgressionPrefs => ({ ...DEFAULT_PROGRESSION_PREFS, ...p });
const ctx = (over: Partial<ShareContext> = {}): ShareContext => ({ settings: ALL_ON, prefs: prefs(), pinned: [], figure: null, today: TODAY, ...over });
const FIGURE = { v: 1, skinTone: 'tone3', hair: 'short', hairColor: '#3a2a1a', height: 0.6, accessories: ['cap'] };

// ───────────── What leaves the device ─────────────

describe('building the shared profile', () => {
  it('shares nothing while every switch is off (the default)', () => {
    expect(buildProgressProfile(makeState(), ctx({ settings: DEFAULT_SETTINGS }))).toBeNull();
    for (const k of PROGRESSION_SWITCHES) expect(DEFAULT_SETTINGS[k]).toBe(false);
  });

  it('includes only fields whose switch is on, and only known keys', () => {
    const only = (patch: Partial<SocialSettings>) =>
      buildProgressProfile(makeState(), ctx({ settings: { ...DEFAULT_SETTINGS, ...patch }, pinned: [{ id: 'workouts_10', earned_on: '2026-11-01' }], figure: FIGURE as never }));
    const level = only({ share_level: true })!;
    expect(level).toMatchObject({ level: 9, streak_weeks: null, mastery: null, achievements: null, avatar_figure: null });
    // Recovery has no XP yet, so it is left out rather than shown as level 1.
    expect(level.attributes).toEqual({ strength: 6, endurance: 3, consistency: 5, mobility: 2 });
    expect(Object.keys(level).sort()).toEqual(['achievements', 'as_of', 'attributes', 'avatar_figure', 'level', 'mastery', 'streak_weeks']);
    expect(only({ share_streak: true })).toMatchObject({ level: null, attributes: null, streak_weeks: 4 });
    expect(only({ share_mastery: true })!.mastery).toEqual([
      { exercise_id: 'bench-press-barbell', name: 'Barbell Bench Press', rank: 'D', level: 8 },
      { exercise_id: 'back-squat-barbell', name: 'Barbell Back Squat', rank: 'C', level: 11 },
    ]);
    expect(only({ share_achievements: true })!.achievements).toEqual([{ id: 'workouts_10', earned_on: '2026-11-01' }]);
    expect(only({ share_avatar_figure: true })!.avatar_figure).toEqual(FIGURE);
    // Leaderboards are weekly counts, not part of the profile.
    expect(only({ appear_on_leaderboards: true })).toBeNull();
  });

  it('follows the local progression switches and "Progression on Friends"', () => {
    const s = makeState();
    expect(buildProgressProfile(s, ctx({ prefs: prefs({ social: false }), figure: FIGURE as never }))).toEqual({
      as_of: TODAY,
      level: null,
      attributes: null,
      streak_weeks: null,
      mastery: null,
      achievements: null,
      avatar_figure: FIGURE,
    });
    expect(buildProgressProfile(s, ctx({ prefs: prefs({ social: false }) }))).toBeNull();
    expect(buildProgressProfile(s, ctx({ prefs: prefs({ levels: false }) }))).toMatchObject({ level: null, attributes: { strength: 6 } });
    expect(buildProgressProfile(s, ctx({ prefs: prefs({ attributes: false }) }))).toMatchObject({ level: 9, attributes: null });
    expect(buildProgressProfile(s, ctx({ prefs: prefs({ mastery: false }) }))!.mastery).toBeNull();
    const none = prefs({ levels: false, mastery: false, attributes: false, achievements: false });
    expect(buildProgressProfile(s, ctx({ prefs: none }))).toBeNull();
  });

  it('shares no progression numbers without a state (engine not wired) and never invents them', () => {
    expect(buildProgressProfile(null, ctx())).toBeNull();
    expect(buildProgressProfile(null, ctx({ pinned: [{ id: 'workouts_1', earned_on: '2026-10-01' }] }))).toEqual({
      as_of: TODAY,
      level: null,
      attributes: null,
      streak_weeks: null,
      mastery: null,
      achievements: [{ id: 'workouts_1', earned_on: '2026-10-01' }],
      avatar_figure: null,
    });
  });

  it('rounds and clamps values to the server limits', () => {
    const s = makeState({
      overall: { ...levelProgress(0, 'overall'), level: 14.6, levelSince: null },
      streak: { weeks: 5000, best: 0, target: 3, thisWeek: 0, onBreak: false },
      attributes: makeState().attributes.map((a) => ({ ...a, level: a.key === 'strength' ? 2500 : 1.4 })),
      mastery: Array.from({ length: 30 }, (_, i) => mastery(`ex-${i}`, `Exercise\u0007 ${i}`, 1500, 'S')),
    });
    const p = buildProgressProfile(s, ctx())!;
    expect(p.level).toBe(15);
    expect(p.streak_weeks).toBe(SHARE_LIMITS.streakWeeks.max);
    expect(p.attributes!.strength).toBe(1000);
    expect(p.attributes!.endurance).toBe(1);
    expect(p.mastery).toHaveLength(20);
    expect(p.mastery![0]).toEqual({ exercise_id: 'ex-0', name: 'Exercise 0', rank: 'S', level: 1000 });
    expect(validSharedMastery(p.mastery)).toBe(true);
  });

  it('validates mastery entries and achievements', () => {
    const bad = makeState({ mastery: [mastery('', 'No id', 3, 'E'), mastery('x', '   ', 3, 'E'), { ...mastery('ok', 'Row', 3, 'E'), rank: 'Z' as Rank }, mastery('fine', 'Fine', 2, 'E')] });
    expect(sharedMastery(bad)).toEqual([{ exercise_id: 'fine', name: 'Fine', rank: 'E', level: 2 }]);
    const pinned = [
      { id: 'workouts_10', earned_on: '2026-11-01' },
      { id: 'workouts_10', earned_on: '2026-11-02' },
      { id: 'bad id!', earned_on: '2026-11-01' },
      { id: 'records_10', earned_on: '2026-12-31' },
      { id: 'streak_weeks_4', earned_on: 'yesterday' },
      ...Array.from({ length: 20 }, (_, i) => ({ id: `a${i}`, earned_on: '2026-01-01' })),
    ];
    const out = sharedAchievements(pinned, TODAY);
    expect(out[0]).toEqual({ id: 'workouts_10', earned_on: '2026-11-01' });
    expect(out).toHaveLength(12);
    expect(out.some((a) => a.id === 'records_10' || a.id === 'bad id!')).toBe(false);
    expect(validSharedAchievements(out)).toBe(true);
  });

  it('keeps only drawing parts of the avatar figure: never a photo or URL', () => {
    expect(sanitizeFigure({ ...FIGURE, photoUri: 'data:image/png;base64,AAA', hair: 'https://x.test/a.png', height: 7, accessories: ['cap', 'data:x', ...Array(20).fill('ring')] })).toEqual({
      v: 1,
      skinTone: 'tone3',
      hairColor: '#3a2a1a',
      height: 1,
      accessories: ['cap', ...Array(11).fill('ring')],
    });
    expect(sanitizeFigure({ v: 2, hair: 'x' })).toBeNull();
    expect(sanitizeFigure('photo')).toBeNull();
    expect(validAvatarFigure(sanitizeFigure(FIGURE))).toBe(true);
    expect(validAvatarFigure({ ...FIGURE, photo: 'x' })).toBe(false);
  });

  it('hasAnyShared and the settings summary', () => {
    expect(hasAnyShared(null)).toBe(false);
    expect(hasAnyShared({ level: null, attributes: null, streak_weeks: 0, mastery: null, achievements: null, avatar_figure: null })).toBe(true);
    expect(sharedSummary(DEFAULT_SETTINGS)).toEqual([]);
    expect(sharedSummary(ALL_ON)).toEqual(['level and attributes', 'mastery ranks', 'streak', 'pinned achievements', 'drawn avatar', 'leaderboards']);
  });
});

describe('weekly summaries', () => {
  it('counts Monday–Sunday weeks from events', () => {
    const weeks = buildProgressWeeks(makeState({ duplicateSessions: ['dup'] }), { prefs: prefs(), weeks: 2 });
    expect(weeks).toEqual([
      { week_start: PREV, training_days: 2, workouts: 2, records: 1, improvements: 0, planned_done: 1, planned_target: 3, mastery_levels: null, mastery_ranks: null },
      // Mastery totals: (8 − 1) + (11 − 1) levels; ranks D (1) + C (2).
      { week_start: MON, training_days: 2, workouts: 2, records: 1, improvements: 2, planned_done: 1, planned_target: 3, mastery_levels: 17, mastery_ranks: 3 },
    ]);
    expect(masteryTotals(makeState())).toEqual({ levels: 17, ranks: 3 });
    // Every week starts on a Monday.
    for (const w of buildProgressWeeks(makeState(), { prefs: prefs(), weeks: 4 })) expect(weekday(w.week_start)).toBe(0);
  });

  it('sends nothing it cannot count, and nothing with progression off', () => {
    expect(buildProgressWeeks(makeState({ events: undefined }), { prefs: prefs() })).toEqual([]);
    expect(buildProgressWeeks(makeState(), { prefs: prefs({ social: false }) })).toEqual([]);
    const noMastery = buildProgressWeeks(makeState(), { prefs: prefs({ mastery: false }), weeks: 1 });
    expect(noMastery[0]).toMatchObject({ mastery_levels: null, mastery_ranks: null });
  });

  it('caps counts at the server limits and ignores future events', () => {
    const days = Array.from({ length: 7 }, (_, i) => addDays(MON, i));
    const many = makeState({
      asOf: addDays(MON, 6),
      streak: { weeks: 0, best: 0, target: 12, thisWeek: 0, onBreak: false },
      events: [...days.flatMap((d) => [ev(d, 'training_day'), ...Array.from({ length: 6 }, (_, k) => ev(d, 'record', `${d}-${k}`))]), ev(addDays(MON, 7), 'training_day')],
    });
    const [w] = buildProgressWeeks(many, { prefs: prefs(), weeks: 1 });
    expect(w).toMatchObject({ training_days: 7, workouts: 28, records: 35, planned_target: 7 });
  });
});

// ───────────── Reading friends' progression ─────────────

describe('showing a friend’s progression', () => {
  const shared = {
    level: 14,
    attributes: { strength: 12, mobility: 4 },
    streak_weeks: 5,
    mastery: [{ exercise_id: 'back-squat-barbell', name: 'Barbell Back Squat', rank: 'C' as Rank, level: 12 }],
    achievements: [
      { id: 'streak_weeks_4', earned_on: '2026-11-29' },
      { id: 'custom_x', earned_on: '2026-11-01' },
    ],
  };

  it('applies this device’s switches to what friends share', () => {
    const v = friendProgressView(shared, prefs());
    expect(v).toMatchObject({ level: 14, streakWeeks: 5, empty: false });
    expect(v.attributes).toEqual([
      { key: 'strength', label: 'Strength', level: 12 },
      { key: 'mobility', label: 'Mobility', level: 4 },
    ]);
    expect(v.achievements.map((a) => a.title)).toEqual(['4-week streak', 'Achievement']);
    expect(friendProgressView(shared, prefs({ social: false })).empty).toBe(true);
    expect(friendProgressView(shared, prefs({ levels: false, mastery: false }))).toMatchObject({ level: null, mastery: [] });
    expect(friendProgressView(null, prefs()).empty).toBe(true);
    expect(achievementTitle('records_10')).toBe('10 personal records');
  });

  it('puts a mastery rank on a PR only when its author shares mastery', () => {
    const pr: FeedPost = { kind: 'pr', id: 'p', author_id: 'sam', created_at: '', source_id: 's', title: 'barbell back squat', performed_on: TODAY, pr_kind: 'weight', pr_value: 100, pr_weight_kg: 100, pr_reps: 1 };
    expect(prMasteryRank(pr, shared, prefs())).toBe('C');
    expect(prMasteryRank({ ...pr, title: 'Leg Press' }, shared, prefs())).toBeNull();
    expect(prMasteryRank(pr, { mastery: null }, prefs())).toBeNull();
    expect(prMasteryRank(pr, shared, prefs({ mastery: false }))).toBeNull();
  });

  it('compares only what both people share', () => {
    const mine = { level: 9, attributes: { strength: 6, endurance: 3 }, streak_weeks: null, mastery: [{ exercise_id: 'x-squat', name: 'Barbell Back Squat', rank: 'D' as Rank, level: 7 }], achievements: null };
    const cmp = compareProgress(mine, shared, prefs());
    expect(cmp.level).toEqual({ mine: 9, theirs: 14 });
    expect(cmp.attributes).toEqual([{ key: 'strength', label: 'Strength', mine: 6, theirs: 12 }]);
    expect(cmp.streak).toBeNull(); // I don't share mine
    expect(cmp.mastery).toEqual([{ exercise_id: 'x-squat', name: 'Barbell Back Squat', mine: { rank: 'D', level: 7 }, theirs: { rank: 'C', level: 12 } }]);
    expect(cmp.any).toBe(true);
    expect(compareProgress(null, shared, prefs()).any).toBe(false);
    expect(compareProgress(mine, shared, prefs({ social: false })).any).toBe(false);
  });
});

describe('leaderboard and challenge helpers', () => {
  it('hides leaderboards with progression on Friends off, and asks before you appear', () => {
    expect(leaderboardAccess(prefs({ social: false }), ALL_ON)).toBe('hidden');
    expect(leaderboardAccess(prefs(), DEFAULT_SETTINGS)).toBe('opt_in');
    expect(leaderboardAccess(prefs(), null)).toBe('opt_in');
    expect(leaderboardAccess(prefs(), ALL_ON)).toBe('ready');
  });

  it('says "nothing shared", never zero, for a missing score', () => {
    const row = { score: null, records: 0, improvements: 0, planned_done: 0, planned_target: 0, rank_ups: null };
    expect(scoreText('consistency', row)).toBe('Nothing shared for these weeks');
    expect(scoreText('consistency', { ...row, score: 1 })).toBe('1 training day');
    expect(scoreText('plan', { ...row, score: 75, planned_done: 3, planned_target: 4 })).toBe('75% · 3 of 4 planned');
    expect(scoreText('mastery', { ...row, score: 4, rank_ups: 1 })).toBe('4 levels gained · 1 rank-up');
    expect(scoreText('improvement', { ...row, score: 3, records: 1, improvements: 2 })).toBe('1 record · 2 beat last time');
    expect(scoreText('workouts', { ...row, score: 2 })).toBe('2 workouts');
  });

  it('runs progress challenges over whole weeks', () => {
    expect(progressChallengeDates(TODAY, 4)).toEqual({ starts_on: MON, ends_on: '2027-01-03' });
    expect(weekday(progressChallengeDates('2026-12-13', 1).ends_on)).toBe(6);
    expect(mondayOf('2026-12-13')).toBe(MON);
  });

  it('reads settings from older servers with the new switches off', () => {
    expect(normalizeSettings({ share_workouts: true, share_level: 'yes' })).toEqual({ ...DEFAULT_SETTINGS, share_workouts: true });
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});

// ───────────── The in-memory server (parity with the SQL) ─────────────

const mon = (n = 0) => addDays(mondayOf(todayKey()), -7 * n);
const wk = (n: number, p: Partial<ProgressWeek> = {}): ProgressWeek => ({
  week_start: mon(n),
  training_days: 0,
  workouts: 0,
  records: 0,
  improvements: 0,
  planned_done: 0,
  planned_target: 3,
  mastery_levels: null,
  mastery_ranks: null,
  ...p,
});
const profileIn = (p: Partial<Parameters<ReturnType<ReturnType<typeof createMemorySocialWorld>['as']>['postProgress']>[0]> = {}) => ({
  as_of: todayKey(),
  level: 12,
  attributes: { strength: 9, endurance: 4 },
  streak_weeks: 3,
  mastery: [{ exercise_id: 'bench-press-barbell', name: 'Barbell Bench Press', rank: 'C' as Rank, level: 10 }],
  achievements: [{ id: 'workouts_10', earned_on: addDays(todayKey(), -3) }],
  avatar_figure: FIGURE as never,
  ...p,
});

function world() {
  const w = createMemorySocialWorld();
  for (const id of ['alice', 'bob', 'carol', 'dave']) w.addUser(id, { handle: `${id}_x`, display_name: id[0].toUpperCase() + id.slice(1) });
  w.befriend('alice', 'bob');
  w.befriend('alice', 'carol');
  return { w, alice: w.as('alice'), bob: w.as('bob'), carol: w.as('carol'), dave: w.as('dave') };
}

describe('memory server: shared profiles', () => {
  it('stores nothing while switches are off, and only switched-on fields after', async () => {
    const { alice, bob, dave } = world();
    expect(await alice.getSettings()).toMatchObject({ ok: true, data: DEFAULT_SETTINGS });
    expect(await alice.postProgress(profileIn())).toEqual({ ok: true, data: null });
    expect(await bob.progress(['alice'])).toEqual({ ok: true, data: [] });

    await alice.updateSettings({ share_level: true, share_streak: true });
    const r = await alice.postProgress(profileIn());
    expect(r.ok && r.data).toMatchObject({ level: 12, attributes: { strength: 9, endurance: 4 }, streak_weeks: 3, mastery: null, achievements: null, avatar_figure: null });
    const seen = await bob.progress(['alice', 'dave']);
    expect(seen.ok && seen.data.map((p) => p.user_id)).toEqual(['alice']);
    // Strangers and anyone signed out see nothing.
    expect(await dave.progress(['alice'])).toEqual({ ok: true, data: [] });
    expect(await createMemorySocialWorld().as(null).progress(['alice'])).toMatchObject({ ok: false, code: 'signed_out' });
  });

  it('clears a field as soon as its switch goes off, and the row when nothing is left', async () => {
    const { w, alice, bob } = world();
    await alice.updateSettings({ share_level: true, share_mastery: true });
    await alice.postProgress(profileIn());
    await alice.updateSettings({ share_level: false });
    expect(w.world.progress.get('alice')).toMatchObject({ level: null, attributes: null, mastery: [{ rank: 'C' }] });
    await alice.updateSettings({ share_mastery: false });
    expect(w.world.progress.has('alice')).toBe(false);
    expect(await bob.progress(['alice'])).toEqual({ ok: true, data: [] });
  });

  it('rejects out-of-range input like the SQL functions', async () => {
    const { alice } = world();
    await alice.updateSettings({ share_level: true, share_mastery: true, share_achievements: true, share_avatar_figure: true });
    const bad = async (p: Parameters<typeof alice.postProgress>[0]) => {
      const r = await alice.postProgress(p);
      return r.ok ? 'ok' : r.code;
    };
    expect(await bad(profileIn({ as_of: addDays(todayKey(), -5) }))).toBe('22023');
    expect(await bad(profileIn({ attributes: { strength: 0 } }))).toBe('22023');
    expect(await bad(profileIn({ attributes: { weight: 80 } as never }))).toBe('22023');
    expect(await bad(profileIn({ achievements: [{ id: 'workouts_10', earned_on: addDays(todayKey(), 5) }] }))).toBe('22023');
    expect(await bad(profileIn({ level: 0 }))).toBe('23514');
    expect(await bad(profileIn({ mastery: Array.from({ length: 21 }, (_, i) => ({ exercise_id: `e${i}`, name: 'X', rank: 'E' as Rank, level: 1 })) }))).toBe('23514');
    expect(await bad(profileIn({ mastery: [{ exercise_id: 'e', name: 'X', rank: 'E' as Rank, level: 1, bodyweight: 80 } as never] }))).toBe('23514');
    expect(await bad(profileIn({ avatar_figure: { v: 1, photoUri: 'data:image/png;base64,AA' } as never }))).toBe('23514');
    expect(await bad(profileIn())).toBe('ok');
  });

  it('deletes everything shared when leaving Friends', async () => {
    const { w, alice } = world();
    await alice.updateSettings({ share_level: true, appear_on_leaderboards: true });
    await alice.postProgress(profileIn());
    await alice.postProgressWeeks([wk(0, { training_days: 2 })]);
    await alice.leave();
    expect(w.world.progress.has('alice')).toBe(false);
    expect(w.world.weeks.some((x) => x.user_id === 'alice')).toBe(false);
  });
});

describe('memory server: weekly summaries and leaderboards', () => {
  it('accepts weeks only while needed, validates them, and replaces a week posted again', async () => {
    const { w, alice } = world();
    expect(await alice.postProgressWeeks([wk(0)])).toMatchObject({ ok: false, code: 'P0001' });
    await alice.updateSettings({ appear_on_leaderboards: true });
    const code = async (weeks: ProgressWeek[]) => {
      const r = await alice.postProgressWeeks(weeks);
      return r.ok ? r.data : r.code;
    };
    expect(await code([wk(0, { week_start: addDays(mon(0), 1) })])).toBe('22023'); // not a Monday
    expect(await code([wk(14)])).toBe('22023'); // too old
    expect(await code([{ ...wk(0), weight_kg: 80 } as never])).toBe('22023'); // unknown field
    expect(await code([wk(0, { training_days: 2.5 })])).toBe('22023');
    expect(await code([wk(0, { training_days: 8 })])).toBe('23514');
    expect(await code([])).toBe('22023');
    expect(await code([wk(0), wk(1), wk(2), wk(3), wk(4)])).toBe('22023');

    expect(await code([wk(1, { training_days: 3, mastery_levels: 10 }), wk(0, { training_days: 1, mastery_levels: 12 })])).toBe(2);
    expect(await code([wk(0, { training_days: 2 })])).toBe(1);
    const mine = await alice.myProgressWeeks();
    expect(mine.ok && mine.data.map((x) => [x.week_start, x.training_days, x.mastery_levels])).toEqual([
      [mon(0), 2, 12], // replaced; mastery total kept when the new post has none
      [mon(1), 3, 10],
    ]);
    await alice.updateSettings({ appear_on_leaderboards: false });
    expect(w.world.weeks).toEqual([]);
  });

  it('scores a leaderboard of you and friends who also appear', async () => {
    const { alice, bob, carol, dave } = world();
    for (const a of [alice, bob, dave]) await a.updateSettings({ appear_on_leaderboards: true });
    expect(await carol.progressLeaderboard('consistency', 4, mon(0))).toMatchObject({ ok: false, code: 'P0001' });
    await alice.postProgressWeeks([
      wk(2, { mastery_levels: 20, mastery_ranks: 3 }),
      wk(1, { training_days: 3, records: 1, improvements: 2, planned_done: 3, mastery_levels: 22, mastery_ranks: 3 }),
      wk(0, { training_days: 2, workouts: 2, records: 1, planned_done: 1, mastery_levels: 24, mastery_ranks: 4 }),
    ]);
    await bob.postProgressWeeks([wk(0, { training_days: 4, workouts: 4, planned_done: 5, planned_target: 4 })]);
    await dave.postProgressWeeks([wk(0, { training_days: 7 })]); // not a friend of alice

    const board = async (metric: Parameters<typeof alice.progressLeaderboard>[0], weeks = 2) => {
      const r = await alice.progressLeaderboard(metric, weeks, mon(0));
      if (!r.ok) throw new Error(r.error);
      return r.data.map((x) => `${x.display_name}=${x.score}`).join(',');
    };
    expect(await board('consistency')).toBe('Alice=5,Bob=4');
    expect(await board('improvement')).toBe('Alice=4,Bob=0');
    expect(await board('plan')).toBe('Bob=100,Alice=67');
    expect(await board('mastery')).toBe('Alice=4,Bob=null');
    expect(await board('workouts', 1)).toBe('Bob=4,Alice=2');
    expect(await alice.progressLeaderboard('consistency', 13, mon(0))).toMatchObject({ ok: false, code: '22023' });
    expect(await alice.progressLeaderboard('consistency', 4, addDays(mon(0), 2))).toMatchObject({ ok: false, code: '22023' });
    expect(await alice.progressLeaderboard('steps' as never, 4, mon(0))).toMatchObject({ ok: false, code: '22023' });

    // The pure scorer matches.
    const w2 = (await alice.myProgressWeeks()) as { data: ProgressWeek[] };
    const rows = progressScores(
      w2.data.map((x) => ({ ...x, user_id: 'alice' })),
      ['alice'],
      'mastery',
      mon(1),
      mon(0),
    );
    expect(rows[0]).toMatchObject({ score: 4, rank_ups: 1, weeks: 2 });

    // Blocking removes them from each other's boards.
    await alice.block('bob');
    expect(await board('consistency')).toBe('Alice=5');
  });

  it('runs progress challenges for members who appear in challenges', async () => {
    const { w, alice, bob } = world();
    await alice.updateSettings({ appear_in_challenges: true });
    await bob.updateSettings({ appear_in_challenges: true });
    expect(await alice.createChallenge({ title: 'Days', metric: 'consistency', starts_on: addDays(mon(0), 1), ends_on: addDays(mon(0), 27) })).toMatchObject({ ok: false, code: '23514' });
    const c = await alice.createChallenge({ title: 'Days', metric: 'consistency', ...progressChallengeDates(todayKey(), 4) });
    if (!c.ok) throw new Error(c.error);
    // Bob isn't in it yet and isn't on leaderboards: nothing is stored.
    expect(await bob.postProgressWeeks([wk(0, { training_days: 3 })])).toMatchObject({ ok: false, code: 'P0001' });
    await bob.joinChallenge(c.data);
    expect(await bob.postProgressWeeks([wk(1, { training_days: 5 }), wk(0, { training_days: 3 })])).toEqual({ ok: true, data: 1 }); // last week is before the challenge
    await alice.postProgressWeeks([wk(0, { training_days: 2 })]);
    const r = await alice.challengeProgress(c.data);
    expect(r.ok && r.data.map((x) => `${x.display_name}=${x.score}`).join(',')).toBe('Bob=3,Alice=2');
    expect(await w.as('dave').challengeProgress(c.data)).toMatchObject({ ok: false, code: '42501' });

    // Leaving prunes the weeks the challenge needed.
    await bob.leaveChallenge(c.data);
    expect(w.world.weeks.some((x) => x.user_id === 'bob')).toBe(false);

    const workouts = await alice.createChallenge({ title: 'Posts', metric: 'workouts', starts_on: todayKey(), ends_on: addDays(todayKey(), 6) });
    if (!workouts.ok) throw new Error(workouts.error);
    expect(await alice.challengeProgress(workouts.data)).toMatchObject({ ok: false, code: '22023' });
  });
});

describe('stub demo world (test builds only)', () => {
  it('seeds friends whose shared progression passes the server rules', async () => {
    const api = createDemoSocialApi();
    expect(await api.saveProfile({ handle: 'me_me', display_name: 'Me', avatar_color: 'lime', avatar_initials: null })).toMatchObject({ ok: true });
    const p = await api.progress(['demo-sam', 'demo-jo', 'demo-alex']);
    expect(p.ok && p.data.map((x) => [x.user_id, x.level, x.streak_weeks])).toEqual([
      ['demo-sam', 14, 5],
      ['demo-jo', null, 9],
    ]);
    // Your own switches start off: you must opt in to see a leaderboard.
    expect(await api.progressLeaderboard('consistency', 4, mon(0))).toMatchObject({ ok: false, code: 'P0001' });
    await api.updateSettings({ appear_on_leaderboards: true });
    const board = await api.progressLeaderboard('consistency', 4, mon(0));
    expect(board.ok && board.data.map((x) => x.display_name)).toEqual(['Jo Okafor', 'Sam Rivera', 'Me']);
    const ch = await api.challenges();
    expect(ch.ok && ch.data.find((c) => c.metric === 'consistency')).toMatchObject({ starts_on: mon(0), joined: false });
  });
});

// ───────────── Supabase rows and errors ─────────────

describe('Supabase mapping', () => {
  it('maps typed attribute columns and keeps unshared fields null', () => {
    const p = mapProgress({
      user_id: 'u',
      as_of: '2026-12-08',
      level: 3,
      strength_level: 4,
      endurance_level: null,
      consistency_level: '2',
      mobility_level: null,
      recovery_level: null,
      streak_weeks: null,
      mastery: null,
      achievements: [],
      avatar_figure: null,
      updated_at: 'now',
    });
    expect(p).toEqual({ user_id: 'u', as_of: '2026-12-08', level: 3, attributes: { strength: 4, consistency: 2 }, streak_weeks: null, mastery: null, achievements: [], avatar_figure: null, updated_at: 'now' });
    expect(mapProgress({ user_id: 'u', as_of: 'x', level: null }).attributes).toBeNull();
    const s = mapScore({
      user_id: 'u',
      handle: 'h',
      display_name: 'D',
      avatar_color: 'blue',
      score: '67',
      training_days: 3,
      planned_done: 2,
      planned_target: 3,
      mastery_levels: null,
      rank_ups: null,
      weeks: 2,
      is_me: true,
    });
    expect(s).toMatchObject({ score: 67, mastery_levels: null, rank_ups: null, records: 0, is_me: true });
    expect(mapScore({ user_id: 'u', score: null }).score).toBeNull();
  });

  it('explains a server without the progression update', () => {
    for (const code of ['42P01', '42703', '42883', 'PGRST202', 'PGRST205', 'needs_update']) expect(needsServerUpdate(code)).toBe(true);
    expect(friendlyError({ code: 'PGRST202', message: 'Could not find the function public.progress_leaderboard' })).toBe(NEEDS_UPDATE);
    expect(friendlyError({ code: 'P0001', message: 'turn on "Appear on leaderboards" first' })).toBe('Turn on "Appear on leaderboards" first');
  });
});

// ───────────── Background sync ─────────────

describe('deciding what to sync', () => {
  const base = (over: Partial<ProgressSyncInput> = {}): ProgressSyncInput => ({
    userId: 'me',
    settings: { ...DEFAULT_SETTINGS, share_level: true },
    prefs: prefs(),
    state: makeState(),
    pinned: [],
    figure: null,
    today: TODAY,
    inProgressChallenge: false,
    memo: null,
    now: 1_000_000,
    ...over,
  });

  it('posts a changed profile, skips an unchanged one, and refreshes it daily', () => {
    const first = planProgressSync(base());
    expect(first.profile).toMatchObject({ level: 9 });
    expect(first.weeks).toBeNull();
    const memo = { userId: 'me', profile: first.profileKey, profileAt: 1_000_000, weeks: null, weeksAt: 0 };
    expect(planProgressSync(base({ memo, now: 1_000_000 + 3600_000 })).profile).toBeNull();
    expect(planProgressSync(base({ memo, now: 1_000_000 + 21 * 3600_000 })).profile).toMatchObject({ level: 9 });
    expect(planProgressSync(base({ memo, state: makeState({ overall: { ...levelProgress(0, 'overall'), level: 10, levelSince: null } }) })).profile).toMatchObject({ level: 10 });
    expect(planProgressSync(base({ memo: { ...memo, userId: 'someone-else' } })).profile).not.toBeNull();
  });

  it('clears the server copy once when there is nothing left to share', () => {
    const memo = { userId: 'me', profile: 'x', profileAt: 0, weeks: null, weeksAt: 0 };
    expect(planProgressSync(base({ prefs: prefs({ social: false }), memo })).profile).toBe('clear');
    expect(planProgressSync(base({ prefs: prefs({ social: false }), memo: { ...memo, profile: 'none' } })).profile).toBeNull();
    // Every switch off: the server already cleared it.
    expect(planProgressSync(base({ settings: DEFAULT_SETTINGS, memo })).profile).toBeNull();
  });

  it('posts weeks only for leaderboards or a running progress challenge, and deletes them with progression off', () => {
    const lb = planProgressSync(base({ settings: { ...DEFAULT_SETTINGS, appear_on_leaderboards: true } }));
    expect(Array.isArray(lb.weeks) && lb.weeks.length).toBe(4);
    expect(planProgressSync(base({ settings: { ...DEFAULT_SETTINGS, appear_in_challenges: true } })).weeks).toBeNull();
    const ch = planProgressSync(base({ settings: { ...DEFAULT_SETTINGS, appear_in_challenges: true }, inProgressChallenge: true }));
    expect(Array.isArray(ch.weeks)).toBe(true);
    const memo = { userId: 'me', profile: null, profileAt: 0, weeks: lb.weeksKey, weeksAt: 1_000_000 };
    expect(planProgressSync(base({ settings: { ...DEFAULT_SETTINGS, appear_on_leaderboards: true }, memo })).weeks).toBeNull();
    const off = planProgressSync(base({ settings: { ...DEFAULT_SETTINGS, appear_on_leaderboards: true }, prefs: prefs({ social: false }), memo }));
    expect(off.weeks).toBe('delete');
    expect(planProgressSync(base({ settings: { ...DEFAULT_SETTINGS, appear_on_leaderboards: true }, prefs: prefs({ social: false }), memo: { ...memo, weeks: 'deleted' } })).weeks).toBeNull();
    // No state (engine not wired): nothing to count, nothing sent.
    expect(planProgressSync(base({ settings: { ...DEFAULT_SETTINGS, appear_on_leaderboards: true }, state: null })).weeks).toBeNull();
  });
});

describe('syncing with the server', () => {
  beforeEach(async () => {
    await freshDb();
    setSocialApi(null);
    setProgressionSource(null);
  });

  it('sends nothing on a device where Friends was never opened', async () => {
    const w = createMemorySocialWorld();
    w.addUser('me', { handle: 'me_me', display_name: 'Me' });
    setSocialApi(w.as('me'));
    setProgressionSource(() => makeState());
    expect(await runProgressSync()).toMatchObject({ skipped: 'off' });
  });

  it('shares what the switches allow, withdraws it, and follows "Progression on Friends"', async () => {
    const w = createMemorySocialWorld();
    w.addUser('me', { handle: 'me_me', display_name: 'Me' });
    w.addUser('pal', { handle: 'pal_x', display_name: 'Pal' });
    w.befriend('me', 'pal');
    const api = w.as('me');
    setSocialApi(api);
    let state = makeState({ asOf: todayKey(), events: [ev(mon(0), 'training_day'), ev(mon(0), 'working_sets', 's1')] });
    setProgressionSource(() => state);
    db().run('INSERT INTO achievements (id, earned_on, earned_at, pinned_at, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)', ['workouts_10', addDays(todayKey(), -2), 1, 5]);
    db().run('INSERT INTO achievements (id, earned_on, earned_at, pinned_at, created_at, updated_at) VALUES (?, ?, ?, NULL, 0, 0)', ['records_10', addDays(todayKey(), -2), 1]);
    expect(pinnedAchievements()).toEqual([{ id: 'workouts_10', earned_on: addDays(todayKey(), -2) }]);

    // Friends opened, nothing switched on: nothing is posted.
    rememberSettings('me', DEFAULT_SETTINGS);
    expect(await runProgressSync()).toMatchObject({ skipped: 'off' });

    const on = await api.updateSettings({ share_level: true, share_achievements: true, appear_on_leaderboards: true });
    if (!on.ok) throw new Error(on.error);
    rememberSettings('me', on.data);
    expect(await runProgressSync({ force: true })).toMatchObject({ profile: 'posted', weeks: 'posted' });
    const seen = await w.as('pal').progress(['me']);
    expect(seen.ok && seen.data[0]).toMatchObject({ level: 9, achievements: [{ id: 'workouts_10' }], streak_weeks: null, mastery: null });
    expect(w.world.weeks.filter((x) => x.user_id === 'me')).toHaveLength(4);
    expect(await runProgressSync()).toMatchObject({ profile: 'unchanged', weeks: 'unchanged' });

    state = { ...state, overall: { ...state.overall, level: 10 } };
    expect(await runProgressSync()).toMatchObject({ profile: 'posted' });
    expect(w.world.progress.get('me')?.level).toBe(10);

    // Progression on Friends off: progression and weekly summaries are withdrawn.
    updatePreferences({ progression: { ...DEFAULT_PROGRESSION_PREFS, social: false } });
    expect(await runProgressSync()).toMatchObject({ profile: 'cleared', weeks: 'deleted' });
    expect(w.world.progress.has('me')).toBe(false);
    expect(w.world.weeks.some((x) => x.user_id === 'me')).toBe(false);
    expect(await runProgressSync()).toMatchObject({ profile: 'unchanged', weeks: 'unchanged' });
    expect(kvGet<{ profile: string }>(PROGRESS_MEMO_KEY, { profile: '' }).profile).toBe('none');
  });

  it('backs off after a failure (offline, or a server without the update) unless forced', async () => {
    const w = createMemorySocialWorld();
    w.addUser('me', { handle: 'me_me', display_name: 'Me' });
    const api = w.as('me');
    const s = await api.updateSettings({ share_level: true });
    if (!s.ok) throw new Error(s.error);
    setSocialApi({ ...api, postProgress: async () => ({ ok: false as const, error: NEEDS_UPDATE, code: 'needs_update' }) });
    setProgressionSource(() => makeState({ asOf: todayKey() }));
    rememberSettings('me', s.data);
    expect(await runProgressSync()).toMatchObject({ profile: 'failed', error: NEEDS_UPDATE });
    expect(await runProgressSync()).toMatchObject({ skipped: 'backoff' });
    setSocialApi(api);
    expect(await runProgressSync({ force: true })).toMatchObject({ profile: 'posted' });
    kvSet(PROGRESS_MEMO_KEY, null);
  });
});
