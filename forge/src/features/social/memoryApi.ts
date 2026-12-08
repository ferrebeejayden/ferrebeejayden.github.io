/**
 * In-memory stand-in for the social backend. Implements the same visibility rules as
 * supabase/migrations/*_social.sql and *_progression_social.sql (which are verified against
 * real PostgreSQL by supabase/tests). Used by unit tests (`createMemorySocialWorld`) and by web
 * builds made with EXPO_PUBLIC_SOCIAL_STUB=1 (`createDemoSocialApi`, a seeded demo for
 * end-to-end checks and screenshots). Never used in a production build, and its demo people
 * and numbers are never shown to real users.
 */
import { addDays, dayKey, diffDays, weekday } from '@/core/dates';
import { ATTRIBUTES, RANKS } from '@/core/progression/rules';

import type { SocialApi } from './api';
import {
  DEFAULT_SETTINGS,
  fail,
  isProgressMetric,
  LEADERBOARD_METRICS,
  ok,
  type Challenge,
  type FeedPost,
  type Invite,
  type InvitePreview,
  type LeaderboardRow,
  type NewPost,
  type ProfileInput,
  type ProgressProfileInput,
  type ProgressScoreRow,
  type ProgressWeek,
  type PublicProfile,
  type RedeemResult,
  type Result,
  type SharedItem,
  type SharedProgress,
  type SocialSettings,
} from './types';

interface User {
  id: string;
  email: string;
  profile: PublicProfile | null;
  settings: SocialSettings;
}

interface World {
  users: Map<string, User>;
  invites: (Invite & { owner_id: string })[];
  friendships: { a: string; b: string }[];
  blocks: { blocker: string; blocked: string }[];
  posts: FeedPost[];
  kudos: { post_id: string; user_id: string }[];
  items: (SharedItem & { recipients: string[] })[];
  challenges: Omit<Challenge, 'members' | 'joined' | 'owner'>[];
  members: { challenge_id: string; user_id: string }[];
  /** progress_profiles, by user id. */
  progress: Map<string, SharedProgress>;
  /** progress_weeks. */
  weeks: (ProgressWeek & { user_id: string })[];
  seq: number;
}

// ───────────── Progression rules (mirroring 20261208000100_progression_social.sql) ─────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isInt = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const validDay = (v: unknown): v is string => typeof v === 'string' && DAY.test(v) && dayKey(new Date(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8))) === v;
const FIGURE_IDS = ['skinTone', 'faceShape', 'eyes', 'eyeColor', 'brows', 'mouth', 'hair', 'hairColor', 'facialHair', 'build', 'top', 'topColor', 'bottom', 'bottomColor', 'shoes', 'shoesColor', 'pose', 'background'];
const PART = /^#?[A-Za-z0-9_-]{1,40}$/;
const CTRL = /[\u0000-\u001f\u007f]/;

export function validSharedMastery(j: unknown): boolean {
  if (j == null) return true;
  if (!Array.isArray(j) || j.length > 20) return false;
  return j.every((e) => {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return false;
    const o = e as Record<string, unknown>;
    if (Object.keys(o).some((k) => !['exercise_id', 'name', 'rank', 'level'].includes(k))) return false;
    if (typeof o.exercise_id !== 'string' || o.exercise_id.length < 1 || o.exercise_id.length > 100 || CTRL.test(o.exercise_id)) return false;
    if (typeof o.name !== 'string' || o.name.length < 1 || o.name.length > 80 || CTRL.test(o.name)) return false;
    return typeof o.rank === 'string' && (RANKS as readonly string[]).includes(o.rank) && isInt(o.level, 1, 1000);
  });
}

export function validSharedAchievements(j: unknown): boolean {
  if (j == null) return true;
  if (!Array.isArray(j) || j.length > 12) return false;
  return j.every((e) => {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return false;
    const o = e as Record<string, unknown>;
    if (Object.keys(o).some((k) => !['id', 'earned_on'].includes(k))) return false;
    return typeof o.id === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(o.id) && validDay(o.earned_on) && o.earned_on >= '2000-01-01' && o.earned_on <= '2100-01-01';
  });
}

export function validAvatarFigure(j: unknown): boolean {
  if (j == null) return true;
  if (typeof j !== 'object' || Array.isArray(j) || JSON.stringify(j).length > 2048) return false;
  const o = j as Record<string, unknown>;
  if (o.v !== 1) return false;
  return Object.entries(o).every(([k, v]) => {
    if (k === 'v') return true;
    if (k === 'height') return typeof v === 'number' && v >= 0 && v <= 1;
    if (k === 'accessories') return Array.isArray(v) && v.length <= 12 && v.every((a) => typeof a === 'string' && PART.test(a));
    return FIGURE_IDS.includes(k) && typeof v === 'string' && PART.test(v);
  });
}

const WEEK_KEYS = ['week_start', 'training_days', 'workouts', 'records', 'improvements', 'planned_done', 'planned_target', 'mastery_levels', 'mastery_ranks'];
const WEEK_LIMITS: [keyof ProgressWeek, number, number][] = [
  ['training_days', 0, 7],
  ['workouts', 0, 28],
  ['records', 0, 35],
  ['improvements', 0, 35],
  ['planned_done', 0, 7],
  ['planned_target', 1, 7],
];
const todayKey = () => dayKey(new Date());
const mondayKey = (d: string) => addDays(d, -weekday(d));

type Scored = Omit<ProgressScoreRow, 'handle' | 'display_name' | 'avatar_color' | 'avatar_initials' | 'is_me'>;

