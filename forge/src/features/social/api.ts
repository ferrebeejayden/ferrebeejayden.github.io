/**
 * The ONLY module that talks to the network for Friends & social.
 *
 * Seam for tests and end-to-end runs:
 *  - Unit tests call `setSocialApi(createMemorySocialWorld().as(userId))` (see memoryApi.ts).
 *  - A web build made with EXPO_PUBLIC_SOCIAL_STUB=1 uses `globalThis.__FORGE_SOCIAL_API__` when a
 *    test page defines it (Playwright `addInitScript`), otherwise a seeded in-memory demo world.
 *    Production builds never set that variable, so they always use Supabase.
 * Every method resolves to a Result and never throws, so screens can treat "offline" as normal.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import { currentSession, supabase } from '@/services/supabase';

import {
  fail,
  ok,
  type Account,
  type Challenge,
  type ChallengeMetric,
  type ExerciseSummary,
  type FeedItem,
  type FeedPost,
  type Invite,
  type InvitePreview,
  type LeaderboardRow,
  type NewPost,
  type ProfileInput,
  type PublicProfile,
  type RedeemResult,
  type Result,
  type SharedItem,
  type SharedKind,
  type SocialSettings,
} from './types';

export interface SocialApi {
  account(): Promise<Account>;
  myProfile(): Promise<Result<PublicProfile | null>>;
  saveProfile(p: ProfileInput): Promise<Result<PublicProfile>>;
  /** Deletes the social profile and, by cascade, every post, share, friendship, invite and challenge membership. */
  leave(): Promise<Result<null>>;
  getSettings(): Promise<Result<SocialSettings>>;
  updateSettings(patch: Partial<SocialSettings>): Promise<Result<SocialSettings>>;

  friends(): Promise<Result<PublicProfile[]>>;
  removeFriend(id: string): Promise<Result<null>>;
  block(id: string): Promise<Result<null>>;
  blocked(): Promise<Result<PublicProfile[]>>;
  unblock(id: string): Promise<Result<null>>;

  invites(): Promise<Result<Invite[]>>;
  createInvite(maxUses: number, validDays: number): Promise<Result<Invite>>;
  revokeInvite(id: string): Promise<Result<null>>;
  previewInvite(code: string): Promise<Result<InvitePreview>>;
  redeemInvite(code: string): Promise<Result<RedeemResult>>;

  feed(opts?: { before?: string; limit?: number }): Promise<Result<FeedItem[]>>;
  /** Idempotent per (kind, source_id): posting the same workout twice reports `duplicate`. */
  post(p: NewPost): Promise<Result<{ id: string | null; duplicate: boolean }>>;
  myPosts(): Promise<Result<FeedPost[]>>;
  deletePost(id: string): Promise<Result<null>>;
  deleteAllPosts(): Promise<Result<null>>;
  kudos(postId: string, on: boolean): Promise<Result<null>>;

  share(kind: SharedKind, title: string, snapshot: unknown, recipients: string[]): Promise<Result<string>>;
  inbox(): Promise<Result<SharedItem[]>>;
  myShares(): Promise<Result<SharedItem[]>>;
  getShared(id: string): Promise<Result<SharedItem | null>>;
  dismissShared(id: string): Promise<Result<null>>;
  deleteShared(id: string): Promise<Result<null>>;

  challenges(): Promise<Result<Challenge[]>>;
  createChallenge(c: { title: string; metric: ChallengeMetric; starts_on: string; ends_on: string }): Promise<Result<string>>;
  joinChallenge(id: string): Promise<Result<null>>;
  leaveChallenge(id: string): Promise<Result<null>>;
  deleteChallenge(id: string): Promise<Result<null>>;
  leaderboard(id: string): Promise<Result<LeaderboardRow[]>>;
}

// ───────────── Seam ─────────────

let override: SocialApi | null = null;
let demo: SocialApi | null = null;

export function setSocialApi(api: SocialApi | null): void {
  override = api;
}

