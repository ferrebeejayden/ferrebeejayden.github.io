#!/usr/bin/env node
/**
 * Screenshots of the Home status window and the progression screens (Forge 1.4), in Chromium
 * phone emulation with iPhone 13 (390 × 844) and Pixel 7 (412 × 915) profiles at device pixel
 * ratio 2 (not Safari and not a real phone). Each set is taken in the System look and in the
 * default dark look (Graphite).
 *
 * Every number on screen comes from the demo backup (e2e/seed.cjs) restored through the app's
 * own Export & import, worked out by the real progression engine; nothing is injected.
 *
 *   node scripts/build-pwa.mjs --base /forge --out dist
 *   NODE_PATH=$(npm root -g) node e2e/status-shots.cjs [dist] [outdir]
 *
 * Writes <outdir>/<shot>-<look>-<390|412>.jpg (default docs/screenshots/phase10/status) and
 * <outdir>/results.json: per shot, horizontal overflow, touch targets under 44 px, low-contrast
 * text and console errors, plus the PASS/FAIL checks printed as it runs.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { serve, newContext, newPage, seed, go, measure } = require('./lib.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIST = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'dist');
const OUT = process.argv[3] ? path.resolve(process.argv[3]) : path.join(ROOT, 'docs/screenshots/phase10/status');
const PORT = Number(process.env.PORT || 4630);
/** [file suffix, viewport key] */
const SIZES = [
  ['390', 'iphone13'],
  ['412', 'pixel7'],
];

/** What System turns on when chosen in the app (SYSTEM_STYLE in src/ui/tokens.ts), as ui-audit.cjs seeds it. */
const SYSTEM_STYLE = { panels: 'glass', glow: 'subtle', typography: 'display', effects: 'on' };
const LOOKS = {
  system: { theme: 'hud', accent: 'theme', appearance_json: JSON.stringify({ systemDark: 'graphite', systemLight: 'light', ...SYSTEM_STYLE }) },
  // The seed's own setting: Match device, Graphite in dark.
  graphite: {},
};

/** A sample figure (src/features/avatar/samples.ts → Coach). */
const FIGURE = {
  v: 1, skinTone: 'deep', faceShape: 'square', eyes: 'almond', eyeColor: 'dark_brown', brows: 'thick', mouth: 'grin', hair: 'coily_short', hairColor: 'black', facialHair: 'short_beard', build: 'athletic',
  top: 'tank', topColor: 'black', bottom: 'shorts', bottomColor: 'charcoal', shoes: 'trainers', shoesColor: 'white', pose: 'flex', background: 'gym', coverColor: 'navy', accentColor: 'red', height: 0.75, accessories: ['watch'],
};

/** Every 1.3 widget, as a Home arranged in 1.3 saved them (today's workout added on top; no status window yet). */
const ARRANGED_13 = [
  ['today_workout', true, 'full'],
  ['steps', true, 'compact'],
  ['sleep', true, 'compact'],
  ['water', true, 'compact'],
  ['body_weight', true, 'compact'],
  ...['nutrition', 'quick_stats', 'readiness', 'consistency', 'weight_trend', 'goal_progress', 'upcoming', 'habits', 'prs', 'week_summary', 'coach', 'plan_progress', 'supplements', 'yesterday', 'insight', 'cardio', 'friends'].map((id) => [id, false, 'full']),
].map(([id, visible, size]) => ({ id, visible, size }));

/** Home with the progression widgets on (status window off, so they start at the top). */
const WIDGETS_HOME = [
  ['avatar', 'full'],
  ['attr_strength', 'compact'],
  ['attr_consistency', 'compact'],
  ['xp_progress', 'full'],
  ['exercise_ranks', 'full'],
  ['next_milestone', 'compact'],
  ['attr_mobility', 'compact'],
  ['achievements', 'full'],
  ['muscle_progress', 'full'],
  ['challenges', 'full'],
]
  .map(([id, size]) => ({ id, visible: true, size }))
  // Widgets a saved Home doesn't list are appended (Coach and Goal progress visible): list them hidden.
  .concat(['status', 'coach', 'goal_progress'].map((id) => ({ id, visible: false, size: 'full' })));

const ALL_OFF = JSON.stringify({ levels: false, mastery: false, attributes: false, achievements: false });

