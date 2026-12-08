/**
 * Friends & social: shapes shared by the network client (api.ts), the in-memory stand-in
 * (memoryApi.ts) and the screens. These mirror supabase/migrations/*_social.sql and
 * *_progression_social.sql. There is deliberately no field for body weight, measurements,
 * nutrition, sleep, photos or health data anywhere here.
 */
import type { AvatarFigure } from '@/core/avatar/figure';
import type { Attribute, Rank } from '@/core/progression/rules';

export const AVATAR_COLORS = ['blue', 'lime', 'violet', 'pink', 'orange', 'teal', 'red', 'yellow'] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export interface PublicProfile {
  id: string;
  handle: string;
  display_name: string;
  avatar_color: AvatarColor;
  avatar_initials: string | null;
}

export interface ProfileInput {
  handle: string;
  display_name: string;
  avatar_color: AvatarColor;
  avatar_initials: string | null;
}

/** Owner-only privacy switches. All default to false on the server. */
export interface SocialSettings {
  share_workouts: boolean;
  share_prs: boolean;
  auto_post_workouts: boolean;
  auto_share_prs: boolean;
  appear_in_challenges: boolean;
  /** Progression (1.4): overall level and attribute levels. */
  share_level: boolean;
  /** Top exercise mastery ranks. */
  share_mastery: boolean;
  /** Current weekly streak. */
  share_streak: boolean;
  /** Pinned achievements (ids and dates). */
  share_achievements: boolean;
  /** The drawn avatar (figure parts only, never a photo). */
  share_avatar_figure: boolean;
  /** Progression leaderboards among friends (weekly counts). */
  appear_on_leaderboards: boolean;
}

export const PROGRESSION_SWITCHES = ['share_level', 'share_mastery', 'share_streak', 'share_achievements', 'share_avatar_figure', 'appear_on_leaderboards'] as const;
export type ProgressionSwitch = (typeof PROGRESSION_SWITCHES)[number];

export const DEFAULT_SETTINGS: SocialSettings = {
  share_workouts: false,
  share_prs: false,
  auto_post_workouts: false,
  auto_share_prs: false,
  appear_in_challenges: false,
  share_level: false,
  share_mastery: false,
  share_streak: false,
  share_achievements: false,
  share_avatar_figure: false,
  appear_on_leaderboards: false,
};

/** Settings from the server or a cache, with every switch missing on an older server (or cache) treated as off. */
export function normalizeSettings(raw: unknown): SocialSettings {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof SocialSettings)[]) out[k] = o[k] === true;
  return out;
}

export interface Invite {
  id: string;
  code: string;
  max_uses: number;
  uses: number;
  expires_at: string;
  created_at: string;
}

export type InvitePreview = { status: 'ok'; inviter: PublicProfile; expires_at: string } | { status: 'own' | 'already_friends'; inviter: PublicProfile } | { status: 'expired' | 'invalid' };

export type RedeemResult = { status: 'ok' | 'already_friends'; friend: PublicProfile } | { status: 'own' | 'expired' | 'invalid' };

export interface ExerciseSummary {
  name: string;
  sets: number;
  reps: number;
}

export type PrKindShared = 'weight' | 'e1rm' | 'reps_at_weight' | 'set_volume' | 'session_volume' | 'reps' | 'duration' | 'distance';

/** What a client sends when posting. `source_id` (local session or PR id) makes posting idempotent. */
export type NewPost =
  | { kind: 'workout'; source_id: string; title: string; performed_on: string; duration_sec: number; exercise_count: number; set_count: number; volume_kg: number; exercises: ExerciseSummary[] }
  | { kind: 'pr'; source_id: string; title: string; performed_on: string; pr_kind: PrKindShared; pr_value: number; pr_weight_kg: number | null; pr_reps: number | null };

export type FeedPost = NewPost & { id: string; author_id: string; created_at: string };

