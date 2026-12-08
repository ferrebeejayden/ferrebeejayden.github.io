#!/usr/bin/env node
/**
 * Rest-time games on the exported web build: checks and screenshots.
 *
 *   EXPO_PUBLIC_SOCIAL_STUB=1 node scripts/build-pwa.mjs --base /forge --out <dist>
 *   node e2e/games.cjs <dist> [--port 4640] [--shots docs/screenshots/phase10/games] [--viewports iphone13,pixel7]
 *
 * For each viewport (390 × 844 and 412 × 915 by default, device scale factor 2): seeds the demo
 * data, starts a workout, logs a set so the rest timer runs, and checks that
 *   1. "Play while resting" shows on the rest timer and opens the games over the workout;
 *   2. the rest timer keeps counting while Snake runs, and while it is paused;
 *   3. going back keeps the draft exactly (sets logged, typed values, scroll position) and the
 *      game in progress (paused Snake is still there on return);
 *   4. each game plays (Snake moves, Plate Merge slides, Memory turns cards, Reaction times a tap);
 *   5. when rest ends, the game screen shows "Rest over" with "Back to workout" without covering
 *      or stopping the game, and that button returns to the same workout;
 *   6. turning "Games while resting" off in Workout settings hides the entry.
 * Screenshots (JPEG) of each game mid-play and of the rest-over state go to --shots.
 * Chromium emulation only: nothing here says how it feels on a physical phone.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { VIEWPORTS, serve, newContext, newPage, go, seed } = require('./lib.cjs');

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      o[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    } else o._.push(a);
  }
  return o;
}

const settle = (page, ms = 350) => page.waitForTimeout(ms);

/** The visible element among matches (the workout stays mounted under the game screen). */
async function visible(loc) {
  const n = await loc.count();
  for (let i = n - 1; i >= 0; i--) if (await loc.nth(i).isVisible()) return loc.nth(i);
  return null;
}

/** Seconds left on the visible rest countdown (null when none is showing). */
async function restLeft(page) {
  const loc = await visible(page.getByRole('button', { name: /^Rest .*?\d+:\d\d\. .*(Pause|Resume|Restart) timer$/ }));
  if (!loc) return null;
  const label = (await loc.getAttribute('aria-label')) || '';
  const m = label.match(/(\d+):(\d\d)\./);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** What the workout shows: header progress, the first exercise's set 1 values, scroll offset. */
async function workoutSnapshot(page) {
  return page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const header = [...document.querySelectorAll('div')].find((d) => vis(d) && /^\d+:\d\d(:\d\d)? · \d+\/\d+ sets$/.test((d.innerText || '').trim()) && d.children.length === 0);
    const inputs = [...document.querySelectorAll('input')].filter(vis).map((i) => `${i.getAttribute('aria-label')}=${i.value}`);
    const scrollers = [...document.querySelectorAll('div')].filter((d) => vis(d) && d.scrollHeight > d.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(d).overflowY));
    const main = scrollers.sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    const ticked = [...document.querySelectorAll('[role="checkbox"]')].filter((c) => vis(c) && c.getAttribute('aria-checked') === 'true').length;
    return { sets: header ? header.innerText.split(' · ')[1] : null, inputs: inputs.slice(0, 12), ticked, scrollTop: main ? Math.round(main.scrollTop) : null };
  });
}

async function scrollWorkout(page, y) {
  await page.evaluate((top) => {
    const vis = (el) => el.getBoundingClientRect().height > 0;
    const scrollers = [...document.querySelectorAll('div')].filter((d) => vis(d) && d.scrollHeight > d.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(d).overflowY));
    const main = scrollers.sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    if (main) {
      main.scrollTop = top;
      main.dispatchEvent(new Event('scroll'));
    }
  }, y);
  await settle(page, 300);
}

/**
 * The snake body path (changes on every step). Only looks inside the board — the SVG that holds
 * the checkerboard path — so icons elsewhere on screen (the tablet sidebar) are never picked up.
 */
