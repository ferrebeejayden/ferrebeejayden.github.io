#!/usr/bin/env node
/**
 * 1.5.1 upgrade check for the plan-activation bug, against the DEPLOYED site (Chromium with
 * iPhone 13 emulation; not Safari and not a physical phone).
 *
 * In 1.5.0 the plan builder's last step only saved a draft, so Training said "No workout planned".
 * This keeps a 1.5.0 user who built a plan that way (5 days on Tue, Wed, Thu, Sat and Sun) and,
 * after the 1.5.1 deploy, checks the update keeps the draft as a draft, Training offers to
 * activate it, activating keeps the weekdays as built, and no other data changed.
 *
 *   node e2e/draft-upgrade.cjs --create DIR [--url https://ferrebeejayden.github.io/forge/]
 *       Before the deploy, on the live 1.5.0: restores the demo data without any plan, builds the
 *       plan in the 1.5.0 builder and saves it. Records what 1.5.0 shows in DIR/state.json.
 *   node e2e/draft-upgrade.cjs --verify DIR
 *       After the deploy: reopens the profile, restarts into the new build when offered, checks.
 *   node e2e/draft-upgrade.cjs --verify COPY_OF_DIR --local DIST
 *       Before the deploy, on a COPY of the profile: the site's address is answered from the
 *       local build and service workers are blocked (the update prompt is not rehearsed).
 *
 * Writes DIR/report.json and screenshots in DIR/shots.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('playwright');
const { makeBackup } = require('./seed.cjs');

const args = process.argv.slice(2);
const opt = (n) => (args.indexOf(`--${n}`) >= 0 ? args[args.indexOf(`--${n}`) + 1] : null);
const CREATE = opt('create');
const VERIFY = opt('verify');
if (!CREATE && !VERIFY) {
  console.error('usage: --create DIR | --verify DIR [--local DIST]');
  process.exit(2);
}
const DIR = path.resolve(CREATE || VERIFY);
const STATE = path.join(DIR, 'state.json');
const saved = VERIFY ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : null;
const APP = new URL(opt('url') || (saved && saved.url) || 'https://ferrebeejayden.github.io/forge/');
const U = (p = '') => APP.origin + APP.pathname.replace(/\/$/, '') + '/' + p.replace(/^\//, '');
const PROXY = process.env.HTTPS_PROXY || process.env.https_proxy;
const LOCAL = opt('local') ? path.resolve(opt('local')) : null;
const WANT = ['Tue', 'Wed', 'Thu', 'Sat', 'Sun'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.webp': 'image/webp' };
fs.mkdirSync(path.join(DIR, 'shots'), { recursive: true });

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

async function routeLocal(ctx) {
  await ctx.route(`${APP.origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith(APP.pathname)) return route.continue();
    const rel = decodeURIComponent(url.pathname.slice(APP.pathname.length));
    const file = [rel, `${rel}.html`, path.join(rel, 'index.html')].map((r) => path.join(LOCAL, r)).find((f) => f.startsWith(LOCAL) && fs.existsSync(f) && fs.statSync(f).isFile());
    if (!file) {
      if (path.extname(rel)) return route.fulfill({ status: 404, body: 'not found' });
      return route.fulfill({ status: 200, body: fs.readFileSync(path.join(LOCAL, 'index.html')), contentType: 'text/html' });
    }
    return route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
  });
}
async function launch() {
  const ctx = await chromium.launchPersistentContext(path.join(DIR, 'profile'), {
    headless: true,
    ...devices['iPhone 13'],
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    proxy: PROXY ? { server: PROXY, bypass: 'localhost,127.0.0.1' } : undefined,
    ...(LOCAL ? { serviceWorkers: 'block' } : {}),
  });
  ctx.setDefaultTimeout(25_000);
  if (LOCAL) await routeLocal(ctx);
  return { ctx, page: ctx.pages()[0] || (await ctx.newPage()) };
}
async function ready(page) {
  await page.waitForFunction(() => (document.getElementById('root')?.innerText || '').trim().length > 10, null, { timeout: 60_000 });
  await page.waitForTimeout(800);
}
const build = (page) => page.evaluate(() => document.querySelector('meta[name="forge-build"]')?.getAttribute('content') ?? null);
const rootText = (page) => page.evaluate(() => document.getElementById('root').innerText);
const vis = (loc) => loc.filter({ visible: true }).and(loc.page().locator(':not([inert] *)')).first();
const btn = (page, name) => page.getByRole('button', { name, exact: true });
const step = async (page) => (await vis(page.getByText(/^Step \d+ of \d+ · /i)).innerText()).replace(/\s+/g, ' ');
async function next(page, name = 'Next') {
  const before = await step(page);
  await vis(btn(page, name)).click();
  await page.waitForFunction(
    (b) => {
      const el = [...document.querySelectorAll('#root *')].find((e) => e.children.length === 0 && /^Step \d+ of \d+ · /i.test(e.textContent || '') && !e.closest('[inert]'));
      return el && el.textContent.replace(/\s+/g, ' ') !== b;
    },
    before,
    { timeout: 15_000 },
  );
  await page.waitForTimeout(400);
}
const labels = (page, re) =>
  page
    .locator('[aria-label]')
    .evaluateAll((els) => els.filter((e) => !e.closest('[inert]') && e.getBoundingClientRect().width > 0).map((e) => e.getAttribute('aria-label')))
    .then((all) => all.filter((l) => re.test(l)));
/** "Tue: Upper" pairs from the builder's week strip. */
const strip = async (page) => (await labels(page, /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun): /)).map((l) => l.split('. ')[0]);
/** Row counts and plans through the app's own full backup. */
async function counts(page, tag) {
  await page.goto(U('settings/data'));
  await ready(page);
  const dl = page.waitForEvent('download', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Full backup \(JSON\)/ }).click();
  const f = path.join(DIR, `backup-${tag}.json`);
  await (await dl).saveAs(f);
  const b = JSON.parse(fs.readFileSync(f, 'utf8'));
  const live = (t) => (b.tables[t] || []).filter((r) => r.deleted_at == null);
  return {
    rows: { workouts: live('workout_sessions').length, sets: live('sets').length, food: live('food_entries').length, water: live('hydration_logs').length, templates: live('workout_templates').length },
    plans: live('programs').map((p) => ({ id: p.id, name: p.name, status: p.status })),
  };
}