export interface FeedItem {
  post: FeedPost;
  author: PublicProfile | null;
  kudos: number;
  kudosByMe: boolean;
  mine: boolean;
}

export type SharedKind = 'template' | 'program';

export interface SharedItem {
  id: string;
  owner_id: string;
  kind: SharedKind;
  title: string;
  snapshot: unknown;
  created_at: string;
  owner: PublicProfile | null;
  recipients?: string[];
}

/** 'workouts' / 'sets' / 'volume' score posted workouts; the others score weekly progress counts. */
export type ChallengeMetric = 'workouts' | 'sets' | 'volume' | ProgressChallengeMetric;
export const PROGRESS_CHALLENGE_METRICS = ['consistency', 'improvement', 'plan', 'mastery'] as const;
export type ProgressChallengeMetric = (typeof PROGRESS_CHALLENGE_METRICS)[number];
export const isProgressMetric = (m: string): m is ProgressChallengeMetric => (PROGRESS_CHALLENGE_METRICS as readonly string[]).includes(m);

export interface Challenge {
  id: string;
  owner_id: string;
  title: string;
  metric: ChallengeMetric;
  starts_on: string;
  ends_on: string;
  created_at: string;
  members: number;
  joined: boolean;
  owner: PublicProfile | null;
}

export interface LeaderboardRow {
  user_id: string;
  handle: string;
  display_name: string;
  avatar_color: AvatarColor;
  avatar_initials: string | null;
  workouts: number;
  sets: number;
  volume_kg: number;
  is_me: boolean;
}

// ───────────── Progression on Friends ─────────────

/** One exercise's mastery as shared: id (built-in ids match between people), name, rank, level. */
export interface SharedMastery {
  exercise_id: string;
  name: string;
  rank: Rank;
  level: number;
}

export interface SharedAchievement {
  id: string;
  /** YYYY-MM-DD. */
  earned_on: string;
}

/**
 * What one person shares (table progress_profiles). Each field is null when its switch is off
 * (the server clears it at once), so a null never means "zero".
 */
export interface SharedProgress {
  user_id: string;
  as_of: string;
  level: number | null;
  attributes: Partial<Record<Attribute, number>> | null;
  streak_weeks: number | null;
  mastery: SharedMastery[] | null;
  achievements: SharedAchievement[] | null;
  avatar_figure: AvatarFigure | null;
  updated_at: string;
}

/** What the client posts; the server keeps only the fields whose switch is on. */
export type ProgressProfileInput = Omit<SharedProgress, 'user_id' | 'updated_at'>;

/** One Monday–Sunday week of counts (table progress_weeks). The week is the source id. */
export interface ProgressWeek {
  week_start: string;
  training_days: number;
  workouts: number;
  records: number;
  improvements: number;
  planned_done: number;
  planned_target: number;
  /** Running totals at the time of posting (current week only); null = not shared. */
  mastery_levels: number | null;
  mastery_ranks: number | null;
}

export const LEADERBOARD_METRICS = ['consistency', 'improvement', 'plan', 'mastery', 'workouts'] as const;
export type LeaderboardMetric = (typeof LEADERBOARD_METRICS)[number];

/** A row of a progression leaderboard or progress challenge, scored on the server. */
export interface ProgressScoreRow {
  user_id: string;
  handle: string;
  display_name: string;
  avatar_color: AvatarColor;
  avatar_initials: string | null;
  /** Null = nothing posted for the period (not zero). */
  score: number | null;
  training_days: number;
  workouts: number;
  records: number;
  improvements: number;
  planned_done: number;
  planned_target: number;
  mastery_levels: number | null;
  rank_ups: number | null;
  weeks: number;
  is_me: boolean;
}

export interface Account {
  configured: boolean;
  signedIn: boolean;
  userId: string | null;
  email: string | null;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });
export const fail = <T = never>(error: string, code?: string): Result<T> => ({ ok: false, error, code });
