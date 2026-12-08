/**
 * Friends & social: shapes shared by the network client (api.ts), the in-memory stand-in
 * (memoryApi.ts) and the screens. These mirror supabase/migrations/*_social.sql. There is
 * deliberately no field for body weight, nutrition, photos or health data anywhere here.
 */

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
}

export const DEFAULT_SETTINGS: SocialSettings = { share_workouts: false, share_prs: false, auto_post_workouts: false, auto_share_prs: false, appear_in_challenges: false };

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

export type ChallengeMetric = 'workouts' | 'sets' | 'volume';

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

export interface Account {
  configured: boolean;
  signedIn: boolean;
  userId: string | null;
  email: string | null;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });
export const fail = <T = never>(error: string, code?: string): Result<T> => ({ ok: false, error, code });
