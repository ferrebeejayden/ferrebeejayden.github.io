/**
 * Workout completion and achievements in the PWA (Forge 1.4). Chromium emulation with iPhone 13
 * (390×844) and Pixel 7 (412×915) profiles at device pixel ratio 2: not Safari and not a real
 * phone. Saves JPEGs to docs/screenshots/phase10/completion/ and …/achievements/.
 *
 *   EXPO_PUBLIC_SOCIAL_STUB=1 node scripts/build-pwa.mjs --base /forge --out dist && node e2e/completion-shots.cjs [dist]
 *   node e2e/completion-shots.cjs perf --build before=<dist> --build after=<dist> [--runs 3] [--cpu 4]
 *
 * Shots: the page clock is set to Tuesday 8 December 2026, 10:00 in London (Playwright clock;
 * it runs at real speed from there) and four weeks of demo history are restored through
 * Settings → Data (e2e/seed.cjs). That history leaves the overall level 55 XP short of the next
 * one, so today's planned workout (Lower A), logged through the app, levels up. Per look
 * (System, picked in Settings → Appearance; and the default dark look, Graphite) and size:
 *
 *  - the active workout with the live record marker (a heavier last squat set);
 *  - the level-up celebration over the summary; it closes on its own within 1.5 s (390), the
 *    summary scrolls while it shows (390), and Finish and save works while it shows (412);
 *  - the summary and its progression section; the share sheet with "Include progression";
 *  - the achievements screen, its collection, an earned achievement's detail (pin, then the
 *    share card);
 *  - everything switched off in Settings → Progression: the summary without progression, and
 *    the achievements notice;
 *  - with reduced motion (390, default look): no celebration at all, the section still lists
 *    the level-up.
 * Every page is checked for console errors.
 *
 * perf: the time from pressing a set's tick to the next frame with the set shown as done, on a
 * three-year history (Pixel 7 profile, CPU throttled), for two or more builds side by side:
 * logging must not get slower. Also the long tasks in the 1.5 s after each tick (whatever
 * re-renders behind the workout: the app opens on Home first, as in use), and in the 3 s after
 * the workout screen opens (when the live record marker reads its history).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { serve, newContext, newPage, seed, go } = require('./lib.cjs');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const PERF = argv[0] === 'perf';
const DIST = !PERF && argv[0] ? path.resolve(argv[0]) : path.join(ROOT, 'dist');
const OUT_C = process.env.OUT_COMPLETION || path.join(ROOT, 'docs/screenshots/phase10/completion');
const OUT_A = process.env.OUT_ACHIEVEMENTS || path.join(ROOT, 'docs/screenshots/phase10/achievements');
const PORT = Number(process.env.PORT || 4630);
/** Tuesday 8 December 2026, 10:00 in London (GMT). */
const NOW = Date.parse('2026-12-08T10:00:00Z');
const HISTORY = { now: NOW, weeks: 4, seed: 42 };
/** [file suffix, viewport key] */
const SIZES = [
  ['390', 'iphone13'],
  ['412', 'pixel7'],
];
const LOOKS = ['system', 'graphite'];

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const settle = (page, ms = 400) => page.waitForTimeout(ms);
const realErrors = (errors) => errors.filter((e) => !/favicon|Failed to load resource/.test(e));

async function shot(page, dir, name) {
  await settle(page, 350);
  await page.screenshot({ path: path.join(dir, `${name}.jpg`), type: 'jpeg', quality: 82 });
}

const scrollTop = (page) =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) if (el.scrollTop) el.scrollTop = 0;
  });

