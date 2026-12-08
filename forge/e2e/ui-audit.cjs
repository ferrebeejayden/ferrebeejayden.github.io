#!/usr/bin/env node
/**
 * Mobile UI audit and screenshot set for the exported web build.
 *
 *   node scripts/build-pwa.mjs --base /forge --out dist        (EXPO_PUBLIC_SOCIAL_STUB=1 for Friends)
 *   node e2e/ui-audit.cjs dist /tmp/forge-audit --base /forge/ [options]
 *
 * Options
 *   --port 8208                static server port
 *   --base /forge/             serve under a base path (GitHub Pages project site)
 *   --viewports se,iphone13,promax,pixel7,small,desktop   (keys of VIEWPORTS in lib.cjs)
 *   --themes dark,light        dark/light via prefers-color-scheme (the seed sets theme "system")
 *   --look hud                 seed this look instead of Match device (hud = System, with its
 *                              style bundle as choosing it in the app does); --themes then only
 *                              names the output folders, so pass one (e.g. --themes system)
 *   --appearance '{"glow":"strong"}'   extra appearance fields for the seeded preferences
 *   --routes home,history      only these route ids (see ROUTES / EMPTY_ROUTES below)
 *   --groups workout,friends   only routes in these groups
 *   --no-empty                 skip the empty-profile pass (fresh profile, nothing logged)
 *   --full                     also save a full-length screenshot of each screen
 *   --dpr 2                    device pixel ratio for every viewport (screenshots only; CSS px are unchanged)
 *   --jpeg 80                  save screenshots as JPEG at this quality instead of PNG
 *   --shots docs/screenshots   curated set: routes with `shot` are also written to
 *                              <shots>/<theme>/<shot>.jpg (iphone13) and, for routes marked
 *                              `android`, <shots>/android/<shot>-<theme>.jpg (small)
 *   --shots-only               visit only the routes in the curated set (fast screenshot refresh:
 *                              --viewports iphone13,small --dpr 2 --shots docs/screenshots --shots-only)
 *   --scroll 2                 extra screens scrolled through per route for contrast/truncation
 *   --weeks 6 --sessions 0     demo data size (see seed.cjs)
 *
 * For every viewport it opens a fresh browser profile, restores the demo backup through the
 * app's own Export & import screen, then visits each route in each theme and records:
 *   - horizontal overflow (document scrollWidth > innerWidth, and elements past the edges),
 *   - interactive elements smaller than 44×44 CSS px,
 *   - text below WCAG AA contrast against its actual background (on screen and `--scroll`
 *     screens further down the main scroll view),
 *   - tabs, switches, radios and checkboxes that don't expose aria-selected / aria-checked,
 *   - text truncated with an ellipsis (for review), and console / page errors,
 *   - controls inside the emulated safe-area bands (status bar / home indicator),
 *   - inputs that make iOS zoom (font < 16 px) or numeric fields without a numeric keyboard,
 *   - a toast covering a button, link or field.
 * A second profile with nothing logged (seed `empty`) checks the empty states.
 * Output: <outdir>/report.json, <outdir>/summary.json, <outdir>/summary.md and
 * <outdir>/<viewport>/<theme>/<route>.png.
 *
 * To add a screen, append to ROUTES: { id, path, group } where path may use the seeded ids
 * (meta.templateIds, meta.programId, meta.lastSessionId, meta.recipeIds, meta.mealPlanId);
 * `prepare(page, ctx)` can open a sheet or drive the app to a state first.
 * Chromium emulation only — not a substitute for checking on a real iPhone and Android phone.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { VIEWPORTS, serve, newContext, newPage, go, seed, measure, contentHeight } = require('./lib.cjs');

// ───────────────────────── Helpers for `prepare` ─────────────────────────

const settle = (page, ms = 400) => page.waitForTimeout(ms);

/** Clicks the first visible element with this accessible name (role button by default). */
async function tap(page, name, { role = 'button', exact = true, nth = 0 } = {}) {
  const loc = page.getByRole(role, { name, exact }).nth(nth);
  await loc.click({ timeout: 8000 });
  await settle(page);
}

async function tapText(page, text, { exact = true, nth = 0 } = {}) {
  await page.getByText(text, { exact }).nth(nth).click({ timeout: 8000 });
  await settle(page);
}

/** Navigates inside the running app (keeps in-memory state such as the Friends demo world). */
async function softNav(page, server, route) {
  const url = `${server.base}${route.replace(/^\//, '')}`;
  await page.evaluate((u) => {
    window.history.pushState({}, '', u);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  }, url);
  await settle(page, 900);
}

/** Opens the active workout, starting Upper A from its template if none is running. */
async function ensureWorkout(page, ctx) {
  if (await page.getByText(/^(No active workout|No workout in progress)$/).count()) {
    await go(page, ctx.server, `/templates/${ctx.meta.templateIds.upperA}`);
    await tap(page, 'Start workout');
    await page.getByRole('button', { name: 'Finish', exact: true }).waitFor({ timeout: 15000 });
    await settle(page, 600);
  }
}

/** Ticks the current set from the dock `n` times (the rest timer starts after each). */
async function tickSets(page, n) {
  for (let i = 0; i < n; i++) {
    await page
      .getByRole('button', { name: /^Complete (warm-up|set) \d+$/ })
      .first()
      .click({ timeout: 8000 });
    await settle(page, 500);
  }
}