export function socialApi(): SocialApi {
  if (override) return override;
  if (process.env.EXPO_PUBLIC_SOCIAL_STUB === '1') {
    const g = globalThis as { __FORGE_SOCIAL_API__?: SocialApi };
    if (g.__FORGE_SOCIAL_API__) return g.__FORGE_SOCIAL_API__;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    demo ??= (require('./memoryApi') as typeof import('./memoryApi')).createDemoSocialApi();
    return demo;
  }
  return supabaseApi;
}

// ───────────── Errors ─────────────

interface PgError {
  message?: string;
  code?: string;
}

/** Maps PostgREST / Postgres errors to sentences a lifter can act on. */
export function friendlyError(e: PgError | null | undefined): string {
  const m = e?.message ?? '';
  switch (e?.code) {
    case '23505':
      return /handle/.test(m) ? 'That handle is taken. Try another.' : 'Already done.';
    case '54000':
      return 'Too many requests. Try again later.';
    case '28000':
      return 'Sign in with your email to use Friends.';
    case '42501':
      return /only share with friends/.test(m) ? 'You can only share with friends.' : /join the challenge/.test(m) ? 'Join the challenge to see its leaderboard.' : 'Not allowed.';
    case '23514':
      return 'Some details are not valid.';
    case 'P0001':
    case '22023':
      return m.charAt(0).toUpperCase() + m.slice(1) || 'Something is not valid.';
    case 'PGRST301':
    case '401':
      return 'Your session expired. Sign in again.';
  }
  if (/fetch|network|Failed to fetch|Load failed/i.test(m)) return 'You appear to be offline.';
  return m || 'Something went wrong. Try again.';
}

// ───────────── Supabase implementation ─────────────

const PROFILE_COLS = 'id,handle,display_name,avatar_color,avatar_initials';
const SETTINGS_COLS = 'share_workouts,share_prs,auto_post_workouts,auto_share_prs,appear_in_challenges';
const POST_COLS = 'id,author_id,kind,source_id,title,performed_on,duration_sec,exercise_count,set_count,volume_kg,exercises,pr_kind,pr_value,pr_weight_kg,pr_reps,created_at';

async function ctx(): Promise<{ sb: SupabaseClient; me: string } | null> {
  const sb = supabase();
  if (!sb) return null;
  const s = await currentSession();
  if (!s || s.user.is_anonymous) return null;
  return { sb, me: s.user.id };
}

/** Runs `fn` with a signed-in client; maps thrown errors (offline) to Results. */
async function run<T>(fn: (c: { sb: SupabaseClient; me: string }) => Promise<Result<T>>): Promise<Result<T>> {
  try {
    const c = await ctx();
    if (!c) return fail(supabase() ? 'Sign in with your email to use Friends.' : 'Friends is not configured in this build.', 'signed_out');
    return await fn(c);
  } catch (e) {
    return fail(friendlyError({ message: (e as Error)?.message }), 'network');
  }
}

const done = <T>(error: PgError | null, data: T): Result<T> => (error ? fail(friendlyError(error), error.code) : ok(data));

async function profilesById(sb: SupabaseClient, ids: string[]): Promise<Map<string, PublicProfile>> {
  const uniq = [...new Set(ids)];
  if (!uniq.length) return new Map();
  const { data } = await sb.from('profiles').select(PROFILE_COLS).in('id', uniq);
  return new Map(((data ?? []) as PublicProfile[]).map((p) => [p.id, p]));
}

const num = (v: unknown) => (v == null ? null : Number(v));

function mapPost(r: Record<string, unknown>): FeedPost {
  const base = { id: String(r.id), author_id: String(r.author_id), created_at: String(r.created_at), source_id: String(r.source_id), title: String(r.title), performed_on: String(r.performed_on) };
  if (r.kind === 'pr') return { ...base, kind: 'pr', pr_kind: r.pr_kind as never, pr_value: Number(r.pr_value), pr_weight_kg: num(r.pr_weight_kg), pr_reps: num(r.pr_reps) };
  return {
    ...base,
    kind: 'workout',
    duration_sec: Number(r.duration_sec ?? 0),
    exercise_count: Number(r.exercise_count ?? 0),
    set_count: Number(r.set_count ?? 0),
    volume_kg: Number(r.volume_kg ?? 0),
    exercises: Array.isArray(r.exercises) ? (r.exercises as ExerciseSummary[]) : [],
  };
}

