/**
 * The progression state for a day, computed from the database and cached until a table it reads
 * changes (or the day or a setting it uses does). No React here: useProgression wraps it, and
 * the start-up and after-save work below uses it directly.
 *
 * After start-up (startProgression), any write to the tables progression reads schedules one
 * catch-up, shortly after and off the save path: the seen levels are stored silently if missing
 * (see seen.ts) and newly met achievements are stored. Saving, editing, deleting or importing a
 * workout all go through that, so no repository has to call it.
 */
import { today as todayKey, type DayKey } from '@/core/dates';
import { achievementsEarnedBetween, type EarnedAchievement } from '@/core/progression/achievements';
import { computeProgression, workoutComparison, workoutXp } from '@/core/progression/engine';
import type { ProgressionData, ProgressionState, WorkoutXp } from '@/core/progression/types';
import { subscribe, tableVersion } from '@/db/bus';
import { db, hasDb, type Db } from '@/db/driver';
import { syncAchievements } from '@/db/repos/achievements';
import { loadProgressionData, PROGRESSION_TABLES, progressionSettings, type ProgressionSettings } from '@/db/repos/progression';

import { ensureSeen } from './seen';

/** Tables the settings come from; a write there only recomputes when a setting progression uses changed. */
const SETTINGS_TABLES: readonly string[] = ['preferences', 'profile', 'programs', 'program_days'];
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

/** Drops the cache (tests). */
export function resetProgressionCache(): void {
  cache = null;
  eventsCache = null;
  settingsCache = null;
  workoutCache = null;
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

let started = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function schedule() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    try {
      syncProgression();
    } catch {
      // Best effort: the database may have closed (another tab took over); the next write retries.
    }
  }, 400);
}

/** Called once after the database opens: a catch-up now (deferred) and after relevant writes. */
export function startProgression(): void {
  if (started) return;
  started = true;
  subscribe(PROGRESSION_TABLES, schedule);
  schedule();
}
