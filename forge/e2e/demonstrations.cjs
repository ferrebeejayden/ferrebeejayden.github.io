#!/usr/bin/env node
/**
 * Exercise demonstrations (Phase 11.1, extended in Phase 12), in the built PWA (Chromium via
 * Playwright):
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
 * Phase 12:
 * 7. The two frames cross-fade (opacity swaps start ↔ end), Stop shows them side by side and
 *    Play starts again; the fade pauses while the card is scrolled off screen or the page is
 *    hidden, and carries on after.
 * 8. With the device's reduce-motion setting, the pair is shown still with "Play once", which
 *    shows each frame in turn once and returns to the pair.
 * 9. A new illustration (Standing Hip Adduction (Cable), start = original frame 2) and the
 *    alternating curl's "One arm" / "Other arm" labels.
 * 10. A checked YouTube link is labelled "Video link (not reviewed by Forge)" and loads nothing
 *    before a tap; the YouTube search stays.
 * 11. The Demonstration credits screen (opened from About & privacy) is built from the manifest:
 *    its counts and rows match src/data/exercises/demoManifest.json.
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
const NEW = { id: 'hip-adduction-cable', name: 'Standing Hip Adduction (Cable)', step: 'Squeeze your legs together against the resistance' };
const ALTERNATING = { id: 'biceps-curl-dumbbell-alternating', name: 'Alternating Biceps Curl (Dumbbell)' };
/** The manifest the credits screen is built from (read here independently of the app). */
const MANIFEST = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src/data/exercises/demoManifest.json'), 'utf8'));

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

/** Opacity of the start and end frames in the fading panel (the views that wrap the images). */
function frameOpacity(page) {
  return page.evaluate(() =>
    ['start', 'end'].map((r) => {
      const el = document.querySelector(`[data-testid="demo-fade"] [data-testid="demo-frame-${r}"]`);
      return el ? Number(getComputedStyle(el.parentElement).opacity) : null;
    }),
  );
}

