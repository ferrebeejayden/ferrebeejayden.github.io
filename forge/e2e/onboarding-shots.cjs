#!/usr/bin/env node
/**
 * First-run setup and the app tour, driven end to end on a fresh profile in Chromium emulation
 * (not a physical device). For each viewport and look (dark, then light) it walks every setup
 * step, saves, and walks all nine tour steps from Home. Every screen is checked for page errors,
 * horizontal overflow, controls under 44 pt and the footer covering content; every tour step for
 * a bubble that stays on screen and never covers the highlighted element. The light pass picks
 * Light on the Appearance step first, then walks back to Welcome and forward again. Desktop also
 * checks the tour's keyboard (← → Esc) and "Show the app tour" from Profile; text size 130 %
 * walks "Redo setup" on the small phones.
 *
 *   node scripts/build-pwa.mjs --base /forge --out dist
 *   node e2e/onboarding-shots.cjs dist <outdir>
 *
 * Options
 *   --viewports iphone13,se,desktop     keys of VIEWPORTS in lib.cjs (+ narrow: 320 × 568)
 *   --looks dark,light
 *   --port 8232                         static server port
 *   --no-shots                          checks only
 *
 * Screenshots (device pixel ratio 2): onboarding-<viewport>-<look>-NN-<step>.png and
 * tutorial-<viewport>-<look>-N-<step>.png. The example person is 21, 5 ft 10 in, 195 lb, trains
 * six times a week for an hour at moderate effort, sits at a desk and walks 6,000 steps, with
 * three goals: consistent habits (main), fat loss and muscle building (2,840 kcal a day).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { VIEWPORTS, serve, newContext, newPage, measure, contentHeight } = require('./lib.cjs');

VIEWPORTS.narrow = { label: 'Narrow phone (320 wide)', width: 320, height: 568, dpr: 2, mobile: true, ua: VIEWPORTS.se.ua, safe: { top: 20, bottom: 0 } };

const STEPS = ['Welcome', 'About you', 'Body', 'Goals', 'Daily activity', 'Appearance'];
const SLUG = { Welcome: 'welcome', 'About you': 'about-you', Body: 'body', Goals: 'goals', 'Daily activity': 'daily-activity', Appearance: 'appearance' };
// 1.5.1 added the status window and Strength progress steps.
const TOUR = ['Home', 'Your status window', 'Make Home yours', 'Training', 'Strength progress', 'Nutrition', 'Health', 'Profile', 'Create your first plan'];
const TOUR_SLUG = ['home', 'status', 'customise', 'training', 'strength', 'nutrition', 'health', 'profile', 'create-plan'];

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      o[k] = v;
    } else o._.push(a);
  }
  return o;
}

const btn = (page, name) => page.getByRole('button', { name, exact: true });
const vis = (loc) => loc.filter({ visible: true }).first();
const settle = (page, ms = 350) => page.waitForTimeout(ms);

/** The scroll view must end above the footer, and nothing may stick out sideways. */
async function layoutCheck(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const scrollers = [...document.querySelectorAll('#root div')].filter((el) => {
      const s = getComputedStyle(el);
      return (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.clientHeight > 150 && el.getBoundingClientRect().width > 0;
    });
    const sc = scrollers.sort((a, b) => b.clientHeight - a.clientHeight)[0];
    const primary = [...document.querySelectorAll('[role="button"]')]
      .filter((b) => /^(Continue|Get started|Save changes)$/.test((b.getAttribute('aria-label') || b.innerText || '').trim()))
      .filter((b) => b.getBoundingClientRect().height > 0)
      .pop();
    const sr = sc ? sc.getBoundingClientRect() : null;
    const pr = primary ? primary.getBoundingClientRect() : null;
    return {
      hScroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - vw,
      footerOverlap: sr && pr ? Math.round(Math.max(0, sr.bottom - pr.top)) : null,
      contentH: sc ? sc.scrollHeight : null,
      viewH: sc ? sc.clientHeight : null,
    };
  });
}

async function stepName(page) {
  return page.evaluate(() => {
    const t = document.body.innerText;
    const m = /Step (\d+) of (\d+) · ([^\n]+)/.exec(t);
    if (m) return m[3].trim();
    return /Get started|Redo setup/.test(t) ? 'Welcome' : '?';
  });
}

