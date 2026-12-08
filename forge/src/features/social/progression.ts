/**
 * Progression on Friends: what leaves the device, built from the user's own ProgressionState
 * (src/core/progression/types.ts), and how friends' shared progression is read back. Pure: no
 * React, no database, no network.
 *
 * Rules
 *  - Nothing is shared unless its switch is on (SocialSettings, all off by default) AND the
 *    matching progression feature is on locally (Settings → Progression), AND "Progression on
 *    Friends" (ProgressionPrefs.social) is on. The server applies the switches again.
 *  - Only levels, ranks, streak weeks, achievement ids/dates, the drawn avatar's option ids and
 *    weekly training counts. Never body weight, measurements, nutrition, sleep, health data,
 *    photos or notes.
 *  - A field someone doesn't share is null, never 0, and is never shown or compared.
 *  - Comparisons show only what both people share. No pressure wording anywhere.
 */
import type { AvatarFigure } from '@/core/avatar/figure';
import { addDays, startOfWeek, type DayKey } from '@/core/dates';
import { achievementById } from '@/core/progression/achievements';
import { anyProgression, type ProgressionPrefs } from '@/core/progression/prefs';
import { ATTRIBUTE_LABELS, ATTRIBUTES, MILESTONES, RANKS, type Attribute, type Rank } from '@/core/progression/rules';
import type { ProgressionState, XpEvent } from '@/core/progression/types';

import type { FeedPost, LeaderboardMetric, ProgressProfileInput, ProgressScoreRow, ProgressWeek, SharedAchievement, SharedMastery, SharedProgress, SocialSettings } from './types';

// ───────────── Limits (the same as supabase/migrations/20261208000100_progression_social.sql) ─────────────

export const SHARE_LIMITS = {
  level: { min: 1, max: 1000 },
  streakWeeks: { min: 0, max: 1000 },
  mastery: 20,
  achievements: 12,
  exerciseId: 100,
  exerciseName: 80,
  accessories: 12,
  /** Weekly counts. */
  week: { trainingDays: 7, workouts: 28, records: 35, improvements: 35, plannedDone: 7, plannedTarget: 7, masteryLevels: 1_000_000, masteryRanks: 100_000 },
  /** Weeks per post. */
  weeksPerPost: 4,
} as const;

const clampInt = (v: unknown, lo: number, hi: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : lo;
  return Math.max(lo, Math.min(hi, n));
};
const clean = (s: unknown, max: number): string =>
  String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, max);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ACHIEVEMENT_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const FIGURE_PART = /^#?[A-Za-z0-9_-]{1,40}$/;

// ───────────── Avatar figure ─────────────

const FIGURE_PARTS = [
  'skinTone',
  'faceShape',
  'eyes',
  'eyeColor',
  'brows',
  'mouth',
  'hair',
  'hairColor',
  'facialHair',
  'build',
  'top',
  'topColor',
  'bottom',
  'bottomColor',
  'shoes',
  'shoesColor',
  'pose',
  'background',
] as const satisfies readonly (keyof AvatarFigure)[];

/**
 * The drawn avatar as it may be shared: the known part ids only (each a short identifier or a
 * hex colour), height as a 0–1 drawing proportion, at most 12 accessories. Anything else (a
 * photo, a URL, keys from a newer format) is dropped. Null when the figure is unusable.
 */
export function sanitizeFigure(raw: unknown): AvatarFigure | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.v !== 1) return null;
  const out: Record<string, unknown> = { v: 1 };
  for (const k of FIGURE_PARTS) if (typeof o[k] === 'string' && FIGURE_PART.test(o[k] as string)) out[k] = o[k];
  if (typeof o.height === 'number' && Number.isFinite(o.height)) out.height = Math.max(0, Math.min(1, Math.round(o.height * 1000) / 1000));
  if (Array.isArray(o.accessories)) out.accessories = o.accessories.filter((a): a is string => typeof a === 'string' && FIGURE_PART.test(a)).slice(0, SHARE_LIMITS.accessories);
  return out as unknown as AvatarFigure;
}