/** Scrolls a heading (exact text) to the top of the screen, below the header. */
const toHeading = (page, text) =>
  page.evaluate((t) => {
    // innerText follows text-transform: panel titles read in capitals.
    const el = [...document.querySelectorAll('#root [role="heading"]')].find((e) => e.innerText.trim().toLowerCase() === t.toLowerCase() && e.getBoundingClientRect().height > 0);
    if (!el) return false;
    el.scrollIntoView({ block: 'start' });
    let p = el.parentElement;
    while (p && !(p.scrollHeight > p.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
    if (p) p.scrollTop -= 96;
    return true;
  }, text);

/** Whether a visible heading reads `text` (any case). */
const hasHeading = (page, text) =>
  page.evaluate((t) => [...document.querySelectorAll('#root [role="heading"]')].some((e) => e.innerText.trim().toLowerCase() === t.toLowerCase() && e.getBoundingClientRect().height > 0), text);

/** The scroll offset of the main scroll view (the tallest scrollable element). */
const mainScroll = (page) =>
  page.evaluate(() => {
    let best = null;
    for (const el of document.querySelectorAll('#root *')) {
      if (el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY) && (!best || el.clientHeight > best.clientHeight)) best = el;
    }
    return best ? best.scrollTop : -1;
  });

async function pickSystem(page, server) {
  await go(page, server, 'settings/appearance');
  await page.getByRole('switch', { name: 'Match device' }).click();
  await settle(page, 300);
  await scrollTop(page);
  await page.getByRole('radio', { name: /^System\./ }).click();
  await settle(page, 900);
  return (await page.getByRole('radio', { name: /^System\./ }).getAttribute('aria-checked')) === 'true';
}

/**
 * Watches for the level-up celebration (its Continue button) from now on, across the in-app
 * navigation to the summary: when it appeared and when it went, in page time.
 */
const watchOverlay = (page) =>
  page.evaluate(() => {
    const w = (window.__overlay = { shown: null, hidden: null, polls: 0 });
    const find = () => [...document.querySelectorAll('[role="button"]')].some((b) => b.innerText.trim() === 'Continue' && b.getBoundingClientRect().height > 0);
    const tick = () => {
      const on = find();
      const t = performance.now();
      if (on && w.shown == null) w.shown = t;
      if (!on && w.shown != null && w.hidden == null) w.hidden = t;
      w.polls++;
      if (w.hidden == null) setTimeout(tick, 20);
    };
    tick();
  });
const overlayState = (page) => page.evaluate(() => window.__overlay);

/** Ticks every unticked set on the workout screen (the defaults fill empty fields). */
async function tickAll(page) {
  for (let i = 0; i < 40; i++) {
    const box = page.getByRole('checkbox', { name: /^Complete / }).first();
    if (!(await box.count())) return i;
    await box.scrollIntoViewIfNeeded();
    await box.click();
    await settle(page, 120);
  }
  return 40;
}

/** Logs today's planned workout through the app, with a heavier last squat set. Returns the saved session id. */
async function logWorkout(page, server, tag) {
  await go(page, server, 'training');
  await settle(page, 1200); // the catch-up stores the levels already reached, silently
  await page.getByRole('button', { name: 'Start workout', exact: true }).first().click();
  await page.waitForURL(/\/workout/, { timeout: 15000 });
  await settle(page, 900);
  // A clear weight record on the last squat set, so the live marker has something to show.
  const squat = page.getByLabel(/^Set 3 weight in kg$/).first();
  await squat.scrollIntoViewIfNeeded();
  await squat.fill('110');
  await page.getByLabel(/^Set 3 reps$/).first().fill('5');
  const ticked = await tickAll(page);
  check(`${tag}: every planned set ticked`, ticked >= 9, `${ticked} sets`);
  const marker = page.getByRole('button', { name: /^Set 3, done, Weight PR/ }).first();
  const hasMarker = await marker.count();
  check(`${tag}: live record marker on the heavier squat set`, hasMarker > 0);
  if (hasMarker) await marker.scrollIntoViewIfNeeded();
  return hasMarker > 0;
}

async function finishWorkout(page) {
  // About 50 minutes of training (the page clock jumps; it keeps running from there).
  await page.clock.setSystemTime(NOW + 52 * 60_000);
  await page.getByRole('button', { name: 'Finish', exact: true }).first().click();
  const confirm = page.getByRole('button', { name: /^(Finish workout|Log \d+ and finish)$/ }).first();
  await confirm.waitFor({ timeout: 10000 });
  await watchOverlay(page);
  await confirm.click();
  await page.waitForURL(/\/workout\/summary/, { timeout: 30000 });
  await page.getByRole('button', { name: 'Finish and save', exact: true }).waitFor({ timeout: 20000 });
  return new URL(page.url()).searchParams.get('id');
}

async function setSwitches(page, server, on) {
  await go(page, server, 'settings/progression');
  for (const name of ['Level and XP', 'Attributes', 'Exercise mastery', 'Achievements', 'Level-up animations']) {
    const sw = page.getByRole('switch', { name, exact: true });
    if (((await sw.getAttribute('aria-checked')) === 'true') !== on) await sw.click();
    await settle(page, 150);
  }
}

async function runShots(browser, server, look, w, vp) {
  const tag = `${look} ${w}`;
  const main = w === '390';
  const ctx = await newContext(browser, vp, { dpr: 2, colorScheme: 'dark' });
  await ctx.clock.install({ time: NOW });
  const { page, errors } = await newPage(ctx, vp);
  await seed(page, server, HISTORY);
  if (look === 'system') check(`${tag}: System look selected`, await pickSystem(page, server));

  // ── Active workout, live record marker ──
  const marker = await logWorkout(page, server, tag);
  if (marker) await shot(page, OUT_C, `workout-record-marker-${look}-${w}`);

  // ── Save, then the celebration over the summary ──
  const id = await finishWorkout(page);
  check(`${tag}: workout saved before the summary (session id in the summary URL)`, !!id, id || '');
  await page.waitForFunction(() => window.__overlay && window.__overlay.shown != null, null, { timeout: 4000 }).catch(() => {});
  const shown = await overlayState(page);
  check(`${tag}: level-up celebration appears after the save`, shown.shown != null);
  // Past its 220 ms entrance.
  await page.waitForFunction(() => performance.now() - window.__overlay.shown > 300, null, { timeout: 2000 }).catch(() => {});
  await page.screenshot({ path: path.join(OUT_C, `levelup-overlay-${look}-${w}.jpg`), type: 'jpeg', quality: 82 });
  if (main) {
    // Scrolling keeps working while it shows (a wheel over the summary, outside the panel).
    const before = await mainScroll(page);
    await page.mouse.move(vp === 'iphone13' ? 195 : 206, 150);
    await page.mouse.wheel(0, 500);
    await settle(page, 200);
    const after = await mainScroll(page);
    const during = await overlayState(page);
    check(`${tag}: the summary scrolls while the celebration shows`, after > before && during.hidden == null, `${before} → ${after}`);
    await page.waitForFunction(() => window.__overlay.hidden != null, null, { timeout: 4000 }).catch(() => {});
    const o = await overlayState(page);
    const ms = o.hidden != null && o.shown != null ? Math.round(o.hidden - o.shown) : null;
    check(`${tag}: the celebration closes on its own within 1.5 s`, ms != null && ms <= 1500, `${ms} ms on screen`);
    await scrollTop(page);
    await shot(page, OUT_C, `summary-${look}-${w}`);
    await toHeading(page, 'Progression');
    await shot(page, OUT_C, `summary-progression-${look}-${w}`);
    const text = await page.evaluate(() => document.body.innerText);
    check(`${tag}: the section shows the level before → after`, /Level 7 → 8/.test(text));
    check(`${tag}: the section shows XP by source`, /Training day/.test(text) && /Working sets/.test(text));
    check(`${tag}: the levels disclaimer is there`, /not a (medical|fitness|health)|assessment/i.test(text));
    await page.mouse.wheel(0, 600);
    await shot(page, OUT_C, `summary-progression-more-${look}-${w}`);
  } else {
    // Finish and save works while it shows: nothing to dismiss first.
    const o = await overlayState(page);
    const visible = o.shown != null && o.hidden == null;
    await page.getByRole('button', { name: 'Finish and save', exact: true }).click();
    const left = await page
      .waitForURL(/\/training/, { timeout: 3000 })
      .then(() => true)
      .catch(() => false);
    check(`${tag}: Finish and save works while the celebration shows`, visible && left, visible ? '' : 'the celebration had already closed');
    // Back to the summary (from history): the celebration does not play again.
    await go(page, server, `workout/summary?id=${id}`);
    await watchOverlay(page);
    await settle(page, 1800);
    check(`${tag}: the celebration plays once (not again on reopening)`, (await overlayState(page)).shown == null);
    await shot(page, OUT_C, `summary-${look}-${w}`);
    await toHeading(page, 'Progression');
    await shot(page, OUT_C, `summary-progression-${look}-${w}`);
  }

  // ── Share sheet: Include progression, off until chosen ──
  await page.getByRole('button', { name: 'Share', exact: true }).first().click();
  const include = page.getByRole('switch', { name: 'Include progression', exact: true });
  await include.waitFor({ timeout: 8000 });
  check(`${tag}: Include progression is off by default`, (await include.getAttribute('aria-checked')) === 'false');
  await include.click();
  await settle(page, 600);
  const preview = await page.getByRole('img', { name: /^Preview of the image/ }).first().getAttribute('aria-label');
  check(`${tag}: the card then shows level and XP gained`, /Level 8 · \+\d+ XP/.test(preview || ''), (preview || '').slice(0, 120));
  check(`${tag}: no body weight on the card`, !/Body weight|kg body/i.test(preview || ''));
  await shot(page, OUT_C, `share-progression-${look}-${w}`);
  await page.getByRole('button', { name: 'Close', exact: true }).first().click();
  await settle(page, 400);

  // ── Achievements ──
  await go(page, server, 'settings/progression');
  const row = page.getByRole('button', { name: 'Achievements', exact: true }).first();
  check(`${tag}: Settings → Progression links to the achievements`, (await row.count()) > 0);
  await row.click();
  await page.waitForURL(/\/progress\/achievements/, { timeout: 10000 });
  await settle(page, 900);
  const subtitle = await page.getByText(/of \d+ earned · a permanent collection/).first().innerText();
  check(`${tag}: achievements screen shows the collection count`, /^\d+ of \d+ earned/.test(subtitle), subtitle);
  await shot(page, OUT_A, `achievements-${look}-${w}`);
  await toHeading(page, 'Collection');
  await shot(page, OUT_A, `achievements-collection-${look}-${w}`);
  // An earned achievement's detail: pin it, then its share card.
  await scrollTop(page);
  const earned = page.getByRole('button', { name: /^First workout, Tier 1 of 5/ }).first();
  await earned.scrollIntoViewIfNeeded();
  await earned.click();
  await page.getByRole('button', { name: /^(Pin|Unpin)$/ }).first().waitFor({ timeout: 8000 });
  await page.getByRole('button', { name: 'Pin', exact: true }).first().click();
  await settle(page, 500);
  check(`${tag}: pinning an earned achievement`, (await page.getByRole('button', { name: 'Unpin', exact: true }).count()) > 0);
  await shot(page, OUT_A, `achievement-detail-${look}-${w}`);
  await page.getByRole('button', { name: 'Share', exact: true }).last().click();
  await page.getByRole('img', { name: /^Preview of the image: Achievement: First workout/ }).first().waitFor({ timeout: 10000 });
  await settle(page, 600);
  await shot(page, OUT_A, `achievement-share-${look}-${w}`);
  const card = await page.getByRole('img', { name: /^Preview of the image/ }).first().getAttribute('aria-label');
  check(`${tag}: the achievement card has no health, body or food data`, !/\bweight\b|\bkg\b|kcal|calorie|protein|body fat|\bbmi\b|sleep score/i.test(card || ''), (card || '').slice(0, 100));
  await page.getByRole('button', { name: 'Close', exact: true }).first().click();
  await settle(page, 400);
  await go(page, server, 'progress/achievements');
  await shot(page, OUT_A, `achievements-pinned-${look}-${w}`);

  // ── Everything off: the summary as in 1.3, and the achievements notice ──
  await setSwitches(page, server, false);
  await go(page, server, `workout/summary?id=${id}`);
  await settle(page, 1200);
  const offText = await page.evaluate(() => document.body.innerText);
  check(`${tag}: with every switch off the summary has no progression`, !(await hasHeading(page, 'Progression')) && !/ XP\b/.test(offText) && !/Continue/.test(offText));
  await shot(page, OUT_C, `summary-off-${look}-${w}`);
  await page.getByRole('button', { name: 'Share', exact: true }).first().click();
  await settle(page, 500);
  check(`${tag}: no Include progression with every switch off`, (await page.getByRole('switch', { name: 'Include progression' }).count()) === 0);
  await page.getByRole('button', { name: 'Close', exact: true }).first().click();
  await go(page, server, 'progress/achievements');
  check(`${tag}: achievements off: a notice that links to Settings`, (await page.getByRole('button', { name: 'Open Settings → Progression' }).count()) > 0);
  await shot(page, OUT_A, `achievements-off-${look}-${w}`);
  await setSwitches(page, server, true);

  check(`${tag}: no console errors`, !realErrors(errors).length, realErrors(errors).slice(0, 3).join(' | '));
  await ctx.close();
}

async function runReducedMotion(browser, server, w, vp) {
  const tag = `reduced motion ${w}`;
  const ctx = await newContext(browser, vp, { dpr: 2, colorScheme: 'dark', reducedMotion: 'reduce' });
  await ctx.clock.install({ time: NOW });
  const { page, errors } = await newPage(ctx, vp);
  await seed(page, server, HISTORY);
  await logWorkout(page, server, tag);
  await finishWorkout(page);
  await settle(page, 2500);
  check(`${tag}: no celebration at all`, (await overlayState(page)).shown == null);
  await toHeading(page, 'Progression');
  const text = await page.evaluate(() => document.body.innerText);
  check(`${tag}: the section still shows the level-up`, (await hasHeading(page, 'Progression')) && /Level 7 → 8/.test(text) && /LEVEL UP/i.test(text));
  await shot(page, OUT_C, `summary-reduced-motion-${w}`);
  check(`${tag}: no console errors`, !realErrors(errors).length, realErrors(errors).slice(0, 3).join(' | '));
  await ctx.close();
}

// ───────────────────────── perf ─────────────────────────

const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : def;
};
const builds = () => {
  const out = [];
  for (let i = 0; i < argv.length; i++) if (argv[i] === '--build') {
    const [name, dir] = argv[i + 1].split('=');
    out.push({ name, dir: path.resolve(dir) });
  }
  return out;
};
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};