/** The tour bubble on screen: its title, progress, box, the highlighted cut-out and the viewport. */
async function tourState(page) {
  return page.evaluate(() => {
    const d = [...document.querySelectorAll('[role="dialog"][aria-labelledby]')].pop();
    if (!d) return null;
    const title = document.getElementById(d.getAttribute('aria-labelledby'));
    const ring = document.querySelector('[aria-modal="true"] svg rect[stroke]');
    const r = d.getBoundingClientRect();
    const box = (x) => ({ x: Math.round(x.x), y: Math.round(x.y), width: Math.round(x.width), height: Math.round(x.height) });
    const hole = ring ? { x: Number(ring.getAttribute('x')), y: Number(ring.getAttribute('y')), width: Number(ring.getAttribute('width')), height: Number(ring.getAttribute('height')) } : null;
    return {
      title: title ? title.innerText.trim() : null,
      label: title ? title.getAttribute('aria-label') : null,
      progress: (/(\d+) of (\d+)/.exec(d.innerText) || [])[0] || null,
      opacity: Number(getComputedStyle(d).opacity),
      bubble: box(r),
      hole: hole && hole.width > 0 ? box(hole) : null,
      focused: document.activeElement === title,
      vw: window.innerWidth,
      vh: window.innerHeight,
    };
  });
}

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