const results = { checks: [], shots: [] };
const check = (name, ok, detail = '') => {
  results.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const settle = (page, ms = 400) => page.waitForTimeout(ms);

const scrollTop = (page) =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) if (el.scrollTop) el.scrollTop = 0;
  });

/** Scrolls the first visible leaf element with this text (any case) near the top of its scroll view. */
const toText = (page, text, offset = 110) =>
  page.evaluate(
    ([t, off]) => {
      const want = t.toLowerCase();
      const els = [...document.querySelectorAll('#root *, body > div *')].filter((e) => e.children.length === 0 && (e.textContent || '').trim().toLowerCase() === want && e.getBoundingClientRect().height > 0);
      const el = els[els.length - 1];
      if (!el) return false;
      el.scrollIntoView({ block: 'start' });
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      if (p) p.scrollTop -= off;
      return true;
    },
    [text, offset],
  );

/** Scrolls the main scroll view (or, with `sheet`, the open sheet's, the last one on the page) down by `px`. */
const scrollBy = (page, px, { sheet = false } = {}) =>
  page.evaluate(
    ([d, inSheet]) => {
      const views = [...document.querySelectorAll('body *')].filter((p) => p.scrollHeight > p.clientHeight + 4 && p.clientHeight > 100 && /(auto|scroll)/.test(getComputedStyle(p).overflowY));
      const v = inSheet ? views[views.length - 1] : views.sort((a, b) => b.clientHeight - a.clientHeight)[0];
      if (v) v.scrollTop += d;
    },
    [px, sheet],
  );

const visibleText = (page, text) => page.getByText(text, { exact: true }).first().isVisible().catch(() => false);