/** Ticks one set and returns ms from pointer down to the first frame showing it done. */
async function timedTick(page, box) {
  await box.scrollIntoViewIfNeeded();
  await settle(page, 250);
  await box.evaluate((el) => {
    const w = (window.__tick = { t0: null, t1: null });
    document.addEventListener('pointerdown', () => (w.t0 = performance.now()), { capture: true, once: true });
    const obs = new MutationObserver(() => {
      if (!/done\. Tap to undo$/.test(el.getAttribute('aria-label') || '')) return;
      obs.disconnect();
      requestAnimationFrame(() => (w.t1 = performance.now()));
    });
    obs.observe(el, { attributes: true, attributeFilter: ['aria-label'] });
  });
  await box.click();
  await page.waitForFunction(() => window.__tick.t1 != null, null, { timeout: 10000 });
  return page.evaluate(() => window.__tick.t1 - window.__tick.t0);
}

async function perfRun(browser, b, cpu) {
  const ctx = await newContext(browser, 'pixel7');
  const { page, errors } = await newPage(ctx, 'pixel7');
  await seed(page, b.server, { weeks: 156, seed: 7 });
  // As in use: the app opens on Home, which stays mounted behind Training and the workout.
  await go(page, b.server, '');
  await settle(page, 1500);
  await page.getByRole('tab', { name: 'Training' }).click();
  await page.getByRole('button', { name: 'Start workout', exact: true }).first().waitFor({ timeout: 30000 });
  await settle(page, 1000);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await page.evaluate(() => {
    window.__long = [];
    new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'longtask', buffered: false });
  });
  await page.getByRole('button', { name: 'Start workout', exact: true }).first().click();
  await page.waitForURL(/\/workout/, { timeout: 30000 });
  const t0 = Date.now();
  await page.getByRole('checkbox', { name: /^Complete / }).first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(Math.max(0, 3000 - (Date.now() - t0)));
  const long = await page.evaluate(() => window.__long);
  const ticks = [];
  // Main-thread work in the 1.5 s after each tick (whatever re-renders behind the workout).
  const after = [];
  for (let i = 0; i < 8; i++) {
    const box = page.getByRole('checkbox', { name: /^Complete / }).first();
    if (!(await box.count())) break;
    const n = await page.evaluate(() => window.__long.length);
    ticks.push(await timedTick(page, box));
    await page.waitForTimeout(1500);
    after.push(await page.evaluate((k) => window.__long.slice(k).reduce((a, x) => a + x, 0), n));
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await ctx.close();
  return { ticks, after, long, errors: realErrors(errors) };
}