async function create() {
  console.log(`▸ A 1.5.0 user who built a plan, at ${APP.href}`);
  const { ctx, page } = await launch();
  // The demo user without any plan, so the only plan is the one built below.
  const backup = makeBackup({});
  for (const t of ['programs', 'program_days', 'program_blocks', 'scheduled_workouts']) delete backup.tables[t];
  await page.goto(U('settings/data'));
  await ready(page);
  const chooser = page.waitForEvent('filechooser', { timeout: 20_000 });
  await page.getByText('Restore a Forge backup', { exact: true }).click();
  await (await chooser).setFiles({ name: 'forge-draft-user.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole('button', { name: 'Restore', exact: true }).click({ timeout: 20_000 });
  await page.getByText(/Restored [\d,]+ items/).waitFor({ timeout: 40_000 });
  await page.waitForTimeout(2500);

  // The reported flow in the 1.5.0 builder.
  await page.goto(U('plans/build'));
  await ready(page);
  await vis(page.getByRole('radio', { name: /^Recommended for me\./ })).click();
  await next(page);
  await vis(btn(page, '5 days a week')).click();
  await vis(page.getByRole('tab', { name: 'Fixed weekdays', exact: true })).click();
  for (const d of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
    const b = vis(btn(page, d));
    if (((await b.getAttribute('aria-pressed')) === 'true') !== WANT.includes(d)) await b.click();
  }
  await vis(page.getByLabel('Session length', { exact: true }).getByRole('button', { name: '60 min', exact: true })).click();
  await next(page);
  await vis(page.getByRole('radio', { name: /^Build muscle\b/ })).click();
  await vis(page.getByRole('tab', { name: 'Beginner', exact: true })).click();
  await next(page);
  await vis(page.getByRole('radio', { name: /^Full gym\b/ })).click();
  await next(page);
  await next(page);
  await next(page);
  const cards = await labels(page, /sets a week/);
  const ulppl = cards.find((l) => /^Upper \/ Lower \+ (PPL|Push)/i.test(l));
  if (ulppl) await vis(page.getByRole('radio', { name: ulppl, exact: true })).click();
  await next(page, 'Choose workouts');
  await next(page, 'Review plan');
  const review = await strip(page);
  const name = await page.getByLabel('Plan name', { exact: true }).inputValue();
  await page.screenshot({ path: path.join(DIR, 'shots', '1.5.0-review.png') });
  await vis(btn(page, 'Save training plan')).click();
  await page.waitForURL(/\/programs\/[^/]+$/, { timeout: 20_000 });
  await page.waitForTimeout(1000);
  const planText = await rootText(page);
  await page.screenshot({ path: path.join(DIR, 'shots', '1.5.0-saved.png') });
  await page.goto(U('training'));
  await ready(page);
  const training = (await rootText(page)).replace(/\s+/g, ' ').slice(0, 400);
  await page.screenshot({ path: path.join(DIR, 'shots', '1.5.0-training.png') });
  const before = await build(page);
  const c = await counts(page, 'before');
  const state = { url: APP.href, createdAt: new Date().toISOString(), build: before, plan: name, review, notStarted: /Not started yet/i.test(planText), training, ...c };
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
  console.log(`  saved on ${before}: "${name}", review ${review.join(', ')}, plans ${JSON.stringify(c.plans)}, rows ${JSON.stringify(c.rows)}`);
  console.log(`  1.5.0 Training: ${training.slice(0, 200)}`);
  await ctx.close();
}

async function verify() {
  console.log(`▸ Reopening the 1.5.0 profile (build ${saved.build}, draft "${saved.plan}")`);
  const { ctx, page } = await launch();
  await page.goto(U(''));
  await ready(page);
  if (LOCAL) {
    await page.evaluate(async () => {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    });
    await page.goto(U(''));
    await ready(page);
    await check('the local build opens the copied 1.5.0 data (update prompt not rehearsed)', async () => {
      const now = await build(page);
      assert(now && now !== saved.build, `still on ${now}`);
      return `${saved.build} → ${now}`;
    });
  } else
    await check('the new build is offered and Restart switches to it', async () => {
      const pill = page.getByLabel('Update ready');
      await pill.waitFor({ timeout: 90_000 });
      const nav = page.waitForEvent('framenavigated', { timeout: 30_000 });
      await pill.getByText('Restart', { exact: true }).click();
      const warn = page.getByText('Restart now', { exact: true });
      if (await warn.isVisible().catch(() => false)) await warn.click();
      await nav;
      await ready(page);
      const now = await build(page);
      assert(now && now !== saved.build, `still on ${now}`);
      return `${saved.build} → ${now}`;
    });
  const c = await counts(page, 'after');
  await check('every row is still there, and the plan is still a draft', async () => {
    assert(JSON.stringify(c.rows) === JSON.stringify(saved.rows), `before ${JSON.stringify(saved.rows)}, after ${JSON.stringify(c.rows)}`);
    assert(JSON.stringify(c.plans) === JSON.stringify(saved.plans), `plans before ${JSON.stringify(saved.plans)}, after ${JSON.stringify(c.plans)}`);
    return `${JSON.stringify(c.rows)}; ${c.plans.map((p) => `${p.name} (${p.status})`).join(', ')}`;
  });
  await page.goto(U('training'));
  await ready(page);
  await page.screenshot({ path: path.join(DIR, 'shots', '1.5.1-training-draft.png') });
  const activate = vis(page.getByRole('button', { name: /^Activate training plan(, |$)/ }));
  await check('Training offers to activate the draft instead of "No workout planned"', async () => {
    await activate.waitFor({ timeout: 20_000 });
    const t = (await rootText(page)).replace(/\s+/g, ' ');
    assert(t.includes(`${saved.plan} isn’t active yet`) && !/No workout planned/.test(t), t.slice(0, 300));
    return (/TODAY · [^]*?Activate training plan/.exec(t) || [t.slice(0, 200)])[0];
  });
  await check('Activate, first day today: the plan is active on the weekdays it was built with', async () => {
    await activate.click();
    const sheet = page.locator('[aria-modal="true"]').last();
    await sheet.getByText('Activate training plan', { exact: true }).first().waitFor();
    await sheet.getByRole('button', { name: /^(This week|Today) · / }).first().click();
    await sheet.waitFor({ state: 'hidden' }).catch(() => {});
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(DIR, 'shots', '1.5.1-training-active.png') });
    // Week rows read "Tuesday, Dec 15: Upper. …"; the review strip read "Tue: Upper".
    const rows = await labels(page, /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), [A-Z][a-z]{2} \d+: /);
    const built = new Map(saved.review.map((x) => x.split(': ')).filter(([, w]) => w && w !== 'Rest'));
    // Rows marked "extra" are workouts logged outside the plan (the demo user trained yesterday).
    const planned = rows.filter((l) => !/, extra\./.test(l)).map((l) => [l.slice(0, 3), (/: ([^.,]+)/.exec(l) || [])[1]]).filter(([, w]) => w && !/^Rest\b|^Nothing planned/i.test(w));
    assert(planned.length > 0, `no planned rows: ${rows.join(' | ')}`);
    const wrong = planned.filter(([d, w]) => built.get(d) !== w);
    assert(!wrong.length, `rows ${rows.join(' | ')}; built ${saved.review.join(', ')}`);
    return planned.map(([d, w]) => `${d} ${w}`).join(', ');
  });
  await ctx.close();
  fs.writeFileSync(path.join(DIR, LOCAL ? 'report-local.json' : 'report.json'), JSON.stringify({ url: APP.href, verifiedAt: new Date().toISOString(), environment: 'Chromium iPhone 13 emulation (not Safari, not a physical phone)', ...(LOCAL ? { rehearsal: `local build ${LOCAL}, service workers blocked` } : {}), before: saved, after: c, checks }, null, 2));
  const failed = checks.filter((x) => !x.ok).length;
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll draft upgrade checks passed');
  process.exit(failed ? 1 : 0);
}

(CREATE ? create() : verify()).catch((e) => {
  console.error(e);
  process.exit(1);
});