async function waitForBubble(page, title) {
  await page.waitForFunction(
    (t) => {
      const d = [...document.querySelectorAll('[role="dialog"][aria-labelledby]')].pop();
      const h = d && document.getElementById(d.getAttribute('aria-labelledby'));
      return !!h && h.innerText.trim() === t && Number(getComputedStyle(d).opacity) > 0.99;
    },
    title,
    { timeout: 15000 },
  );
  // The tour measures again while the screen settles (up to 1.5 s).
  await settle(page, 1700);
}

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/onboarding-shots.cjs <dist> <outdir> [--viewports iphone13,se,desktop] [--looks dark,light] [--port 8232] [--no-shots]');
    process.exit(2);
  }
  const vps = String(a.viewports || 'iphone13,se,desktop').split(',');
  const looks = String(a.looks || 'dark,light').split(',');
  const shots = !a['no-shots'];
  if (shots) fs.mkdirSync(outdir, { recursive: true });
  const server = await serve(dist, { port: Number(a.port || 8232), base: '/forge/' });
  const browser = await chromium.launch();
  const report = [];
  let failures = 0;
  const note = (vp, look, step, m, l, extra = []) => {
    const issues = [...extra];
    if (l.hScroll > 0) issues.push(`page scrolls sideways by ${l.hScroll}px`);
    if (m.offscreen.length) issues.push(`off screen: ${m.offscreen.map((o) => o.text).join(' | ')}`);
    if (l.footerOverlap) issues.push(`scroll view runs ${l.footerOverlap}px under the footer`);
    if (m.small.length) issues.push(`under 44pt: ${m.small.map((s) => `${s.text} ${s.w}×${s.h}`).join(' | ')}`);
    if (m.unsafe.length) issues.push(`in a safe-area band: ${m.unsafe.map((s) => s.text).join(' | ')}`);
    if (m.inputs.length) issues.push(m.inputs.join(' | '));
    if (m.ariaState.length) issues.push(m.ariaState.join(' | '));
    const hard = l.hScroll > 0 || m.offscreen.length > 0 || !!l.footerOverlap || extra.length > 0;
    if (hard) failures++;
    report.push({ viewport: vp, look, step, screens: l.contentH && l.viewH ? Number((l.contentH / l.viewH).toFixed(2)) : null, issues });
    console.log(`  ${hard ? '✗' : issues.length ? '·' : '✓'} ${look.padEnd(10)} ${step.padEnd(26)} ${l.contentH && l.viewH ? `${(l.contentH / l.viewH).toFixed(2)} screens` : ''}${issues.length ? `  ${issues.join('; ')}` : ''}`);
  };
  const check = async (page, vp, look, name) => {
    await settle(page);
    const step = name ?? (await stepName(page));
    const safe = VIEWPORTS[vp].safe;
    const m = await measure(page, { safeTop: safe.top, safeBottom: safe.bottom });
    const l = await layoutCheck(page);
    note(vp, look, step, m, l);
    return step;
  };
  /** `full`: also a -full.png with the window as tall as the scrolled content. */
  const shot = async (page, name, full = false) => {
    if (!shots) return;
    await settle(page, 400);
    await page.screenshot({ path: path.join(outdir, `${name}.png`) });
    if (!full) return;
    const vp = page.viewportSize();
    const h = await contentHeight(page);
    if (h <= vp.height + 20) return;
    await page.setViewportSize({ width: vp.width, height: h });
    await settle(page, 500);
    await page.screenshot({ path: path.join(outdir, `${name}-full.png`) });
    await page.setViewportSize(vp);
    await settle(page, 200);
  };

  /** One tour step: the bubble fits, keeps clear of the cut-out, shows progress and has focus. */
  const tourCheck = async (page, vp, look, i) => {
    await waitForBubble(page, TOUR[i]);
    const t = await tourState(page);
    const safe = VIEWPORTS[vp].safe;
    const extra = [];
    if (!t) extra.push('no tour bubble');
    else {
      const b = t.bubble;
      if (b.x < 0 || b.y < safe.top || b.x + b.width > t.vw || b.y + b.height > t.vh - safe.bottom) extra.push(`bubble outside the safe area ${JSON.stringify(b)}`);
      if (!t.hole) extra.push('nothing highlighted (centred bubble)');
      else if (overlap(b, t.hole) > 1) extra.push(`bubble covers the highlight ${JSON.stringify({ b, hole: t.hole })}`);
      if (t.progress !== `${i + 1} of ${TOUR.length}`) extra.push(`progress reads "${t.progress}"`);
      if (!t.focused) extra.push('focus is not on the step title');
    }
    const m = await measure(page, { safeTop: safe.top, safeBottom: safe.bottom });
    note(vp, look, `tour ${i + 1} ${TOUR[i]}`, m, { hScroll: 0, footerOverlap: null }, extra);
    if (t) console.log(`      ${t.label} · bubble ${t.bubble.x},${t.bubble.y} ${t.bubble.width}×${t.bubble.height} · highlight ${t.hole ? `${t.hole.x},${t.hole.y} ${t.hole.width}×${t.hole.height}` : 'none'}`);
    return t;
  };

  try {
    for (const vp of vps) {
      for (const look of looks) {
        console.log(`\n▸ ${VIEWPORTS[vp].label} (${VIEWPORTS[vp].width}×${VIEWPORTS[vp].height}) · ${look}`);
        const ctx = await newContext(browser, vp, { colorScheme: look, dpr: 2, reducedMotion: vp === 'se' && look === 'light' ? 'reduce' : 'no-preference' });
        const { page, errors } = await newPage(ctx, vp);
        const pre = `onboarding-${vp}-${look}`;
        await page.goto(`${server.origin}${server.base}`, { waitUntil: 'load' });
        await page.waitForURL(/\/onboarding/, { timeout: 30000 });
        await settle(page, 800);
        const light = look === 'light';
        // Dark (the default look) is checked as the steps are filled in; light is checked on a
        // second walk after picking Light on the Appearance step.
        const step = async (i) => {
          if (light) return;
          await check(page, vp, look);
          await shot(page, `${pre}-0${i + 1}-${SLUG[STEPS[i]]}`, vp === 'iphone13' && (i === 3 || i === 4));
        };

        await step(0);
        await btn(page, 'Get started').click();

        // About you: name and units.
        await page.getByLabel('Name (optional)').fill('Sam');
        await vis(page.getByRole('tab', { name: 'Pounds (lb)' })).click();
        await vis(page.getByRole('tab', { name: 'ft / in · miles' })).click();
        await step(1);
        await btn(page, 'Continue').click();

        // Body
        await vis(page.getByRole('tab', { name: 'Male', exact: true })).click();
        await page.getByLabel('Age', { exact: true }).fill('21');
        await page.getByLabel('Height, feet').fill('5');
        await page.getByLabel('Height, inches').fill('10');
        await page.getByLabel('Current weight').fill('195');
        await step(2);
        await btn(page, 'Continue').click();

        // Goals: three (the first is the main goal).
        for (const g of [/^Consistent habits/, /^Fat loss/, /^Muscle building/]) await vis(page.getByRole('checkbox', { name: g })).click();
        await step(3);
        await btn(page, 'Continue').click();

        // Daily activity: empty first (Continue stays off until every answer is given).
        if (!light) {
          await check(page, vp, look, 'Daily activity (empty)');
          const off = await btn(page, 'Continue').getAttribute('aria-disabled');
          if (off !== 'true') {
            failures++;
            console.log('    ✗ Continue is on before the activity answers are given');
          }
          if (vp === 'iphone13') await shot(page, `${pre}-05-daily-activity-empty`);
        }
        await vis(btn(page, '6 sessions a week')).click();
        await vis(btn(page, '60 minutes')).click();
        // Effort is asked for cardio sessions only (usesEffort); with the default session type it isn't.
        {
          const effort = vis(page.getByRole('radio', { name: /^Moderate/ }));
          if (await effort.waitFor({ timeout: 1500 }).then(() => true, () => false)) await effort.click();
        }
        await vis(page.getByRole('button', { name: /^Desk:/ })).click();
        if (!light) {
          // "Not sure" about steps: pick a level instead (none is chosen for you).
          await vis(btn(page, 'Not sure about my steps')).click();
          await check(page, vp, look, 'Daily activity (not sure)');
          if (vp === 'iphone13') await shot(page, `${pre}-05-daily-activity-not-sure`, true);
        }
        await page.getByLabel('Average daily steps').fill('6000');
        await settle(page);
        const body = await page.evaluate(() => document.body.innerText);
        const target = /Starting daily target\s+([\d,]+) kcal/.exec(body);
        const maint = /Maintenance ≈ ([\d,]+) kcal/.exec(body);
        console.log(`    starting target ${target ? target[1] : '?'} kcal, maintenance ≈ ${maint ? maint[1] : '?'} kcal`);
        if (!target || target[1] !== '2,840' || !maint || maint[1] !== '2,940') {
          failures++;
          console.log('    ✗ expected maintenance ≈ 2,940 and a 2,840 kcal target for the example');
        }
        await step(4);
        await btn(page, 'Continue').click();

        // Appearance (optional, last).
        if (light) {
          await vis(page.getByRole('tab', { name: 'Light', exact: true })).click();
          await settle(page);
          for (let i = 5; i >= 1; i--) await btn(page, 'Back').click();
          for (let i = 0; i < STEPS.length; i++) {
            await check(page, vp, look);
            await shot(page, `${pre}-0${i + 1}-${SLUG[STEPS[i]]}`, vp === 'iphone13' && (i === 3 || i === 4));
            if (i < STEPS.length - 1) await btn(page, i === 0 ? 'Get started' : 'Continue').click();
          }
        } else await step(5);
        await btn(page, 'Get started').click();
        await page.waitForURL((u) => !/onboarding/.test(u.pathname), { timeout: 30000 });

        // The tour opens on Home.
        const tpre = `tutorial-${vp}-${look}`;
        for (let i = 0; i < TOUR.length; i++) {
          await tourCheck(page, vp, look, i);
          await shot(page, `${tpre}-${i + 1}-${TOUR_SLUG[i]}`);
          if (i < TOUR.length - 1) await btn(page, `Next: step ${i + 2} of ${TOUR.length}`).click();
        }
        const toBuilder = vp === 'iphone13' && !light;
        await btn(page, toBuilder ? 'Create my training plan' : 'Maybe later').click();
        await page.getByRole('dialog', { name: /Create your first plan/ }).waitFor({ state: 'detached', timeout: 10000 });
        if (toBuilder) {
          await page.waitForURL(/\/plans\/build/, { timeout: 10000 });
          console.log('    "Create my training plan" opened the plan builder');
        }
        await page.goto(`${server.origin}${server.base}`, { waitUntil: 'load' });
        await settle(page, 2500);
        if (await page.getByRole('dialog', { name: /Home/ }).count()) {
          failures++;
          console.log('    ✗ the tour opened again after it was finished');
        } else console.log('    finished: the tour does not open again');

        // Desktop: keyboard and "Show the app tour" from Profile.
        if (vp === 'desktop' && light) {
          await page.goto(`${server.origin}${server.base}profile`, { waitUntil: 'load' });
          await settle(page, 800);
          await vis(page.getByRole('button', { name: /^Show the app tour/ })).click();
          await waitForBubble(page, TOUR[0]);
          await page.keyboard.press('ArrowRight');
          await waitForBubble(page, TOUR[1]);
          await page.keyboard.press('ArrowRight');
          await waitForBubble(page, TOUR[2]);
          await page.keyboard.press('ArrowLeft');
          await waitForBubble(page, TOUR[1]);
          await page.keyboard.press('Escape');
          await page.getByRole('dialog', { name: new RegExp(TOUR[1]) }).waitFor({ state: 'detached', timeout: 10000 });
          console.log('    keyboard: → → ← moved between steps; Esc closed the tour');
        }

        // Text size 130 %: Redo setup from start to end (no tour after a redo).
        if (vp === 'se' && !light) {
          await page.goto(`${server.origin}${server.base}settings/appearance`, { waitUntil: 'load' });
          await settle(page, 800);
          for (let i = 0; i < 3; i++) await vis(btn(page, 'Increase Text size')).click();
          await settle(page, 400);
          await page.goto(`${server.origin}${server.base}onboarding`, { waitUntil: 'load' });
          await settle(page, 800);
          for (let i = 0; i < STEPS.length; i++) {
            await check(page, vp, 'text 130%');
            if (i < STEPS.length - 1) await btn(page, 'Continue').click();
          }
          await btn(page, 'Save changes').click();
          await page.getByText('Setup saved').first().waitFor({ timeout: 10000 });
          await settle(page, 2000);
          const again = await page.getByRole('dialog', { name: /Home/ }).count();
          console.log(`    redo at 130 %: saved${again ? ' ✗ and the tour opened' : ', no tour'}`);
          if (again) failures++;
        }

        const real = errors.filter((e) => !/favicon|ERR_CONNECTION|net::|Failed to load resource/.test(e));
        console.log(`    console errors: ${real.length ? real.join(' | ') : 'none'}`);
        if (real.length) failures++;
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (shots) fs.writeFileSync(path.join(outdir, 'checks.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${failures ? `✗ ${failures} problem(s)` : '✓ no overflow, footer overlap, tour placement or console errors'} (Chromium emulation)`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
