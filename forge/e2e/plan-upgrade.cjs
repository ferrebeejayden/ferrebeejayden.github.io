#!/usr/bin/env node
/**
 * 1.6.0 upgrade check for a training plan in use, against the DEPLOYED site (Chromium with
 * iPhone 13 emulation; not Safari and not a physical phone).
 *
 * Keeps a 1.5.1 user who built a 5-day plan (Tue, Wed, Thu, Sat and Sun) in the builder and
 * activated it. After the next deploy it checks that the update keeps the plan active, every
 * planned day on the same date with the same workout, and every other row unchanged.
 *
 *   node e2e/plan-upgrade.cjs --create DIR [--url https://ferrebeejayden.github.io/forge/]
 *       Before the deploy, on the live site: restores the demo data without any plan, builds and
 *       activates the plan, and records the schedule in DIR/state.json.
 *   node e2e/plan-upgrade.cjs --verify DIR
 *       After the deploy: reopens the profile, restarts into the new build when offered, checks.
 *   node e2e/plan-upgrade.cjs --verify COPY_OF_DIR --local DIST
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
    schedule: live('scheduled_workouts')
      .map((r) => `${r.date} ${r.title || r.kind} ${r.status}`)
      .sort(),
  };
}

/** The Training tab's week rows ("Tuesday, Dec 15: Upper. …"), planned rows only. */
async function weekLabels(page) {
  await page.goto(U('training'));
  await ready(page);
  const rows = await labels(page, /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), [A-Z][a-z]{2} \d+: /);
  return rows.filter((l) => !/, extra\./.test(l)).map((l) => l.split('. ')[0]);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The ISO date of a week row ("Wednesday, Dec 16: Lower"), in the year nearest to `today`. */
function rowDate(l, today) {
  const m = l.match(/, ([A-Z][a-z]{2}) (\d+): /);
  if (!m || MONTHS.indexOf(m[1]) < 0) return null;
  const t = Date.parse(`${today}T00:00:00Z`);
  const y = Number(today.slice(0, 4));
  const d = [y - 1, y, y + 1].map((yy) => Date.UTC(yy, MONTHS.indexOf(m[1]), Number(m[2]))).sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0];
  return new Date(d).toISOString().slice(0, 10);
}
/**
 * A week row without what only the passing of days changes: the "today" marker, and the state of
 * a day before today (it may have been done or missed since the profile was saved). The date and
 * workout are kept, and so is the state of every day from today on.
 */
function steady(l, today) {
  const s = l.replace(/, today$/, '');
  const d = rowDate(s, today);
  return d && d < today ? s.replace(/, (done|missed|moved|skipped)$/, '') : s;
}

