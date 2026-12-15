#!/usr/bin/env node
/**
 * Phase 11.1 exercise demonstrations, in the built PWA (Chromium via Playwright):
 *
 *   node scripts/build-pwa.mjs --base /forge --out <dist>
 *   node e2e/demonstrations.cjs <dist> [--port 8450] [--out DIR] [--shots DIR]
 *
 * 1. An exercise with a checked illustration (Bench Press) shows both frames, the credit line and
 *    the source and licence links; the switch shows the drawing instead.
 * 2. An exercise without one (Kettlebell Swing) shows the drawing and no switch.
 * 3. The illustration files are not in the precache; the service worker keeps the ones shown.
 * 4. About & privacy credits the illustrations and their licence.
 * 5. Offline after one visit (server stopped, browser offline): Bench Press still shows its
 *    illustration, instructions and credit; Push-Up (illustration never shown) falls back to the
 *    drawing with a note; Kettlebell Swing shows its drawing and instructions.
 * 6. Light theme on a desktop-sized window.
 *
 * Every request must stay on the local server (no third-party image hosts).
 *
 * DEVICES ARE CHROMIUM EMULATION, NOT PHYSICAL DEVICES OR SAFARI. "iphone13" is headless
 * Chromium with the iPhone 13 viewport and user agent; "desktop" is 1280×800.
 *
 * Output: DIR/demonstrations.json (each check with its result and details); with --shots, JPEG
 * (quality 80) screenshots in that folder.
 */
'use strict';

process.env.TZ = 'Europe/London';

const fs = require('fs');
const os = require('os');
const path = require('path');

let playwright;
try {
  playwright = require('playwright');
} catch {
  console.error('This script needs Playwright (require("playwright")) with Chromium installed.');
  process.exit(2);
}
const { chromium } = playwright;
const { VIEWPORTS, serve, newContext, go, seed } = require('./lib.cjs');

const argv = process.argv.slice(2);
const VALUED = new Set(['--out', '--port', '--shots']);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : def;
};
const DIST = argv.find((a, i) => !a.startsWith('--') && !VALUED.has(argv[i - 1]));
if (!DIST || !fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('Usage: node e2e/demonstrations.cjs <dist> [--port 8450] [--out DIR] [--shots DIR]');
  process.exit(2);
}
const PORT = Number(opt('port', 8450));
const OUT = path.resolve(opt('out', path.join(os.tmpdir(), 'forge-demonstrations')));
const SHOTS = opt('shots', null) && path.resolve(opt('shots'));
fs.mkdirSync(OUT, { recursive: true });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

/** Monday 14 Dec 2026, 09:30 in London (GMT, so the same as UTC). */
const T0 = Date.parse('2026-12-14T09:30:00Z');

const WITH = { id: 'bench-press-barbell', name: 'Bench Press (Barbell)', step: 'Lower the weight under control until your hands are level with your mid-chest' };
const WITH_UNSEEN = { id: 'push-up', name: 'Push-Up', step: 'Lower your chest toward the floor' };
const WITHOUT = { id: 'kettlebell-swing', name: 'Kettlebell Swing', step: 'Snap your hips forward' };
const CREDIT = 'Image: Everkinetic (Greg Priday), CC BY-SA 4.0.';

const results = [];
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
async function check(name, fn) {
  const t = Date.now();
  try {
    const details = await fn();
    results.push({ name, result: 'pass', seconds: (Date.now() - t) / 1000, details: details ?? '' });
    console.log(`PASS ${name}${details ? ` (${details})` : ''}`);
  } catch (e) {
    results.push({ name, result: 'fail', seconds: (Date.now() - t) / 1000, error: String(e.message || e).slice(0, 600) });
    console.log(`FAIL ${name}: ${String(e.message || e).slice(0, 600)}`);
  }
}

async function shot(page, name, locator) {
  if (!SHOTS) return;
  if (locator) await locator.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOTS, `${name}.jpg`), type: 'jpeg', quality: 80 });
}

const appReady = (page, timeout = 45_000) => page.waitForFunction(() => typeof window.__forgePersist === 'function', null, { timeout });

/** Opens an exercise's About tab and waits for its Demonstration card. */
async function openExercise(page, server, ex) {
  await go(page, server, `exercises/${ex.id}`);
  await appReady(page);
  const card = page.getByTestId('movement-demo');
  await card.waitFor({ timeout: 20_000 });
  await card.scrollIntoViewIfNeeded();
  return card;
}

/** Both frames have finished loading (react-native-web renders an <img> once the image is ready). */
async function framesLoaded(page, timeout = 15_000) {
  await page.waitForFunction(
    () =>
      ['start', 'end'].every((r) => {
        const img = document.querySelector(`[data-testid="demo-frame-${r}"] img`);
        return !!img && img.complete && img.naturalWidth > 0;
      }),
    null,
    { timeout },
  );
  return page.evaluate(() => ['start', 'end'].map((r) => document.querySelector(`[data-testid="demo-frame-${r}"] img`).getAttribute('src')));
}