/** Friends: the stub world lives in memory, so every visit creates the profile again. */
async function friendsProfile(page) {
  if (!(await page.getByRole('button', { name: 'Create profile', exact: true }).count())) return;
  await page.getByLabel('Handle', { exact: true }).fill('alex_demo');
  await page.getByLabel('Display name', { exact: true }).fill('Alex Demo');
  await tap(page, 'Create profile');
  await settle(page, 800);
}

// ───────────────────────── Routes ─────────────────────────

/**
 * `shot`: name in the curated screenshot set (docs/screenshots/<theme>/<shot>.jpg).
 * `android`: also part of the 360 × 800 Android set (tightest layouts).
 * @typedef {{ id: string, group: string, path: string | ((m: any) => string), shot?: string, android?: boolean, prepare?: (page: import('playwright').Page, ctx: any) => Promise<void> }} Route
 * @type {Route[]}
 */
const ROUTES = [
  // Tabs
  { id: 'home', group: 'tabs', path: '/', shot: '01-home', android: true },
  { id: 'training', group: 'tabs', path: '/training', shot: '02-training', android: true },
  { id: 'nutrition', group: 'tabs', path: '/nutrition', shot: '20-nutrition-day', android: true },
  { id: 'health', group: 'tabs', path: '/health', shot: '30-health' },
  { id: 'profile', group: 'tabs', path: '/profile', shot: '50-profile' },
  { id: 'onboarding', group: 'settings', path: '/onboarding', shot: '59-onboarding' },

  // Active workout (in order: the state carries over from one route to the next)
  { id: 'workout', group: 'workout', path: '/workout', shot: '03-workout', prepare: (p, x) => ensureWorkout(p, x) },
  {
    id: 'workout-rest',
    group: 'workout',
    path: '/workout',
    shot: '04-workout-rest-timer',
    android: true,
    prepare: async (p, x) => {
      await ensureWorkout(p, x);
      await tickSets(p, 2);
    },
  },
  {
    id: 'workout-toast',
    group: 'workout',
    path: '/workout',
    prepare: async (p, x) => {
      await ensureWorkout(p, x);
      // Tick a set, then undo it from the header: the "Undid: …" toast shows over the dock.
      await tickSets(p, 1);
      await tap(p, 'Undo');
      await settle(p, 150);
    },
  },
  {
    id: 'workout-rest-toast',
    group: 'workout',
    path: '/workout',
    prepare: async (p, x) => {
      await ensureWorkout(p, x);
      await tickSets(p, 1);
      // "Set removed · Undo" while the rest timer and its effort/undo row are showing.
      await p
        .getByRole('button', { name: /^Remove the last unticked set of/ })
        .first()
        .click({ timeout: 8000 });
      await settle(p, 150);
    },
  },
  {
    id: 'home-workout-toast',
    group: 'workout',
    path: '/',
    prepare: async (p) => {
      // Home during a workout: the "Workout in progress" bar sits above the tab bar.
      await p
        .getByRole('button', { name: /^Add .* of water$/ })
        .first()
        .click({ timeout: 8000 });
      await settle(p, 150);
    },
  },
  {
    id: 'workout-set-sheet',
    group: 'workout',
    path: '/workout',
    shot: '05-workout-set-options',
    prepare: async (p, x) => {
      await ensureWorkout(p, x);
      await p
        .getByRole('button', { name: /^Set 1, done(, [^.]+)?\. Set type/ })
        .first()
        .click({ timeout: 8000 });
      await settle(p, 600);
    },
  },
  {
    id: 'workout-exercise-menu',
    group: 'workout',
    path: '/workout',
    prepare: async (p, x) => {
      await ensureWorkout(p, x);
      await p
        .getByRole('button', { name: /options$/ })
        .first()
        .click({ timeout: 8000 });
      await settle(p, 600);
    },
  },
  {
    id: 'workout-quicklog',
    group: 'workout',
    path: '/workout',
    prepare: async (p, x) => {
      await ensureWorkout(p, x);
      await tap(p, 'Log by typing or voice');
    },
  },
  {
    id: 'workout-details',
    group: 'workout',
    path: '/workout',
    prepare: async (p, x) => {
      await ensureWorkout(p, x);
      await p
        .getByRole('button', { name: /^Workout details, gym and notes/ })
        .first()
        .click({ timeout: 8000 });
      await settle(p);
    },
  },
  {
    id: 'workout-picker',
    group: 'workout',
    path: '/workout',
    shot: '06-exercise-picker',
    prepare: async (p, x) => {
      await ensureWorkout(p, x);
      await tap(p, 'Add exercises');
      await settle(p, 800);
    },
  },
  {
    id: 'workout-finish',
    group: 'workout',
    path: '/workout',
    shot: '07-workout-finish',
    prepare: async (p, x) => {
      await ensureWorkout(p, x);
      await tap(p, 'Finish');
    },
  },
  {
    id: 'workout-summary',
    group: 'workout',
    path: '/workout',
    shot: '08-workout-summary',
    prepare: async (p, x) => {
      await ensureWorkout(p, x);
      await tap(p, 'Finish');
      // Run on its own, nothing has been ticked yet and the sheet only offers "Discard workout":
      // keep training, tick two sets, then finish.
      if (await p.getByRole('button', { name: 'Discard workout', exact: true }).count()) {
        await tap(p, 'Keep training');
        await tickSets(p, 2);
        await tap(p, 'Finish');
      }
      const btn = p.getByRole('button', { name: /^(Finish workout|Finish without them)$/ }).first();
      await btn.click({ timeout: 8000 });
      await p.waitForURL(/workout\/summary/, { timeout: 15000 });
      await settle(p, 800);
    },
  },
  { id: 'workout-none', group: 'workout', path: '/workout' },

  // Training: templates, programs, history, exercises, progress
  { id: 'template', group: 'training', path: (m) => `/templates/${m.templateIds.upperA}`, shot: '09-template' },
  {
    id: 'template-exercise-sheet',
    group: 'training',
    path: (m) => `/templates/${m.templateIds.upperA}`,
    prepare: async (page) => {
      await page.getByText('Bench Press (Barbell)').first().click();
      await settle(page, 500);
    },
  },
  { id: 'template-new', group: 'training', path: '/templates/new' },
  { id: 'my-workouts', group: 'training', path: '/templates' },
  { id: 'program', group: 'training', path: (m) => `/programs/${m.programId}`, shot: '10-program' },
  { id: 'program-edit', group: 'training', path: (m) => `/programs/edit?id=${m.programId}` },
  // Training plans (Phase 9): library, premade plan and workout previews, guided builder.
  { id: 'plans', group: 'plans', path: '/plans', shot: '10a-plans' },
  { id: 'plans-filtered', group: 'plans', path: '/plans?category=push-pull-legs' },
  { id: 'plan-detail', group: 'plans', path: '/plans/ppl-6', shot: '10b-plan-detail' },
  { id: 'plan-session', group: 'plans', path: '/plans/session/push-a', shot: '10c-plan-session' },
  { id: 'plan-build', group: 'plans', path: '/plans/build', shot: '10d-plan-build' },
  { id: 'history', group: 'training', path: '/history', shot: '11-history' },
  { id: 'history-detail', group: 'training', path: (m) => `/history/${m.lastSessionId}`, shot: '12-history-detail' },
  { id: 'exercises', group: 'exercises', path: '/exercises', shot: '13-exercise-library', android: true },
  {
    id: 'exercises-search',
    group: 'exercises',
    path: '/exercises',
    prepare: async (p) => {
      await p.getByLabel('Search exercises', { exact: true }).fill('row');
      await settle(p, 700);
    },
  },
  {
    id: 'exercises-filters',
    group: 'exercises',
    path: '/exercises',
    prepare: async (p) => {
      await p
        .getByRole('button', { name: /^Filters/ })
        .first()
        .click();
      await settle(p, 600);
    },
  },
  { id: 'exercise-detail', group: 'exercises', path: '/exercises/bench-press-barbell', shot: '14-exercise-detail' },
  {
    id: 'exercise-detail-charts',
    group: 'exercises',
    path: '/exercises/bench-press-barbell',
    prepare: async (p) => {
      await tap(p, 'Charts', { role: 'tab' });
      await settle(p, 600);
    },
  },
  {
    id: 'exercise-detail-history',
    group: 'exercises',
    path: '/exercises/bench-press-barbell',
    prepare: async (p) => tap(p, 'History', { role: 'tab' }),
  },
  {
    id: 'exercise-detail-videos',
    group: 'exercises',
    path: '/exercises/bench-press-barbell',
    prepare: async (p) => {
      await p.getByText('Videos', { exact: true }).first().scrollIntoViewIfNeeded();
      await settle(p, 500);
    },
  },
  {
    id: 'exercise-video-sheet',
    group: 'exercises',
    path: '/exercises/lat-pulldown-wide-grip',
    prepare: async (p) => {
      await p.getByRole('button', { name: /^Add a video link for / }).first().click({ timeout: 8000 });
      await settle(p, 600);
      await p.getByLabel('Video link', { exact: true }).fill('https://youtu.be/');
      await settle(p, 300);
    },
  },
  { id: 'exercise-edit', group: 'exercises', path: '/exercises/edit', shot: '15-exercise-create' },
  { id: 'progress', group: 'progress', path: '/progress', shot: '16-progress', android: true },
  {
    id: 'progress-filter',
    group: 'progress',
    path: '/progress',
    shot: '17-progress-filter',
    prepare: async (p) => {
      await p
        .getByRole('button', { name: /^Exercise filter/ })
        .first()
        .click();
      await settle(p, 600);
    },
  },
  {
    id: 'progress-charts',
    group: 'progress',
    path: '/progress',
    prepare: async (p) => {
      await p.mouse.wheel(0, 900);
      await settle(p, 600);
    },
  },
  { id: 'records', group: 'progress', path: '/progress/records' },
  { id: 'progress-muscles', group: 'progress', path: '/progress/muscles' },
  {
    id: 'progress-muscles-selected',
    group: 'progress',
    path: '/progress/muscles',
    prepare: async (p) => {
      await p.getByRole('button', { name: /^Quads:/ }).first().click({ timeout: 8000 });
      await settle(p, 900);
    },
  },
  { id: 'coach', group: 'progress', path: '/progress/coach', shot: '18-coach' },

  // Progression (1.4): the progression screen, an attribute, Home with the status window expanded
  { id: 'progress-level', group: 'progression', path: '/progress/level' },
  { id: 'progress-attribute', group: 'progression', path: '/progress/attribute/strength' },
  { id: 'progress-attribute-recovery', group: 'progression', path: '/progress/attribute/recovery' },
  {
    id: 'home-status-expanded',
    group: 'progression',
    path: '/',
    prepare: async (p) => {
      const b = p.getByRole('button', { name: 'Show the expanded status window', exact: true });
      if (await b.count()) await b.first().click({ timeout: 8000 });
      await settle(p, 700);
    },
  },
  { id: 'report', group: 'progress', path: '/progress/report', shot: '19-report' },

  // Nutrition
  { id: 'food-search', group: 'nutrition', path: '/nutrition/search' },
  {
    id: 'food-search-results',
    group: 'nutrition',
    path: '/nutrition/search',
    shot: '21-food-search',
    android: true,
    prepare: async (p) => {
      await p.getByLabel('Search foods', { exact: true }).fill('chicken breast');
      await settle(p, 900);
    },
  },
  { id: 'food-detail', group: 'nutrition', path: '/nutrition/food/usda-2e8ud4jq', shot: '22-food-detail' },
  { id: 'barcode', group: 'nutrition', path: '/nutrition/scan', shot: '23-barcode' },
  { id: 'quick-add', group: 'nutrition', path: '/nutrition/quick-add' },
  { id: 'custom-food', group: 'nutrition', path: '/nutrition/custom' },
  { id: 'saved-meals', group: 'nutrition', path: '/nutrition/saved-meals' },
  { id: 'recipes', group: 'nutrition', path: '/nutrition/recipes', shot: '24-recipes' },
  { id: 'recipe', group: 'nutrition', path: (m) => `/nutrition/recipe/${m.recipeIds.bowl}`, shot: '25-recipe' },
  { id: 'meal-plans', group: 'nutrition', path: '/nutrition/plans' },
  { id: 'meal-plan', group: 'nutrition', path: (m) => `/nutrition/plan/${m.mealPlanId}`, shot: '26-meal-plan' },
  { id: 'grocery', group: 'nutrition', path: (m) => `/nutrition/grocery?planId=${m.mealPlanId}`, shot: '27-grocery' },
  { id: 'nutrition-insights', group: 'nutrition', path: '/nutrition/insights', shot: '28-nutrition-insights' },
  { id: 'nutrition-checkin', group: 'nutrition', path: '/nutrition/checkin', shot: '29-weekly-checkin' },
  { id: 'nutrition-targets', group: 'nutrition', path: '/nutrition/targets', shot: '29a-nutrition-targets' },
  { id: 'nutrition-settings', group: 'nutrition', path: '/nutrition/settings' },

  // Body and health
  { id: 'body', group: 'body', path: '/body' },
  { id: 'body-weight', group: 'body', path: '/body/weight', shot: '31-weight' },
  {
    id: 'body-weight-sheet',
    group: 'body',
    path: '/body/weight',
    prepare: async (p) => tap(p, 'Log weight', { nth: 0 }),
  },
  { id: 'body-measurements', group: 'body', path: '/body/measurements', shot: '32-measurements' },
  { id: 'body-photos', group: 'body', path: '/body/photos', shot: '33-photos' },
  { id: 'sleep', group: 'health', path: '/health/sleep', shot: '34-sleep' },
  { id: 'water', group: 'health', path: '/health/water', shot: '35-water' },
  { id: 'activity', group: 'health', path: '/health/activity', shot: '36-steps' },
  { id: 'cardio', group: 'health', path: '/health/cardio', shot: '37-cardio' },
  { id: 'habits', group: 'health', path: '/health/habits', shot: '38b-habits' },
  { id: 'supplements', group: 'health', path: '/health/supplements', shot: '38-supplements' },
  { id: 'recovery', group: 'health', path: '/health/recovery', shot: '39-recovery', android: true },
  { id: 'connections', group: 'health', path: '/health/connections', shot: '40-health-connections' },
  { id: 'health-import', group: 'health', path: '/health/import' },

  // Friends (needs a build with EXPO_PUBLIC_SOCIAL_STUB=1; otherwise these show "needs the server")
  { id: 'friends-setup', group: 'friends', path: '/social', shot: '41a-friends-setup' },
  { id: 'friends-feed', group: 'friends', path: '/social', shot: '41-friends-feed', prepare: (p) => friendsProfile(p) },
  {
    id: 'friends-list',
    group: 'friends',
    path: '/social',
    prepare: async (p) => {
      await friendsProfile(p);
      await tap(p, 'Friends', { role: 'tab' });
    },
  },
  {
    id: 'friends-challenges',
    group: 'friends',
    path: '/social',
    prepare: async (p) => {
      await friendsProfile(p);
      await tap(p, 'Challenges', { role: 'tab' });
    },
  },
  {
    id: 'friends-invite',
    group: 'friends',
    path: '/social',
    shot: '42-friends-invite',
    prepare: async (p, x) => {
      await friendsProfile(p);
      await softNav(p, x.server, '/social/invite');
    },
  },
  {
    id: 'friends-share',
    group: 'friends',
    path: '/social',
    shot: '43-friends-share',
    prepare: async (p, x) => {
      await friendsProfile(p);
      await softNav(p, x.server, `/social/share?kind=template&id=${x.meta.templateIds.upperA}`);
    },
  },
  {
    id: 'friends-settings',
    group: 'friends',
    path: '/social',
    shot: '43b-friends-settings',
    prepare: async (p) => {
      await friendsProfile(p);
      await tap(p, 'Friends settings and privacy');
      await settle(p, 600);
    },
  },

  // Assistant, gyms, settings
  { id: 'assistant', group: 'more', path: '/assistant', shot: '44-assistant' },
  { id: 'gyms', group: 'more', path: '/gyms' },
  {
    id: 'gym',
    group: 'more',
    path: '/gyms',
    shot: '45-gym-equipment',
    prepare: async (p) => {
      await p
        .getByRole('button', { name: /^City Gym/ })
        .first()
        .click();
      await settle(p, 700);
    },
  },
  {
    id: 'gym-equipment-sheet',
    group: 'more',
    path: '/gyms',
    prepare: async (p) => {
      await p
        .getByRole('button', { name: /^City Gym/ })
        .first()
        .click();
      await settle(p, 700);
      await tap(p, 'Add · Equipment');
      await p.getByLabel('Video link', { exact: true }).fill('https://vimeo.com/');
      await settle(p, 300);
    },
  },
  { id: 'settings-goals', group: 'settings', path: '/settings/goals', shot: '51-settings-goals' },
  { id: 'settings-training-prefs', group: 'settings', path: '/settings/training-prefs', shot: '51a-settings-training-prefs' },
  { id: 'settings-units', group: 'settings', path: '/settings/units' },
  { id: 'settings-avatar', group: 'settings', path: '/settings/avatar' },
  { id: 'settings-appearance', group: 'settings', path: '/settings/appearance', shot: '52-settings-appearance' },
  { id: 'settings-training', group: 'settings', path: '/settings/training', shot: '53-settings-training' },
  { id: 'settings-notifications', group: 'settings', path: '/settings/notifications' },
  { id: 'settings-dashboard', group: 'settings', path: '/settings/dashboard', shot: '01a-home-customize' },
  { id: 'settings-data', group: 'settings', path: '/settings/data' },
  { id: 'settings-sync', group: 'settings', path: '/settings/sync' },
  { id: 'settings-install', group: 'settings', path: '/settings/app', shot: '54-install-offline' },
  { id: 'settings-ai', group: 'settings', path: '/settings/ai' },
  { id: 'settings-about', group: 'settings', path: '/settings/about' },
];