async function create() {
  console.log(`▸ A 1.5.1 user with an active plan, at ${APP.href}`);
  const { ctx, page } = await launch();
  // The demo user without any plan, so the only plan is the one built below.
  const backup = makeBackup({});
  for (const t of ['programs', 'program_days', 'program_blocks', 'scheduled_workouts']) delete backup.tables[t];
  await page.goto(U('settings/data'));
  await ready(page);
  const chooser = page.waitForEvent('filechooser', { timeout: 20_000 });
  await page.getByText('Restore a Forge backup', { exact: true }).click();
  await (await chooser).setFiles({ name: 'forge-plan-user.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole('button', { name: 'Restore', exact: true }).click({ timeout: 20_000 });
  await page.getByText(/Restored [\d,]+ items/).waitFor({ timeout: 40_000 });
  await page.waitForTimeout(2500);

  // Build the plan in the live builder.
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
  await page.screenshot({ path: path.join(DIR, 'shots', 'before-review.png') });
  await vis(page.getByRole('button', { name: 'Activate training plan' })).click();
  const sheet = page.locator('[aria-modal="true"]').last();
  const start = sheet.getByRole('button', { name: /^(This week|Today) · / }).first();
  if (await start.isVisible({ timeout: 8000 }).catch(() => false)) await start.click();
  await page.waitForURL(/\/programs\/[^/]+$|\/training/, { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const planText = await rootText(page);
  await page.screenshot({ path: path.join(DIR, 'shots', 'before-saved.png') });
  await page.goto(U('training'));
  await ready(page);
  const training = (await rootText(page)).replace(/\s+/g, ' ').slice(0, 400);
  await page.screenshot({ path: path.join(DIR, 'shots', 'before-training.png') });
  const before = await build(page);
  const c = await counts(page, 'before');
  const weekRows = await weekLabels(page);
  const state = { url: APP.href, createdAt: new Date().toISOString(), build: before, plan: name, review, planText: planText.slice(0, 300), training, weekRows, ...c };
  assert(c.plans.length === 1 && c.plans[0].status === 'active', `plan not active: ${JSON.stringify(c.plans)}`);
  assert(c.schedule.length > 0, 'no scheduled workouts');
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
  console.log(`  saved on ${before}: "${name}", review ${review.join(', ')}, plans ${JSON.stringify(c.plans)}, rows ${JSON.stringify(c.rows)}, ${c.schedule.length} scheduled`);
  console.log(`  week: ${weekRows.join(' | ').slice(0, 300)}`);
  await ctx.close();
}

async function verify() {
  console.log(`▸ Reopening the 1.5.1 profile (build ${saved.build}, plan "${saved.plan}")`);
  const { ctx, page } = await launch();
  await page.goto(U(''));
  await ready(page);
  if (LOCAL) {
    await page.evaluate(async () => {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    });
    await page.goto(U(''));
    await ready(page);
    await check('the local build opens the copied 1.5.1 data (update prompt not rehearsed)', async () => {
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
  await check('every row is still there, and the plan is still active', async () => {
    assert(JSON.stringify(c.rows) === JSON.stringify(saved.rows), `before ${JSON.stringify(saved.rows)}, after ${JSON.stringify(c.rows)}`);
    assert(JSON.stringify(c.plans) === JSON.stringify(saved.plans), `plans before ${JSON.stringify(saved.plans)}, after ${JSON.stringify(c.plans)}`);
    return `${JSON.stringify(c.rows)}; ${c.plans.map((p) => `${p.name} (${p.status})`).join(', ')}`;
  });
  await check('every planned day keeps its date, workout and status', async () => {
    const today = new Date().toISOString().slice(0, 10);
    // Days before today may have been marked missed or completed since; compare from today on.
    const fut = (s) => s.filter((r) => r.slice(0, 10) >= today);
    const a = fut(saved.schedule);
    const b = fut(c.schedule);
    const lost = a.filter((r) => !b.includes(r));
    const added = b.filter((r) => !a.includes(r));
    assert(!lost.length && !added.length, `lost ${lost.slice(0, 5).join(' | ')}; added ${added.slice(0, 5).join(' | ')}`);
    return `${a.length} rows from today on, identical`;
  });
  await check('Training shows the same week', async () => {
    const now = await weekLabels(page);
    await page.screenshot({ path: path.join(DIR, 'shots', 'after-training.png') });
    const today = new Date().toISOString().slice(0, 10);
    const was = saved.weekRows.map((l) => steady(l, today));
    let same = now.filter((l) => was.includes(steady(l, today)));
    // Recorded in an earlier calendar week (the profile was made days before this deploy): the
    // dates can't match, so compare each weekday's workout instead ("Wednesday: Lower"), with
    // "today" and a day's state left out. Every weekday shown in both must have the same workout.
    const weekday = (l) => l.replace(/^(\w+day), [A-Z][a-z]{2} \d{1,2}/, '$1').replace(/, (today|done|missed|moved|skipped)$/, '');
    const shared = now.map(weekday).filter((l) => saved.weekRows.map(weekday).some((w) => w.split(':')[0] === l.split(':')[0]));
    if (!same.length && saved.weekRows.every((l) => !now.includes(l))) same = shared.filter((l) => saved.weekRows.map(weekday).includes(l));
    const clash = shared.filter((l) => !saved.weekRows.map(weekday).includes(l));
    assert(now.length > 0 && !clash.length && same.length >= Math.min(now.length, saved.weekRows.length) - 1, `before ${saved.weekRows.join(' | ')}; after ${now.join(' | ')}${clash.length ? `; different workout on ${clash.join(', ')}` : ''}`);
    const moved = saved.weekRows.filter((l) => !now.includes(l)).length;
    const byWeekday = saved.weekRows.every((l) => !now.includes(steady(l, today)) && !now.some((n) => steady(n, today) === steady(l, today)));
    return `${now.join(', ').slice(0, 200)}${byWeekday ? ` (saved ${saved.createdAt.slice(0, 10)}, an earlier week: compared by weekday, ${same.length} match)` : moved ? ` (${moved} row(s) differ only in "today" or a past day's state, saved ${saved.createdAt.slice(0, 10)})` : ''}`;
  });
  await ctx.close();
  fs.writeFileSync(path.join(DIR, LOCAL ? 'report-local.json' : 'report.json'), JSON.stringify({ url: APP.href, verifiedAt: new Date().toISOString(), environment: 'Chromium iPhone 13 emulation (not Safari, not a physical phone)', ...(LOCAL ? { rehearsal: `local build ${LOCAL}, service workers blocked` } : {}), before: saved, after: c, checks }, null, 2));
  const failed = checks.filter((x) => !x.ok).length;
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll plan upgrade checks passed');
  process.exit(failed ? 1 : 0);
}

(CREATE ? create() : verify()).catch((e) => {
  console.error(e);
  process.exit(1);
});