async function hasStep(page, text) {
  await page.getByText(text, { exact: false }).first().waitFor({ timeout: 10_000 });
  await page.getByText('How to do it', { exact: true }).first().waitFor({ timeout: 10_000 });
}

async function openPersistent(dir, vpKey, { offline = false, scheme = 'dark' } = {}) {
  const vp = VIEWPORTS[vpKey];
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: true,
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 2,
    isMobile: vp.mobile,
    hasTouch: vp.mobile,
    userAgent: vp.ua,
    colorScheme: scheme,
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    serviceWorkers: 'allow',
    acceptDownloads: true,
    offline,
  });
  ctx.setDefaultTimeout(20_000);
  await ctx.clock.install({ time: T0 });
  return { ctx, page: ctx.pages()[0] || (await ctx.newPage()) };
}

(async () => {
  const dist = path.resolve(DIST);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-demos-'));
  const errors = [];
  const foreign = [];
  let local = await serve(dist, { port: PORT, base: '/forge/' });
  let up = true;
  const stop = async () => {
    if (!up) return;
    up = false;
    local.server.closeAllConnections?.();
    await local.close();
  };
  try {
    // ── Online, first visit (iPhone 13 size, dark) ──
    let { ctx, page } = await openPersistent(profile, 'iphone13');
    const watch = (p) => {
      p.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message || e).slice(0, 200)}`));
      p.on('request', (r) => {
        const u = r.url();
        if (!u.startsWith(local.origin) && !u.startsWith('data:') && !u.startsWith('blob:')) foreign.push(u);
      });
    };
    watch(page);
    await seed(page, local, { empty: true, now: T0 });
    await go(page, local, '');
    await appReady(page);
    await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true), null, { timeout: 60_000 });
    if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
      await page.reload({ waitUntil: 'load' });
      await appReady(page);
    }

    await check(`${WITH.name}: illustration with credit and links`, async () => {
      const card = await openExercise(page, local, WITH);
      await page.getByTestId('demo-illustration').waitFor();
      const srcs = await framesLoaded(page);
      assert(srcs[0] === `/forge/demos/v1/everkinetic/${WITH.id}-start.webp` && srcs[1] === `/forge/demos/v1/everkinetic/${WITH.id}-end.webp`, `frames ${srcs}`);
      const credit = (await page.getByTestId('demo-credit').innerText()).trim();
      assert(credit.startsWith(CREDIT), `credit "${credit}"`);
      await page.getByRole('link', { name: /Original images on Everkinetic/ }).waitFor();
      await page.getByRole('link', { name: /CC BY-SA 4\.0 licence/ }).waitFor();
      await page.getByRole('img', { name: `${WITH.name}: line illustration of the start and end positions.` }).waitFor();
      const radio = page.getByRole('tab', { name: 'Illustration', exact: true });
      assert((await radio.getAttribute('aria-selected')) === 'true', 'Illustration is selected');
      await hasStep(page, WITH.step);
      await shot(page, '01-bench-illustration-iphone13-dark', card);
      return `${srcs.join(', ')}; "${credit}"`;
    });

    await check(`${WITH.name}: the switch shows the drawing instead`, async () => {
      await page.getByRole('tab', { name: 'Animated drawing', exact: true }).click();
      await page.getByTestId('movement-drawing').waitFor();
      assert((await page.getByTestId('demo-illustration').count()) === 0, 'illustration hidden');
      const svg = await page.getByTestId('movement-drawing').locator('svg').count();
      assert(svg > 0, 'drawing has an SVG');
      await shot(page, '02-bench-drawing-toggle', page.getByTestId('movement-demo'));
      await page.getByRole('tab', { name: 'Illustration', exact: true }).click();
      await framesLoaded(page);
      return `${svg} SVG drawing(s); switched back`;
    });

    await check(`${WITHOUT.name}: no illustration, drawing shown`, async () => {
      const card = await openExercise(page, local, WITHOUT);
      await page.getByTestId('movement-drawing').waitFor();
      assert((await page.getByTestId('demo-illustration').count()) === 0, 'no illustration');
      assert((await page.getByRole('tab', { name: 'Illustration', exact: true }).count()) === 0, 'no switch');
      await hasStep(page, WITHOUT.step);
      await shot(page, '03-kettlebell-drawing-only', card);
      return 'drawing and steps, no switch';
    });

    await check('Service worker: illustrations not precached, kept once shown', async () => {
      const s = await page.evaluate(async () => {
        const keys = await caches.keys();
        const pre = keys.filter((k) => k.startsWith('forge-precache-'));
        let precached = 0;
        let demosInPrecache = 0;
        for (const k of pre)
          for (const r of await (await caches.open(k)).keys()) {
            precached++;
            if (new URL(r.url).pathname.includes('/demos/')) demosInPrecache++;
          }
        const media = keys.includes('forge-media-v1') ? (await (await caches.open('forge-media-v1')).keys()).map((r) => new URL(r.url).pathname) : [];
        return { keys, precached, demosInPrecache, media };
      });
      assert(s.demosInPrecache === 0, `demos in precache: ${s.demosInPrecache}`);
      assert(s.media.includes(`/forge/demos/v1/everkinetic/${WITH.id}-start.webp`) && s.media.includes(`/forge/demos/v1/everkinetic/${WITH.id}-end.webp`), `media cache: ${s.media}`);
      assert(!s.media.some((m) => m.includes(WITH_UNSEEN.id)), 'nothing fetched for exercises not opened');
      return `caches ${s.keys.join(', ')}; ${s.precached} precached files, 0 under demos/; media cache: ${s.media.join(', ')}`;
    });

    await check('About & privacy credits the illustrations', async () => {
      await go(page, local, 'settings/about');
      await appReady(page);
      const row = page.getByText('Exercise illustrations', { exact: true });
      await row.waitFor();
      await page.getByText(/Everkinetic by Greg Priday \(CC BY-SA 4\.0\)/).waitFor();
      await page.getByText(/shared under the same licence/).waitFor();
      await page.getByText('Illustration licence (CC BY-SA 4.0)', { exact: true }).waitFor();
      await shot(page, '04-about-credits', page.getByText('Illustration licence (CC BY-SA 4.0)', { exact: true }));
      return 'credit row and licence row present';
    });

    await page.waitForTimeout(1500);
    await ctx.close();
    await stop();

    // ── Offline: no network and no server ──
    ({ ctx, page } = await openPersistent(profile, 'iphone13', { offline: true }));
    watch(page);

    await check(`Offline: ${WITH.name} keeps its illustration, credit and steps`, async () => {
      const card = await openExercise(page, local, WITH);
      const srcs = await framesLoaded(page);
      const credit = (await page.getByTestId('demo-credit').innerText()).trim();
      assert(credit.startsWith(CREDIT), `credit "${credit}"`);
      await hasStep(page, WITH.step);
      await shot(page, '05-offline-bench-illustration', card);
      return `from the service worker cache: ${srcs.join(', ')}`;
    });

    await check(`Offline: ${WITH_UNSEEN.name} (illustration never shown) falls back to the drawing`, async () => {
      const card = await openExercise(page, local, WITH_UNSEEN);
      await page.getByTestId('demo-offline-note').waitFor({ timeout: 15_000 });
      await page.getByTestId('movement-drawing').waitFor();
      assert((await page.getByTestId('demo-illustration').count()) === 0, 'illustration hidden');
      await page.getByRole('button', { name: 'Try loading the illustration again' }).waitFor();
      await hasStep(page, WITH_UNSEEN.step);
      await shot(page, '06-offline-pushup-fallback', card);
      return (await page.getByTestId('demo-offline-note').innerText()).trim();
    });

    await check(`Offline: ${WITHOUT.name} shows its drawing and steps`, async () => {
      await openExercise(page, local, WITHOUT);
      await page.getByTestId('movement-drawing').waitFor();
      await hasStep(page, WITHOUT.step);
      return 'drawing and steps';
    });

    await ctx.close();

    // ── Light theme, desktop size (online, fresh context) ──
    local = await serve(dist, { port: PORT, base: '/forge/' });
    up = true;
    await check(`${WITH.name}: light theme, desktop`, async () => {
      const browser = await chromium.launch();
      try {
        const c = await newContext(browser, 'desktop', { colorScheme: 'light' });
        await c.clock.install({ time: T0 });
        const p = await c.newPage();
        watch(p);
        await seed(p, local, { empty: true, now: T0 });
        const card = await openExercise(p, local, WITH);
        await framesLoaded(p);
        await shot(p, '07-bench-illustration-desktop-light', card);
        return 'frames loaded';
      } finally {
        await browser.close();
      }
    });
  } finally {
    await stop().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }

  results.push({ name: 'No requests to other hosts', result: foreign.length ? 'fail' : 'pass', details: foreign.slice(0, 10) });
  results.push({ name: 'No page errors', result: errors.length ? 'fail' : 'pass', details: errors.slice(0, 10) });
  const failed = results.filter((r) => r.result === 'fail').length;
  const report = { when: new Date().toISOString(), dist, note: 'Chromium emulation (Playwright), not physical devices or Safari.', passed: results.length - failed, failed, results };
  fs.writeFileSync(path.join(OUT, 'demonstrations.json'), JSON.stringify(report, null, 2));
  console.log(`${results.length - failed}/${results.length} passed; report: ${path.join(OUT, 'demonstrations.json')}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
