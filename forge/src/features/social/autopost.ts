/**
 * Opt-in automatic posting. When "Post my workouts automatically" (or "Share PRs automatically")
 * is on, workouts finished AFTER the switch was turned on are posted once, with retries while
 * offline. Nothing from before that moment is ever posted automatically.
 *
 * Local state (kv, per device): the cached server settings, the time each auto switch was turned
 * on, and which items were already posted. Posting is idempotent on the server too
 * (unique per author/kind/source), so two devices never double-post.
 *
 * The same loop keeps shared progression up to date (progressSync.ts), again only on devices
 * where Friends was opened and only for what the switches allow.
 */
import { subscribe } from '@/db/bus';
import { db, hasDb } from '@/db/driver';
import { kvGet, kvSet } from '@/db/helpers';

import { socialApi } from './api';
import { forgetProgressSync, syncProgression, type ProgressSyncResult } from './progressSync';
import { prPost, prSourceId, sessionPrs, workoutPost } from './summary';
import { DEFAULT_SETTINGS, normalizeSettings, type SocialSettings } from './types';

const SETTINGS_KEY = 'social.settings';
const SINCE_KEY = 'social.autopost.since';
const POSTED_KEY = 'social.posted';
const MAX_POSTED = 3000;

const REFRESH_MS = 12 * 3600_000;

interface CachedSettings {
  userId: string;
  settings: SocialSettings;
  checkedAt?: number;
}

export const cachedSettings = (userId: string | null): SocialSettings => {
  const c = kvGet<CachedSettings | null>(SETTINGS_KEY, null);
  // Older caches lack the progression switches: missing ones read as off.
  return c && c.userId === userId ? normalizeSettings(c.settings) : DEFAULT_SETTINGS;
};

/** Call after every successful settings read/update. Records when auto switches turn on. */
export function rememberSettings(userId: string, s: SocialSettings, at = Date.now()): void {
  const prev = cachedSettings(userId);
  const since = kvGet<{ workouts: number | null; prs: number | null }>(SINCE_KEY, { workouts: null, prs: null });
  const autoW = s.share_workouts && s.auto_post_workouts;
  const autoP = s.share_prs && s.auto_share_prs;
  const next = {
    workouts: autoW ? (prev.share_workouts && prev.auto_post_workouts && since.workouts != null ? since.workouts : at) : null,
    prs: autoP ? (prev.share_prs && prev.auto_share_prs && since.prs != null ? since.prs : at) : null,
  };
  kvSet(SINCE_KEY, next);
  kvSet(SETTINGS_KEY, { userId, settings: s, checkedAt: Date.now() } satisfies CachedSettings);
}

export function forgetSocialCache(): void {
  kvSet(SETTINGS_KEY, null);
  kvSet(SINCE_KEY, { workouts: null, prs: null });
  forgetProgressSync();
}

/**
 * Sends shared progression for the signed-in account whose settings are cached here. Does
 * nothing (and sends nothing) on devices where Friends was never opened. `force` skips the
 * "unchanged" and back-off checks (used right after a switch changes).
 */
export async function runProgressSync(opts: { force?: boolean } = {}): Promise<ProgressSyncResult> {
  const none: ProgressSyncResult = { profile: 'unchanged', weeks: 'unchanged' };
  if (!hasDb()) return { ...none, skipped: 'no database' };
  const cache = kvGet<CachedSettings | null>(SETTINGS_KEY, null);
  if (!cache) return { ...none, skipped: 'off' };
  const acct = await socialApi().account();
  if (!acct.signedIn || acct.userId !== cache.userId) return { ...none, skipped: 'signed out' };
  return syncProgression(acct.userId, cachedSettings(acct.userId), opts);
}

const postedSet = () => new Set(kvGet<string[]>(POSTED_KEY, []));
export const isPosted = (kind: 'workout' | 'pr', sourceId: string) => postedSet().has(`${kind}:${sourceId}`);
export function markPosted(kind: 'workout' | 'pr', sourceId: string): void {
  const list = kvGet<string[]>(POSTED_KEY, []).filter((k) => k !== `${kind}:${sourceId}`);
  list.push(`${kind}:${sourceId}`);
  kvSet(POSTED_KEY, list.slice(-MAX_POSTED));
}
export function unmarkPosted(kind: 'workout' | 'pr', sourceId: string): void {
  kvSet(
    POSTED_KEY,
    kvGet<string[]>(POSTED_KEY, []).filter((k) => k !== `${kind}:${sourceId}`),
  );
}

