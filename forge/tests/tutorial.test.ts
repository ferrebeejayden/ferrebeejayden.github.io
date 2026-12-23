/**
 * The app tour: its state machine, where the bubble goes, what is saved per device, that people
 * who used Forge before the tour existed never get it by surprise, and (1.5.1) the status window
 * and Strength progress steps that introduce progression and strength tracking.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_PROGRESSION_PREFS, setGameFeatures } from '@/core/progression/prefs';
import { db } from '@/db/driver';
import { kvGet, kvSet } from '@/db/helpers';
import { V12_DEFAULT_HOME } from '@/db/migrations';
import { DEFAULT_DASHBOARD, getPreferences, mergeDashboard, updatePreferences, updateProfile } from '@/db/repos/settings';
import { MAX_STRENGTH_LIFTS } from '@/db/repos/trainingTab';
import { initialForm } from '@/features/onboarding/form';
import { loadOnboardingStart, saveOnboarding } from '@/features/onboarding/save';
import { isTabAnchor, TAB_ANCHOR, TUTORIAL_ANCHOR_IDS } from '@/features/tutorial/ids';
import { initialTutorialState, parseTutorialSaved, seedForExistingUser, shouldAutoStart, tutorialReducer, type TutorialAction, type TutorialState } from '@/features/tutorial/machine';
import { clipAbove, cutout, overlaps, placeBubble, roundedRectPath, safeArea, type PlacementInput, type Rect } from '@/features/tutorial/placement';
import { dispatchTutorial, markTutorialPending, readTutorial, replayTutorial, seedTutorial, skipTutorial, startTutorial, TUTORIAL_KEY, tutorialNext, useTutorial, watchTutorial } from '@/features/tutorial/state';
import { CREATE_PLAN_HREF, stepLabel, stepText, tutorialContext, TUTORIAL_STEPS, type TutorialContext } from '@/features/tutorial/steps';

import { freshDb } from './helpers/db';

const run = (s: TutorialState, ...actions: TutorialAction[]) => actions.reduce(tutorialReducer, s);
const pending = (step = 0) => initialTutorialState({ status: 'pending', step }, 7);

describe('tour state machine', () => {
  it('starts only when pending, at the saved step', () => {
    expect(run(initialTutorialState(null, 7), { type: 'start' }).running).toBe(false);
    expect(run(initialTutorialState({ status: 'done', step: 6 }, 7), { type: 'start' }).running).toBe(false);
    expect(run(initialTutorialState({ status: 'skipped', step: 2 }, 7), { type: 'start' }).running).toBe(false);
    const s = run(pending(3), { type: 'start' });
    expect(s).toMatchObject({ running: true, step: 3, saved: { status: 'pending', step: 3 } });
  });

  it('next and back move one step, saving where it is; back stops at the first step', () => {
    let s = run(pending(), { type: 'start' }, { type: 'next' }, { type: 'next' });
    expect(s.step).toBe(2);
    expect(s.saved).toEqual({ status: 'pending', step: 2 });
    s = run(s, { type: 'back' }, { type: 'back' }, { type: 'back' });
    expect(s.step).toBe(0);
    expect(s.running).toBe(true);
  });

  it('next on the last step finishes; skip closes early; both are saved', () => {
    const last = run(pending(6), { type: 'start' }, { type: 'next' });
    expect(last).toMatchObject({ running: false, saved: { status: 'done', step: 6 } });
    const skipped = run(pending(), { type: 'start' }, { type: 'next' }, { type: 'skip' });
    expect(skipped).toMatchObject({ running: false, saved: { status: 'skipped', step: 1 } });
    const finished = run(pending(), { type: 'start' }, { type: 'finish' });
    expect(finished.saved?.status).toBe('done');
  });

  it('actions do nothing while the tour is closed', () => {
    const s = initialTutorialState({ status: 'done', step: 6 }, 7);
    for (const type of ['next', 'back', 'skip', 'finish'] as const) expect(tutorialReducer(s, { type })).toBe(s);
  });

  it('replay opens the first step from any state and is pending until closed', () => {
    for (const saved of [null, { status: 'done' as const, step: 6 }, { status: 'skipped' as const, step: 3 }]) {
      const s = run(initialTutorialState(saved, 7), { type: 'replay' });
      expect(s).toMatchObject({ running: true, step: 0, saved: { status: 'pending', step: 0 } });
    }
  });

  it('sync keeps a running tour only while it is still pending', () => {
    const s = run(pending(), { type: 'start' }, { type: 'next' });
    expect(run(s, { type: 'sync', saved: { status: 'pending', step: 1 } })).toMatchObject({ running: true, step: 1 });
    expect(run(s, { type: 'sync', saved: { status: 'done', step: 6 } }).running).toBe(false);
    // All data deleted: nothing saved, so the tour closes.
    expect(run(s, { type: 'sync', saved: null })).toMatchObject({ running: false, saved: null, step: 0 });
  });

  it('opens by itself only when pending and Home is on screen', () => {
    expect(shouldAutoStart({ saved: { status: 'pending', step: 0 }, running: false }, true)).toBe(true);
    expect(shouldAutoStart({ saved: { status: 'pending', step: 0 }, running: false }, false)).toBe(false);
    expect(shouldAutoStart({ saved: { status: 'pending', step: 0 }, running: true }, true)).toBe(false);
    expect(shouldAutoStart({ saved: null, running: false }, true)).toBe(false);
    expect(shouldAutoStart({ saved: { status: 'skipped', step: 2 }, running: false }, true)).toBe(false);
  });

  it('reads saved values defensively', () => {
    expect(parseTutorialSaved(null)).toBeNull();
    expect(parseTutorialSaved('done')).toBeNull();
    expect(parseTutorialSaved({ status: 'finished' })).toBeNull();
    expect(parseTutorialSaved({ status: 'pending' })).toEqual({ status: 'pending', step: 0 });
    expect(parseTutorialSaved({ status: 'skipped', step: 2.7 })).toEqual({ status: 'skipped', step: 2 });
    expect(initialTutorialState({ status: 'pending', step: 99 }, 7).step).toBe(6);
  });
});

describe('tour steps', () => {
  // 1.5.1 added the status window (after Home) and Strength progress (after Training): 7 → 9 steps.
  it('nine steps: every tab, the status window, Home customising, Strength progress, then the plan builder', () => {
    expect(TUTORIAL_STEPS).toHaveLength(9);
    expect(TUTORIAL_STEPS.map((s) => s.key)).toEqual(['home', 'status', 'customise', 'training', 'strength', 'nutrition', 'health', 'profile', 'plan']);
    expect(TUTORIAL_STEPS.map((s) => s.anchor)).toEqual(['tab.home', 'home.status', 'home.main', 'tab.training', 'training.strength', 'tab.nutrition', 'tab.health', 'tab.profile', 'training.createPlan']);
    expect(TUTORIAL_STEPS.map((s) => s.route)).toEqual(['/', '/', '/', '/training', '/training', '/nutrition', '/health', '/profile', '/training']);
    for (const s of TUTORIAL_STEPS) {
      expect(TUTORIAL_ANCHOR_IDS).toContain(s.anchor);
      if (s.fallback) expect(TUTORIAL_ANCHOR_IDS).toContain(s.fallback);
      expect(s.title.length).toBeGreaterThan(0);
      for (const t of [s.body, ...(s.points ?? [])]) expect(t).not.toMatch(/\{\{|\{%/);
    }
    expect(stepLabel(1, 9)).toBe('2 of 9');
    expect(stepLabel(1)).toBe('2 of 9');
    expect(CREATE_PLAN_HREF).toBe('/plans/build');
  });

  const step = (key: string) => TUTORIAL_STEPS.find((s) => s.key === key)!;
  const on: TutorialContext = { progression: true, statusOnHome: true };

  it('the status window step explains character progression in plain words, as the code works', () => {
    const t = stepText(step('status'), on);
    const all = [t.body, ...t.points].join(' ');
    // Only from what is logged; nothing until there is something real (features/progression/model.ts).
    expect(all).toMatch(/worked out only from what you log/);
    expect(all).toMatch(/Nothing shows until there is something real/);
    // Limits, rest days and breaks, games (core/progression/rules.ts, engine.ts).
    expect(all).toMatch(/limits mean extra training earns nothing extra/);
    expect(all).toMatch(/Planned rest days.*never break your streak/);
    expect(all).toMatch(/recovery breaks for injury or illness/);
    expect(all).toMatch(/never give XP/);
    // The real setting names: Profile › Progression › "Game features", Profile › Appearance.
    expect(all).toMatch(/Turn off Game features in Profile › Progression/);
    expect(all).toMatch(/Profile › Appearance/);
    // Nothing that rewards more training, eating less or training through injury.
    expect(all).not.toMatch(/more (workouts|training|sets) (means|gives|earns) more|eat less|push through|no rest/i);
  });

  it('the Strength progress step names the card, est. 1RM, records and Choose lifts', () => {
    const t = stepText(step('strength'), on);
    const all = [t.body, ...t.points].join(' ');
    expect(all).toMatch(/est\. 1RM/);
    expect(all).toMatch(/Records \(PRs\)/);
    expect(all).toMatch(/Tap Choose lifts/);
    expect(all).toContain(`up to ${MAX_STRENGTH_LIFTS} lifts`);
  });

  it('the status window step says why it is hidden: progression off, or the window taken off Home', () => {
    const off = stepText(step('status'), { progression: false, statusOnHome: true });
    expect(off.body).toMatch(/switched off in Profile › Progression/);
    expect(off.body).toMatch(/Nothing was deleted/);
    expect(off.points).toEqual([]);
    const removed = stepText(step('status'), { progression: true, statusOnHome: false });
    // (1.8: the default Home leaves the window off and shows the level line instead, so the step says where the level is.)
    expect(removed.body).toMatch(/not on Home right now\./);
    expect(removed.body).toMatch(/small line at the top of Home/);
    expect(removed.body).toMatch(/Add the window with Edit Home/);
    // Other steps read the same whatever the context.
    expect(stepText(step('strength'), { progression: false, statusOnHome: false })).toEqual(stepText(step('strength'), on));
    expect(stepText(step('home'), on)).toEqual({ body: step('home').body, points: [] });
  });

  it('the context comes from the Home layout and Settings › Progression', () => {
    // The 1.6–1.7 default Home shows the status window; the 1.8 default leaves it off (level line in the header).
    const home16 = mergeDashboard(JSON.parse(V12_DEFAULT_HOME));
    expect(tutorialContext({ dashboard: home16, progression: DEFAULT_PROGRESSION_PREFS })).toEqual({ progression: true, statusOnHome: true });
    expect(tutorialContext({ dashboard: home16, progression: setGameFeatures(DEFAULT_PROGRESSION_PREFS, false) })).toEqual({ progression: false, statusOnHome: true });
    const noStatus = home16.map((w) => (w.id === 'status' ? { ...w, visible: false } : w));
    expect(tutorialContext({ dashboard: noStatus, progression: DEFAULT_PROGRESSION_PREFS })).toEqual({ progression: true, statusOnHome: false });
    expect(tutorialContext({ dashboard: DEFAULT_DASHBOARD, progression: DEFAULT_PROGRESSION_PREFS })).toEqual({ progression: true, statusOnHome: false });
  });

  it('every tab has an anchor id', () => {
    expect(Object.values(TAB_ANCHOR).sort()).toEqual(['tab.health', 'tab.home', 'tab.nutrition', 'tab.profile', 'tab.training']);
    expect(isTabAnchor('tab.home')).toBe(true);
    expect(isTabAnchor('home.main')).toBe(false);
  });
});

describe('bubble placement', () => {
  const phone = { width: 390, height: 844 };
  const insets = { top: 47, right: 0, bottom: 34, left: 0 };
  const base = (target: Rect | null, extra: Partial<PlacementInput> = {}): PlacementInput => ({ viewport: phone, insets, target, bubbleHeight: 220, ...extra });
  const inside = (p: { x: number; y: number; width: number }, h: number, v = phone, i = insets, margin = 12) => {
    const a = safeArea(v, i, margin);
    return p.x >= a.x - 0.01 && p.y >= a.y - 0.01 && p.x + p.width <= a.right + 0.01 && p.y + h <= a.bottom + 0.01;
  };
  const box = (p: { x: number; y: number; width: number }, h: number): Rect => ({ x: p.x, y: p.y, width: p.width, height: h });

  it('a tab in the bottom bar: the bubble goes above it, inside the safe area, arrow over the tab', () => {
    const tab = { x: 80, y: 760, width: 78, height: 50 };
    const p = placeBubble(base(tab));
    expect(p.side).toBe('top');
    expect(inside(p, 220)).toBe(true);
    expect(overlaps(box(p, 220), p.hole!)).toBe(false);
    expect(p.arrow!.x).toBeCloseTo(tab.x + tab.width / 2);
    expect(p.arrow!.y).toBe(p.y + 220);
  });

  it('a header near the top: the bubble goes below it', () => {
    const p = placeBubble(base({ x: 16, y: 60, width: 358, height: 64 }));
    expect(p.side).toBe('bottom');
    expect(p.y).toBeGreaterThan(p.hole!.y + p.hole!.height);
    expect(inside(p, 220)).toBe(true);
  });

  it('a sidebar item on a wide screen: beside it when right is preferred', () => {
    const desk = { width: 1280, height: 800 };
    const none = { top: 0, right: 0, bottom: 0, left: 0 };
    const p = placeBubble({ viewport: desk, insets: none, target: { x: 12, y: 200, width: 216, height: 44 }, bubbleHeight: 240, prefer: ['right', 'bottom', 'top', 'left'] });
    expect(p.side).toBe('right');
    expect(p.x).toBeGreaterThan(p.hole!.x + p.hole!.width);
    expect(inside(p, 240, desk, none)).toBe(true);
    expect(p.arrow!.y).toBeCloseTo(222);
  });

  it('flips to the other side when the preferred one has no room', () => {
    // Near the right edge: right does not fit, so left.
    const p = placeBubble({ viewport: { width: 1280, height: 800 }, insets: { top: 0, right: 0, bottom: 0, left: 0 }, target: { x: 1100, y: 300, width: 150, height: 60 }, bubbleHeight: 500, prefer: ['right', 'left'] });
    expect(p.side).toBe('left');
    expect(p.x + p.width).toBeLessThanOrEqual(p.hole!.x);
  });

  it('never covers the highlight, even when nothing fits beside it', () => {
    // A tall element and a tall bubble on a small phone.
    const se = { width: 375, height: 667 };
    const i = { top: 20, right: 0, bottom: 0, left: 0 };
    for (const target of [
      { x: 0, y: 100, width: 375, height: 420 },
      { x: 0, y: 300, width: 375, height: 300 },
      { x: 20, y: 30, width: 335, height: 600 },
    ]) {
      const p = placeBubble({ viewport: se, insets: i, target, bubbleHeight: 260 });
      expect(inside(p, 260, se, i)).toBe(true);
      if (p.hole) expect(overlaps(box(p, 260), p.hole)).toBe(false);
      else expect(p.side).toBe('center');
    }
  });

  it('keeps the bubble inside the safe area and no wider than the screen allows', () => {
    const narrow = { width: 320, height: 568 };
    const p = placeBubble({ viewport: narrow, insets: { top: 20, right: 0, bottom: 0, left: 0 }, target: { x: 250, y: 40, width: 60, height: 40 }, bubbleHeight: 200 });
    expect(p.width).toBe(320 - 24);
    expect(p.x).toBe(12);
    // The arrow stays on the bubble, away from its rounded corners.
    expect(p.arrow!.x).toBeLessThanOrEqual(p.x + p.width - 20);
  });

  it('no element (not on this layout, not measured): centred, nothing cut out', () => {
    const p = placeBubble(base(null));
    expect(p.side).toBe('center');
    expect(p.hole).toBeNull();
    expect(p.arrow).toBeNull();
    expect(p.x).toBeCloseTo((390 - p.width) / 2);
    expect(inside(p, 220)).toBe(true);
    expect(placeBubble(base({ x: 0, y: 900, width: 100, height: 40 })).side).toBe('center'); // off screen
  });

  it('the cut-out is the element plus padding, clipped just inside the window', () => {
    expect(cutout({ x: 10, y: 10, width: 100, height: 40 }, phone, 6)).toEqual({ x: 4, y: 4, width: 112, height: 52 });
    // Its outline stays whole at the screen edges.
    expect(cutout({ x: -20, y: 820, width: 100, height: 40 }, phone, 6)).toEqual({ x: 2, y: 814, width: 84, height: 28 });
    expect(cutout({ x: 0, y: 0, width: 0, height: 40 }, phone)).toBeNull();
    expect(cutout({ x: Number.NaN, y: 0, width: 10, height: 40 }, phone)).toBeNull();
  });

  it('a part of the page under the phone tab bar is highlighted down to the bar only', () => {
    // iPhone 13: the tab bar's top edge is 844 - 34 - 54 = 756.
    const card = { x: 16, y: 570, width: 358, height: 330 };
    expect(clipAbove(card, 756)).toEqual({ x: 16, y: 570, width: 358, height: 186 });
    // Wholly above the bar: unchanged (the same object).
    const header = { x: 16, y: 60, width: 358, height: 40 };
    expect(clipAbove(header, 756)).toBe(header);
    // Hardly any of it above the bar: nothing to ring (the tour scrolls such an element up first).
    expect(clipAbove({ x: 16, y: 752, width: 358, height: 60 }, 756)).toBeNull();
    // The bubble then never covers what shows of it.
    const p = placeBubble({ viewport: phone, insets, target: clipAbove(card, 756), bubbleHeight: 360 });
    expect(p.hole && p.hole.y + p.hole.height).toBeLessThanOrEqual(756 + 6);
    expect(overlaps({ x: p.x, y: p.y, width: p.width, height: 360 }, p.hole!)).toBe(false);
  });

  it('draws the cut-out as a closed rounded rectangle', () => {
    const d = roundedRectPath({ x: 10, y: 20, width: 100, height: 40 }, 12);
    expect(d.startsWith('M22 20')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    // The radius never exceeds half the shorter side.
    expect(roundedRectPath({ x: 0, y: 0, width: 10, height: 10 }, 50)).toContain('A5 5');
  });
});

describe('saved per device', () => {
  beforeEach(async () => {
    await freshDb();
    useTutorial.setState(initialTutorialState(null, TUTORIAL_STEPS.length), true);
  });

  it('people who finished setup before the tour existed are marked done at start-up', () => {
    updateProfile({ onboarded_at: 1_700_000_000_000 });
    expect(seedTutorial(true)).toBe(true);
    expect(readTutorial()).toEqual({ status: 'done', step: 0 });
    // Nothing is rewritten on later starts.
    expect(seedTutorial(true)).toBe(false);
    startTutorial();
    expect(useTutorial.getState().running).toBe(false);
  });

  it('a new install (not set up yet) is left alone until setup finishes', () => {
    expect(seedTutorial(false)).toBe(false);
    expect(readTutorial()).toBeNull();
    saveOnboarding(loadOnboardingStart(), { ...initialForm(loadOnboardingStart(), 'en-US'), sex: 'female', age: 30, heightCm: 165, weightKg: 60, goalsChosen: true, currentSessions: 0, occupation: 'desk', avgSteps: 5000 });
    expect(readTutorial()).toEqual({ status: 'pending', step: 0 });
    // Start-up after setup: a pending tour is kept.
    expect(seedTutorial(true)).toBe(false);
    expect(readTutorial()?.status).toBe('pending');
  });

  it('a seen or skipped tour is never reset by start-up', () => {
    kvSet(TUTORIAL_KEY, { status: 'skipped', step: 2 });
    expect(seedTutorial(true)).toBe(false);
    expect(readTutorial()).toEqual({ status: 'skipped', step: 2 });
    expect(seedForExistingUser({ status: 'skipped', step: 2 }, true)).toBeNull();
    expect(seedForExistingUser(null, false)).toBeNull();
  });

  it('start-up reads the saved tour without writing it back (a write makes the web build save the whole database)', () => {
    kvSet(TUTORIAL_KEY, { status: 'done', step: 6 });
    db().run('UPDATE kv SET updated_at = 1 WHERE key = ?', [TUTORIAL_KEY]);
    const stop = watchTutorial();
    expect(useTutorial.getState()).toMatchObject({ running: false, saved: { status: 'done', step: 6 } });
    // Another kv change syncs again; still no write.
    kvSet('something.else', 1);
    stop();
    expect(db().get<{ updated_at: number }>('SELECT updated_at FROM kv WHERE key = ?', [TUTORIAL_KEY])?.updated_at).toBe(1);
  });

  it('a new user after setup sees the 1.5.1 tour from its first step; skipping saves it as seen', () => {
    markTutorialPending();
    startTutorial();
    expect(useTutorial.getState()).toMatchObject({ running: true, step: 0, total: 9 });
    tutorialNext();
    expect(TUTORIAL_STEPS[useTutorial.getState().step].key).toBe('status');
    skipTutorial();
    expect(readTutorial()).toEqual({ status: 'skipped', step: 1 });
    startTutorial();
    expect(useTutorial.getState().running).toBe(false);
  });

  it('people who finished or skipped the 7-step tour are not sent through the new steps', () => {
    for (const saved of [
      { status: 'done', step: 6 },
      { status: 'skipped', step: 3 },
    ] as const) {
      kvSet(TUTORIAL_KEY, saved);
      useTutorial.setState(initialTutorialState(null, TUTORIAL_STEPS.length), true);
      const stop = watchTutorial();
      startTutorial();
      expect(useTutorial.getState().running).toBe(false);
      expect(readTutorial()).toEqual(saved);
      stop();
    }
  });

  it('the status window step follows the saved preferences', () => {
    // A new install's Home (1.8) has the status window off; adding it to Home turns the step back to the window.
    expect(tutorialContext(getPreferences())).toEqual({ progression: true, statusOnHome: false });
    updatePreferences({ dashboard: getPreferences().dashboard.map((w) => (w.id === 'status' ? { ...w, visible: true } : w)) });
    expect(tutorialContext(getPreferences())).toEqual({ progression: true, statusOnHome: true });
    updatePreferences({ progression: setGameFeatures(getPreferences().progression, false) });
    expect(tutorialContext(getPreferences()).progression).toBe(false);
  });

  it('the running tour saves its step, and skip or replay are saved too', () => {
    markTutorialPending();
    startTutorial();
    tutorialNext();
    tutorialNext();
    expect(kvGet(TUTORIAL_KEY, null)).toEqual({ status: 'pending', step: 2 });
    skipTutorial();
    expect(readTutorial()).toEqual({ status: 'skipped', step: 2 });
    expect(useTutorial.getState().running).toBe(false);
    replayTutorial();
    expect(useTutorial.getState()).toMatchObject({ running: true, step: 0 });
    expect(readTutorial()).toEqual({ status: 'pending', step: 0 });
    dispatchTutorial({ type: 'finish' });
    expect(readTutorial()?.status).toBe('done');
  });
});