/** A fresh profile: onboarded, nothing logged. Checks every empty state. */
const EMPTY_ROUTES = [
  { id: 'empty-home', group: 'empty', path: '/', shot: '60-empty-home', android: true },
  { id: 'empty-training', group: 'empty', path: '/training', shot: '61-empty-training' },
  { id: 'empty-nutrition', group: 'empty', path: '/nutrition', shot: '62-empty-nutrition' },
  { id: 'empty-health', group: 'empty', path: '/health' },
  { id: 'empty-profile', group: 'empty', path: '/profile' },
  { id: 'empty-history', group: 'empty', path: '/history', shot: '63-empty-history' },
  { id: 'empty-progress', group: 'empty', path: '/progress', shot: '64-empty-progress' },
  { id: 'empty-records', group: 'empty', path: '/progress/records' },
  { id: 'empty-muscles', group: 'empty', path: '/progress/muscles' },
  { id: 'empty-coach', group: 'empty', path: '/progress/coach' },
  { id: 'empty-report', group: 'empty', path: '/progress/report' },
  { id: 'empty-workout', group: 'empty', path: '/workout' },
  {
    id: 'empty-workout-started',
    group: 'empty',
    path: '/training',
    shot: '65-empty-workout',
    prepare: async (p) => {
      await tap(p, 'Freestyle workout');
      await settle(p, 900);
    },
  },
  { id: 'empty-food-search', group: 'empty', path: '/nutrition/search' },
  { id: 'empty-recipes', group: 'empty', path: '/nutrition/recipes' },
  { id: 'empty-plans', group: 'empty', path: '/nutrition/plans' },
  { id: 'empty-grocery', group: 'empty', path: '/nutrition/grocery' },
  { id: 'empty-insights', group: 'empty', path: '/nutrition/insights' },
  { id: 'empty-checkin', group: 'empty', path: '/nutrition/checkin', shot: '66-empty-checkin' },
  { id: 'empty-body', group: 'empty', path: '/body' },
  { id: 'empty-measurements', group: 'empty', path: '/body/measurements' },
  { id: 'empty-photos', group: 'empty', path: '/body/photos' },
  { id: 'empty-sleep', group: 'empty', path: '/health/sleep' },
  { id: 'empty-water', group: 'empty', path: '/health/water' },
  { id: 'empty-cardio', group: 'empty', path: '/health/cardio' },
  { id: 'empty-habits', group: 'empty', path: '/health/habits' },
  { id: 'empty-supplements', group: 'empty', path: '/health/supplements', shot: '67-empty-supplements' },
  { id: 'empty-recovery', group: 'empty', path: '/health/recovery' },
  { id: 'empty-gyms', group: 'empty', path: '/gyms' },
  { id: 'empty-progress-level', group: 'empty', path: '/progress/level' },
  { id: 'empty-progress-attribute', group: 'empty', path: '/progress/attribute/strength' },
];

