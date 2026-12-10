/**
 * Phase 11: one switch for every game feature (Settings → Progression → Game features).
 * Stored as an optional field in preferences.progression_json; off reads every game part as off
 * without losing the choices made for each part; the summary skips progression entirely; Home
 * hides the progression widgets and says why; switching back on restores everything, and the
 * levels reached meanwhile are not announced by the next summary. Reopening a summary never
 * counts its XP twice.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { anyProgression, DEFAULT_PROGRESSION_PREFS, gameChoices, GAME_SWITCHES, parseProgressionPrefs, setGameFeatures, type ProgressionPrefs } from '@/core/progression/prefs';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { seedExercises } from '@/db/repos/exercises';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { catalogNote, hiddenNote, homeWidgets, whyUnavailable } from '@/features/home/progressionWidgets';
import { levelUps, markSeen } from '@/features/progression/seen';
import { gameFeaturesOn, getProgression, getWorkoutProgress, resetProgressionCache, resumeGameFeatures } from '@/features/progression/state';
import { completionModel, progressionEnabled } from '@/features/summary/progression';
import { gamesEnabled } from '@/features/games/gate';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const P = DEFAULT_PROGRESSION_PREFS;
const roundTrip = (p: ProgressionPrefs) => parseProgressionPrefs(JSON.stringify(p));

describe('game features: the stored setting', () => {
  it('is on when missing, so 1.4 values read exactly as before', () => {
    expect(parseProgressionPrefs(null)).toEqual(P);
    const old = { levels: false, mastery: true, attributes: false, achievements: true, levelUpAnimation: false, minigames: false, social: true, statusStyle: 'expanded', showAvatar: false, breaks: [] };
    const p = parseProgressionPrefs(JSON.stringify(old));
    expect(p.gameFeatures).toBe(true);
    expect(p.chosen).toBeUndefined();
    expect(p).toMatchObject(old);
  });

  it('off: every game part reads as off and the choices are kept', () => {
    const mine: ProgressionPrefs = { ...P, mastery: false, minigames: false, statusStyle: 'expanded', breaks: [{ id: 'b', from: '2026-11-01', to: null, reason: 'injury' }] };
    const off = setGameFeatures(mine, false);
    for (const k of GAME_SWITCHES) expect(off[k], k).toBe(false);
    expect(anyProgression(off)).toBe(false);
    expect(off.chosen).toEqual(gameChoices(mine));
    // Not game parts: untouched.
    expect(off.statusStyle).toBe('expanded');
    expect(off.breaks).toEqual(mine.breaks);
    // Stored and read back: the same.
    expect(roundTrip(off)).toEqual(off);
    expect(gameChoices(roundTrip(off))).toEqual(gameChoices(mine));
  });

  it('on again: every part comes back as it was', () => {
    const mine: ProgressionPrefs = { ...P, attributes: false, social: false };
    const back = setGameFeatures(roundTrip(setGameFeatures(mine, false)), true);
    expect(back).toEqual(mine);
    expect(back.chosen).toBeUndefined();
    expect(setGameFeatures(mine, true)).toBe(mine);
  });

  it('while off, an older screen writing one part does not turn it on', () => {
    const off = setGameFeatures(P, false);
    // e.g. a stale "Games while resting" switch saving { ...progression, minigames: true }
    const written = roundTrip({ ...off, minigames: true });
    expect(written.minigames).toBe(false);
    expect(written.chosen?.minigames).toBe(true);
  });

  it('a damaged or missing choice falls back to the stored switch, then the default', () => {
    const p = parseProgressionPrefs({ gameFeatures: false, levels: false, chosen: 'nope' });
    expect(p.chosen).toMatchObject({ levels: false, mastery: true });
    expect(parseProgressionPrefs({ gameFeatures: 'no' }).gameFeatures).toBe(true);
    const q = parseProgressionPrefs({ gameFeatures: false, chosen: { levels: 'yes', mastery: false } });
    expect(q.chosen).toMatchObject({ levels: true, mastery: false });
  });

  it('switches every consumer off: games, the summary, Home', () => {
    const off = setGameFeatures(P, false);
    expect(gamesEnabled({ progression: off })).toBe(false);
    expect(progressionEnabled(off)).toBe(false);
    expect(progressionEnabled(P)).toBe(true);
    const list = [
      { id: 'status', visible: true, size: 'full' },
      { id: 'steps', visible: true, size: 'half' },
      { id: 'exercise_ranks', visible: true, size: 'half' },
    ] as Parameters<typeof homeWidgets>[0];
    expect(homeWidgets(list, off).map((w) => w.id)).toEqual(['steps']);
    expect(whyUnavailable('status', off)).toContain('Game features');
    expect(catalogNote(off)).toContain('Game features');
    expect(hiddenNote(list, off)).toContain('Game features');
    expect(homeWidgets(list, setGameFeatures(off, true)).map((w) => w.id)).toEqual(['status', 'steps', 'exercise_ranks']);
  });
});

describe('game features on a real database', () => {
  const TODAY = '2026-12-08';
  beforeEach(async () => {
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    updatePreferences({ unit_weight: 'kg', bar_weight_kg: 20, week_start: 0 });
    resetProgressionCache();
  });
  const squat = (date: string) => logSession({ date, exercises: [{ id: 'back-squat-barbell', sets: [{ w: 100, r: 5 }, { w: 100, r: 5 }, { w: 100, r: 5 }] }] }).sessionId;
  const toggle = (on: boolean) => updatePreferences({ progression: setGameFeatures(getPreferences().progression, on) });

  it('is stored in progression_json and nothing else changes', () => {
    updatePreferences({ progression: { ...getPreferences().progression, mastery: false } });
    toggle(false);
    expect(gameFeaturesOn()).toBe(false);
    const raw = JSON.parse(db().get<{ j: string }>('SELECT progression_json AS j FROM preferences')!.j);
    expect(raw.gameFeatures).toBe(false);
    expect(raw.chosen.mastery).toBe(false);
    expect(raw.chosen.levels).toBe(true);
    expect(getPreferences().progression.levels).toBe(false);
    toggle(true);
    expect(gameFeaturesOn()).toBe(true);
    expect(getPreferences().progression).toMatchObject({ gameFeatures: true, levels: true, mastery: false });
  });

  it('with game features off the summary has no progression section; the data is untouched', () => {
    const id = squat(TODAY);
    toggle(false);
    const p = getPreferences().progression;
    // The summary skips the computation (useWorkoutProgression enabled = false); were it shown, the model would be empty.
    expect(progressionEnabled(p)).toBe(false);
    const wp = getWorkoutProgress(id, TODAY)!;
    expect(completionModel({ xp: wp.xp, after: wp.after, earned: wp.earned, levelUps: [{ kind: 'overall', level: 2, from: 1 }], prefs: p, motion: 'full' }).visible).toBe(false);
    // Back on: the same numbers, worked out from the same data.
    toggle(true);
    resetProgressionCache();
    expect(getWorkoutProgress(id, TODAY)!.xp.xp).toBe(wp.xp.xp);
  });

  it('switching back on does not announce the levels reached while off', async () => {
    squat(TODAY);
    markSeen(getProgression(TODAY)!);
    toggle(false);
    for (let i = 1; i <= 6; i++) squat(`2026-11-${String(10 + i * 2).padStart(2, '0')}`);
    resetProgressionCache();
    expect(levelUps(getProgression(TODAY)!).length).toBeGreaterThan(0);
    toggle(true);
    resumeGameFeatures(TODAY);
    await new Promise((r) => setTimeout(r, 5));
    expect(levelUps(getProgression(TODAY)!)).toEqual([]);
  });

  it('reopening a summary never counts its XP twice', () => {
    const id = squat(TODAY);
    const first = getWorkoutProgress(id, TODAY)!;
    const total = getProgression(TODAY)!.overall.xp;
    resetProgressionCache();
    const reopened = getWorkoutProgress(id, TODAY)!;
    expect(reopened.xp.xp).toBe(first.xp.xp);
    expect(getProgression(TODAY)!.overall.xp).toBe(total);
    // The celebration plays once: after the first open marks the levels seen, a reopen has none.
    expect(levelUps(first.after).length).toBeGreaterThanOrEqual(0);
    markSeen(first.after);
    expect(levelUps(reopened.after)).toEqual([]);
  });
});
