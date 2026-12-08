/**
 * Keeps what you share about your progression on the Friends server in step with this device.
 *
 *  - Only fields whose switch is on are sent (the server applies the switches again), and only
 *    while "Progression on Friends" (Settings → Progression) is on. Your drawn avatar follows its
 *    own switch only.
 *  - The profile (level, attributes, streak, mastery, achievements, figure) is posted when it
 *    changes, and otherwise at most about once a day. When nothing is left to share, an empty post
 *    deletes the row on the server.
 *  - Weekly counts are posted only while "Appear on leaderboards" is on, or while you are in a
 *    progress challenge with "Appear in challenges" on. With "Progression on Friends" off, the
 *    weekly counts are deleted from the server.
 *
 * Runs from the background loop in autopost.ts on devices where Friends has been opened, and from
 * Friends settings after a switch changes. A device that never opened Friends sends nothing.
 * `planProgressSync` is the pure decision; `syncProgression` carries it out.
 */
import type { AvatarFigure } from '@/core/avatar/figure';
import { addDays, today as todayKey, type DayKey } from '@/core/dates';
import type { ProgressionPrefs } from '@/core/progression/prefs';
import type { ProgressionState } from '@/core/progression/types';
import { hasDb } from '@/db/driver';
import { kvGet, kvSet } from '@/db/helpers';
import { getPreferences } from '@/db/repos/settings';

import { socialApi } from './api';
import { buildProgressProfile, buildProgressWeeks, mondayOf, stableKey } from './progression';
import { localFigure, localProgression, pinnedAchievements } from './progressionSource';
import { isProgressMetric, PROGRESSION_SWITCHES, type Challenge, type ProgressProfileInput, type ProgressWeek, type SocialSettings } from './types';

export const PROGRESS_MEMO_KEY = 'social.progress.last';
/** An unchanged profile or week is posted again at most this often (keeps "as of" fresh for friends). */
export const PROGRESS_REFRESH_MS = 20 * 3600_000;
/** After a failure (offline, or a server without the progression update), wait this long unless forced. */
export const PROGRESS_BACKOFF_MS = 15 * 60_000;

export interface ProgressSyncMemo {
  userId: string;
  /** Key of the last profile sent; 'none' once there is nothing to share. */
  profile: string | null;
  profileAt: number;
  /** Key of the last weeks sent; 'deleted' once they were removed from the server. */
  weeks: string | null;
  weeksAt: number;
  failedAt?: number;
}

export interface ProgressSyncInput {
  userId: string;
  settings: SocialSettings;
  prefs: ProgressionPrefs;
  state: ProgressionState | null;
  pinned: readonly { id: string; earned_on: string }[];
  figure: AvatarFigure | null;
  today: DayKey;
  /** In a progress challenge covering this or last week (only asked when it matters). */
  inProgressChallenge: boolean;
  memo: ProgressSyncMemo | null;
  now: number;
  force?: boolean;
}

export interface ProgressSyncPlan {
  /** Post this profile; 'clear' posts an empty one (the server deletes the row); null = nothing to do. */
  profile: ProgressProfileInput | 'clear' | null;
  /** Post these weeks; 'delete' removes yours from the server; null = nothing to do. */
  weeks: ProgressWeek[] | 'delete' | null;
  profileKey: string;
  weeksKey: string | null;
}

/** Do the weekly counts matter at all (leaderboards, or possibly a progress challenge)? */
export const weeksMayMatter = (s: SocialSettings) => s.appear_on_leaderboards || s.appear_in_challenges;

/** The pure decision: what to send, given the local state, the switches and what was sent last. */
export function planProgressSync(i: ProgressSyncInput): ProgressSyncPlan {
  const memo = i.memo && i.memo.userId === i.userId ? i.memo : null;
  const stale = (key: string | null, at: number) => i.force || !memo || key !== memo.profile || i.now - at > PROGRESS_REFRESH_MS;

  const p = buildProgressProfile(i.state, { settings: i.settings, prefs: i.prefs, pinned: i.pinned, figure: i.figure, today: i.today });
  let profileKey = 'none';
  let profile: ProgressSyncPlan['profile'] = null;
  if (p) {
    const { as_of: _asOf, ...rest } = p;
    profileKey = stableKey(rest);
    if (stale(profileKey, memo?.profileAt ?? 0)) profile = p;
  } else if (PROGRESSION_SWITCHES.some((k) => i.settings[k]) && (i.force || !memo || memo.profile !== 'none')) {
    // A switch is on but there is nothing to send (progression off locally, or no state yet):
    // make sure nothing stale stays on the server.
    profile = 'clear';
  }

  let weeks: ProgressSyncPlan['weeks'] = null;
  let weeksKey = memo?.weeks ?? null;
  const wanted = i.prefs.social && (i.settings.appear_on_leaderboards || (i.settings.appear_in_challenges && i.inProgressChallenge));
  if (wanted && i.state) {
    // The first post (or the first after a deletion) fills in the last four weeks; later ones the last two.
    const fresh = !memo?.weeks || memo.weeks === 'deleted';
    const list = buildProgressWeeks(i.state, { prefs: i.prefs, weeks: fresh ? 4 : 2 });
    if (list.length) {
      weeksKey = stableKey(list.slice(-2));
      if (i.force || fresh || weeksKey !== memo?.weeks || i.now - (memo?.weeksAt ?? 0) > PROGRESS_REFRESH_MS) weeks = list;
    }
  } else if (!i.prefs.social && weeksMayMatter(i.settings) && (i.force || memo?.weeks !== 'deleted')) {
    weeks = 'delete';
    weeksKey = 'deleted';
  }
  return { profile, weeks, profileKey, weeksKey };
}