// ───────────────────────── Runner ─────────────────────────

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--no-')) o[a.slice(5)] = false;
    else if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      o[k] = v;
    } else o._.push(a);
  }
  return o;
}

/** Controls (buttons, links, fields) that a visible toast covers. */
function toastProbe() {
  const toast = [...document.querySelectorAll('[role="alert"][aria-live="polite"]')].find((t) => t.getBoundingClientRect().height > 0);
  if (!toast) return [];
  const tr = toast.getBoundingClientRect();
  const out = [];
  const sel = '[role=button],[role=tab],[role=link],[role=checkbox],[role=radio],[role=switch],a[href],button,input,textarea';
  for (const el of document.querySelectorAll(sel)) {
    if (toast.contains(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const ix = Math.min(r.right, tr.right) - Math.max(r.left, tr.left);
    const iy = Math.min(r.bottom, tr.bottom) - Math.max(r.top, tr.top);
    if (ix > 8 && iy > 8) out.push(`"${(el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').slice(0, 50)}" under toast "${toast.innerText.replace(/\s+/g, ' ').slice(0, 40)}"`);
  }
  return out;
}

/** Scrolls the main scroll view (inside the open sheet, if any) by `screens` × 80 % of its height. */
function scrollMain(screens) {
  const modal = [...document.querySelectorAll('[aria-modal="true"]')].pop();
  const scope = modal || document;
  let best = null;
  let area = 0;
  for (const el of scope.querySelectorAll('div')) {
    const st = getComputedStyle(el);
    if (!(st.overflowY === 'auto' || st.overflowY === 'scroll') || el.scrollHeight <= el.clientHeight + 4) continue;
    const r = el.getBoundingClientRect();
    const a = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0)) * r.width;
    if (a > area) {
      area = a;
      best = el;
    }
  }
  if (!best) return false;
  if (screens === 0) {
    best.scrollTop = 0;
    return true;
  }
  const before = best.scrollTop;
  best.scrollTop = before + best.clientHeight * 0.8 * screens;
  return best.scrollTop !== before;
}