const snakePath = (page) =>
  page.evaluate(() => {
    const board = [...document.querySelectorAll('svg')].find(
      (s) => s.getBoundingClientRect().width > 0 && [...s.querySelectorAll('path')].some((p) => (p.getAttribute('d') || '').includes('h1v1')),
    );
    if (!board) return null;
    const ds = [...board.querySelectorAll('path')].map((p) => p.getAttribute('d') || '');
    return ds.find((d) => d.startsWith('M') && d.includes('L') && !d.includes('h1v1')) || null;
  });

async function run() {
  const a = args(process.argv.slice(2));
  const dist = a._[0];
  if (!dist) {
    console.error('usage: node e2e/games.cjs <dist> [--port 4640] [--shots docs/screenshots/phase10/games] [--viewports iphone13,pixel7]');
    process.exit(2);
  }
  const shots = path.resolve(a.shots || path.join(__dirname, '../docs/screenshots/phase10/games'));
  fs.mkdirSync(shots, { recursive: true });
  const vps = String(a.viewports || 'iphone13,pixel7').split(',');
  const server = await serve(dist, { port: Number(a.port || 4640), base: '/forge/' });
  const browser = await chromium.launch();
  const results = [];
  const check = (vp, ok, what, detail = '') => {
    results.push({ vp, ok: !!ok, what, detail });
    console.log(`${ok ? '  ✓' : '  ✗'} [${vp}] ${what}${detail ? ` — ${detail}` : ''}`);
  };
  try {
    for (const vp of vps) {
      const V = VIEWPORTS[vp];
      const tag = `${V.width}x${V.height}`;
      const shot = async (page, name) => {
        await settle(page, 250);
        await page.screenshot({ path: path.join(shots, `${tag}-${name}.jpg`), type: 'jpeg', quality: 82 });
      };
      console.log(`\n▸ ${V.label} (${tag}, Chromium emulation)`);
      const ctx = await newContext(browser, vp, { dpr: 2 });
      const { page, errors } = await newPage(ctx, vp);
      const meta = await seed(page, server);
      errors.length = 0;

      // ── Start a workout and log a set: the rest timer starts. ──
      await go(page, server, `/templates/${meta.templateIds.upperA}`);
      await page.getByRole('button', { name: 'Start workout', exact: true }).first().click();
      await page.getByRole('button', { name: 'Finish', exact: true }).waitFor({ timeout: 15000 });
      await settle(page, 600);
      await page
        .getByRole('button', { name: /^Complete (warm-up|set) \d+$/ })
        .first()
        .click();
      await settle(page, 700);
      await scrollWorkout(page, 220);
      const before = await workoutSnapshot(page);
      const rest0 = await restLeft(page);
      check(vp, rest0 && before.ticked >= 1, 'a set is logged and the rest timer runs', `${before.sets}, ${rest0} s left`);
      const entry = page.getByRole('button', { name: /^Play while resting/ });
      check(vp, await entry.isVisible(), '"Play while resting" shows on the rest timer');
      await shot(page, '01-workout-entry');

      // ── Open the games over the workout. ──
      await entry.click();
      await page.waitForURL(/\/workout\/games/, { timeout: 10000 });
      await page.getByText('Rest games', { exact: true }).waitFor({ timeout: 10000 });
      await settle(page, 500);
      check(vp, await page.getByText('Plate Merge', { exact: true }).isVisible(), 'the games list opens over the workout');
      await shot(page, '02-picker');

      // ── Snake: runs, the timer keeps counting; paused, the timer still counts. ──
      await page.getByRole('button', { name: /^Snake\./ }).click();
      await settle(page, 400);
      const p0 = await snakePath(page);
      const t0 = await restLeft(page);
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(700);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(900);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(600);
      // The on-screen pad (press-in) as well as the keys.
      await page.getByRole('button', { name: 'Left', exact: true }).click();
      await page.waitForTimeout(700);
      const p1 = await snakePath(page);
      const t1 = await restLeft(page);
      check(vp, p0 && p1 && p0 !== p1, 'Snake moves (arrow keys)');
      check(vp, t0 != null && t1 != null && t0 - t1 >= 2 && t0 - t1 <= 5, 'the rest timer keeps counting while Snake runs', `${t0} s → ${t1} s after ~3 s`);
      await shot(page, '03-snake');
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
      await settle(page, 200);
      const p2 = await snakePath(page);
      const t2 = await restLeft(page);
      await page.waitForTimeout(3000);
      const p3 = await snakePath(page);
      const t3 = await restLeft(page);
      check(vp, p2 === p3, 'paused Snake does no work (the board stays still)');
      check(vp, t2 != null && t3 != null && t2 - t3 >= 2 && t2 - t3 <= 4, 'the rest timer keeps counting while the game is paused', `${t2} s → ${t3} s after 3 s`);
      await shot(page, '04-snake-paused');

      // ── Back to the workout: the draft and the place in it are kept. ──
      await (await visible(page.getByRole('button', { name: 'Back to workout' }))).click();
      await page.getByRole('button', { name: 'Finish', exact: true }).waitFor({ timeout: 10000 });
      await settle(page, 600);
      const after = await workoutSnapshot(page);
      const same = after.sets === before.sets && after.ticked === before.ticked && JSON.stringify(after.inputs) === JSON.stringify(before.inputs);
      check(vp, same, 'back on the workout: sets, ticks and typed values unchanged', `${after.sets}, ${after.ticked} ticked`);
      check(vp, after.scrollTop != null && Math.abs(after.scrollTop - before.scrollTop) <= 2, 'the workout keeps its scroll position', `${before.scrollTop} → ${after.scrollTop}`);
      const rw = await restLeft(page);
      check(vp, rw != null && rw <= t3 && rw >= t3 - 3, 'the workout rest timer agrees with the game screen', `${rw} s`);

      // ── Return: the paused Snake game is still there. ──
      await page.getByRole('button', { name: /^Play while resting/ }).click();
      await page.waitForURL(/\/workout\/games/, { timeout: 10000 });
      await settle(page, 500);
      const resume = await visible(page.getByRole('button', { name: 'Resume', exact: true }));
      check(vp, resume && (await snakePath(page)) === p3, 'returning shows the same Snake game, paused');
      await resume.click();
      await page.waitForTimeout(600);
      check(vp, (await snakePath(page)) !== p3, 'Resume carries on');

      // ── Plate Merge. ──
      await page.getByRole('button', { name: 'All games', exact: true }).click();
      await settle(page);
      await page.getByRole('button', { name: /^Plate Merge\./ }).click();
      await settle(page, 400);
      const rack = async () => (await page.getByRole('img', { name: /^Plate rack\./ }).getAttribute('aria-label')) || '';
      const r0 = await rack();
      for (const k of ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowDown', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowDown']) {
        await page.keyboard.press(k);
        await page.waitForTimeout(140);
      }
      const r1 = await rack();
      const plates = (r1.match(/\d+(\.\d+)?/g) || []).length;
      check(vp, r0 !== r1 && plates > 2, 'Plate Merge slides and adds plates', `${plates} numbers on the rack`);
      await shot(page, '05-plate-merge');

      // ── Memory match. ──
      await page.getByRole('button', { name: 'All games', exact: true }).click();
      await settle(page);
      await page.getByRole('button', { name: /^Memory match\./ }).click();
      await settle(page, 400);
      for (const i of [1, 2, 5, 6, 9, 10]) {
        await page.getByRole('button', { name: new RegExp(`^Card ${i},`) }).click();
        await page.waitForTimeout(i % 2 ? 120 : 900);
      }
      await page.getByRole('button', { name: /^Card 13,/ }).click();
      await page.getByRole('button', { name: /^Card 14,/ }).click();
      await page.waitForTimeout(150);
      const up = await page.getByRole('button', { name: /^Card \d+, (?!face down)/ }).count();
      check(vp, up >= 2, 'Memory match turns cards', `${up} face up`);
      await shot(page, '06-memory');

      // ── Reaction. ──
      await page.getByRole('button', { name: 'All games', exact: true }).click();
      await settle(page);
      await page.getByRole('button', { name: /^Reaction\./ }).click();
      await settle(page, 400);
      await page.getByRole('button', { name: /^Tap to start/ }).click();
      await page.getByRole('button', { name: /^Tap!/ }).waitFor({ timeout: 6000 });
      await page.waitForTimeout(230);
      await page.getByRole('button', { name: /^Tap!/ }).click();
      await settle(page, 300);
      const res = await page.getByRole('button', { name: /^\d+ ms\./ }).getAttribute('aria-label');
      check(vp, /^\d+ ms\./.test(res || ''), 'Reaction times a tap', (res || '').split('.')[0]);
      await shot(page, '07-reaction');

      // ── Rest over (back on Plate Merge, mid-game). ──
      await page.getByRole('button', { name: 'All games', exact: true }).click();
      await settle(page);
      await page.getByRole('button', { name: /^Plate Merge\./ }).click();
      await settle(page, 300);
      for (let i = 0; i < 12 && ((await restLeft(page)) ?? 0) > 1; i++) {
        await page.getByRole('button', { name: 'Subtract 30 seconds' }).click();
        await page.waitForTimeout(120);
      }
      await page.getByText('Rest over', { exact: false }).first().waitFor({ timeout: 6000 });
      await settle(page, 500);
      const backBtn = await visible(page.getByRole('button', { name: 'Back to workout' }));
      const barBack = page.getByRole('button', { name: 'Back to workout', exact: true });
      check(vp, backBtn && (await barBack.count()) >= 2, '"Rest over — Back to workout" appears on the game screen');
      const rb = await rack();
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(150);
      check(vp, /\/workout\/games/.test(page.url()) && (await rack()) !== rb, 'rest over does not navigate or stop the game');
      await shot(page, '08-rest-over');
      // The rest bar's button (the last one; the header's is the first).
      await barBack.last().click();
      await page.getByRole('button', { name: 'Finish', exact: true }).waitFor({ timeout: 10000 });
      await settle(page, 600);
      const end = await workoutSnapshot(page);
      check(vp, end.sets === before.sets && end.ticked === before.ticked && JSON.stringify(end.inputs) === JSON.stringify(before.inputs), 'Back to workout returns to the same workout', `${end.sets}`);
      check(vp, await page.getByText(/Rest complete/).first().isVisible(), 'the workout shows the rest as complete');
      check(vp, !(await page.getByRole('button', { name: /^Play while resting/ }).count()), 'no "Play" once rest is over');
      await shot(page, '09-workout-after');

      // ── Settings: turning games off hides the entry. ──
      if (vp === vps[0]) {
        await go(page, server, '/settings/training');
        const sw = page.getByRole('switch', { name: 'Games while resting' });
        await sw.scrollIntoViewIfNeeded();
        check(vp, (await sw.getAttribute('aria-checked')) === 'true', 'Workout settings has "Games while resting" on by default');
        await shot(page, '10-settings');
        await sw.click();
        await settle(page, 300);
        check(vp, (await sw.getAttribute('aria-checked')) === 'false', 'the switch turns games off');
        await page.waitForTimeout(1800);
        await go(page, server, '/workout');
        await page.getByRole('button', { name: 'Finish', exact: true }).waitFor({ timeout: 15000 });
        await page
          .getByRole('button', { name: /^Complete (warm-up|set) \d+$/ })
          .first()
          .click();
        await settle(page, 700);
        check(vp, (await restLeft(page)) != null && !(await page.getByRole('button', { name: /^Play while resting/ }).count()), 'with games off the rest timer has no "Play" entry');
      }

      check(vp, errors.length === 0, 'no console errors', errors.slice(0, 3).join(' | '));
      await ctx.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(shots, 'games-e2e.json'), JSON.stringify({ when: new Date().toISOString(), engine: 'Chromium emulation', results }, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? `; failed: ${failed.map((f) => `[${f.vp}] ${f.what}`).join('; ')}` : ''}`);
  process.exit(failed.length ? 1 : 0);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