export interface ProgressSyncResult {
  profile: 'posted' | 'cleared' | 'unchanged' | 'failed';
  weeks: 'posted' | 'deleted' | 'unchanged' | 'skipped' | 'failed';
  skipped?: string;
  error?: string;
}

const EMPTY_PROFILE = (day: DayKey): ProgressProfileInput => ({ as_of: day, level: null, attributes: null, streak_weeks: null, mastery: null, achievements: null, avatar_figure: null });

/** Is the user in a progress challenge that covers this or last week? (Only asked when it matters.) */
function coversRecentWeeks(list: Challenge[], day: DayKey): boolean {
  const monday = mondayOf(day);
  return list.some((c) => c.joined && isProgressMetric(c.metric) && c.ends_on >= addDays(monday, -7) && c.starts_on <= addDays(monday, 6));
}

let running: Promise<ProgressSyncResult> | null = null;

/** Sends what the switches allow for `userId`. Concurrent calls share one run. */
export function syncProgression(userId: string, settings: SocialSettings, opts: { force?: boolean; now?: number } = {}): Promise<ProgressSyncResult> {
  if (!running) running = doSync(userId, settings, opts).finally(() => (running = null));
  return running;
}

async function doSync(userId: string, settings: SocialSettings, opts: { force?: boolean; now?: number }): Promise<ProgressSyncResult> {
  const none: ProgressSyncResult = { profile: 'unchanged', weeks: 'unchanged' };
  if (!hasDb()) return { ...none, skipped: 'no database' };
  const now = opts.now ?? Date.now();
  const stored = kvGet<ProgressSyncMemo | null>(PROGRESS_MEMO_KEY, null);
  const memo = stored && stored.userId === userId ? stored : null;
  if (!opts.force && memo?.failedAt && now - memo.failedAt < PROGRESS_BACKOFF_MS) return { ...none, skipped: 'backoff' };
  // Nothing to do at all: no switch on and nothing was ever sent from here.
  if (!PROGRESSION_SWITCHES.some((k) => settings[k]) && !weeksMayMatter(settings) && !memo) return { ...none, skipped: 'off' };

  const prefs = getPreferences().progression;
  const state = localProgression();
  const day = todayKey();
  const api = socialApi();
  let inProgressChallenge = false;
  if (prefs.social && state && settings.appear_in_challenges && !settings.appear_on_leaderboards) {
    const ch = await api.challenges();
    inProgressChallenge = ch.ok && coversRecentWeeks(ch.data, day);
  }
  const plan = planProgressSync({ userId, settings, prefs, state, pinned: pinnedAchievements(), figure: localFigure(), today: day, inProgressChallenge, memo, now, force: opts.force });

  const next: ProgressSyncMemo = { userId, profile: memo?.profile ?? null, profileAt: memo?.profileAt ?? 0, weeks: memo?.weeks ?? null, weeksAt: memo?.weeksAt ?? 0 };
  const result: ProgressSyncResult = { ...none };
  let error: string | undefined;

  if (plan.profile) {
    const r = await api.postProgress(plan.profile === 'clear' ? EMPTY_PROFILE(day) : plan.profile);
    if (r.ok) {
      result.profile = plan.profile === 'clear' || !r.data ? 'cleared' : 'posted';
      // What the server kept decides the key: if it stored nothing, there is nothing to repeat.
      next.profile = r.data ? plan.profileKey : 'none';
      next.profileAt = now;
    } else {
      result.profile = 'failed';
      error = r.error;
    }
  } else if (plan.profileKey === 'none') next.profile = 'none';

  if (plan.weeks === 'delete') {
    const r = await api.deleteProgressWeeks();
    if (r.ok) {
      result.weeks = 'deleted';
      next.weeks = 'deleted';
      next.weeksAt = now;
    } else {
      result.weeks = 'failed';
      error ??= r.error;
    }
  } else if (plan.weeks) {
    const r = await api.postProgressWeeks(plan.weeks);
    if (r.ok) {
      result.weeks = 'posted';
      next.weeks = plan.weeksKey;
      next.weeksAt = now;
    } else if (r.code === 'P0001') {
      // The server needs none of these weeks (no leaderboard, no progress challenge): nothing stored.
      result.weeks = 'skipped';
    } else {
      result.weeks = 'failed';
      error ??= r.error;
    }
  }

  if (error) {
    next.failedAt = now;
    result.error = error;
  }
  kvSet(PROGRESS_MEMO_KEY, next);
  return result;
}

/** Forget what was sent (signing out, leaving Friends). */
export function forgetProgressSync(): void {
  kvSet(PROGRESS_MEMO_KEY, null);
}