/** Measures what is on screen, then `passes` more screens down the main scroll view. */
async function measureAll(page, vp, passes) {
  const safe = VIEWPORTS[vp].safe;
  const m = await measure(page, { safeTop: safe.top, safeBottom: safe.bottom });
  for (let i = 1; i <= passes; i++) {
    const moved = await page.evaluate(scrollMain, 1).catch(() => false);
    if (!moved) break;
    await settle(page, 250);
    const more = await measure(page, { safeTop: 0, safeBottom: 0, contrastOnly: true });
    const key = (x) => `${x.fg}|${x.bg}|${x.size}`;
    const seen = new Set(m.contrast.map(key));
    for (const x of more.contrast) if (!seen.has(key(x))) (m.contrast.push(x), seen.add(key(x)));
    m.truncated = [...new Set([...m.truncated, ...more.truncated])].slice(0, 20);
  }
  if (passes) await page.evaluate(scrollMain, 0).catch(() => {});
  return m;
}

/** What System turns on when chosen in the app (SYSTEM_STYLE in src/ui/tokens.ts). */
const SYSTEM_STYLE = { panels: 'glass', glow: 'subtle', typography: 'display', effects: 'on' };

/** Seeded preferences for `--look` / `--appearance` (undefined: the seed's Match device default). */
function lookPreferences(a) {
  if (!a.look && !a.appearance) return undefined;
  const extra = a.appearance ? JSON.parse(String(a.appearance)) : {};
  const style = a.look === 'hud' ? SYSTEM_STYLE : {};
  return {
    ...(a.look ? { theme: String(a.look), accent: 'theme' } : null),
    appearance_json: JSON.stringify({ systemDark: 'graphite', systemLight: 'light', ...style, ...extra }),
  };
}