// ───────────── Building what is shared ─────────────

/** The top exercises by mastery, as shared (state.mastery is already most mastery XP first). */
export function sharedMastery(state: Pick<ProgressionState, 'mastery'>, limit: number = SHARE_LIMITS.mastery): SharedMastery[] {
  const out: SharedMastery[] = [];
  for (const m of state.mastery) {
    if (out.length >= limit) break;
    const name = clean(m.name, SHARE_LIMITS.exerciseName);
    const id = clean(m.exerciseId, SHARE_LIMITS.exerciseId);
    if (!name || !id || !(RANKS as readonly string[]).includes(m.rank)) continue;
    out.push({ exercise_id: id, name, rank: m.rank, level: clampInt(m.level, SHARE_LIMITS.level.min, SHARE_LIMITS.level.max) });
  }
  return out;
}

export function sharedAchievements(pinned: readonly { id: string; earned_on: string }[], today: DayKey): SharedAchievement[] {
  const seen = new Set<string>();
  const out: SharedAchievement[] = [];
  for (const a of pinned) {
    if (out.length >= SHARE_LIMITS.achievements) break;
    if (!ACHIEVEMENT_ID.test(a.id) || !DAY.test(a.earned_on) || a.earned_on > today || seen.has(a.id)) continue;
    seen.add(a.id);
    out.push({ id: a.id, earned_on: a.earned_on });
  }
  return out;
}

export interface ShareContext {
  settings: SocialSettings;
  prefs: ProgressionPrefs;
  /** Pinned achievements in pin order (src/features/social/progressionSource.ts reads them). */
  pinned: readonly { id: string; earned_on: string }[];
  /** The drawn avatar when the profile picture is a figure, else null (photos never). */
  figure: AvatarFigure | null;
  today: DayKey;
}

/**
 * What the profile snapshot contains: only fields whose switch is on and whose progression
 * feature is on. `state` null (progression not available) shares no progression numbers.
 * Returns null when there is nothing to share at all.
 */
export function buildProgressProfile(state: ProgressionState | null, ctx: ShareContext): ProgressProfileInput | null {
  const { settings: s, prefs: p } = ctx;
  const on = p.social && !!state;
  const level = on && s.share_level && p.levels ? clampInt(state!.overall.level, SHARE_LIMITS.level.min, SHARE_LIMITS.level.max) : null;
  let attributes: ProgressProfileInput['attributes'] = null;
  if (on && s.share_level && p.attributes) {
    const a: Partial<Record<Attribute, number>> = {};
    for (const x of state!.attributes) if ((ATTRIBUTES as readonly string[]).includes(x.key) && x.xp > 0) a[x.key] = clampInt(x.level, SHARE_LIMITS.level.min, SHARE_LIMITS.level.max);
    attributes = Object.keys(a).length ? a : null;
  }
  const streak_weeks = on && s.share_streak && anyProgression(p) ? clampInt(state!.streak.weeks, SHARE_LIMITS.streakWeeks.min, SHARE_LIMITS.streakWeeks.max) : null;
  const masteryList = on && s.share_mastery && p.mastery ? sharedMastery(state!) : [];
  const achievementList = p.social && s.share_achievements && p.achievements ? sharedAchievements(ctx.pinned, ctx.today) : [];
  const avatar_figure = s.share_avatar_figure ? sanitizeFigure(ctx.figure) : null;
  const out: ProgressProfileInput = {
    as_of: state?.asOf && DAY.test(state.asOf) ? state.asOf : ctx.today,
    level,
    attributes,
    streak_weeks,
    mastery: masteryList.length ? masteryList : null,
    achievements: achievementList.length ? achievementList : null,
    avatar_figure,
  };
  return hasAnyShared(out) ? out : null;
}