export interface AutoPostResult {
  posted: number;
  failed: number;
  skipped?: string;
}

let running: Promise<AutoPostResult> | null = null;

/** Posts eligible new workouts/PRs. Concurrent calls share one run. */
export function runAutoPost(): Promise<AutoPostResult> {
  if (!running) running = autoPost().finally(() => (running = null));
  return running;
}

async function autoPost(): Promise<AutoPostResult> {
  if (!hasDb()) return { posted: 0, failed: 0, skipped: 'no database' };
  const cache = kvGet<CachedSettings | null>(SETTINGS_KEY, null);
  if (!cache) return { posted: 0, failed: 0, skipped: 'off' };
  const api = socialApi();
  const acct = await api.account();
  if (!acct.signedIn || acct.userId !== cache.userId) return { posted: 0, failed: 0, skipped: 'signed out' };
  // Pick up switches changed on another device now and then.
  if (Date.now() - (cache.checkedAt ?? 0) > REFRESH_MS) {
    const r = await api.getSettings();
    if (r.ok) rememberSettings(acct.userId, r.data);
  }
  const since = kvGet<{ workouts: number | null; prs: number | null }>(SINCE_KEY, { workouts: null, prs: null });
  if (since.workouts == null && since.prs == null) return { posted: 0, failed: 0, skipped: 'off' };
  const s = cachedSettings(acct.userId);
  const from = Math.min(since.workouts ?? Infinity, since.prs ?? Infinity);
  // The 50 most recent eligible workouts, oldest first (older ones were handled on earlier runs).
  const sessions = db()
    .all<{ id: string; ended_at: number }>('SELECT id, ended_at FROM workout_sessions WHERE deleted_at IS NULL AND ended_at IS NOT NULL AND ended_at >= ? ORDER BY ended_at DESC LIMIT 50', [from])
    .reverse();
  let posted = 0;
  let failed = 0;
  const send = async (kind: 'workout' | 'pr', p: Parameters<typeof api.post>[0] | null, sourceId: string) => {
    if (!p) return markPosted(kind, sourceId);
    const r = await api.post(p);
    if (r.ok) {
      markPosted(kind, sourceId);
      if (!r.data.duplicate) posted++;
    } else failed++;
  };
  for (const row of sessions) {
    if (since.workouts != null && s.share_workouts && s.auto_post_workouts && row.ended_at >= since.workouts && !isPosted('workout', row.id)) await send('workout', workoutPost(row.id), row.id);
    if (since.prs != null && s.share_prs && s.auto_share_prs && row.ended_at >= since.prs)
      for (const pr of sessionPrs(row.id)) {
        const key = prSourceId(pr);
        if (!isPosted('pr', key)) await send('pr', prPost(pr, pr.exercise_name), key);
      }
  }
  return { posted, failed };
}

/** Starts background auto-posting: shortly after workouts are saved, and when the app returns. */
export function startSocialAutoPost(onForeground: (cb: () => void) => () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let progressTimer: ReturnType<typeof setTimeout> | null = null;
  const friendsUsed = () => hasDb() && !!kvGet<CachedSettings | null>(SETTINGS_KEY, null);
  const kick = (delay: number) => {
    // Nothing to do on devices where Friends was never opened (no network calls for them).
    if (!friendsUsed()) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void runAutoPost(), delay);
    kickProgress(delay + 2000);
  };
  const kickProgress = (delay: number) => {
    if (!friendsUsed()) return;
    if (progressTimer) clearTimeout(progressTimer);
    progressTimer = setTimeout(() => void runProgressSync(), delay);
  };
  kick(4000);
  const offBus = subscribe(['workout_sessions', 'personal_records'], () => kick(5000));
  // Pinning an achievement, changing the avatar or the progression settings.
  const offProgress = subscribe(['achievements', 'profile', 'preferences'], () => kickProgress(8000));
  const offFg = onForeground(() => kick(1500));
  return () => {
    if (timer) clearTimeout(timer);
    if (progressTimer) clearTimeout(progressTimer);
    offBus();
    offProgress();
    offFg();
  };
}