async function runRoutes({ browser, server, vp, routes: all, themes, a, outdir, results, empty }) {
  // --shots-only: just the curated set (iPhone 13, plus the routes marked `android` at 360 × 800).
  const routes = a['shots-only'] ? all.filter((r) => r.shot && (vp === 'iphone13' || (vp === 'small' && r.android))) : all;
  if (!routes.length) return;
  const dpr = a.dpr ? Number(a.dpr) : undefined;
  const ctx = await newContext(browser, vp, { colorScheme: 'dark', dpr });
  const { page, errors } = await newPage(ctx, vp);
  let meta;
  try {
    meta = await seed(page, server, { weeks: Number(a.weeks || 6), sessions: Number(a.sessions || 0), empty, preferences: lookPreferences(a) });
  } catch (e) {
    console.error(`[${vp}] seeding failed: ${e.message}`);
    await page.screenshot({ path: path.join(outdir, `${vp}${empty ? '-empty' : ''}-seed-failure.png`) });
    await ctx.close();
    return;
  }
  errors.length = 0;
  const ext = a.jpeg ? 'jpg' : 'png';
  const shotOpts = a.jpeg ? { type: 'jpeg', quality: Number(a.jpeg) === 1 ? 80 : Number(a.jpeg) } : {};
  const passes = a.scroll === undefined ? 2 : Number(a.scroll) || 0;
  for (const r of routes) {
    const p = typeof r.path === 'function' ? r.path(meta) : r.path;
    try {
      await page.emulateMedia({ colorScheme: themes[0] === 'light' ? 'light' : 'dark' });
      await go(page, server, p);
      if (r.prepare) await r.prepare(page, { server, meta, vp });
    } catch (e) {
      results.push({ viewport: vp, route: r.id, group: r.group, theme: themes[0], error: `navigation: ${e.message.split('\n')[0]}` });
      await page.screenshot({ path: path.join(outdir, `${vp}-${r.id}-error.png`) }).catch(() => {});
      process.stdout.write('x');
      continue;
    }
    for (const theme of themes) {
      await page.emulateMedia({ colorScheme: theme === 'light' ? 'light' : 'dark' });
      await settle(page, 250);
      const dir = path.join(outdir, vp, theme);
      fs.mkdirSync(dir, { recursive: true });
      // Toasts last ~3 s: check what they cover before anything slower runs.
      const toastOverlap = await page.evaluate(toastProbe).catch(() => []);
      // Screenshot first: toasts and rest timers change within seconds.
      await page.screenshot({ path: path.join(dir, `${r.id}.${ext}`), ...shotOpts });
      if (a.shots && r.shot && vp === 'iphone13') {
        const d = path.join(a.shots, theme);
        fs.mkdirSync(d, { recursive: true });
        await page.screenshot({ path: path.join(d, `${r.shot}.jpg`), type: 'jpeg', quality: 80 });
      }
      if (a.shots && r.shot && r.android && vp === 'small') {
        const d = path.join(a.shots, 'android');
        fs.mkdirSync(d, { recursive: true });
        await page.screenshot({ path: path.join(d, `${r.shot}-${theme}.jpg`), type: 'jpeg', quality: 80 });
      }
      const m = await measureAll(page, vp, passes);
      if (a.full) {
        const h = await contentHeight(page);
        if (h > VIEWPORTS[vp].height + 20) {
          await page.setViewportSize({ width: VIEWPORTS[vp].width, height: h });
          await settle(page, 300);
          await page.screenshot({ path: path.join(dir, `${r.id}-full.${ext}`), ...shotOpts });
          await page.setViewportSize({ width: VIEWPORTS[vp].width, height: VIEWPORTS[vp].height });
          await settle(page, 200);
        }
      }
      m.toastOverlap = [...new Set([...toastOverlap, ...m.toastOverlap])];
      results.push({ viewport: vp, route: r.id, group: r.group, theme, ...m, errors: errors.splice(0) });
    }
    process.stdout.write('.');
  }
  await ctx.close();
}

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/ui-audit.cjs <dist> <outdir> [--port 8208] [--base /] [--viewports …] [--themes dark,light] [--routes …] [--groups …] [--dpr 2] [--jpeg 80] [--shots dir] [--shots-only] [--full]');
    process.exit(2);
  }
  const vps = String(a.viewports || Object.keys(VIEWPORTS).join(',')).split(',');
  const themes = String(a.themes || 'dark,light').split(',');
  const only = a.routes ? new Set(String(a.routes).split(',')) : null;
  const groups = a.groups ? new Set(String(a.groups).split(',')) : null;
  const pick = (list) => list.filter((r) => (!only || only.has(r.id)) && (!groups || groups.has(r.group)));
  const routes = pick(ROUTES);
  const emptyRoutes = a.empty === false ? [] : pick(EMPTY_ROUTES);
  fs.mkdirSync(outdir, { recursive: true });
  const server = await serve(dist, { port: Number(a.port || 8208), base: a.base || '/' });
  const browser = await chromium.launch();
  const results = [];
  const started = Date.now();
  try {
    for (const vp of vps) {
      if (routes.length) await runRoutes({ browser, server, vp, routes, themes, a, outdir, results, empty: false });
      if (emptyRoutes.length) await runRoutes({ browser, server, vp, routes: emptyRoutes, themes, a, outdir, results, empty: true });
      process.stdout.write(` ${vp}\n`);
    }
  } finally {
    await browser.close();
    await server.close();
  }
  const totals = summaryJson(results, { viewports: vps, themes, seconds: Math.round((Date.now() - started) / 1000) });
  fs.writeFileSync(path.join(outdir, 'report.json'), JSON.stringify(results, null, 1));
  fs.writeFileSync(path.join(outdir, 'summary.json'), JSON.stringify(totals, null, 1));
  fs.writeFileSync(path.join(outdir, 'summary.md'), summarize(results));
  const t = totals.totals;
  console.log(
    `\n${results.length} screen checks · overflow ${t.overflowScreens} · small targets ${t.smallTargets} · contrast ${t.contrast} · truncated ${t.truncated} · missing ARIA state ${t.ariaState} · safe area ${t.safeArea} · inputs ${t.inputs} · toast over controls ${t.toastOverlap} · console errors ${t.consoleErrors} · navigation errors ${t.navigationErrors}`,
  );
  console.log(`report: ${path.join(outdir, 'summary.md')}`);
  process.exitCode = results.some((r) => r.error) ? 1 : 0;
}

