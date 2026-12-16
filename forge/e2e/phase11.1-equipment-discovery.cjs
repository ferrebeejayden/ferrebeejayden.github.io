#!/usr/bin/env node
/**
 * Forge 1.5.1 stream C: specific equipment, per-workout places, comparing workout versions and
 * switching a version on an active plan. The built PWA driven through its UI in Chromium.
 *
 *   node scripts/build-pwa.mjs --base /forge --out <dist>
 *   node e2e/phase11.1-equipment-discovery.cjs <dist> [--before <1.5.0 dist>] [--out DIR] [--curate DIR]
 *        [--port 8440] [--library exercises.json] [--only builder,compare,switch,before]
 *
 *   --before   a 1.5.0 build: takes the "before" screenshots of the same screens.
 *   --curate   saves the key screenshots as JPEG q80 to DIR (the committed set).
 *   --library  optional [{ id, name, equipment }] dump of the exercise library, used to report each
 *              exercise's equipment kind. Without it the checks read the equipment from the
 *              exercise names ("Biceps Curl (Barbell)") plus the few barbell lifts named without it.
 *
 * Checks:
 *   builder  Plan builder at a gym without barbells: no barbell exercise in any workout; one
 *            workout moved to "Home dumbbells" gets only home equipment; a baseline run with
 *            barbells there does get barbell lifts (so the first check means something).
 *   compare  Compare Push versions by focus, save one as a personal workout.
 *   switch   Demo history with an active plan: switch Upper A to another version; future
 *            calendar days change, past days and History keep "Upper A".
 *   before   Screenshots of the same screens in 1.5.0.
 *
 * CHROMIUM EMULATION, NOT PHYSICAL DEVICES: "desktop" is headless Chromium at 1280×800 and
 * "iphone13" is headless Chromium with the iPhone 13 viewport and touch; neither is Safari.
 *
 * Clock: Monday 14 Dec 2026, 09:30, Europe/London (en-GB).
 */
'use strict';

process.env.TZ = 'Europe/London';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serve, newContext, go, seed } = require('./lib.cjs');

const argv = process.argv.slice(2);
const VALUED = new Set(['--out', '--before', '--curate', '--port', '--library', '--only']);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : def;
};
const DIST = argv.find((a, i) => !a.startsWith('--') && !VALUED.has(argv[i - 1]));
if (!DIST || !fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('usage: node e2e/phase11.1-equipment-discovery.cjs <dist> [--before <dist>] [--out DIR] [--curate DIR] [--port 8440] [--library file] [--only …]');
  process.exit(2);
}
const BEFORE = opt('before');
const OUT = path.resolve(opt('out', path.join(os.tmpdir(), 'forge-phase11.1-C')));
const CURATE = opt('curate') ? path.resolve(opt('curate')) : null;
const PORT = Number(opt('port', 8440));
const ONLY = opt('only') ? new Set(opt('only').split(',')) : null;
const LIBRARY = opt('library') ? new Map(JSON.parse(fs.readFileSync(opt('library'), 'utf8')).map((e) => [e.name, e.equipment])) : null;
fs.mkdirSync(OUT, { recursive: true });
if (CURATE) fs.mkdirSync(CURATE, { recursive: true });