export const hasAnyShared = (p: Pick<SharedProgress, 'level' | 'attributes' | 'streak_weeks' | 'mastery' | 'achievements' | 'avatar_figure'> | null | undefined): boolean =>
  !!p && (p.level != null || !!p.attributes || p.streak_weeks != null || !!p.mastery?.length || !!p.achievements?.length || !!p.avatar_figure);

/** Monday of the week containing `day` (shared weeks always run Monday to Sunday). */
export const mondayOf = (day: DayKey): DayKey => startOfWeek(day, 0);

/** Events that come from a strength session (used to count completed workouts per week). */
const SESSION_SOURCES = new Set<XpEvent['source']>(['working_sets', 'plan', 'record', 'improvement']);

/** Mastery running totals: levels above 1 and rank steps (E = 0 … S = 5), summed over exercises. */
export function masteryTotals(state: Pick<ProgressionState, 'mastery'>): { levels: number; ranks: number } {
  let levels = 0;
  let ranks = 0;
  for (const m of state.mastery) {
    levels += Math.max(0, Math.round(m.level) - 1);
    ranks += Math.max(0, RANKS.indexOf(m.rank));
  }
  return { levels: Math.min(levels, SHARE_LIMITS.week.masteryLevels), ranks: Math.min(ranks, SHARE_LIMITS.week.masteryRanks) };
}

/**
 * Weekly counts behind leaderboards and progress challenges, for the `weeks` Monday–Sunday weeks
 * up to `state.asOf` (oldest first). Counted from `state.events`, so it needs a state computed
 * with `{ events: true }`; without events it returns nothing rather than guessing.
 *  - training_days: days with a training-day event
 *  - workouts: distinct sessions with set, plan, record or beat-last-time events
 *  - records / improvements: record and beat-last-time events (one per exercise per day, capped
 *    by the rules at 5 a day)
 *  - planned_done: days a planned session was done; planned_target: the weekly target
 *  - mastery_levels / mastery_ranks: running totals, current week only (null for earlier weeks,
 *    which keep the totals posted at the time). Null while mastery is switched off locally.
 */
export function buildProgressWeeks(state: ProgressionState, opts: { prefs: ProgressionPrefs; weeks?: number }): ProgressWeek[] {
  if (!opts.prefs.social || !state.events || !DAY.test(state.asOf)) return [];
  const n = clampInt(opts.weeks ?? 2, 1, SHARE_LIMITS.weeksPerPost);
  const thisMonday = mondayOf(state.asOf);
  const totals = opts.prefs.mastery ? masteryTotals(state) : null;
  const duplicate = new Set(state.duplicateSessions);
  const L = SHARE_LIMITS.week;
  const out: ProgressWeek[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const mon = addDays(thisMonday, -7 * i);
    const sun = addDays(mon, 6);
    const ev = state.events.filter((e) => e.day >= mon && e.day <= sun && e.day <= state.asOf);
    const days = (src: XpEvent['source']) => new Set(ev.filter((e) => e.source === src).map((e) => e.day)).size;
    const count = (src: XpEvent['source']) => ev.filter((e) => e.source === src).length;
    const sessions = new Set(ev.filter((e) => e.sessionId && SESSION_SOURCES.has(e.source) && !duplicate.has(e.sessionId)).map((e) => e.sessionId)).size;
    out.push({
      week_start: mon,
      training_days: Math.min(days('training_day'), L.trainingDays),
      workouts: Math.min(sessions, L.workouts),
      records: Math.min(count('record'), L.records),
      improvements: Math.min(count('improvement'), L.improvements),
      planned_done: Math.min(days('plan'), L.plannedDone),
      planned_target: clampInt(state.streak.target, 1, L.plannedTarget),
      mastery_levels: i === 0 && totals ? totals.levels : null,
      mastery_ranks: i === 0 && totals ? totals.ranks : null,
    });
  }
  return out;
}

/** Stable text for "did this change since the last post?" (key order fixed). */
export function stableKey(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stableKey).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableKey(o[k])}`)
    .join(',')}}`;
}

// ───────────── Reading friends' progression ─────────────

