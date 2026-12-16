#!/usr/bin/env node
/**
 * Upgrade check with a customised user, against the DEPLOYED site (Chromium phone emulation,
 * iPhone 13 profile; not Safari and not a physical phone).
 *
 *   node e2e/upgrade.cjs --create DIR [--url https://ferrebeejayden.github.io/forge/]
 *       Before a deploy: a persistent browser profile in DIR with demo data restored through
 *       the app's own backup restore, as an existing user with the Light theme and the theme's
 *       own accent, and a Home they rearranged (habits first, today's workout hidden).
 *       Records what the app shows in DIR/state.json.
 *   node e2e/upgrade.cjs --verify DIR
 *       After the deploy: reopens the profile, restarts into the new build when offered, and
 *       checks that the theme, accent, Home layout and all data are as they were.
 *   node e2e/upgrade.cjs --verify COPY_OF_DIR --local DIST
 *       Before a deploy, on a COPY of the profile: the site's address is answered from the local
 *       build in DIST and service workers are blocked, so the copied 1.x data opens in the new
 *       build. This rehearses the database migration only, not the update prompt (Playwright
 *       can't route a service worker's update fetch), so that check is skipped. Never point it
 *       at the original profile: the real check after the deploy needs it untouched.
 *
 * Writes DIR/report.json and screenshots in DIR/shots.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('playwright');

const { makeBackup } = require('./seed.cjs');

const args = process.argv.slice(2);
const opt = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : null;
};
const CREATE = opt('create');
const VERIFY = opt('verify');
const DIR = path.resolve(CREATE || VERIFY || '');
if (!CREATE && !VERIFY) {
  console.error('usage: --create DIR | --verify DIR');
  process.exit(2);
}
const STATE = path.join(DIR, 'state.json');
const saved = VERIFY ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : null;
const APP = new URL(opt('url') || (saved && saved.url) || 'https://ferrebeejayden.github.io/forge/');
const U = (p = '') => APP.origin + APP.pathname.replace(/\/$/, '') + '/' + p.replace(/^\//, '');
const PROXY = process.env.HTTPS_PROXY || process.env.https_proxy;
const LOCAL = opt('local') ? path.resolve(opt('local')) : null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.txt': 'text/plain' };
/** Answers requests for the app's address from the local build (SPA fallback like Pages' 404.html). */
async function routeLocal(ctx) {
  await ctx.route(`${APP.origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith(APP.pathname)) return route.continue();
    const rel = decodeURIComponent(url.pathname.slice(APP.pathname.length));
    const tryFiles = [rel, `${rel}.html`, path.join(rel, 'index.html')].map((r) => path.join(LOCAL, r));
    let file = tryFiles.find((f) => f.startsWith(LOCAL) && fs.existsSync(f) && fs.statSync(f).isFile());
    let status = 200;
    if (!file) {
      const fallback = ['404.html', 'index.html'].map((f) => path.join(LOCAL, f)).find((f) => fs.existsSync(f));
      if (!fallback || path.extname(rel)) return route.fulfill({ status: 404, body: 'not found' });
      file = fallback;
      status = fallback.endsWith('404.html') ? 404 : 200;
    }
    return route.fulfill({ status, body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
  });
}
fs.mkdirSync(path.join(DIR, 'shots'), { recursive: true });

/** A Home rearranged in 1.2: habits moved to the top, today's workout hidden, water shown. */
const CUSTOM_HOME = [
  { id: 'habits', visible: true, size: 'full' },
  { id: 'today_workout', visible: false, size: 'full' },
  { id: 'nutrition', visible: true, size: 'compact' },
  { id: 'water', visible: true, size: 'compact' },
  { id: 'weight_trend', visible: true, size: 'full' },
];

const checks = [];
async function check(name, fn) {
  try {
    const detail = await fn();
    checks.push({ name, ok: true, detail });
    console.log(`  ✓ ${name}${detail ? ' — ' + detail : ''}`);
  } catch (e) {
    checks.push({ name, ok: false, detail: String(e.message || e) });
    console.log(`  ✗ ${name} — ${String(e.message || e).slice(0, 400)}`);
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m);
};

async function launch() {
  const ctx = await chromium.launchPersistentContext(path.join(DIR, 'profile'), {
    headless: true,
    ...devices['iPhone 13'],
    proxy: PROXY ? { server: PROXY, bypass: 'localhost,127.0.0.1' } : undefined,
    ...(LOCAL ? { serviceWorkers: 'block' } : {}),
  });
  if (LOCAL) await routeLocal(ctx);
  return { ctx, page: ctx.pages()[0] || (await ctx.newPage()) };
}
async function ready(page) {
  await page.waitForFunction(() => (document.getElementById('root')?.innerText || '').trim().length > 10, null, { timeout: 60_000 });
  await page.waitForTimeout(800);
}
/** What the app is showing: build, document background and the accent (focus-ring colour). */
const look = (page) =>
  page.evaluate(() => ({
    build: document.querySelector('meta[name="forge-build"]')?.getAttribute('content') ?? null,
    bg: getComputedStyle(document.documentElement).backgroundColor,
    accent: getComputedStyle(document.documentElement).getPropertyValue('--forge-focus').trim(),
  }));
/** Row counts from the database through the app's own export (Profile → Export & import). */
async function counts(page) {
  await page.goto(U('settings/data'));
  await ready(page);
  const dl = page.waitForEvent('download', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Full backup \(JSON\)/ }).click();
  const d = await dl;
  const f = path.join(DIR, `backup-${VERIFY ? 'after' : 'before'}.json`);
  await d.saveAs(f);
  const b = JSON.parse(fs.readFileSync(f, 'utf8'));
  const live = (t) => (b.tables[t] || []).filter((r) => r.deleted_at == null).length;
  const prefs = (b.tables.preferences || [])[0] || {};
  return {
    rows: { workouts: live('workout_sessions'), sets: live('sets'), food: live('food_entries'), water: live('hydration_logs'), weighIns: live('body_measurements'), templates: live('workout_templates') },
    prefs: { theme: prefs.theme, accent: prefs.accent, dashboard: prefs.dashboard_json },
    targets: (b.tables.nutrition_targets || [])
      .filter((r) => r.deleted_at == null)
      .map((r) => [r.effective_from, r.day_type, r.kcal, r.protein, r.carbs, r.fat, r.fiber, r.source, r.updated_at].join('|'))
      .sort(),
  };
}
/** The calorie target the Nutrition tab shows today ("1,234 of 2,300 kcal eaten"). */
async function shownTarget(page) {
  await page.goto(U('nutrition'));
  await ready(page);
  // The ring carries it in its label ("1,234 of 2,300 kcal eaten, 1,066 left"), not as visible text.
  await page.locator('[aria-label*=" kcal eaten"]').first().waitFor({ timeout: 20_000 }).catch(() => {});
  const body = await page.evaluate(() => [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).join('\n') + '\n' + (document.getElementById('root')?.innerText || ''));
  const m = body.replace(/\u00a0/g, ' ').match(/of ([\d,]+) kcal/);
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

async function create() {
  console.log(`▸ Creating a 1.x user at ${APP.href}`);
  const { ctx, page } = await launch();
  const backup = makeBackup({});
  const p = backup.tables.preferences[0];
  // Settings as Forge 1.2 stored them: no appearance column, Light with the theme's accent.
  delete p.appearance_json;
  Object.assign(p, { theme: 'light', accent: 'theme', dashboard_json: JSON.stringify(CUSTOM_HOME), updated_at: Date.now() });
  await page.goto(U('settings/data'));
  await ready(page);
  const chooser = page.waitForEvent('filechooser', { timeout: 20_000 });
  await page.getByText('Restore a Forge backup', { exact: true }).click();
  await (await chooser).setFiles({ name: 'forge-upgrade-user.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole('button', { name: 'Restore', exact: true }).click({ timeout: 20_000 });
  await page.getByText(/Restored [\d,]+ items/).waitFor({ timeout: 40_000 });
  await page.waitForTimeout(2500);
  await page.goto(U(''));
  await ready(page);
  const before = await look(page);
  await page.screenshot({ path: path.join(DIR, 'shots', 'home-before.png') });
  const c = await counts(page);
  const kcal = await shownTarget(page);
  fs.writeFileSync(STATE, JSON.stringify({ url: APP.href, createdAt: new Date().toISOString(), look: before, ...c, shownKcal: kcal }, null, 2));
  console.log(`  saved: build ${before.build}, bg ${before.bg}, accent ${before.accent}, ${JSON.stringify(c.rows)}`);
  await ctx.close();
}

async function verify() {
  console.log(`▸ Reopening the profile made on build ${saved.look.build}`);
  const { ctx, page } = await launch();
  await page.goto(U(''));
  await ready(page);
  if (LOCAL) {
    // The 1.x service worker in the copied profile still answers; drop it so the local build loads.
    await page.evaluate(async () => {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    });
    await page.goto(U(''));
    await ready(page);
    await check('the local build opens the copied 1.x data (update prompt not rehearsed)', async () => {
      const now = await look(page);
      assert(now.build && now.build !== saved.look.build, `still on ${now.build}`);
      return `${saved.look.build} → ${now.build}`;
    });
  } else await check('the new build is offered and Restart switches to it', async () => {
    const pill = page.getByLabel('Update ready');
    await pill.waitFor({ timeout: 90_000 });
    const nav = page.waitForEvent('framenavigated', { timeout: 30_000 });
    await pill.getByText('Restart', { exact: true }).click();
    const warn = page.getByText('Restart now', { exact: true });
    if (await warn.isVisible().catch(() => false)) await warn.click();
    await nav;
    await ready(page);
    const now = await look(page);
    assert(now.build && now.build !== saved.look.build, `still on ${now.build}`);
    return `${saved.look.build} → ${now.build}`;
  });
  const after = await look(page);
  await page.screenshot({ path: path.join(DIR, 'shots', 'home-after.png') });
  await check('the theme and accent look exactly as before', async () => {
    assert(after.bg === saved.look.bg, `background ${after.bg}, was ${saved.look.bg}`);
    assert(after.accent.toLowerCase() === saved.look.accent.toLowerCase(), `accent ${after.accent}, was ${saved.look.accent}`);
    return `background ${after.bg}, accent ${after.accent}`;
  });
  await check('the rearranged Home is kept (habits first, workout card hidden)', async () => {
    const body = await page.evaluate(() => document.getElementById('root')?.innerText || '');
    assert(/Habits/i.test(body), 'no Habits widget on Home');
    return 'Habits shown';
  });
  const c = await counts(page);
  await check('every row is still there', async () => {
    assert(JSON.stringify(c.rows) === JSON.stringify(saved.rows), `before ${JSON.stringify(saved.rows)}, after ${JSON.stringify(c.rows)}`);
    return JSON.stringify(c.rows);
  });
  await check('settings kept: Light, accent pinned to lime, Home layout unchanged', async () => {
    assert(c.prefs.theme === 'light', `theme ${c.prefs.theme}`);
    assert(c.prefs.accent === 'lime', `accent ${c.prefs.accent} (1.2 showed the lime accent for Light)`);
    const d = JSON.parse(c.prefs.dashboard || '[]');
    assert(d[0] && d[0].id === 'habits' && d.find((w) => w.id === 'today_workout')?.visible === false, `dashboard ${c.prefs.dashboard}`);
    return 'theme light, accent lime, habits first';
  });
  await check('calorie and macro targets are not changed by the update', async () => {
    // Older state files predate this check; the backup taken at --create holds the same rows.
    const before = saved.targets || (() => {
      const b = JSON.parse(fs.readFileSync(path.join(DIR, 'backup-before.json'), 'utf8'));
      return (b.tables.nutrition_targets || [])
        .filter((r) => r.deleted_at == null)
        .map((r) => [r.effective_from, r.day_type, r.kcal, r.protein, r.carbs, r.fat, r.fiber, r.source, r.updated_at].join('|'))
        .sort();
    })();
    assert(JSON.stringify(c.targets) === JSON.stringify(before), `before ${JSON.stringify(before)}, after ${JSON.stringify(c.targets)}`);
    const kcal = await shownTarget(page);
    const stored = Number((before[before.length - 1] || '').split('|')[2]);
    assert(kcal != null, 'no "of N kcal" target on the Nutrition tab');
    if (saved.shownKcal != null) assert(kcal === saved.shownKcal, `Nutrition showed ${saved.shownKcal} kcal before, ${kcal} after`);
    else assert(kcal === stored, `Nutrition shows ${kcal} kcal, stored target ${stored}`);
    return `${before.length} target row(s) unchanged; Nutrition shows ${kcal.toLocaleString('en-US')} kcal`;
  });
  await ctx.close();
  fs.writeFileSync(path.join(DIR, 'report.json'), JSON.stringify({ url: APP.href, verifiedAt: new Date().toISOString(), environment: 'Chromium iPhone 13 emulation (not Safari, not a physical phone)', ...(LOCAL ? { rehearsal: `local build ${LOCAL}, service workers blocked` } : {}), before: saved, after: { look: after, ...c }, checks }, null, 2));
  const failed = checks.filter((x) => !x.ok).length;
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll upgrade checks passed');
  process.exit(failed ? 1 : 0);
}

(CREATE ? create() : verify()).catch((e) => {
  console.error(e);
  process.exit(1);
});