const T0 = Date.parse('2026-12-14T09:30:00Z'); // Monday; Europe/London is on GMT in December
const WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const longDay = (key) => {
  const d = new Date(`${key}T12:00:00Z`);
  return `${WD_LONG[d.getUTCDay()]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
};
const shortDay = (key) => {
  const d = new Date(`${key}T12:00:00Z`);
  return `${WD[d.getUTCDay()]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

// ───────────────────────────── equipment from names ─────────────────────────────

/** Barbell lifts whose library name doesn't say "(Barbell)". */
const BARBELL_NAMES = new Set(['Split Jerk', 'Push Jerk', 'Power Jerk', 'Clean Pull', 'Snatch Pull', 'Snatch Balance', 'Zercher Carry']);
const SUFFIX = (name) => (/\(([^)]+)\)\s*$/.exec(name) || [])[1] || null;
const equipmentOf = (name) => {
  if (LIBRARY && LIBRARY.has(name)) return LIBRARY.get(name);
  if (BARBELL_NAMES.has(name)) return 'barbell';
  const s = SUFFIX(name);
  const map = {
    Barbell: 'barbell',
    Dumbbell: 'dumbbell',
    Cable: 'cable',
    Machine: 'machine_selectorized',
    'Plate-Loaded': 'machine_plate',
    'Smith Machine': 'smith_machine',
    'Hammer Strength': 'hammer_strength',
    MTS: 'mts',
    'EZ Bar': 'ez_bar',
    'Trap Bar': 'trap_bar',
    Kettlebell: 'kettlebell',
    'Double Kettlebell': 'kettlebell',
    Band: 'band',
    'Band-Assisted': 'band',
    'Band-Resisted': 'band',
    Assisted: 'assisted_machine',
    Landmine: 'landmine',
    Bodyweight: 'bodyweight',
    Weighted: 'bodyweight',
  };
  return (s && map[s]) || 'bodyweight or other';
};
/** What "Home dumbbells" has (PLACE_EQUIPMENT.home_dumbbell in src/core/training/planResolve.ts). */
const HOME = new Set(['dumbbell', 'kettlebell', 'band', 'bodyweight', 'bodyweight or other']);
const HOME_LABELS = new Set(['Dumbbell', 'Kettlebell', 'Resistance band', 'Bodyweight']);

// ───────────────────────────── helpers ─────────────────────────────

let browser;
let server;
const report = { build: DIST, before: BEFORE ?? null, clock: '2026-12-14T09:30 Europe/London', devices: 'Chromium emulation (desktop 1280×800, iPhone 13 viewport)', checks: [] };
const shots = [];

const btn = (page, name) => page.getByRole('button', { name, exact: true });
const vis = (loc) => loc.filter({ visible: true }).and(loc.page().locator(':not([inert] *)')).first();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const appReady = (page) => page.waitForFunction(() => typeof window.__forgePersist === 'function', null, { timeout: 45_000 });
const animationsDone = (page) => page.waitForFunction(() => !document.getAnimations().some((a) => a.playState === 'running'), null, { timeout: 5000 }).catch(() => {});
async function open(page, srv, route) {
  await go(page, srv, route);
  await appReady(page);
}
async function text(page, re, timeout = 20_000) {
  const loc = vis(page.getByText(re));
  await loc.waitFor({ timeout });
  return (await loc.innerText()).trim();
}
async function waitSaved(page) {
  await page.waitForTimeout(250);
  await page.waitForFunction(() => {
    const p = window.__forgePersist && window.__forgePersist();
    return !!p && (p.status === 'saved' || p.status === 'idle');
  });
}
const sheetOf = (page, title) =>
  page
    .locator('[aria-modal="true"]')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    .last();

class Check {
  constructor(name, device) {
    this.name = name;
    this.device = device;
    this.asserted = [];
    this.notes = [];
    this.errors = [];
    this.ctx = null;
  }
  ok(cond, what, detail) {
    const d = detail === undefined ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
    if (!cond) throw new Error(`${what}${d ? ` (got${d.slice(1)})` : ''}`);
    this.asserted.push(`${what}${d}`);
  }
  note(s) {
    this.notes.push(s);
  }
  async open(device = this.device) {
    this.ctx = await newContext(browser, device, { colorScheme: 'dark', dpr: 1 });
    this.ctx.setDefaultTimeout(20_000);
    await this.ctx.clock.install({ time: T0 });
    const page = await this.ctx.newPage();
    page.on('pageerror', (e) => this.errors.push(String(e.message || e).slice(0, 200)));
    return page;
  }
  async shot(page, name, { curate = false } = {}) {
    await animationsDone(page);
    await page.waitForTimeout(250);
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file });
    shots.push(file);
    if (CURATE && curate) await page.screenshot({ path: path.join(CURATE, `${name}.jpg`), type: 'jpeg', quality: 80 });
  }
}