/** Totals for docs/qa/ui-audit-results.json (counts per screen check, plus distinct issues). */
function summaryJson(results, info) {
  const ok = results.filter((r) => !r.error);
  const sum = (k) => ok.reduce((n, r) => n + (r[k]?.length || 0), 0);
  const distinct = (k, fmt) => new Set(ok.flatMap((r) => (r[k] || []).map(fmt))).size;
  return {
    kind: 'Chromium mobile emulation (Playwright), not physical devices',
    generated: new Date().toISOString(),
    ...info,
    screens: new Set(results.map((r) => r.route)).size,
    checks: results.length,
    totals: {
      overflowScreens: ok.filter((r) => r.docOverflow || r.offscreen?.length).length,
      offscreenElements: sum('offscreen'),
      smallTargets: sum('small'),
      smallTargetsDistinct: distinct('small', (x) => `${x.role}|${x.text}|${x.w}x${x.h}`),
      contrast: sum('contrast'),
      contrastDistinct: distinct('contrast', (x) => `${x.fg}|${x.bg}|${x.size}`),
      truncated: sum('truncated'),
      truncatedDistinct: distinct('truncated', (x) => x),
      ariaState: sum('ariaState'),
      safeArea: sum('unsafe'),
      inputs: sum('inputs'),
      toastOverlap: sum('toastOverlap'),
      consoleErrors: sum('errors'),
      navigationErrors: results.filter((r) => r.error).length,
    },
    byViewport: Object.fromEntries(
      info.viewports.map((vp) => {
        const rs = ok.filter((r) => r.viewport === vp);
        const s = (k) => rs.reduce((n, r) => n + (r[k]?.length || 0), 0);
        return [vp, { checks: rs.length, overflowScreens: rs.filter((r) => r.docOverflow || r.offscreen?.length).length, smallTargets: s('small'), contrast: s('contrast'), truncated: s('truncated') }];
      }),
    ),
  };
}