export interface FriendProgressView {
  level: number | null;
  attributes: { key: Attribute; label: string; level: number }[];
  streakWeeks: number | null;
  mastery: SharedMastery[];
  achievements: (SharedAchievement & { title: string })[];
  /** True when the friend shares nothing that this device shows. */
  empty: boolean;
}

/**
 * Achievement names. Milestones come from the rules; other ids show as "Achievement" until the
 * achievements catalogue is wired in (INTEGRATION: src/core/progression/achievements.ts).
 */
export function achievementTitle(id: string): string {
  return achievementById(id)?.title ?? MILESTONES.find((m) => m.id === id)?.title ?? 'Achievement';
}

/**
 * What this device shows of someone's shared progression. Local switches apply to friends too:
 * with levels off here, nobody's level is shown here; with "Progression on Friends" off, nothing.
 */
export function friendProgressView(shared: Pick<SharedProgress, 'level' | 'attributes' | 'streak_weeks' | 'mastery' | 'achievements'> | null | undefined, prefs: ProgressionPrefs): FriendProgressView {
  const none: FriendProgressView = { level: null, attributes: [], streakWeeks: null, mastery: [], achievements: [], empty: true };
  if (!shared || !prefs.social) return none;
  const level = prefs.levels && shared.level != null ? shared.level : null;
  const attributes = prefs.attributes && shared.attributes ? ATTRIBUTES.filter((k) => shared.attributes![k] != null).map((k) => ({ key: k, label: ATTRIBUTE_LABELS[k], level: shared.attributes![k]! })) : [];
  const streakWeeks = anyProgression(prefs) && shared.streak_weeks != null ? shared.streak_weeks : null;
  const mastery = prefs.mastery && shared.mastery ? shared.mastery.slice(0, SHARE_LIMITS.mastery) : [];
  const achievements = prefs.achievements && shared.achievements ? shared.achievements.map((a) => ({ ...a, title: achievementTitle(a.id) })) : [];
  return { level, attributes, streakWeeks, mastery, achievements, empty: level == null && !attributes.length && streakWeeks == null && !mastery.length && !achievements.length };
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Mastery rank badge for a friend's PR post, when that friend shares mastery and the exercise is
 * among their shared ranks. Null otherwise (never guessed).
 */
export function prMasteryRank(post: FeedPost, shared: Pick<SharedProgress, 'mastery'> | null | undefined, prefs: ProgressionPrefs): Rank | null {
  if (post.kind !== 'pr' || !prefs.social || !prefs.mastery || !shared?.mastery) return null;
  return shared.mastery.find((m) => norm(m.name) === norm(post.title))?.rank ?? null;
}

// ───────────── Comparing ─────────────

export interface Comparison {
  level: { mine: number; theirs: number } | null;
  attributes: { key: Attribute; label: string; mine: number; theirs: number }[];
  streak: { mine: number; theirs: number } | null;
  /** Exercises both share, most practised first. */
  mastery: { exercise_id: string; name: string; mine: { rank: Rank; level: number }; theirs: { rank: Rank; level: number } }[];
  /** Anything to show at all. */
  any: boolean;
}

/**
 * Side by side, only what BOTH people share (and this device shows). `mine` is what I share,
 * built with my own switches (buildProgressProfile), so I never see more of a friend than I
 * show them.
 */
export function compareProgress(
  mine: Pick<SharedProgress, 'level' | 'attributes' | 'streak_weeks' | 'mastery' | 'achievements'> | null | undefined,
  theirs: Pick<SharedProgress, 'level' | 'attributes' | 'streak_weeks' | 'mastery' | 'achievements'> | null | undefined,
  prefs: ProgressionPrefs,
  maxExercises = 10,
): Comparison {
  const a = friendProgressView(mine, prefs);
  const b = friendProgressView(theirs, prefs);
  const level = a.level != null && b.level != null ? { mine: a.level, theirs: b.level } : null;
  const attributes = a.attributes.flatMap((x) => {
    const y = b.attributes.find((t) => t.key === x.key);
    return y ? [{ key: x.key, label: x.label, mine: x.level, theirs: y.level }] : [];
  });
  const streak = a.streakWeeks != null && b.streakWeeks != null ? { mine: a.streakWeeks, theirs: b.streakWeeks } : null;
  const mastery = a.mastery
    .flatMap((x) => {
      const y = b.mastery.find((t) => t.exercise_id === x.exercise_id) ?? b.mastery.find((t) => norm(t.name) === norm(x.name));
      return y ? [{ exercise_id: x.exercise_id, name: x.name, mine: { rank: x.rank, level: x.level }, theirs: { rank: y.rank, level: y.level } }] : [];
    })
    .sort((p, q) => q.mine.level + q.theirs.level - (p.mine.level + p.theirs.level))
    .slice(0, maxExercises);
  return { level, attributes, streak, mastery, any: !!level || !!attributes.length || !!streak || !!mastery.length };
}

// ───────────── Leaderboards and challenges ─────────────

export type LeaderboardAccess = 'hidden' | 'opt_in' | 'ready';

/** Hidden entirely with "Progression on Friends" off; otherwise you appear on them to see them. */
export function leaderboardAccess(prefs: ProgressionPrefs, settings: Pick<SocialSettings, 'appear_on_leaderboards'> | null | undefined): LeaderboardAccess {
  if (!prefs.social) return 'hidden';
  return settings?.appear_on_leaderboards ? 'ready' : 'opt_in';
}

export const LEADERBOARD_INFO: Record<LeaderboardMetric, { label: string; explain: string }> = {
  consistency: { label: 'Consistency', explain: 'Training days, up to 7 a week.' },
  improvement: { label: 'Improvement', explain: 'Personal records and exercises that beat last time.' },
  plan: { label: 'Plan', explain: 'Planned sessions done, out of the weekly training target.' },
  mastery: { label: 'Mastery', explain: 'Exercise mastery levels gained.' },
  workouts: { label: 'Workouts', explain: 'Completed workouts.' },
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The score in words ("4 training days", "75% · 3 of 4 planned"). Null scores are "nothing shared", not zero. */
export function scoreText(
  metric: LeaderboardMetric | 'consistency' | 'improvement' | 'plan' | 'mastery',
  r: Pick<ProgressScoreRow, 'score' | 'records' | 'improvements' | 'planned_done' | 'planned_target' | 'rank_ups'>,
): string {
  if (r.score == null) return 'Nothing shared for these weeks';
  const n = Math.round(r.score);
  switch (metric) {
    case 'consistency':
      return plural(n, 'training day');
    case 'improvement':
      return `${plural(r.records, 'record')} · ${r.improvements} beat last time`;
    case 'plan':
      return `${n}% · ${r.planned_done} of ${r.planned_target} planned`;
    case 'mastery':
      return `${plural(n, 'level')} gained${r.rank_ups ? ` · ${plural(r.rank_ups, 'rank-up')}` : ''}`;
    case 'workouts':
      return plural(n, 'workout');
  }
}

/** A progress challenge runs whole Monday–Sunday weeks, starting this week. */
export function progressChallengeDates(today: DayKey, weeks: number): { starts_on: DayKey; ends_on: DayKey } {
  const starts_on = mondayOf(today);
  return { starts_on, ends_on: addDays(starts_on, 7 * Math.max(1, Math.min(13, Math.round(weeks))) - 1) };
}

/** What a person shares in plain words, for the settings screen ("Level and attributes, streak"). */
export function sharedSummary(s: SocialSettings): string[] {
  const out: string[] = [];
  if (s.share_level) out.push('level and attributes');
  if (s.share_mastery) out.push('mastery ranks');
  if (s.share_streak) out.push('streak');
  if (s.share_achievements) out.push('pinned achievements');
  if (s.share_avatar_figure) out.push('drawn avatar');
  if (s.appear_on_leaderboards) out.push('leaderboards');
  return out;
}