async function run(name, device, fn) {
  if (ONLY && ![...ONLY].some((o) => name === o || name.startsWith(`${o}-`))) return;
  const c = new Check(name, device);
  const t = Date.now();
  console.log(`\n[${device}] ${name}`);
  let error = null;
  try {
    await fn(c);
  } catch (e) {
    error = String(e && e.message ? e.message : e).split('\n')[0];
    console.log(
      `  ✗ ${String(e && e.stack ? e.stack : e)
        .split('\n')
        .slice(0, 8)
        .join(' | ')}`,
    );
    for (const p of c.ctx ? c.ctx.pages() : []) {
      await p.screenshot({ path: path.join(OUT, `${name}-FAILED.png`) }).catch(() => {});
      fs.writeFileSync(path.join(OUT, `${name}-FAILED.txt`), await p.evaluate(() => `${location.pathname}${location.search}\n\n${document.body.innerText}`).catch(() => ''));
    }
  }
  if (c.ctx) await c.ctx.close().catch(() => {});
  for (const a of c.asserted) console.log(`  ✓ ${a}`);
  for (const n of c.notes) console.log(`  · ${n}`);
  const seconds = Math.round((Date.now() - t) / 100) / 10;
  console.log(`  ${error ? 'FAIL' : 'PASS'} (${seconds} s)`);
  report.checks.push({ name, device, result: error ? 'fail' : 'pass', seconds, asserted: c.asserted, notes: c.notes, error, pageErrors: [...new Set(c.errors)].slice(0, 10) });
}

// ───────────────────────────── plan builder ─────────────────────────────

const builderStep = async (page) => (await text(page, /^Step \d+ of \d+ · /i)).replace(/\s+/g, ' ');
async function builderNext(page, name = 'Next') {
  const before = await builderStep(page);
  await btn(page, name).filter({ visible: true }).and(page.locator(':not([inert] *)')).first().click();
  await page.waitForFunction(
    (b) => {
      const el = [...document.querySelectorAll('#root *')].find((e) => e.children.length === 0 && /^Step \d+ of \d+ · /i.test(e.textContent || '') && !e.closest('[inert]'));
      return el && el.textContent.replace(/\s+/g, ' ') !== b;
    },
    before,
    { timeout: 15_000 },
  );
  await animationsDone(page);
}
/** Recommended plan, 4 fixed weekdays, build muscle, intermediate, full gym; stops on the equipment step. */
async function builderToEquipment(c, page, srv) {
  await open(page, srv, 'plans/build');
  await vis(page.getByRole('radio', { name: /^Recommended for me\./ })).click();
  await builderNext(page);
  await vis(btn(page, '4 days a week')).click();
  await vis(page.getByRole('tab', { name: 'Fixed weekdays', exact: true })).click();
  await builderNext(page);
  await vis(page.getByRole('radio', { name: /^Build muscle\b/ })).click();
  await vis(page.getByRole('tab', { name: 'Intermediate', exact: true })).click();
  await builderNext(page);
  await vis(page.getByRole('radio', { name: /^Full gym\b/ })).click();
  const step = await builderStep(page);
  c.ok(/· Equipment$/i.test(step), 'Builder: recommended, 4 fixed weekdays, build muscle, intermediate, full gym', step);
}
async function slotRows(page) {
  const loc = page.getByRole('button', { name: /\. (Change|Choose) a? ?version$/ });
  await vis(loc).waitFor();
  const labels = await loc.evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label')));
  return labels.map((label) => {
    const m = /^(.+?): (.*)\. (Change version|Choose a version)$/.exec(label);
    return { name: m[1], sub: m[2], label };
  });
}
async function reviewSessions(page) {
  // The builder's last step ends with "Activate training plan" and "Save as draft" (1.5.1);
  // "Save training plan" was the 1.5.0 button.
  await vis(btn(page, 'Save as draft')).waitFor();
  const labels = await page
    .getByRole('button', { name: /^Rename |\. Edit$/ })
    .evaluateAll((els) => els.filter((e) => !e.closest('[inert]') && e.getBoundingClientRect().width > 0).map((e) => e.getAttribute('aria-label')));
  const out = [];
  for (const l of labels) {
    if (/^Rename /.test(l)) out.push({ name: l.slice(7), exercises: [] });
    else if (out.length) out[out.length - 1].exercises.push(l.replace(/\. Edit$/, '').split(', ')[0]);
  }
  return out;
}
/** From the equipment step to the review; `onSlots(page)` runs on "Your workouts". */
async function builderFinish(page, onSlots) {
  await builderNext(page); // focus
  await builderNext(page); // volume and extras
  await builderNext(page); // split
  await builderNext(page, 'Choose workouts');
  if (onSlots) await onSlots(page);
  await builderNext(page, 'Review plan');
  return reviewSessions(page);
}