export const supabaseApi: SocialApi = {
  async account() {
    const sb = supabase();
    if (!sb) return { configured: false, signedIn: false, userId: null, email: null };
    try {
      const s = await currentSession();
      const signedIn = !!s && !s.user.is_anonymous;
      return { configured: true, signedIn, userId: signedIn ? s!.user.id : null, email: signedIn ? (s!.user.email ?? null) : null };
    } catch {
      return { configured: true, signedIn: false, userId: null, email: null };
    }
  },

  myProfile: () =>
    run(async ({ sb, me }) => {
      const { data, error } = await sb.from('profiles').select(PROFILE_COLS).eq('id', me).maybeSingle();
      return done(error, (data as PublicProfile | null) ?? null);
    }),

  saveProfile: (p) =>
    run(async ({ sb, me }) => {
      const row = { handle: p.handle, display_name: p.display_name.trim(), avatar_color: p.avatar_color, avatar_initials: p.avatar_initials };
      const { data: existing } = await sb.from('profiles').select('id').eq('id', me).maybeSingle();
      const q = existing ? sb.from('profiles').update(row).eq('id', me) : sb.from('profiles').insert({ id: me, ...row });
      const { data, error } = await q.select(PROFILE_COLS).single();
      return done(error, data as PublicProfile);
    }),

  leave: () =>
    run(async ({ sb, me }) => {
      const { error } = await sb.from('profiles').delete().eq('id', me);
      return done(error, null);
    }),

  getSettings: () =>
    run(async ({ sb, me }) => {
      const { data, error } = await sb.from('social_settings').select(SETTINGS_COLS).eq('user_id', me).single();
      return done(error, data as SocialSettings);
    }),

  updateSettings: (patch) =>
    run(async ({ sb, me }) => {
      const { data, error } = await sb.from('social_settings').update(patch).eq('user_id', me).select(SETTINGS_COLS).single();
      return done(error, data as SocialSettings);
    }),

  friends: () =>
    run(async ({ sb, me }) => {
      const { data, error } = await sb.from('friendships').select('user_a,user_b');
      if (error) return done(error, []);
      const ids = ((data ?? []) as { user_a: string; user_b: string }[]).map((f) => (f.user_a === me ? f.user_b : f.user_a));
      const profiles = await profilesById(sb, ids);
      return ok(
        ids
          .map((id) => profiles.get(id))
          .filter((p): p is PublicProfile => !!p)
          .sort((a, b) => a.display_name.localeCompare(b.display_name)),
      );
    }),

  removeFriend: (id) =>
    run(async ({ sb, me }) => {
      const { error } = await sb.from('friendships').delete().or(`and(user_a.eq.${me},user_b.eq.${id}),and(user_a.eq.${id},user_b.eq.${me})`);
      return done(error, null);
    }),

  block: (id) =>
    run(async ({ sb }) => {
      const { error } = await sb.rpc('block_user', { p_user: id });
      return done(error, null);
    }),

  blocked: () =>
    run(async ({ sb }) => {
      const { data, error } = await sb.from('blocks').select('blocked_id');
      if (error) return done(error, []);
      const ids = ((data ?? []) as { blocked_id: string }[]).map((b) => b.blocked_id);
      const profiles = await profilesById(sb, ids);
      return ok(ids.map((id) => profiles.get(id) ?? { id, handle: 'unknown', display_name: 'Blocked user', avatar_color: 'blue' as const, avatar_initials: null }));
    }),

  unblock: (id) =>
    run(async ({ sb }) => {
      const { error } = await sb.from('blocks').delete().eq('blocked_id', id);
      return done(error, null);
    }),

  invites: () =>
    run(async ({ sb }) => {
      const { data, error } = await sb.from('friend_invites').select('id,code,max_uses,uses,expires_at,created_at').order('created_at', { ascending: false });
      return done(error, (data ?? []) as Invite[]);
    }),

  createInvite: (maxUses, validDays) =>
    run(async ({ sb }) => {
      const { data, error } = await sb.rpc('create_invite', { p_max_uses: maxUses, p_valid_days: validDays });
      return done(error, data as Invite);
    }),

  revokeInvite: (id) =>
    run(async ({ sb }) => {
      const { error } = await sb.from('friend_invites').delete().eq('id', id);
      return done(error, null);
    }),

  previewInvite: (code) =>
    run(async ({ sb }) => {
      const { data, error } = await sb.rpc('invite_preview', { p_code: code });
      return done(error, data as InvitePreview);
    }),

  redeemInvite: (code) =>
    run(async ({ sb }) => {
      const { data, error } = await sb.rpc('redeem_invite', { p_code: code });
      return done(error, data as RedeemResult);
    }),

  feed: (opts = {}) =>
    run(async ({ sb, me }) => {
      let q = sb
        .from('feed_posts')
        .select(POST_COLS)
        .order('created_at', { ascending: false })
        .limit(opts.limit ?? 30);
      if (opts.before) q = q.lt('created_at', opts.before);
      const { data, error } = await q;
      if (error) return done(error, []);
      const posts = ((data ?? []) as Record<string, unknown>[]).map(mapPost);
      const authors = await profilesById(
        sb,
        posts.map((p) => p.author_id),
      );
      const kudos = posts.length
        ? (((
            await sb
              .from('feed_kudos')
              .select('post_id,user_id')
              .in(
                'post_id',
                posts.map((p) => p.id),
              )
          ).data ?? []) as { post_id: string; user_id: string }[])
        : [];
      return ok(
        posts.map((post) => ({
          post,
          author: authors.get(post.author_id) ?? null,
          kudos: kudos.filter((k) => k.post_id === post.id).length,
          kudosByMe: kudos.some((k) => k.post_id === post.id && k.user_id === me),
          mine: post.author_id === me,
        })),
      );
    }),

  post: (p) =>
    run<{ id: string | null; duplicate: boolean }>(async ({ sb, me }) => {
      const { data, error } = await sb
        .from('feed_posts')
        .insert({ ...p, author_id: me })
        .select('id')
        .single();
      if (error?.code === '23505') return ok({ id: null, duplicate: true });
      return done(error, { id: (data as { id: string } | null)?.id ?? null, duplicate: false });
    }),

  myPosts: () =>
    run(async ({ sb, me }) => {
      const { data, error } = await sb.from('feed_posts').select(POST_COLS).eq('author_id', me).order('created_at', { ascending: false }).limit(200);
      return done(error, ((data ?? []) as Record<string, unknown>[]).map(mapPost));
    }),

  deletePost: (id) =>
    run(async ({ sb }) => {
      const { error } = await sb.from('feed_posts').delete().eq('id', id);
      return done(error, null);
    }),

  deleteAllPosts: () =>
    run(async ({ sb, me }) => {
      const { error } = await sb.from('feed_posts').delete().eq('author_id', me);
      return done(error, null);
    }),

  kudos: (postId, on) =>
    run(async ({ sb, me }) => {
      const { error } = on ? await sb.from('feed_kudos').insert({ post_id: postId, user_id: me }) : await sb.from('feed_kudos').delete().eq('post_id', postId).eq('user_id', me);
      return error?.code === '23505' ? ok(null) : done(error, null);
    }),

  share: (kind, title, snapshot, recipients) =>
    run(async ({ sb }) => {
      const { data, error } = await sb.rpc('share_item', { p_kind: kind, p_title: title, p_snapshot: snapshot, p_recipients: recipients });
      return done(error, String(data));
    }),

  inbox: () =>
    run(async ({ sb, me }) => {
      const { data, error } = await sb.from('shared_items').select('id,owner_id,kind,title,created_at').neq('owner_id', me).order('created_at', { ascending: false }).limit(100);
      if (error) return done(error, []);
      const rows = (data ?? []) as Omit<SharedItem, 'owner' | 'snapshot'>[];
      const owners = await profilesById(
        sb,
        rows.map((r) => r.owner_id),
      );
      return ok(rows.map((r) => ({ ...r, snapshot: null, owner: owners.get(r.owner_id) ?? null })));
    }),

  myShares: () =>
    run(async ({ sb, me }) => {
      const { data, error } = await sb.from('shared_items').select('id,owner_id,kind,title,created_at,shared_item_recipients(recipient_id)').eq('owner_id', me).order('created_at', { ascending: false }).limit(200);
      if (error) return done(error, []);
      return ok(
        ((data ?? []) as (Omit<SharedItem, 'owner' | 'snapshot'> & { shared_item_recipients?: { recipient_id: string }[] })[]).map(({ shared_item_recipients, ...r }) => ({
          ...r,
          snapshot: null,
          owner: null,
          recipients: (shared_item_recipients ?? []).map((x) => x.recipient_id),
        })),
      );
    }),

  getShared: (id) =>
    run(async ({ sb }) => {
      const { data, error } = await sb.from('shared_items').select('id,owner_id,kind,title,snapshot,created_at').eq('id', id).maybeSingle();
      if (error || !data) return done(error, null);
      const owners = await profilesById(sb, [(data as SharedItem).owner_id]);
      return ok({ ...(data as SharedItem), owner: owners.get((data as SharedItem).owner_id) ?? null });
    }),

  dismissShared: (id) =>
    run(async ({ sb, me }) => {
      const { error } = await sb.from('shared_item_recipients').delete().eq('item_id', id).eq('recipient_id', me);
      return done(error, null);
    }),

  deleteShared: (id) =>
    run(async ({ sb }) => {
      const { error } = await sb.from('shared_items').delete().eq('id', id);
      return done(error, null);
    }),

  challenges: () =>
    run(async ({ sb, me }) => {
      const { data, error } = await sb.from('challenges').select('id,owner_id,title,metric,starts_on,ends_on,created_at').order('ends_on', { ascending: false }).limit(50);
      if (error) return done(error, []);
      const rows = (data ?? []) as Omit<Challenge, 'members' | 'joined' | 'owner'>[];
      const members = rows.length
        ? (((
            await sb
              .from('challenge_members')
              .select('challenge_id,user_id')
              .in(
                'challenge_id',
                rows.map((r) => r.id),
              )
          ).data ?? []) as { challenge_id: string; user_id: string }[])
        : [];
      const owners = await profilesById(
        sb,
        rows.map((r) => r.owner_id),
      );
      return ok(
        rows.map((r) => ({
          ...r,
          members: members.filter((m) => m.challenge_id === r.id).length,
          joined: members.some((m) => m.challenge_id === r.id && m.user_id === me),
          owner: owners.get(r.owner_id) ?? null,
        })),
      );
    }),

  createChallenge: (c) =>
    run(async ({ sb }) => {
      const { data, error } = await sb.rpc('create_challenge', { p_title: c.title, p_metric: c.metric, p_starts: c.starts_on, p_ends: c.ends_on });
      return done(error, String(data));
    }),

  joinChallenge: (id) =>
    run(async ({ sb }) => {
      const { error } = await sb.rpc('join_challenge', { p_id: id });
      return done(error, null);
    }),

  leaveChallenge: (id) =>
    run(async ({ sb, me }) => {
      const { error } = await sb.from('challenge_members').delete().eq('challenge_id', id).eq('user_id', me);
      return done(error, null);
    }),

  deleteChallenge: (id) =>
    run(async ({ sb }) => {
      const { error } = await sb.from('challenges').delete().eq('id', id);
      return done(error, null);
    }),

  leaderboard: (id) =>
    run(async ({ sb }) => {
      const { data, error } = await sb.rpc('challenge_leaderboard', { p_id: id });
      return done(
        error,
        ((data ?? []) as LeaderboardRow[]).map((r) => ({ ...r, workouts: Number(r.workouts), sets: Number(r.sets), volume_kg: Number(r.volume_kg) })),
      );
    }),
};