/** Counts style changes on the two fading frames from now on (window.__fadeChanges). */
function watchFade(page) {
  return page.evaluate(() => {
    window.__fadeObs?.disconnect();
    window.__fadeChanges = 0;
    const obs = new MutationObserver((list) => (window.__fadeChanges += list.length));
    for (const r of ['start', 'end']) {
      const el = document.querySelector(`[data-testid="demo-fade"] [data-testid="demo-frame-${r}"]`);
      if (el) obs.observe(el.parentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    }
    window.__fadeObs = obs;
  });
}
const fadeChanges = (page) => page.evaluate(() => window.__fadeChanges);

/** True when no part of the element is inside the window. */
function offScreen(page, testId) {
  return page.evaluate((id) => {
    const r = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
    return r.bottom <= 0 || r.top >= window.innerHeight;
  }, testId);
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
      // Full motion (the default): the frames fade into each other first.
      await page.getByTestId('demo-fade').waitFor();
      await page.getByRole('img', { name: `${WITH.name}: line illustration fading between the start and end positions.` }).waitFor();
      await page.getByRole('button', { name: 'Stop the fade and show both frames' }).waitFor();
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

    await check(`${WITH.name}: cross-fade swaps the frames; Stop shows the pair; Play starts again`, async () => {
      await openExercise(page, local, WITH);
      await framesLoaded(page);
      if ((await page.getByTestId('demo-fade').count()) === 0) await page.getByRole('button', { name: 'Fade between the two frames' }).click();
      await page.getByTestId('demo-fade').waitFor();
      const seen = [];
      const t0 = Date.now();
      while (Date.now() - t0 < 5000) {
        const o = await frameOpacity(page);
        const key = `${o[0]}/${o[1]}`;
        if (seen[seen.length - 1] !== key) seen.push(key);
        if (seen.includes('1/0') && seen.includes('0/1')) break;
        await page.waitForTimeout(100);
      }
      assert(seen.includes('1/0') && seen.includes('0/1'), `opacities seen: ${seen.join(', ')}`);
      const between = seen.filter((k) => k !== '1/0' && k !== '0/1');
      await shot(page, '08-bench-fade-iphone13-dark', page.getByTestId('movement-demo'));
      await page.getByRole('button', { name: 'Stop the fade and show both frames' }).click();
      await page.getByTestId('demo-pair').waitFor();
      assert((await page.getByTestId('demo-fade').count()) === 0, 'fade hidden after Stop');
      await page.getByRole('img', { name: `${WITH.name}: line illustration of the start and end positions.` }).waitFor();
      await page.getByText('Both frames, side by side.', { exact: true }).waitFor();
      await shot(page, '09-bench-pair-after-stop', page.getByTestId('movement-demo'));
      await page.getByRole('button', { name: 'Fade between the two frames' }).click();
      await page.getByTestId('demo-fade').waitFor();
      return `opacity (start/end) went ${seen.join(' → ')}${between.length ? ` (mid-fade samples: ${between.length})` : ''}; Stop → pair; Play → fade`;
    });

    await check(`${WITH.name}: the fade pauses off screen and while the page is hidden`, async () => {
      await page.getByTestId('demo-fade').waitFor();
      await page.getByTestId('video-unreviewed').scrollIntoViewIfNeeded();
      await page.getByText('Search YouTube — results not checked by Forge', { exact: true }).scrollIntoViewIfNeeded();
      assert(await offScreen(page, 'demo-fade'), 'card scrolled off screen');
      await page.waitForTimeout(300);
      await watchFade(page);
      await page.waitForTimeout(4500);
      const away = await fadeChanges(page);
      assert(away === 0, `${away} frame changes while off screen`);
      await page.getByTestId('demo-fade').scrollIntoViewIfNeeded();
      await page.waitForTimeout(4500);
      const back = await fadeChanges(page);
      assert(back > 0, 'the fade carries on when back on screen');
      // Hidden page (another tab or the app in the background).
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      if ((await page.getByTestId('demo-fade').count()) === 0) throw new Error('fade ended before the hidden-page check');
      await watchFade(page);
      await page.waitForTimeout(4000);
      const hidden = await fadeChanges(page);
      await page.evaluate(() => {
        delete document.visibilityState;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      assert(hidden === 0, `${hidden} frame changes while the page was hidden`);
      await page.waitForTimeout(2500);
      const after = await fadeChanges(page);
      assert(after > 0 || (await page.getByTestId('demo-pair').count()) > 0, 'the fade carries on when the page is visible again');
      return `off screen 4.5 s: ${away} changes; back on screen 4.5 s: ${back}; hidden 4 s: ${hidden}; visible again 2.5 s: ${after}`;
    });

    await check(`${WITH.name}: checked video link labelled not reviewed, search kept`, async () => {
      const box = page.getByTestId('video-unreviewed');
      await box.waitFor();
      const text = (await box.innerText()).replace(/\s+/g, ' ');
      assert(text.includes('Video link (not reviewed by Forge)'), `label: ${text}`);
      assert(text.includes('Forge has not watched the video'), 'says it was not watched');
      assert(!/verified/i.test(text), 'never says verified');
      await page.getByText('Search YouTube — results not checked by Forge', { exact: true }).waitFor();
      await box.getByRole('button', { name: 'Load the YouTube video here' }).waitFor();
      const v = MANIFEST.videos.find((x) => x.exerciseId === WITH.id);
      assert(v && text.includes(v.title) && text.includes(v.channel), `title and channel from the manifest: ${v && v.title}`);
      await shot(page, '10-bench-video-link-not-reviewed', box);
      return text.slice(0, 220);
    });

    await check(`${NEW.name}: new illustration (start = original frame 2)`, async () => {
      const card = await openExercise(page, local, NEW);
      const srcs = await framesLoaded(page);
      assert(srcs[0] === `/forge/demos/v1/everkinetic/${NEW.id}-start.webp` && srcs[1] === `/forge/demos/v1/everkinetic/${NEW.id}-end.webp`, `frames ${srcs}`);
      const credit = (await page.getByTestId('demo-credit').innerText()).trim();
      assert(credit.startsWith(CREDIT), `credit "${credit}"`);
      await hasStep(page, NEW.step);
      await shot(page, '11-hip-adduction-cable-iphone13-dark', card);
      return srcs.join(', ');
    });

    await check(`${ALTERNATING.name}: frames labelled One arm / Other arm`, async () => {
      const card = await openExercise(page, local, ALTERNATING);
      await framesLoaded(page);
      if ((await page.getByTestId('demo-fade').count()) > 0) await page.getByRole('button', { name: 'Stop the fade and show both frames' }).click();
      await page.getByTestId('demo-pair').waitFor();
      await page.getByText('One arm', { exact: true }).waitFor();
      await page.getByText('Other arm', { exact: true }).waitFor();
      await page.getByRole('img', { name: `${ALTERNATING.name}: line illustration of one arm and other arm.` }).waitFor();
      await shot(page, '12-alternating-curl-labels', card);
      return 'labels shown';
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

    await check('Demonstration credits screen is built from the manifest', async () => {
      await page.getByRole('button', { name: 'Exercise illustrations and video links: open the demonstration credits' }).click();
      await page.waitForURL(/\/settings\/credits/, { timeout: 15_000 });
      await page.getByText('Demonstration credits', { exact: true }).first().waitFor();
      const files = MANIFEST.images.reduce((n, e) => n + e.files.length, 0);
      const summary = (await page.getByTestId('credits-summary').innerText()).replace(/\s+/g, ' ');
      assert(summary.includes(`${MANIFEST.images.length} exercises have a line illustration (${files} image files`), `summary: ${summary}`);
      assert(summary.includes(`${MANIFEST.videos.length} have a video link that Forge has not reviewed`), `summary: ${summary}`);
      const count = (s) => [...MANIFEST.images, ...MANIFEST.videos, ...MANIFEST.notShipped].filter((e) => e.verification.status === s).length;
      for (const [label, s] of [['Verified by review', 'verified-by-review'], ['Not reviewed', 'not-reviewed'], ['Plausible, not shipped', 'plausible']])
        await page.getByText(`${label} (${count(s)})`, { exact: false }).first().waitFor();
      const hip = MANIFEST.images.find((e) => e.exerciseId === NEW.id);
      const hipFiles = hip.originalFiles.map((f) => f.file.split('/').pop()).join(' and ');
      await page.getByText(`${hipFiles} · Verified by review`, { exact: false }).first().waitFor();
      await page.getByText(`${MANIFEST.images.length} illustrated exercises`, { exact: true }).waitFor();
      await page.getByText(`${MANIFEST.videos.length} video links`, { exact: true }).waitFor();
      for (const e of MANIFEST.notShipped) await page.getByText(e.exerciseName, { exact: true }).first().waitFor();
      const rows = await page.evaluate((names) => names.filter((n) => [...document.querySelectorAll('div,span')].some((el) => el.textContent === n)).length, MANIFEST.images.map((e) => e.exerciseName));
      assert(rows === MANIFEST.images.length, `${rows} of ${MANIFEST.images.length} illustrated exercises listed`);
      await shot(page, '13-credits-iphone13-dark');
      await page.getByText('Checked but not shipped', { exact: true }).scrollIntoViewIfNeeded();
      await shot(page, '14-credits-not-shipped-iphone13-dark');
      return `${MANIFEST.images.length} illustrations (${files} files), ${MANIFEST.videos.length} video links, ${MANIFEST.notShipped.length} not shipped; all ${rows} illustrated exercises listed`;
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
        await p.getByTestId('demo-fade').waitFor();
        await shot(p, '07-bench-illustration-desktop-light', card);
        await openExercise(p, local, NEW);
        await framesLoaded(p);
        await shot(p, '15-hip-adduction-desktop-light', p.getByTestId('movement-demo'));
        await go(p, local, 'settings/credits');
        await appReady(p);
        await p.getByTestId('credits-summary').waitFor();
        await shot(p, '16-credits-desktop-light');
        return 'fade, new illustration and credits on desktop';
      } finally {
        await browser.close();
      }
    });

    await check('Reduced motion: still pair with Play once, which shows each frame once', async () => {
      const browser = await chromium.launch();
      try {
        const c = await newContext(browser, 'iphone13', { reducedMotion: 'reduce', dpr: 2 });
        await c.clock.install({ time: T0 });
        const p = await c.newPage();
        watch(p);
        await seed(p, local, { empty: true, now: T0 });
        const card = await openExercise(p, local, WITH);
        await framesLoaded(p);
        await p.waitForTimeout(2500);
        assert((await p.getByTestId('demo-fade').count()) === 0, 'no fade without a tap');
        await p.getByTestId('demo-pair').waitFor();
        const btn = p.getByRole('button', { name: 'Fade between the two frames' });
        // innerText starts with the icon font's glyph; the label is the last line.
        const title = (await btn.innerText()).trim().split('\n').pop().trim();
        assert(title === 'Play once', `button "${title}"`);
        await shot(p, '17-bench-reduced-motion-pair', card);
        await btn.click();
        await p.getByTestId('demo-fade').waitFor();
        await p.getByText('Showing each frame in turn.', { exact: true }).waitFor();
        const t = Date.now();
        await p.getByTestId('demo-pair').waitFor({ timeout: 9000 });
        const secs = (Date.now() - t) / 1000;
        assert(secs > 4 && secs < 8, `returned to the pair after ${secs.toFixed(1)} s (one cycle is 5.4 s)`);
        return `pair with "Play once"; one cycle then back to the pair after ${secs.toFixed(1)} s`;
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