async function perf() {
  const list = builds();
  if (list.length < 2) throw new Error('perf needs two builds: --build before=<dist> --build after=<dist>');
  const runs = Number(opt('runs', 3));
  const cpu = Number(opt('cpu', 4));
  const browser = await chromium.launch();
  let port = PORT + 10;
  for (const b of list) b.server = await serve(b.dir, { port: port++, base: '/forge/' });
  const data = Object.fromEntries(list.map((b) => [b.name, { ticks: [], after: [], long: [], errors: [] }]));
  try {
    for (let r = 0; r < runs; r++)
      for (const b of list) {
        const res = await perfRun(browser, b, cpu);
        data[b.name].ticks.push(...res.ticks);
        data[b.name].after.push(...res.after);
        data[b.name].long.push(res.long);
        data[b.name].errors.push(...res.errors);
        console.log(`${b.name} run ${r + 1}: ticks ${res.ticks.map((t) => Math.round(t)).join(', ')} ms; long-task ms after each ${res.after.map((t) => Math.round(t)).join(', ')}; long tasks after opening ${res.long.length} (${Math.round(res.long.reduce((a, x) => a + x, 0))} ms)`);
      }
  } finally {
    await browser.close();
    for (const b of list) await b.server.close();
  }
  console.log(`\nPixel 7 profile, CPU ${cpu}× slower, three-year history, ${runs} runs each (Chromium emulation, not a phone):`);
  console.log('| build | tick → done frame, median [min–max] | long-task ms in the 1.5 s after a tick, median [max] | long tasks in the 3 s after opening, median count / total ms |');
  console.log('|---|---|---|---|');
  for (const b of list) {
    const d = data[b.name];
    const counts = d.long.map((l) => l.length);
    const totals = d.long.map((l) => l.reduce((a, x) => a + x, 0));
    console.log(`| ${b.name} | ${Math.round(median(d.ticks))} ms [${Math.round(Math.min(...d.ticks))}–${Math.round(Math.max(...d.ticks))}] (${d.ticks.length} ticks) | ${Math.round(median(d.after))} ms [${Math.round(Math.max(...d.after))}] | ${median(counts)} / ${Math.round(median(totals))} ms |`);
    if (d.errors.length) console.log(`  console errors in ${b.name}: ${d.errors.slice(0, 3).join(' | ')}`);
  }
}

// ───────────────────────── main ─────────────────────────

async function main() {
  if (PERF) return perf();
  fs.mkdirSync(OUT_C, { recursive: true });
  fs.mkdirSync(OUT_A, { recursive: true });
  const server = await serve(DIST, { port: PORT, base: '/forge/' });
  const browser = await chromium.launch();
  try {
    for (const [w, vp] of SIZES) for (const look of LOOKS) await runShots(browser, server, look, w, vp);
    await runReducedMotion(browser, server, '390', 'iphone13');
  } finally {
    await browser.close();
    await server.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