async function shot(page, errors, name, { audit = true } = {}) {
  await settle(page, 450);
  const file = path.join(OUT, `${name}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 82 });
  const entry = { name, file: path.relative(ROOT, file) };
  if (audit) {
    const m = await measure(page, { safeTop: 0, safeBottom: 0 });
    entry.overflow = m.docOverflow;
    entry.offscreen = m.offscreen.slice(0, 5);
    entry.small = m.small.slice(0, 8);
    entry.contrast = m.contrast.slice(0, 8);
  }
  entry.errors = errors.filter((e) => !/favicon|Failed to load resource/.test(e)).slice(0, 5);
  errors.length = 0;
  results.shots.push(entry);
}

async function reseed(page, server, look, { empty = false, preferences = {}, avatar = null } = {}) {
  await seed(page, server, {
    empty,
    preferences: { ...LOOKS[look], ...preferences },
    extend: (b) => {
      if (avatar) b.tables.profile[0].avatar_json = JSON.stringify(avatar);
    },
  });
}

async function run(browser, server, w, vp, look) {
  const tag = `${look}-${w}`;
  const ctx = await newContext(browser, vp, { colorScheme: 'dark', dpr: 2 });
  const { page, errors } = await newPage(ctx, vp);
  try {
    // ── Demo data: Home, the progression screen, an attribute, the mastery card, the editor ──
    await reseed(page, server, look, { avatar: { kind: 'figure', figure: FIGURE } });
    await go(page, server, '/');
    errors.length = 0;
    check(`${tag}: status window on the default Home`, await visibleText(page, 'Status'));
    check(`${tag}: no status notice on the default Home`, !(await visibleText(page, 'Your status window is available')));
    await shot(page, errors, `01-home-compact-${tag}`);

    await page.getByRole('button', { name: 'Show the expanded status window', exact: true }).click({ timeout: 8000 });
    await settle(page, 700);
    check(`${tag}: chevron expands in place (stays on Home)`, !page.url().includes('/progress/level'));
    check(`${tag}: expanded shows the attribute meters`, await visibleText(page, 'Attributes'));
    await shot(page, errors, `02-home-expanded-${tag}`);
    await toText(page, 'Recent achievements', 160);
    await shot(page, errors, `03-home-expanded-lower-${tag}`);
    await go(page, server, '/');
    check(`${tag}: expanded choice kept after a reload`, await page.getByRole('button', { name: 'Show the compact status window', exact: true }).isVisible());
    await page.getByRole('button', { name: 'Show the compact status window', exact: true }).click();
    await settle(page, 500);

    // Tapping the window opens the progression screen.
    await page.getByRole('button', { name: /Opens your progression\.$/ }).first().click();
    await settle(page, 900);
    check(`${tag}: tapping the status window opens the progression screen`, page.url().includes('/progress/level'));
    await scrollTop(page);
    await shot(page, errors, `04-progression-${tag}`);
    await toText(page, 'XP by source');
    await shot(page, errors, `05-progression-xp-${tag}`);
    await toText(page, 'Exercise ranks');
    await shot(page, errors, `06-progression-ranks-${tag}`);
    await toText(page, 'How levels work', 260);
    await shot(page, errors, `07-progression-how-${tag}`);
    check(`${tag}: the achievements collection is linked`, (await page.getByRole('button', { name: 'All achievements', exact: true }).count()) > 0);

    // An attribute (from the progression screen's list).
    await toText(page, 'Attributes');
    await page.getByRole('button', { name: /^Strength, level \d+/ }).first().click({ timeout: 8000 });
    await settle(page, 900);
    check(`${tag}: attribute screen opens`, page.url().includes('/progress/attribute/strength'));
    await scrollTop(page);
    await shot(page, errors, `08-attribute-${tag}`);
    await toText(page, 'History');
    await shot(page, errors, `09-attribute-history-${tag}`);
    await toText(page, 'Milestones', 200);
    await shot(page, errors, `10-attribute-milestones-${tag}`);

    // The mastery card on an exercise.
    await go(page, server, 'progress/level');
    await toText(page, 'Exercise ranks');
    await page.getByRole('button', { name: /^1\. / }).first().click({ timeout: 8000 });
    await settle(page, 1000);
    check(`${tag}: a ranking opens its exercise`, page.url().includes('/exercises/'));
    await toText(page, 'Mastery', 90);
    await shot(page, errors, `11-mastery-card-${tag}`);
    // An exercise never trained in the demo data.
    await go(page, server, 'exercises/plank');
    if (await visibleText(page, 'Not trained yet')) {
      await toText(page, 'Mastery', 90);
      await shot(page, errors, `12-mastery-untrained-${tag}`);
    } else check(`${tag}: untrained exercise shows "Not trained yet"`, false, 'plank not found or trained');

    // The editor's Progression group.
    await go(page, server, '/');
    await page.getByRole('button', { name: 'Edit Home', exact: true }).first().click();
    await settle(page, 700);
    await page.getByRole('button', { name: 'Add widget', exact: true }).click();
    await settle(page, 900);
    check(`${tag}: catalogue has a Progression group`, await toText(page, 'Progression', 70));
    await settle(page, 300);
    await shot(page, errors, `13-editor-progression-${tag}`, { audit: false });
    await scrollBy(page, 760, { sheet: true });
    await shot(page, errors, `14-editor-progression-more-${tag}`, { audit: false });

    // ── Every progression widget on Home ──
    await reseed(page, server, look, { avatar: { kind: 'figure', figure: FIGURE }, preferences: { dashboard_json: JSON.stringify(WIDGETS_HOME) } });
    await go(page, server, '/');
    await shot(page, errors, `15-widgets-${tag}`);
    for (let i = 0; i < 3; i++) {
      await scrollBy(page, 640);
      await shot(page, errors, `${16 + i}-widgets-${i + 2}-${tag}`);
    }

    // ── A Home arranged in 1.3: the status window is offered once ──
    await reseed(page, server, look, { preferences: { dashboard_json: JSON.stringify(ARRANGED_13) } });
    await go(page, server, '/');
    const notice = await visibleText(page, 'Your status window is available');
    check(`${tag}: arranged Home gets the status window notice`, notice);
    check(`${tag}: arranged Home doesn't show the status window by itself`, !(await page.getByRole('button', { name: 'Show the expanded status window', exact: true }).count()));
    await shot(page, errors, `22-notice-${tag}`);
    if (notice) {
      await page.getByRole('button', { name: 'Add to Home', exact: true }).click();
      await settle(page, 800);
      check(`${tag}: Add to Home puts the status window on top and the notice goes`, (await visibleText(page, 'Status')) && !(await visibleText(page, 'Your status window is available')));
      await shot(page, errors, `23-notice-added-${tag}`);
      await go(page, server, '/');
      check(`${tag}: notice stays answered after a reload`, !(await visibleText(page, 'Your status window is available')));
    }

    // ── Progression switched off ──
    await reseed(page, server, look, { preferences: { progression_json: ALL_OFF } });
    await go(page, server, '/');
    check(`${tag}: all off: no status window`, !(await visibleText(page, 'Status')) && !(await visibleText(page, 'What earns XP')));
    await shot(page, errors, `24-off-home-${tag}`);
    await page.getByRole('button', { name: 'Edit Home', exact: true }).first().click();
    await settle(page, 700);
    check(`${tag}: all off: the editor says why`, await page.getByText(/is on your Home but hidden/).first().isVisible());
    await toText(page, 'Restore default', 420);
    await shot(page, errors, `25-off-editor-${tag}`, { audit: false });
    await page.getByRole('button', { name: 'Add widget', exact: true }).click();
    await settle(page, 900);
    await scrollBy(page, 20000, { sheet: true });
    check(`${tag}: all off: the catalogue explains the missing widgets`, await page.getByText(/The status window and the progression widgets are hidden because/).first().isVisible());
    await shot(page, errors, `26-off-catalogue-${tag}`, { audit: false });
  } catch (e) {
    check(`${tag}: run finished`, false, String(e.message || e).slice(0, 300));
    await page.screenshot({ path: path.join(OUT, `zz-error-${tag}.jpg`), type: 'jpeg', quality: 70 }).catch(() => {});
  } finally {
    await ctx.close();
  }

  // ── A brand-new user: nothing logged (a fresh browser profile, since a restore adds to what is there) ──
  const fresh = await newContext(browser, vp, { colorScheme: 'dark', dpr: 2 });
  const { page: p2, errors: e2 } = await newPage(fresh, vp);
  try {
    await reseed(p2, server, look, { empty: true });
    await go(p2, server, '/');
    // 1.6 (HH-9): a new user sees the real start, Level 1 at 0 of 50 XP, and what earns XP.
    check(`${tag}: empty status shows the real start`, await visibleText(p2, 'Level 1 · 0 / 50 XP'));
    check(`${tag}: empty status says what earns XP`, await visibleText(p2, 'What earns XP'));
    await shot(p2, e2, `20-empty-home-${tag}`);
    await go(p2, server, 'progress/level');
    await shot(p2, e2, `21-empty-progression-${tag}`);
    await go(p2, server, 'progress/attribute/strength');
    await shot(p2, e2, `27-empty-attribute-${tag}`);
  } catch (e) {
    check(`${tag}: empty run finished`, false, String(e.message || e).slice(0, 300));
  } finally {
    await fresh.close();
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve(DIST, { port: PORT, base: '/forge/' });
  const browser = await chromium.launch();
  const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
  try {
    for (const [w, vp] of SIZES) for (const look of Object.keys(LOOKS)) if (!only || only.has(`${look}-${w}`)) await run(browser, server, w, vp, look);
  } finally {
    await browser.close();
    await server.close();
  }
  // A partial run (ONLY=…) keeps the other looks and sizes from the last results.json.
  const resultsFile = path.join(OUT, 'results.json');
  if (only && fs.existsSync(resultsFile)) {
    const prev = JSON.parse(fs.readFileSync(resultsFile, 'utf8'));
    const rerun = (key) => only.has(key);
    const keep = {
      checks: (prev.checks ?? []).filter((c) => !rerun(c.name.split(':')[0])),
      shots: (prev.shots ?? []).filter((s) => !rerun(s.name.split('-').slice(-2).join('-'))),
    };
    results.checks = [...keep.checks, ...results.checks];
    results.shots = [...keep.shots, ...results.shots];
  }
  fs.writeFileSync(resultsFile, `${JSON.stringify(results, null, 2)}\n`);
  const failed = results.checks.filter((r) => !r.ok);
  const flagged = results.shots.filter((s) => s.overflow || s.small?.length || s.contrast?.length || s.errors.length);
  console.log(`\n${results.checks.length - failed.length}/${results.checks.length} checks passed; ${flagged.length} of ${results.shots.length} shots flagged (see results.json)`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
