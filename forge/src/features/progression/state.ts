/**
 * The progression state for a day, computed from the database and cached until a table it reads
 * changes (or the day or a setting it uses does). No React here: useProgression wraps it, and
 * the start-up and after-save work below uses it directly.
 *
 * After start-up (startProgression), any write to the tables progression reads schedules one
 * catch-up, shortly after and off the save path: the seen levels are stored silently if missing
 * (see seen.ts) and newly met achievements are stored. Saving, editing, deleting or importing a
 * workout all go through that, so no repository has to call it.
 *
 * With game features off (Settings → Progression) none of that background work runs: no
 * catch-up and no warm-up computation. Nothing is lost: everything is worked out from the logs
 * when they are switched on again (resumeGameFeatures).
 */
import { today as todayKey, type DayKey } from '@/core/dates';
import { achievementsEarnedBetween, type EarnedAchievement } from '@/core/progression/achievements';
import { computeProgression, workoutComparison, workoutXp } from '@/core/progression/engine';
import type { ProgressionData, ProgressionState, WorkoutXp } from '@/core/progression/types';
import { subscribe, tableVersion } from '@/db/bus';
import { db, hasDb, type Db } from '@/db/driver';
import { syncAchievements } from '@/db/repos/achievements';
import { loadProgressionData, PROGRESSION_TABLES, progressionSettings, type ProgressionSettings } from '@/db/repos/progression';
import { getPreferences } from '@/db/repos/settings';

import { ensureSeen, markSeen } from './seen';

/** Settings → Progression → Game features (on unless switched off; on when it can't be read). */
export function gameFeaturesOn(): boolean {
  try {
    return getPreferences().progression.gameFeatures !== false;
  } catch {
    return true;
  }
}

/** Tables the settings come from; a write there only recomputes when a setting progression uses changed. */
const SETTINGS_TABLES: readonly string[] = ['preferences', 'goal_history', 'profile', 'programs', 'program_days'];
const DATA_TABLES = PROGRESSION_TABLES.filter((t) => !SETTINGS_TABLES.includes(t));

let settingsCache: { db: Db; version: string; settings: ProgressionSettings; key: string } | null = null;
let cache: { db: Db; key: string; data: ProgressionData; state: ProgressionState } | null = null;
let eventsCache: { db: Db; key: string; state: ProgressionState } | null = null;
let workoutCache: { db: Db; key: string; sessionId: string; result: WorkoutProgress } | null = null;

const versions = (tables: readonly string[]) => tables.map(tableVersion).join('.');

function settings(): { settings: ProgressionSettings; key: string } {
  const version = versions(SETTINGS_TABLES);
  if (settingsCache?.db !== db() || settingsCache.version !== version) {
    const s = progressionSettings();
    settingsCache = { db: db(), version, settings: s, key: JSON.stringify(s) };
  }
  return settingsCache;
}

function current(day: DayKey): NonNullable<typeof cache> | null {
  if (!hasDb()) return null;
  const s = settings();
  const key = `${day}|${versions(DATA_TABLES)}|${s.key}`;
  if (cache?.db === db() && cache.key === key) return cache;
  const data = loadProgressionData(day, s.settings);
  cache = { db: db(), key, data, state: computeProgression(data) };
  return cache;
}

/** Progression on `day` (default today), or null before the database is open. */
export function getProgression(day: DayKey = todayKey()): ProgressionState | null {
  return current(day)?.state ?? null;
}

/**
 * Progression on `day` with every XP event (`state.events`), for screens that count events
 * (Friends' weekly leaderboards and challenges). Cached like getProgression, separately, so the
 * everyday state stays light.
 */
export function getProgressionWithEvents(day: DayKey = todayKey()): ProgressionState | null {
  const c = current(day);
  if (!c) return null;
  if (eventsCache?.db === c.db && eventsCache.key === c.key) return eventsCache.state;
  eventsCache = { db: c.db, key: c.key, state: computeProgression(c.data, { events: true }) };
  return eventsCache.state;
}

/** What one saved workout added (with vs without it), on `day` (default today). */
export function getWorkoutXp(sessionId: string, day: DayKey = todayKey()): WorkoutXp | null {
  const c = current(day);
  return c ? workoutXp(c.data, sessionId, c.state) : null;
}

/** One workout's effect on progression: both states, the XP difference and the achievements it earned. */
export interface WorkoutProgress {
  /** Progression without the workout. */
  before: ProgressionState;
  /** Progression with it (today's state). */
  after: ProgressionState;
  xp: WorkoutXp;
  /** Achievements met with the workout and not without it, oldest first. */
  earned: EarnedAchievement[];
}

/**
 * What one saved workout did (with vs without it) on `day` (default today), for the workout
 * summary. Cached for the current data, so re-renders don't recompute it. Null before the
 * database is open.
 */