// ───────────────────────────── main ─────────────────────────────

(async () => {
  browser = await chromium.launch();
  server = await serve(path.resolve(DIST), { port: PORT, base: '/forge/' });

  // ── Builder baseline: a full gym with barbells gets barbell lifts. ──
  await run('builder-baseline', 'desktop', async (c) => {
    const page = await c.open();
    await seed(page, server, { empty: true, now: T0 });
    await builderToEquipment(c, page, server);
    const chips = await page
      .getByLabel('Specific equipment', { exact: true })
      .getByRole('button')
      .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    c.ok(chips.length === 12 && chips.every((l) => /: there$/.test(l)), 'Full gym: 12 specific equipment chips, all ticked', chips.join(' / '));
    const sessions = await builderFinish(page);
    const barbell = sessions.flatMap((s) => s.exercises.filter((e) => equipmentOf(e) === 'barbell'));
    c.ok(barbell.length > 0, 'With barbells there, the recommended plan includes barbell lifts', barbell.join(', '));
  });

  // ── No barbells at this gym, and one workout trained at home with dumbbells. ──
  await run('builder-specific-equipment', 'desktop', async (c) => {
    const page = await c.open();
    await seed(page, server, { empty: true, now: T0 });
    await builderToEquipment(c, page, server);
    await vis(btn(page, 'Barbells: there')).click();
    await vis(btn(page, 'Barbells: not there')).waitFor();
    await text(page, /^Exercises that need the unticked one are left out/);
    c.ok(true, 'Unticking Barbells: the chip reads "Barbells: not there" and the hint says those exercises are left out');
    await c.shot(page, 'after-builder-no-barbells', { curate: true });
    let home = null;
    const sessions = await builderFinish(page, async (p) => {
      const slots = await slotRows(p);
      c.ok(slots.length === 4, 'Your workouts: four workouts', slots.map((s) => s.name).join(', '));
      home = slots[slots.length - 1].name;
      await vis(btn(p, `Where you train ${home}: with the rest of the plan. Change`)).click();
      const sh = sheetOf(p, `Where do you train ${home}?`);
      await sh.waitFor();
      await animationsDone(p);
      const options = await sh.getByRole('radio').evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') || e.textContent || '').replace(/^[^A-Za-z]+/, '')));
      c.ok(options.some((o) => /^With the rest of the plan/.test(o)) && options.some((o) => /^Home dumbbells/.test(o)), 'The pin opens "Where do you train …?" with the plan and home choices', options.join(' / '));
      await sh
        .getByRole('radio')
        .nth(options.findIndex((o) => /^Home dumbbells/.test(o)))
        .click();
      await sh.waitFor({ state: 'hidden' });
      await vis(btn(p, `Where you train ${home}: Home dumbbells. Change`)).waitFor();
      const row = (await slotRows(p)).find((s) => s.name === home);
      c.ok(/Trained at Home dumbbells/.test(row.label), `${home} now shows "Home dumbbells"`, row.label);
      await c.shot(p, 'after-builder-home-day', { curate: true });
    });
    const all = sessions.flatMap((s) => s.exercises.map((e) => ({ s: s.name, e, kind: equipmentOf(e) })));
    const barbell = all.filter((x) => x.kind === 'barbell');
    c.ok(sessions.length === 4 && all.length >= 16, 'Review: four workouts with exercises', sessions.map((s) => `${s.name} (${s.exercises.length})`).join(', '));
    c.ok(barbell.length === 0, 'No barbell exercise in any workout', `${all.length} exercises checked`);
    const h = sessions.find((s) => s.name === home);
    const away = h.exercises.filter((e) => !HOME.has(equipmentOf(e)));
    c.ok(!!h && away.length === 0, `${home}: every exercise uses home dumbbell equipment or bodyweight`, h.exercises.map((e) => `${e} [${equipmentOf(e)}]`).join(', '));
    const gymOnly = sessions.filter((s) => s.name !== home).flatMap((s) => s.exercises.filter((e) => !HOME.has(equipmentOf(e))));
    c.ok(gymOnly.length > 0, 'The other workouts still use the gym (cables, machines…)', gymOnly.slice(0, 6).join(', '));
    // One tap from the review to the swaps, which stay within the workout's place.
    // The same exercise can be in two workouts: take the swap button of the home workout's row.
    const first = h.exercises[0];
    const swaps = page
      .getByRole('button', { name: /^Swap / })
      .filter({ visible: true })
      .and(page.locator(':not([inert] *)'));
    const at = sessions.slice(0, sessions.indexOf(h)).reduce((n, s) => n + s.exercises.length, 0);
    c.ok((await swaps.nth(at).getAttribute('aria-label')) === `Swap ${first}`, `Each exercise row in the review has a swap button`, `${await swaps.count()} buttons`);
    await swaps.nth(at).click();
    const sw = sheetOf(page, `Swap ${first}`);
    await sw.waitFor();
    await animationsDone(page);
    const rows = await sw.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || '').filter((l) => /^[^,]+, [^,]/.test(l) && !/^About /.test(l)));
    const kit = rows.map((r) => r.split(', ')[1].split(' · ')[0]);
    c.ok(rows.length >= 2 && kit.every((k) => HOME_LABELS.has(k)), `Swap ${first} (one tap from the review) lists only home equipment`, rows.map((r) => r.split(' · ')[0]).join(' / '));
    await c.shot(page, 'after-plan-swap-home');
    await sw.getByRole('button', { name: 'Close', exact: true }).click();
  });

  // ── Compare Push versions and save one. ──
  await run('compare-and-save', 'desktop', async (c) => {
    const page = await c.open();
    await seed(page, server, { now: T0 });
    await open(page, server, 'plans/compare?kind=push');
    await text(page, 'Compare versions');
    const focus = await page
      .getByLabel('Focus', { exact: true })
      .getByRole('button')
      .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    c.ok(
      ['Chest', 'Shoulders', 'Triceps', 'Balanced'].every((f) => focus.some((l) => l.startsWith(`${f}: `))),
      'Push focus filters: chest, shoulders, triceps and balanced',
      focus.join(' / '),
    );
    const cards = async () => page.locator('[aria-label$=" version: "], [aria-label*=" version: "]').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.getAttribute('aria-label')));
    const all = await cards();
    c.ok(all.length >= 4, 'Version cards for every Push version', `${all.length}: ${all.slice(0, 6).join(' / ')}`);
    const first = vis(page.locator('[aria-label*=" version: "]'));
    const firstText = await first.innerText();
    c.ok(
      ['Focus', 'Main muscles', 'estimated', 'working sets', 'level', 'Equipment'].every((w) => firstText.includes(w)) && /Why it may suit you/i.test(firstText),
      'Each card shows focus, muscles, time, working sets, level, equipment, preview and why it may suit',
      firstText.split('\n').slice(0, 4).join(' | '),
    );
    for (const f of ['Shoulders', 'Triceps', 'Chest', 'Balanced']) {
      const chip = vis(page.getByLabel('Focus', { exact: true }).getByRole('button', { name: new RegExp(`^${f}: (\\d+)`) }));
      const n = Number(/: (\d+)/.exec(await chip.getAttribute('aria-label'))[1]);
      await chip.click();
      await page.waitForTimeout(250);
      const shown = await cards();
      c.ok(shown.length === n, `Focus "${f}" shows its ${n} version${n === 1 ? '' : 's'}`, shown.join(' / '));
      if (f === 'Shoulders') await c.shot(page, 'after-compare-push-shoulders', { curate: true });
    }
    await vis(page.getByLabel('Focus', { exact: true }).getByRole('button', { name: /^All: / })).click();
    const save = vis(page.getByRole('button', { name: /^Save .+ to My workouts$/ }));
    const label = await save.getAttribute('aria-label');
    const name = /^Save (.+) to My workouts$/.exec(label)[1];
    await save.click();
    await text(page, `${name} saved to My workouts`);
    const card = page.locator('[aria-label*=" version: "]').filter({ hasText: name }).first();
    await card.getByText('In My workouts', { exact: true }).waitFor();
    c.ok(true, `Saved "${name}": toast and an "In My workouts" badge on its card`);
    await c.shot(page, 'after-compare-saved', { curate: false });
    await waitSaved(page);
    await open(page, server, 'templates');
    await text(page, new RegExp(`^${esc(name)}$`));
    c.ok(true, `"${name}" is listed in My workouts`);
  });

  await run('compare-phone', 'iphone13', async (c) => {
    const page = await c.open();
    await seed(page, server, { empty: true, now: T0 });
    await open(page, server, 'plans/compare?kind=legs');
    await text(page, 'Compare versions');
    const w = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    c.ok(w <= 0, 'No horizontal page scroll on a phone (cards scroll inside their row)', `${w}px`);
    await c.shot(page, 'after-compare-legs-phone', { curate: true });
  });

  // ── Switch a version on the demo's active plan. ──
  await run('switch-version', 'desktop', async (c) => {
    const page = await c.open();
    const meta = await seed(page, server, {
      now: T0,
      extend: (b) => {
        for (const t of b.tables.workout_templates) if (t.name === 'Upper A') t.source_id = 'upper-a';
      },
    });
    c.ok(!!meta.programId, 'Demo history with an active plan', meta.programId);
    const today = '2026-12-14';
    const past = '2026-12-07';
    const future = '2026-12-21';
    // Before: the calendar and History.
    await open(page, server, 'training');
    const before = await dayCardText(page, future);
    c.ok(/Upper A/.test(before), `Before: ${shortDay(future)} has Upper A`, before);

    await open(page, server, `programs/${meta.programId}`);
    await vis(btn(page, 'Upper A')).click();
    const prev = sheetOf(page, 'Upper A');
    await prev.waitFor();
    await animationsDone(page);
    await c.shot(page, 'after-plan-preview', { curate: true });
    await prev.getByRole('button', { name: 'Switch version', exact: true }).click();
    const sh = sheetOf(page, 'Switch Upper A');
    await sh.waitFor();
    await animationsDone(page);
    const radios = await sh.getByRole('radio').evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') || e.textContent || '').replace(/^[^A-Za-z]+/, '')));
    c.ok(radios.length >= 2, 'Switch Upper A lists the other Upper versions', radios.join(' / '));
    // "Heavy" when offered (a clear change from the demo's Upper A), else the first premade version.
    const heavy = radios.findIndex((r) => /^Heavy: /.test(r));
    const i =
      heavy >= 0
        ? heavy
        : Math.max(
            0,
            radios.findIndex((r) => /^[A-Z][\w -]*: /.test(r)),
          );
    const vlabel = radios[i].split(':')[0];
    await sh.getByRole('radio').nth(i).click();
    await c.shot(page, 'after-switch-sheet', { curate: true });
    await sh.getByRole('button', { name: `Switch to ${vlabel}`, exact: true }).click();
    const t = await text(page, /^Upper A → .+ for the next \d+ workouts?/);
    c.ok(true, 'Toast with the number of workouts changed and Undo', t);
    const newName = `Upper A · ${vlabel}`;
    await vis(btn(page, newName)).waitFor();
    c.ok(true, `The plan's Workouts list shows "${newName}"`);
    await c.shot(page, 'after-switch-plan', { curate: false });
    await waitSaved(page);

    await open(page, server, 'training');
    const fut = await dayCardText(page, future);
    c.ok(fut.includes(newName), `Future day ${shortDay(future)} now has ${newName}`, fut);
    const tod = await dayCardText(page, today);
    c.ok(tod.includes(newName), `Today (${shortDay(today)}, not started) has ${newName}`, tod);
    const pst = await dayCardText(page, past);
    c.ok(/Upper A/.test(pst) && !pst.includes(newName), `Past day ${shortDay(past)} (completed) still shows Upper A`, pst);
    await c.shot(page, 'after-switch-past-day', { curate: false });

    await open(page, server, 'history');
    const hist = await page.evaluate(() => document.body.innerText);
    c.ok(/Upper A/.test(hist) && !hist.includes(newName), 'History still lists the logged "Upper A" workouts, none renamed', `${(hist.match(/Upper A/g) || []).length} mentions`);
  });

  // ── Before: the same screens in 1.5.0. ──
  if (BEFORE && (!ONLY || ONLY.has('before'))) {
    const old = await serve(path.resolve(BEFORE), { port: PORT + 1, base: '/forge/' });
    await run('before', 'desktop', async (c) => {
      const page = await c.open();
      await seed(page, old, { empty: true, now: T0 });
      await builderToEquipment(c, page, old);
      const chips = await page.getByLabel('Specific equipment', { exact: true }).count();
      c.ok(chips === 0, '1.5.0: the equipment step has no specific equipment', chips);
      await c.shot(page, 'before-builder-equipment', { curate: true });
      await builderNext(page);
      await builderNext(page);
      await builderNext(page);
      await builderNext(page, 'Choose workouts');
      const pins = await page.getByRole('button', { name: /^Where you train / }).count();
      c.ok(pins === 0, '1.5.0: no per-workout place on "Your workouts"', pins);
      await c.shot(page, 'before-builder-slots', { curate: true });
    });
    await run('before-plan', 'desktop', async (c) => {
      const page = await c.open();
      const meta = await seed(page, old, {
        now: T0,
        extend: (b) => {
          for (const t of b.tables.workout_templates) if (t.name === 'Upper A') t.source_id = 'upper-a';
        },
      });
      await open(page, old, 'plans/session/push-a');
      await text(page, /^\d+ versions of push$/i);
      c.ok((await page.getByRole('button', { name: /^Compare .* side by side$/ }).count()) === 0, '1.5.0: no "Compare" on a workout page');
      await c.shot(page, 'before-session-versions', { curate: true });
      await open(page, old, `programs/${meta.programId}`);
      await vis(btn(page, 'Upper A')).click();
      const prev = sheetOf(page, 'Upper A');
      await prev.waitFor();
      await animationsDone(page);
      c.ok((await prev.getByRole('button', { name: 'Switch version', exact: true }).count()) === 0, '1.5.0: the plan workout preview has no "Switch version"');
      await c.shot(page, 'before-plan-preview', { curate: true });
    });
    await old.close();
  }

  await server.close();
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'phase11.1-C.json'), JSON.stringify({ ...report, screenshots: shots.map((s) => path.relative(OUT, s)) }, null, 2));
  const failed = report.checks.filter((x) => x.result !== 'pass');
  console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed${failed.length ? `; failed: ${failed.map((f) => f.name).join(', ')}` : ''}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

/** The Training calendar's day sheet for `key`, as one line of text. */
async function dayCardText(page, key) {
  const cell = vis(page.getByRole('button', { name: new RegExp(`^${esc(longDay(key))}(,|$)`) }));
  const shown = await cell.waitFor({ state: 'visible', timeout: 4000 }).then(
    () => true,
    () => false,
  );
  if (!shown) {
    const more = page.getByRole('button', { name: /^(Show the whole month|Show the month calendar)$/ });
    if (await more.count()) await vis(more).click();
    await cell.waitFor({ timeout: 10_000 });
  }
  await cell.click();
  const sh = page
    .locator('[aria-modal="true"]')
    .filter({ has: page.getByRole('heading', { name: new RegExp(`${esc(shortDay(key))}$`) }) })
    .last();
  await sh.waitFor();
  await animationsDone(page);
  const t = (await sh.innerText()).replace(/\n+/g, ' | ');
  await sh.getByRole('button', { name: 'Close', exact: true }).click();
  await sh.waitFor({ state: 'hidden' });
  return t;
}