function summarize(results) {
  const lines = [
    '# Forge UI audit',
    '',
    `Generated ${new Date().toISOString()} (Chromium mobile emulation, not physical devices).`,
    '',
    '| Viewport | Theme | Screen | Overflow | <44px targets | Contrast < AA | Truncated | Missing ARIA state | Safe area | Inputs | Toast over controls | Console errors |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  const n = (x) => x?.length || '—';
  for (const r of results) {
    if (r.error) {
      lines.push(`| ${r.viewport} | ${r.theme} | ${r.route} | ERROR: ${r.error} | | | | | | | | |`);
      continue;
    }
    lines.push(
      `| ${r.viewport} | ${r.theme} | ${r.route} | ${r.docOverflow ? `YES (${r.scrollWidth}>${r.innerWidth})` : r.offscreen.length ? `${r.offscreen.length} el.` : '—'} | ${n(r.small)} | ${n(r.contrast)} | ${n(r.truncated)} | ${n(r.ariaState)} | ${n(r.unsafe)} | ${n(r.inputs)} | ${n(r.toastOverlap)} | ${n(r.errors)} |`,
    );
  }
  const agg = (key, fmt) => {
    const m = new Map();
    for (const r of results) for (const x of r[key] || []) m.set(fmt(x, r), (m.get(fmt(x, r)) || 0) + 1);
    return [...m.entries()].sort((x, y) => y[1] - x[1]);
  };
  const where = (key, fmt) => {
    const m = new Map();
    for (const r of results)
      for (const x of r[key] || []) {
        const k = fmt(x);
        if (!m.has(k)) m.set(k, new Set());
        m.get(k).add(`${r.route}@${r.viewport}/${r.theme}`);
      }
    return [...m.entries()].map(([k, s]) => `- ${k} — ${s.size}: ${[...s].slice(0, 4).join(', ')}${s.size > 4 ? ', …' : ''}`);
  };
  lines.push('', '## Small touch targets (distinct, with screens)', '', ...where('small', (x) => `${x.role} "${x.text}" ${x.w}×${x.h}`).slice(0, 80));
  lines.push('', '## Contrast below AA (distinct)', '', ...where('contrast', (x) => `"${x.text}" ${x.ratio}:1 (needs ${x.need}) ${x.fg} on ${x.bg} @${x.size}px`).slice(0, 60));
  lines.push('', '## Controls without ARIA state (distinct)', '');
  for (const [k, c] of agg('ariaState', (x) => x).slice(0, 40)) lines.push(`- ${k} — ${c}`);
  lines.push('', '## Elements past the screen edge', '', ...where('offscreen', (x) => `"${x.text}" left ${x.left} right ${x.right}`).slice(0, 40));
  lines.push('', '## Truncated text (review)', '', ...where('truncated', (x) => x).slice(0, 60));
  lines.push('', '## Controls in the safe-area bands', '', ...where('unsafe', (x) => `"${x.text}" ${x.edge} (${x.top}–${x.bottom})`).slice(0, 40));
  lines.push('', '## Input keyboard issues', '', ...where('inputs', (x) => x).slice(0, 40));
  lines.push('', '## Toast covering controls', '', ...where('toastOverlap', (x) => x).slice(0, 40));
  lines.push('', '## Console errors', '');
  for (const [k, c] of agg('errors', (x) => x).slice(0, 40)) lines.push(`- ${k} — ${c}`);
  return lines.join('\n') + '\n';
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { ROUTES, EMPTY_ROUTES };