export function getWorkoutProgress(sessionId: string, day: DayKey = todayKey()): WorkoutProgress | null {
  const c = current(day);
  if (!c) return null;
  if (workoutCache?.db === c.db && workoutCache.key === c.key && workoutCache.sessionId === sessionId) return workoutCache.result;
  const { before, after, xp } = workoutComparison(c.data, sessionId, c.state);
  const result: WorkoutProgress = { before, after, xp, earned: achievementsEarnedBetween(before, after) };
  workoutCache = { db: c.db, key: c.key, sessionId, result };
  return result;
}

/** The last state computed (any day, any data), or null: what a hidden screen keeps showing. */
export function lastProgression(): ProgressionState | null {
  return cache && hasDb() && cache.db === db() ? cache.state : null;
}

/** The last state computed with events, or null (see lastProgression). */
export function lastProgressionWithEvents(): ProgressionState | null {
  return eventsCache && hasDb() && eventsCache.db === db() ? eventsCache.state : null;
}

// ───────────────────────── the first computation ─────────────────────────
//
// With years of history the first computation takes a noticeable moment on a slower phone, and
// it used to run while Home rendered, so Home appeared later than in 1.3. Until it has run,
// screens show a placeholder; it runs just after the next paint (warmProgression), so Home
// appears first and the status window fills in a moment later.

let ready = false;
let warmTimer: ReturnType<typeof setTimeout> | null = null;
const readyListeners = new Set<() => void>();

/** Whether progression has been computed once since start-up. */
export const progressionReady = (): boolean => ready;

export function subscribeProgressionReady(cb: () => void): () => void {
  readyListeners.add(cb);
  return () => {
    readyListeners.delete(cb);
  };
}

function markReady() {
  if (ready) return;
  ready = true;
  for (const l of [...readyListeners]) l();
}

/** Runs `fn` once progression has been computed once (now, if it has). */
function whenReady(fn: () => void) {
  if (ready) return fn();
  const off = subscribeProgressionReady(() => {
    off();
    fn();
  });
}

/** After the next paint (rAF, then a task), where there is one; otherwise in a task. */
function afterPaint(fn: () => void): ReturnType<typeof setTimeout> | null {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      warmTimer = setTimeout(fn, 0);
    });
    return null;
  }
  return setTimeout(fn, 0);
}

let warming = false;

/** Schedules the first computation for just after the next paint. Safe to call repeatedly. */
export function warmProgression(): void {
  if (ready || warming) return;
  warming = true;
  warmTimer = afterPaint(() => {
    warmTimer = null;
    warming = false;
    try {
      // Game features off: nothing on screen shows progression, so it isn't worked out.
      if (gameFeaturesOn()) getProgression();
    } catch {
      // The database may not be open yet; screens compute on demand once it is.
    }
    markReady();
  });
}

/** Drops the cache (tests). */
export function resetProgressionCache(): void {
  cache = null;
  eventsCache = null;
  settingsCache = null;
  workoutCache = null;
  if (warmTimer) clearTimeout(warmTimer);
  warmTimer = null;
  warming = false;
  ready = false;
}

/**
 * The catch-up: seen levels stored silently when missing, then achievements. On the first run
 * the achievements history already meets are stored as seen too. Returns the ids added.
 */
export function syncProgression(day: DayKey = todayKey()): string[] {
  const state = getProgression(day);
  if (!state) return [];
  const first = ensureSeen(state);
  return syncAchievements(state, { seen: first });
}

/**
 * Game features were just switched back on: the levels and ranks reached while they were off are
 * stored as seen (silently, like the first run), so the next workout's summary doesn't announce
 * months of level-ups as if that workout earned them. Achievements met meanwhile are stored by
 * the catch-up as usual and show as new in the collection. Runs after the switch has drawn.
 */
export function resumeGameFeatures(day: DayKey = todayKey()): void {
  setTimeout(() => {
    try {
      const state = getProgression(day);
      if (!state) return;
      markSeen(state);
      syncAchievements(state, { seen: false });
    } catch {
      // Best effort: at worst the next summary lists those level-ups.
    }
  }, 0);
}

let started = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function schedule() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    // Never before the first computation: the catch-up would do it itself, in the middle of
    // start-up (on a cold start Home is often not drawn 400 ms after the database opens).
    if (!ready) return whenReady(schedule);
    try {
      if (gameFeaturesOn()) syncProgression();
    } catch {
      // Best effort: the database may have closed (another tab took over); the next write retries.
    }
  }, 400);
}

/**
 * Called once after the database opens: a catch-up once progression has been computed (on Home,
 * just after its first paint) and after relevant writes. When nothing on screen computes it
 * (the app opened elsewhere, or progression is off on Home), it is computed after 3 s.
 */
export function startProgression(): void {
  if (started) return;
  started = true;
  subscribe(PROGRESSION_TABLES, schedule);
  schedule();
  setTimeout(warmProgression, 3000);
}