/** private.progress_scores: totals for `users` over weeks starting between `from` and `to`. */
export function progressScores(weeks: World['weeks'], users: string[], metric: string, from: string, to: string): Scored[] {
  return [...new Set(users)].map((u) => {
    const mine = weeks.filter((w) => w.user_id === u);
    const inP = mine.filter((w) => w.week_start >= from && w.week_start <= to).sort((a, b) => a.week_start.localeCompare(b.week_start));
    const sum = (f: (w: ProgressWeek) => number) => inP.reduce((n, w) => n + f(w), 0);
    const total = (k: 'mastery_levels' | 'mastery_ranks') => {
      const withK = inP.filter((w) => w[k] != null);
      if (!withK.length) return null;
      const end = withK[withK.length - 1][k]!;
      const before = mine.find((w) => w.week_start === addDays(from, -7) && w[k] != null);
      const base = before ? before[k]! : withK[0][k]!;
      return Math.max(end - base, 0);
    };
    const r = {
      user_id: u,
      training_days: sum((w) => w.training_days),
      workouts: sum((w) => w.workouts),
      records: sum((w) => w.records),
      improvements: sum((w) => w.improvements),
      planned_done: sum((w) => Math.min(w.planned_done, w.planned_target)),
      planned_target: sum((w) => w.planned_target),
      mastery_levels: total('mastery_levels'),
      rank_ups: total('mastery_ranks'),
      weeks: inP.length,
    };
    const score = !r.weeks
      ? null
      : metric === 'consistency'
        ? r.training_days
        : metric === 'improvement'
          ? r.records + r.improvements
          : metric === 'workouts'
            ? r.workouts
            : metric === 'plan'
              ? r.planned_target
                ? Math.round((100 * r.planned_done) / r.planned_target)
                : null
              : r.mastery_levels;
    return { ...r, score };
  });
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const normCode = (c: string) => c.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const HANDLE = /^[a-z0-9_]{3,20}$/;

export interface MemoryWorld {
  world: World;
  addUser(id: string, profile?: Partial<ProfileInput> | null): void;
  befriend(a: string, b: string): void;
  /** The API as seen by `userId` (null = signed out). */
  as(userId: string | null): SocialApi;
  /** Hook for the demo: runs after a user creates their profile. */
  onProfileCreated?: (id: string) => void;
}

export function createMemorySocialWorld(): MemoryWorld {
  const w: World = { users: new Map(), invites: [], friendships: [], blocks: [], posts: [], kudos: [], items: [], challenges: [], members: [], progress: new Map(), weeks: [], seq: 0 };
  const nextId = (p: string) => `${p}-${++w.seq}`;
  const iso = () => new Date(Date.now() + w.seq).toISOString();

  const blocked = (a: string, b: string) => w.blocks.some((x) => (x.blocker === a && x.blocked === b) || (x.blocker === b && x.blocked === a));
  const friends = (a: string, b: string) => a !== b && w.friendships.some((f) => (f.a === a && f.b === b) || (f.a === b && f.b === a)) && !blocked(a, b);
  const settings = (id: string) => w.users.get(id)?.settings ?? DEFAULT_SETTINGS;
  const coMember = (a: string, b: string) =>
    a !== b && !blocked(a, b) && settings(b).appear_in_challenges && w.members.some((m) => m.user_id === a && w.members.some((n) => n.challenge_id === m.challenge_id && n.user_id === b));
  const canSee = (me: string, t: string) => t === me || friends(me, t) || coMember(me, t) || w.blocks.some((x) => x.blocker === me && x.blocked === t);
  const profile = (id: string) => w.users.get(id)?.profile ?? null;
  const shares = (author: string, kind: 'workout' | 'pr') => (kind === 'workout' ? settings(author).share_workouts : settings(author).share_prs);
  const canSeePost = (me: string, p: FeedPost) => p.author_id === me || (friends(me, p.author_id) && shares(p.author_id, p.kind));
  const canSeeChallenge = (me: string, c: { id: string; owner_id: string }) => c.owner_id === me || w.members.some((m) => m.challenge_id === c.id && m.user_id === me) || friends(me, c.owner_id);
  // private.may_post_week / prune_progress_weeks / on_progress_settings
  const mayPostWeek = (u: string, wk: string) =>
    settings(u).appear_on_leaderboards ||
    (settings(u).appear_in_challenges &&
      w.members.some((m) => {
        const c = w.challenges.find((x) => x.id === m.challenge_id);
        return m.user_id === u && !!c && isProgressMetric(c.metric) && wk >= c.starts_on && wk <= c.ends_on;
      }));
  const pruneWeeks = (u: string) => {
    w.weeks = w.weeks.filter((x) => x.user_id !== u || mayPostWeek(u, x.week_start));
  };
  const emptyProgress = (p: SharedProgress) => p.level == null && !p.attributes && p.streak_weeks == null && p.mastery == null && p.achievements == null && p.avatar_figure == null;
  const applyProgressSwitches = (u: string) => {
    const s = settings(u);
    const p = w.progress.get(u);
    if (p) {
      const next: SharedProgress = {
        ...p,
        level: s.share_level ? p.level : null,
        attributes: s.share_level ? p.attributes : null,
        streak_weeks: s.share_streak ? p.streak_weeks : null,
        mastery: s.share_mastery ? p.mastery : null,
        achievements: s.share_achievements ? p.achievements : null,
        avatar_figure: s.share_avatar_figure ? p.avatar_figure : null,
      };
      if (emptyProgress(next)) w.progress.delete(u);
      else w.progress.set(u, next);
    }
    pruneWeeks(u);
  };
  const progressRow = (me: string, s: Scored): ProgressScoreRow | null => {
    const p = profile(s.user_id);
    return p ? { ...s, handle: p.handle, display_name: p.display_name, avatar_color: p.avatar_color, avatar_initials: p.avatar_initials, is_me: p.id === me } : null;
  };
  const sortScores = (rows: ProgressScoreRow[]) => rows.sort((a, b) => (a.score == null ? (b.score == null ? 0 : 1) : b.score == null ? -1 : b.score - a.score) || a.display_name.localeCompare(b.display_name));
  const unfriend = (a: string, b: string) => {
    w.friendships = w.friendships.filter((f) => !((f.a === a && f.b === b) || (f.a === b && f.b === a)));
    for (const i of w.items) if ((i.owner_id === a && i.recipients.includes(b)) || (i.owner_id === b && i.recipients.includes(a))) i.recipients = i.recipients.filter((r) => r !== a && r !== b);
    w.kudos = w.kudos.filter((k) => {
      const p = w.posts.find((x) => x.id === k.post_id);
      return !p || !((p.author_id === a && k.user_id === b) || (p.author_id === b && k.user_id === a));
    });
  };

  const mw: MemoryWorld = {
    world: w,
    addUser(id, p) {
      const profileRow = p === null ? null : p ? { id, handle: p.handle ?? id, display_name: p.display_name ?? id, avatar_color: p.avatar_color ?? 'blue', avatar_initials: p.avatar_initials ?? null } : null;
      w.users.set(id, { id, email: `${id}@example.test`, profile: profileRow, settings: { ...DEFAULT_SETTINGS } });
    },
    befriend(a, b) {
      if (!friends(a, b)) w.friendships.push({ a, b });
    },
    as(me) {
      const signedIn = !!me && w.users.has(me);
      const need = <T>(fn: (id: string) => Result<T>): Promise<Result<T>> => {
        if (!signedIn || !me) return Promise.resolve(fail<T>('Sign in with your email to use Friends.', 'signed_out'));
        return Promise.resolve(fn(me));
      };
      const needProfile = <T>(fn: (id: string) => Result<T>): Promise<Result<T>> => need<T>((id) => (profile(id) ? fn(id) : fail<T>('Create your Friends profile first', 'P0001')));

      const api: SocialApi = {
        account: async () => ({ configured: true, signedIn, userId: signedIn ? me : null, email: signedIn && me ? w.users.get(me)!.email : null }),
        myProfile: () => need((id) => ok(profile(id))),
        saveProfile: (p) =>
          need((id) => {
            if (!HANDLE.test(p.handle)) return fail('Some details are not valid.', '23514');
            if ([...w.users.values()].some((u) => u.id !== id && u.profile?.handle === p.handle)) return fail('That handle is taken. Try another.', '23505');
            const u = w.users.get(id)!;
            const created = !u.profile;
            u.profile = { id, handle: p.handle, display_name: p.display_name.trim(), avatar_color: p.avatar_color, avatar_initials: p.avatar_initials };
            if (created) {
              u.settings = { ...DEFAULT_SETTINGS };
              mw.onProfileCreated?.(id);
            }
            return ok(u.profile);
          }),
        leave: () =>
          need((id) => {
            const u = w.users.get(id)!;
            u.profile = null;
            w.friendships = w.friendships.filter((f) => f.a !== id && f.b !== id);
            w.posts = w.posts.filter((p) => p.author_id !== id);
            w.kudos = w.kudos.filter((k) => k.user_id !== id && w.posts.some((p) => p.id === k.post_id));
            w.items = w.items.filter((i) => i.owner_id !== id);
            for (const i of w.items) i.recipients = i.recipients.filter((r) => r !== id);
            w.invites = w.invites.filter((i) => i.owner_id !== id);
            w.blocks = w.blocks.filter((b) => b.blocker !== id && b.blocked !== id);
            w.challenges = w.challenges.filter((c) => c.owner_id !== id);
            w.members = w.members.filter((m) => m.user_id !== id && w.challenges.some((c) => c.id === m.challenge_id));
            w.progress.delete(id);
            w.weeks = w.weeks.filter((x) => x.user_id !== id);
            for (const other of w.users.keys()) pruneWeeks(other);
            return ok(null);
          }),
        getSettings: () => needProfile((id) => ok({ ...settings(id) })),
        updateSettings: (patch) =>
          needProfile((id) => {
            const u = w.users.get(id)!;
            const known = Object.fromEntries(Object.entries(patch).filter(([k, v]) => k in DEFAULT_SETTINGS && typeof v === 'boolean'));
            u.settings = { ...u.settings, ...known };
            applyProgressSwitches(id);
            return ok({ ...u.settings });
          }),

        friends: () =>
          needProfile((id) =>
            ok(
              w.friendships
                .filter((f) => (f.a === id || f.b === id) && !blocked(f.a, f.b))
                .map((f) => profile(f.a === id ? f.b : f.a))
                .filter((p): p is PublicProfile => !!p)
                .sort((a, b) => a.display_name.localeCompare(b.display_name)),
            ),
          ),
        removeFriend: (other) =>
          needProfile((id) => {
            unfriend(id, other);
            return ok(null);
          }),
        block: (other) =>
          needProfile((id) => {
            if (other === id || !profile(other) || !canSee(id, other)) return fail('Unknown user', '22023');
            if (!w.blocks.some((b) => b.blocker === id && b.blocked === other)) w.blocks.push({ blocker: id, blocked: other });
            unfriend(id, other);
            w.members = w.members.filter((m) => {
              const c = w.challenges.find((x) => x.id === m.challenge_id);
              return !c || !((c.owner_id === id && m.user_id === other) || (c.owner_id === other && m.user_id === id));
            });
            pruneWeeks(id);
            pruneWeeks(other);
            return ok(null);
          }),
        blocked: () =>
          needProfile((id) =>
            ok(w.blocks.filter((b) => b.blocker === id).map((b) => profile(b.blocked) ?? { id: b.blocked, handle: 'unknown', display_name: 'Blocked user', avatar_color: 'blue' as const, avatar_initials: null })),
          ),
        unblock: (other) =>
          needProfile((id) => {
            w.blocks = w.blocks.filter((b) => !(b.blocker === id && b.blocked === other));
            return ok(null);
          }),

        invites: () => needProfile((id) => ok(w.invites.filter((i) => i.owner_id === id).map(({ owner_id: _o, ...i }) => i))),
        createInvite: (maxUses, days) =>
          needProfile((id) => {
            if (maxUses < 1 || maxUses > 10) return fail('Max uses must be 1–10', '22023');
            if (days < 1 || days > 30) return fail('Validity must be 1–30 days', '22023');
            let code = '';
            for (let i = 0; i < 12; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
            const inv = { id: nextId('inv'), owner_id: id, code, max_uses: maxUses, uses: 0, expires_at: new Date(Date.now() + days * 86400000).toISOString(), created_at: iso() };
            w.invites.unshift(inv);
            const { owner_id: _o, ...rest } = inv;
            return ok(rest);
          }),
        revokeInvite: (inviteId) =>
          needProfile((id) => {
            w.invites = w.invites.filter((i) => !(i.id === inviteId && i.owner_id === id));
            return ok(null);
          }),
        previewInvite: (code) =>
          need<InvitePreview>((id) => {
            const inv = w.invites.find((i) => i.code === normCode(code));
            if (!inv || blocked(id, inv.owner_id)) return ok({ status: 'invalid' as const });
            const inviter = profile(inv.owner_id)!;
            if (inv.owner_id === id) return ok({ status: 'own' as const, inviter });
            if (friends(id, inv.owner_id)) return ok({ status: 'already_friends' as const, inviter });
            if (Date.parse(inv.expires_at) <= Date.now() || inv.uses >= inv.max_uses) return ok({ status: 'expired' as const });
            return ok({ status: 'ok' as const, inviter, expires_at: inv.expires_at });
          }),
        redeemInvite: (code) =>
          needProfile<RedeemResult>((id) => {
            const inv = w.invites.find((i) => i.code === normCode(code));
            if (!inv || blocked(id, inv.owner_id)) return ok({ status: 'invalid' as const });
            if (inv.owner_id === id) return ok({ status: 'own' as const });
            if (friends(id, inv.owner_id)) return ok({ status: 'already_friends' as const, friend: profile(inv.owner_id)! });
            if (Date.parse(inv.expires_at) <= Date.now() || inv.uses >= inv.max_uses) return ok({ status: 'expired' as const });
            w.friendships.push({ a: id, b: inv.owner_id });
            inv.uses++;
            return ok({ status: 'ok' as const, friend: profile(inv.owner_id)! });
          }),

        feed: (opts = {}) =>
          needProfile((id) => {
            const visible = w.posts
              .filter((p) => canSeePost(id, p) && (!opts.before || p.created_at < opts.before))
              .sort((a, b) => b.created_at.localeCompare(a.created_at))
              .slice(0, opts.limit ?? 30);
            return ok(
              visible.map((post) => {
                const k = w.kudos.filter((x) => x.post_id === post.id && (x.user_id === id || canSee(id, x.user_id)));
                return { post, author: profile(post.author_id), kudos: k.length, kudosByMe: k.some((x) => x.user_id === id), mine: post.author_id === id };
              }),
            );
          }),
        post: (p: NewPost) =>
          needProfile((id) => {
            if (!shares(id, p.kind)) return fail('Not allowed.', '42501');
            if (w.posts.some((x) => x.author_id === id && x.kind === p.kind && x.source_id === p.source_id)) return ok({ id: null, duplicate: true });
            const post = { ...p, id: nextId('post'), author_id: id, created_at: iso() } as FeedPost;
            w.posts.push(post);
            return ok({ id: post.id, duplicate: false });
          }),
        myPosts: () => needProfile((id) => ok(w.posts.filter((p) => p.author_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at)))),
        deletePost: (postId) =>
          needProfile((id) => {
            w.posts = w.posts.filter((p) => !(p.id === postId && p.author_id === id));
            return ok(null);
          }),
        deleteAllPosts: () =>
          needProfile((id) => {
            w.posts = w.posts.filter((p) => p.author_id !== id);
            return ok(null);
          }),
        kudos: (postId, on) =>
          needProfile((id) => {
            const p = w.posts.find((x) => x.id === postId);
            if (on) {
              if (!p || !canSeePost(id, p) || p.author_id === id) return fail('Not allowed.', '42501');
              if (!w.kudos.some((k) => k.post_id === postId && k.user_id === id)) w.kudos.push({ post_id: postId, user_id: id });
            } else w.kudos = w.kudos.filter((k) => !(k.post_id === postId && k.user_id === id));
            return ok(null);
          }),

        share: (kind, title, snapshot, recipients) =>
          needProfile((id) => {
            if (!recipients.length || recipients.length > 50) return fail('Choose 1–50 friends', '22023');
            if (recipients.some((r) => !friends(id, r))) return fail('You can only share with friends.', '42501');
            const s = snapshot as { format?: string; kind?: string } | null;
            if (!s || s.format !== 'forge-share' || s.kind !== kind) return fail('Some details are not valid.', '23514');
            const item = { id: nextId('item'), owner_id: id, kind, title: title.trim(), snapshot: JSON.parse(JSON.stringify(snapshot)), created_at: iso(), owner: null, recipients: [...new Set(recipients)] };
            w.items.push(item);
            return ok(item.id);
          }),
        inbox: () =>
          needProfile((id) =>
            ok(
              w.items
                .filter((i) => i.owner_id !== id && i.recipients.includes(id) && friends(id, i.owner_id))
                .sort((a, b) => b.created_at.localeCompare(a.created_at))
                .map(({ recipients: _r, ...i }) => ({ ...i, snapshot: null, owner: profile(i.owner_id) })),
            ),
          ),
        myShares: () =>
          needProfile((id) =>
            ok(
              w.items
                .filter((i) => i.owner_id === id)
                .sort((a, b) => b.created_at.localeCompare(a.created_at))
                .map((i) => ({ ...i, snapshot: null, owner: null, recipients: [...i.recipients] })),
            ),
          ),
        getShared: (itemId) =>
          needProfile((id) => {
            const i = w.items.find((x) => x.id === itemId);
            if (!i || !(i.owner_id === id || (i.recipients.includes(id) && friends(id, i.owner_id)))) return ok(null);
            const { recipients: _r, ...rest } = i;
            return ok({ ...rest, snapshot: JSON.parse(JSON.stringify(i.snapshot)), owner: profile(i.owner_id) });
          }),
        dismissShared: (itemId) =>
          needProfile((id) => {
            const i = w.items.find((x) => x.id === itemId);
            if (i) i.recipients = i.recipients.filter((r) => r !== id);
            return ok(null);
          }),
        deleteShared: (itemId) =>
          needProfile((id) => {
            w.items = w.items.filter((i) => !(i.id === itemId && i.owner_id === id));
            return ok(null);
          }),

        challenges: () =>
          needProfile((id) =>
            ok(
              w.challenges
                .filter((c) => canSeeChallenge(id, c))
                .sort((a, b) => b.ends_on.localeCompare(a.ends_on))
                .map((c) => ({
                  ...c,
                  members: w.members.filter((m) => m.challenge_id === c.id && (m.user_id === id || !blocked(id, m.user_id))).length,
                  joined: w.members.some((m) => m.challenge_id === c.id && m.user_id === id),
                  owner: profile(c.owner_id),
                })),
            ),
          ),
        createChallenge: (c) =>
          needProfile((id) => {
            if (!settings(id).appear_in_challenges) return fail('Turn on "Appear in challenges" first', 'P0001');
            if (!c.title.trim() || c.title.length > 60) return fail('Some details are not valid.', '23514');
            if (!['workouts', 'sets', 'volume', 'consistency', 'improvement', 'plan', 'mastery'].includes(c.metric)) return fail('Some details are not valid.', '23514');
            if (!validDay(c.starts_on) || !validDay(c.ends_on) || c.ends_on < c.starts_on || diffDays(c.starts_on, c.ends_on) > 92) return fail('Some details are not valid.', '23514');
            if (isProgressMetric(c.metric) && (weekday(c.starts_on) !== 0 || weekday(c.ends_on) !== 6)) return fail('Some details are not valid.', '23514');
            const row = { id: nextId('ch'), owner_id: id, title: c.title.trim(), metric: c.metric, starts_on: c.starts_on, ends_on: c.ends_on, created_at: iso() };
            w.challenges.push(row);
            w.members.push({ challenge_id: row.id, user_id: id });
            return ok(row.id);
          }),
        joinChallenge: (cid) =>
          needProfile((id) => {
            const c = w.challenges.find((x) => x.id === cid);
            if (!c || !(c.owner_id === id || friends(id, c.owner_id))) return fail('Challenge not found', '22023');
            if (!settings(id).appear_in_challenges) return fail('Turn on "Appear in challenges" first', 'P0001');
            if (!w.members.some((m) => m.challenge_id === cid && m.user_id === id)) w.members.push({ challenge_id: cid, user_id: id });
            return ok(null);
          }),
        leaveChallenge: (cid) =>
          needProfile((id) => {
            w.members = w.members.filter((m) => !(m.challenge_id === cid && m.user_id === id));
            pruneWeeks(id);
            return ok(null);
          }),
        deleteChallenge: (cid) =>
          needProfile((id) => {
            if (w.challenges.some((c) => c.id === cid && c.owner_id === id)) {
              const gone = w.members.filter((m) => m.challenge_id === cid).map((m) => m.user_id);
              w.challenges = w.challenges.filter((c) => c.id !== cid);
              w.members = w.members.filter((m) => m.challenge_id !== cid);
              for (const u of gone) pruneWeeks(u);
            }
            return ok(null);
          }),
        leaderboard: (cid) =>
          needProfile((id) => {
            const c = w.challenges.find((x) => x.id === cid);
            if (!c || !w.members.some((m) => m.challenge_id === cid && m.user_id === id)) return fail('Join the challenge to see its leaderboard.', '42501');
            const rows: LeaderboardRow[] = [];
            for (const m of w.members.filter((x) => x.challenge_id === cid)) {
              if (m.user_id !== id && blocked(id, m.user_id)) continue;
              const s = settings(m.user_id);
              const p = profile(m.user_id);
              if (!s.appear_in_challenges || !p) continue;
              const posts = s.share_workouts ? w.posts.filter((x) => x.author_id === m.user_id && x.kind === 'workout' && x.performed_on >= c.starts_on && x.performed_on <= c.ends_on) : [];
              rows.push({
                user_id: p.id,
                handle: p.handle,
                display_name: p.display_name,
                avatar_color: p.avatar_color,
                avatar_initials: p.avatar_initials,
                workouts: posts.length,
                sets: posts.reduce((n, x) => n + (x.kind === 'workout' ? x.set_count : 0), 0),
                volume_kg: posts.reduce((n, x) => n + (x.kind === 'workout' ? x.volume_kg : 0), 0),
                is_me: p.id === id,
              });
            }
            return ok(rows);
          }),

        progress: (ids) => needProfile((id) => ok([...new Set(ids)].flatMap((u) => ((u === id || friends(id, u)) && w.progress.has(u) ? [structuredClone(w.progress.get(u)!)] : [])))),
        postProgress: (p: ProgressProfileInput) =>
          needProfile((id) => {
            const s = settings(id);
            const today = todayKey();
            if (!validDay(p.as_of) || p.as_of < addDays(today, -2) || p.as_of > addDays(today, 1)) return fail('As_of is out of range', '22023');
            const attrs = p.attributes ?? {};
            for (const [k, v] of Object.entries(attrs)) {
              if (!(ATTRIBUTES as readonly string[]).includes(k)) return fail(`Unknown attribute ${k}`, '22023');
              if (!isInt(v, 1, 1000)) return fail('Attribute levels are whole numbers from 1 to 1000', '22023');
            }
            if (s.share_achievements && Array.isArray(p.achievements) && p.achievements.some((a) => validDay(a?.earned_on) && a.earned_on > addDays(today, 1)))
              return fail('Achievement dates cannot be in the future', '22023');
            const next: SharedProgress = {
              user_id: id,
              as_of: p.as_of,
              level: s.share_level ? p.level : null,
              attributes: s.share_level && Object.keys(attrs).length ? { ...attrs } : null,
              streak_weeks: s.share_streak ? p.streak_weeks : null,
              mastery: s.share_mastery ? p.mastery : null,
              achievements: s.share_achievements ? p.achievements : null,
              avatar_figure: s.share_avatar_figure ? p.avatar_figure : null,
              updated_at: iso(),
            };
            // Table check constraints.
            if (next.level != null && !isInt(next.level, 1, 1000)) return fail('Some details are not valid.', '23514');
            if (next.streak_weeks != null && !isInt(next.streak_weeks, 0, 1000)) return fail('Some details are not valid.', '23514');
            if (!validSharedMastery(next.mastery) || !validSharedAchievements(next.achievements) || !validAvatarFigure(next.avatar_figure)) return fail('Some details are not valid.', '23514');
            if (emptyProgress(next)) {
              w.progress.delete(id);
              return ok(null);
            }
            w.progress.set(id, structuredClone(next));
            return ok(structuredClone(next));
          }),
        postProgressWeeks: (weeks) =>
          needProfile((id) => {
            if (!Array.isArray(weeks) || weeks.length < 1 || weeks.length > 4) return fail('Send 1–4 weeks', '22023');
            const today = todayKey();
            const keep: (ProgressWeek & { user_id: string })[] = [];
            for (const e of weeks) {
              if (!e || typeof e !== 'object') return fail('Each week must be an object', '22023');
              const unknown = Object.keys(e).find((k) => !WEEK_KEYS.includes(k));
              if (unknown) return fail(`Unknown field ${unknown}`, '22023');
              for (const [k] of WEEK_LIMITS) if (typeof e[k] !== 'number' || !Number.isInteger(e[k])) return fail(`${k} must be a whole number`, '22023');
              for (const k of ['mastery_levels', 'mastery_ranks'] as const) if (e[k] != null && (typeof e[k] !== 'number' || !Number.isInteger(e[k]))) return fail(`${k} must be a whole number`, '22023');
              if (!validDay(e.week_start)) return fail('Week_start must be a date', '22023');
              if (weekday(e.week_start) !== 0) return fail('Week_start must be a Monday', '22023');
              if (e.week_start > addDays(today, 1) || e.week_start < addDays(today, -91)) return fail('Week_start is out of range', '22023');
              if (!mayPostWeek(id, e.week_start)) continue;
              // Table check constraints (only reached for weeks that are stored).
              for (const [k, lo, hi] of WEEK_LIMITS) if ((e[k] as number) < lo || (e[k] as number) > hi) return fail('Some details are not valid.', '23514');
              if ((e.mastery_levels != null && (e.mastery_levels < 0 || e.mastery_levels > 1_000_000)) || (e.mastery_ranks != null && (e.mastery_ranks < 0 || e.mastery_ranks > 100_000)))
                return fail('Some details are not valid.', '23514');
              keep.push({ ...e, mastery_levels: e.mastery_levels ?? null, mastery_ranks: e.mastery_ranks ?? null, user_id: id });
            }
            if (!keep.length) return fail('Turn on "Appear on leaderboards" or join a progress challenge first', 'P0001');
            for (const k of keep) {
              const old = w.weeks.find((x) => x.user_id === id && x.week_start === k.week_start);
              const row = { ...k, mastery_levels: k.mastery_levels ?? old?.mastery_levels ?? null, mastery_ranks: k.mastery_ranks ?? old?.mastery_ranks ?? null };
              w.weeks = w.weeks.filter((x) => x !== old);
              w.weeks.push(row);
            }
            return ok(keep.length);
          }),
        myProgressWeeks: () =>
          needProfile((id) =>
            ok(
              w.weeks
                .filter((x) => x.user_id === id)
                .sort((a, b) => b.week_start.localeCompare(a.week_start))
                .map(({ user_id: _u, ...rest }) => rest),
            ),
          ),
        deleteProgressWeeks: () =>
          needProfile((id) => {
            w.weeks = w.weeks.filter((x) => x.user_id !== id);
            return ok(null);
          }),
        progressLeaderboard: (metric, weeks, thisWeek) =>
          needProfile((id) => {
            if (!(LEADERBOARD_METRICS as readonly string[]).includes(metric)) return fail('Unknown leaderboard', '22023');
            if (!isInt(weeks, 1, 12)) return fail('Choose 1–12 weeks', '22023');
            const monday = mondayKey(todayKey());
            if (!validDay(thisWeek) || weekday(thisWeek) !== 0 || Math.abs(diffDays(monday, thisWeek)) > 7) return fail('The week is out of range', '22023');
            if (!settings(id).appear_on_leaderboards) return fail('Turn on "Appear on leaderboards" first', 'P0001');
            const users = [id, ...w.friendships.flatMap((f) => (f.a === id ? [f.b] : f.b === id ? [f.a] : []))].filter((u) => u === id || (friends(id, u) && settings(u).appear_on_leaderboards));
            const rows = progressScores(w.weeks, users, metric, addDays(thisWeek, -7 * (weeks - 1)), thisWeek)
              .map((r) => progressRow(id, r))
              .filter((r): r is ProgressScoreRow => !!r);
            return ok(sortScores(rows));
          }),
        challengeProgress: (cid) =>
          needProfile((id) => {
            const c = w.challenges.find((x) => x.id === cid);
            if (!c || !w.members.some((m) => m.challenge_id === cid && m.user_id === id)) return fail('Join the challenge to see its leaderboard.', '42501');
            if (!isProgressMetric(c.metric)) return fail('This challenge is scored from posted workouts', '22023');
            const users = w.members.filter((m) => m.challenge_id === cid && settings(m.user_id).appear_in_challenges && (m.user_id === id || !blocked(id, m.user_id))).map((m) => m.user_id);
            const rows = progressScores(w.weeks, users, c.metric, c.starts_on, c.ends_on)
              .map((r) => progressRow(id, r))
              .filter((r): r is ProgressScoreRow => !!r);
            return ok(sortScores(rows));
          }),
      };
      return api;
    },
  };
  return mw;
}

const dayOffset = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Seeded world for EXPO_PUBLIC_SOCIAL_STUB builds: you, Sam and Jo (friends once you have a
 * profile) and Alex (invite code SQUAT2345678). Sam shares progression; Jo appears on
 * leaderboards only. These people and numbers exist only in stub test builds.
 */
export function createDemoSocialApi(): SocialApi {
  const m = createMemorySocialWorld();
  m.addUser('demo-you', null);
  m.addUser('demo-sam', { handle: 'sam_lifts', display_name: 'Sam Rivera', avatar_color: 'teal' });
  m.addUser('demo-alex', { handle: 'alex', display_name: 'Alex Chen', avatar_color: 'orange' });
  m.addUser('demo-jo', { handle: 'jo_moves', display_name: 'Jo Okafor', avatar_color: 'violet' });
  const w = m.world;
  w.users.get('demo-sam')!.settings = {
    ...DEFAULT_SETTINGS,
    share_workouts: true,
    share_prs: true,
    auto_post_workouts: true,
    appear_in_challenges: true,
    share_level: true,
    share_mastery: true,
    share_streak: true,
    share_achievements: true,
    appear_on_leaderboards: true,
  };
  w.users.get('demo-jo')!.settings = { ...DEFAULT_SETTINGS, share_workouts: true, appear_in_challenges: true, share_streak: true, appear_on_leaderboards: true };
  w.users.get('demo-alex')!.settings = { ...DEFAULT_SETTINGS, share_workouts: true };
  w.invites.push({ id: 'inv-alex', owner_id: 'demo-alex', code: 'SQUAT2345678', max_uses: 3, uses: 0, expires_at: new Date(Date.now() + 7 * 86400000).toISOString(), created_at: new Date().toISOString() });
  const sam = m.as('demo-sam');
  // Oldest first, so the feed (newest first) reads Upper A + its PR, then Lower A.
  void sam.post({
    kind: 'workout',
    source_id: 'sam-2',
    title: 'Lower A',
    performed_on: dayOffset(3),
    duration_sec: 4200,
    exercise_count: 3,
    set_count: 12,
    volume_kg: 9100,
    exercises: [
      { name: 'Barbell Back Squat', sets: 5, reps: 25 },
      { name: 'Romanian Deadlift', sets: 4, reps: 32 },
      { name: 'Leg Extension', sets: 3, reps: 36 },
    ],
  });
  void sam.post({
    kind: 'workout',
    source_id: 'sam-1',
    title: 'Upper A',
    performed_on: dayOffset(1),
    duration_sec: 3900,
    exercise_count: 4,
    set_count: 15,
    volume_kg: 6240,
    exercises: [
      { name: 'Bench Press (Barbell)', sets: 4, reps: 28 },
      { name: 'Chest-Supported Row', sets: 4, reps: 40 },
      { name: 'Seated Dumbbell Press', sets: 3, reps: 30 },
      { name: 'Cable Lateral Raise', sets: 4, reps: 56 },
    ],
  });
  void sam.post({ kind: 'pr', source_id: 'sam-pr-1', title: 'Bench Press (Barbell)', performed_on: dayOffset(1), pr_kind: 'weight', pr_value: 100, pr_weight_kg: 100, pr_reps: 3 });
  w.challenges.push({ id: 'ch-demo', owner_id: 'demo-sam', title: 'December consistency', metric: 'workouts', starts_on: dayOffset(7), ends_on: dayOffset(-21), created_at: new Date().toISOString() });
  w.members.push({ challenge_id: 'ch-demo', user_id: 'demo-sam' });

  // Progression (stub builds only).
  const monday = mondayKey(todayKey());
  const mon = (n: number) => addDays(monday, -7 * n);
  void sam.postProgress({
    as_of: todayKey(),
    level: 14,
    attributes: { strength: 12, endurance: 7, consistency: 11, mobility: 4, recovery: 6 },
    streak_weeks: 5,
    mastery: [
      { exercise_id: 'back-squat-barbell', name: 'Back Squat (Barbell)', rank: 'C', level: 12 },
      { exercise_id: 'bench-press-barbell', name: 'Bench Press (Barbell)', rank: 'C', level: 10 },
      { exercise_id: 'romanian-deadlift-barbell', name: 'Romanian Deadlift (Barbell)', rank: 'D', level: 7 },
      { exercise_id: 'deadlift-barbell', name: 'Deadlift (Barbell)', rank: 'D', level: 6 },
    ],
    achievements: [
      { id: 'streak_weeks_4', earned_on: addDays(monday, -8) },
      { id: 'workouts_50', earned_on: addDays(monday, -20) },
      { id: 'records_10', earned_on: addDays(monday, -41) },
    ],
    avatar_figure: null,
  });
  const week = (n: number, training_days: number, workouts: number, records: number, improvements: number, planned_done: number, mastery_levels: number, mastery_ranks: number): ProgressWeek => ({
    week_start: mon(n),
    training_days,
    workouts,
    records,
    improvements,
    planned_done,
    planned_target: 3,
    mastery_levels,
    mastery_ranks,
  });
  void sam.postProgressWeeks([week(3, 3, 3, 1, 4, 3, 26, 5), week(2, 4, 4, 0, 6, 3, 28, 5), week(1, 3, 3, 2, 3, 2, 30, 6), week(0, 2, 2, 1, 2, 2, 30, 6)]);
  const jo = m.as('demo-jo');
  void jo.postProgress({ as_of: todayKey(), level: null, attributes: null, streak_weeks: 9, mastery: null, achievements: null, avatar_figure: null });
  void jo.postProgressWeeks([week(3, 4, 4, 0, 2, 3, 18, 3), week(2, 4, 4, 1, 3, 3, 19, 3), week(1, 5, 5, 0, 4, 3, 21, 4), week(0, 3, 3, 0, 1, 2, 22, 4)]);
  void jo.post({
    kind: 'workout',
    source_id: 'jo-1',
    title: 'Full body',
    performed_on: dayOffset(2),
    duration_sec: 3000,
    exercise_count: 4,
    set_count: 13,
    volume_kg: 4800,
    exercises: [{ name: 'Barbell Back Squat', sets: 4, reps: 24 }],
  });
  w.challenges.push({ id: 'ch-progress', owner_id: 'demo-sam', title: 'Four weeks of training days', metric: 'consistency', starts_on: monday, ends_on: addDays(monday, 27), created_at: new Date().toISOString() });
  w.members.push({ challenge_id: 'ch-progress', user_id: 'demo-sam' }, { challenge_id: 'ch-progress', user_id: 'demo-jo' });
  m.befriend('demo-sam', 'demo-jo');

  m.onProfileCreated = (id) => {
    if (id !== 'demo-you') return;
    m.befriend('demo-you', 'demo-sam');
    m.befriend('demo-you', 'demo-jo');
    void sam.share(
      'template',
      'Sam’s Push Day',
      {
        format: 'forge-share',
        version: 1,
        kind: 'template',
        template: {
          ref: 't1',
          name: 'Sam’s Push Day',
          notes: 'Rest 2–3 min on the press.',
          warmupNotes: null,
          exercises: [
            {
              exerciseId: 'bench-press-barbell',
              name: 'Bench Press (Barbell)',
              supersetGroup: null,
              repMin: 5,
              repMax: 8,
              targetRir: 2,
              restSec: 180,
              loadType: null,
              progression: 'double',
              notes: null,
              sets: [
                { setType: 'warmup', targetReps: 10 },
                { setType: 'normal', targetReps: 8 },
                { setType: 'normal', targetReps: 8 },
                { setType: 'normal', targetReps: 8 },
              ],
            },
            {
              exerciseId: 'custom-demo-y-raise',
              name: 'Half-Kneeling Cable Y-Raise',
              supersetGroup: null,
              repMin: 12,
              repMax: 15,
              targetRir: 1,
              restSec: 60,
              loadType: null,
              progression: 'double',
              notes: 'Thumbs up',
              sets: [
                { setType: 'normal', targetReps: 15 },
                { setType: 'normal', targetReps: 15 },
              ],
            },
          ],
        },
        exercises: [
          {
            id: 'custom-demo-y-raise',
            builtin: false,
            name: 'Half-Kneeling Cable Y-Raise',
            aliases: [],
            primary: ['side_delts'],
            secondary: ['upper_back'],
            equipment: 'cable',
            category: 'strength',
            pattern: 'other',
            mechanic: 'isolation',
            level: 'intermediate',
            metric: 'weight_reps',
            loadType: 'stack',
            unilateral: false,
            instructions: [],
            cues: ['Lead with the thumbs'],
            repMin: 12,
            repMax: 15,
            restSec: 60,
          },
        ],
      },
      ['demo-you'],
    );
  };
  return m.as('demo-you');
}
