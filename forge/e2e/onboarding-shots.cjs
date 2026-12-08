#!/usr/bin/env node
/**
 * First-run setup, driven end to end on a fresh profile in Chromium emulation (not a physical
 * device). For each viewport it walks every step in the default dark look, picks Light on the
 * Appearance step, walks back to Welcome and forward again in light, and saves the plan. Every
 * step is checked for page errors, horizontal overflow, controls under 44 pt and the footer
 * covering content. Then, at text size 130 %, it walks "Redo setup" the same way.
 *
 *   node scripts/build-pwa.mjs --out dist
 *   node e2e/onboarding-shots.cjs dist docs/screenshots/phase9.1/onboarding
 *
 * Options
 *   --viewports narrow,se,iphone13,promax   keys of VIEWPORTS in lib.cjs (+ narrow: 320 × 568)
 *   --port 8232                             static server port
 *   --no-shots                              checks only
 *
 * Screenshots (device pixel ratio 2): NN-<step>.png on iPhone 13 (390 × 844) in dark, and
 * light-01-welcome-se.png and light-05-goals-se.png at 375 × 667. The example person is 21,
 * 5 ft 10 in, 195 lb, trains six days a week for an hour, sits at a desk and walks 6,000 steps,
 * with three goals: consistent habits (main), fat loss and muscle building.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { VIEWPORTS, serve, newContext, newPage, measure, contentHeight } = require('./lib.cjs');

VIEWPORTS.narrow = { label: 'Narrow phone (320 wide)', width: 320, height: 568, dpr: 2, mobile: true, ua: VIEWPORTS.se.ua, safe: { top: 20, bottom: 0 } };

const STEPS = ['Welcome', 'About you', 'Body', 'Goals', 'Training', 'Right now', 'Food & sleep', 'Appearance', 'Your plan'];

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
  return page.evaluate((steps) => {
    const t = document.body.innerText;
    const m = /Step (\d+) of (\d+) · ([^\n]+)/.exec(t);
    if (m) return m[3].trim();
    return /Get started|Redo setup/.test(t) ? 'Welcome' : '?';
  }, STEPS);
}

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/onboarding-shots.cjs <dist> <outdir> [--viewports narrow,se,iphone13,promax] [--port 8232] [--no-shots]');
    process.exit(2);
  }
  const vps = String(a.viewports || 'narrow,se,iphone13,promax').split(',');
  const shots = !a['no-shots'];
  if (shots) fs.mkdirSync(outdir, { recursive: true });
  const server = await serve(dist, { port: Number(a.port || 8232), base: '/forge/' });
  const browser = await chromium.launch();
  const report = [];
  let failures = 0;
  const note = (vp, look, step, m, l) => {
    const issues = [];
    if (l.hScroll > 0) issues.push(`page scrolls sideways by ${l.hScroll}px`);
    if (m.offscreen.length) issues.push(`off screen: ${m.offscreen.map((o) => o.text).join(' | ')}`);
    if (l.footerOverlap) issues.push(`scroll view runs ${l.footerOverlap}px under the footer`);
    if (m.small.length) issues.push(`under 44pt: ${m.small.map((s) => `${s.text} ${s.w}×${s.h}`).join(' | ')}`);
    if (m.unsafe.length) issues.push(`in a safe-area band: ${m.unsafe.map((s) => s.text).join(' | ')}`);
    if (m.inputs.length) issues.push(m.inputs.join(' | '));
    if (m.toastOverlap.length) issues.push(m.toastOverlap.join(' | '));
    const hard = l.hScroll > 0 || m.offscreen.length > 0 || !!l.footerOverlap;
    if (hard) failures++;
    report.push({ viewport: vp, look, step, screens: l.contentH && l.viewH ? Number((l.contentH / l.viewH).toFixed(2)) : null, issues });
    console.log(
      `  ${hard ? '✗' : issues.length ? '·' : '✓'} ${look.padEnd(10)} ${step.padEnd(13)} ${l.contentH && l.viewH ? `${(l.contentH / l.viewH).toFixed(2)} screens` : ''}${issues.length ? `  ${issues.join('; ')}` : ''}`,
    );
  };
  const check = async (page, vp, look) => {
    await settle(page);
    const step = await stepName(page);
    const safe = VIEWPORTS[vp].safe;
    const m = await measure(page, { safeTop: safe.top, safeBottom: safe.bottom });
    const l = await layoutCheck(page);
    note(vp, look, step, m, l);
    return step;
  };
  const shot = async (page, name, full = false) => {
    if (!shots) return;
    await settle(page, 500);
    await page.screenshot({ path: path.join(outdir, `${name}.png`) });
    if (full) {
      const vp = page.viewportSize();
      const h = await contentHeight(page);
      if (h > vp.height + 20) {
        await page.setViewportSize({ width: vp.width, height: h });
        await settle(page, 500);
        await page.screenshot({ path: path.join(outdir, `${name}-full.png`) });
        await page.setViewportSize(vp);
        await settle(page, 200);
      }
    }
  };

  try {
    for (const vp of vps) {
      console.log(`\n▸ ${VIEWPORTS[vp].label} (${VIEWPORTS[vp].width}×${VIEWPORTS[vp].height})`);
      const main = vp === 'iphone13' && shots;
      const ctx = await newContext(browser, vp, { colorScheme: 'dark', dpr: 2 });
      const { page, errors } = await newPage(ctx, vp);
      await page.goto(`${server.origin}${server.base}`, { waitUntil: 'load' });
      await page.waitForURL(/\/onboarding/, { timeout: 30000 });
      await settle(page, 800);
      const look = 'dark';

      // Welcome
      await check(page, vp, look);
      if (main) await shot(page, '01-welcome');
      await btn(page, 'Get started').click();

      // About you: name, units, a profile picture (initials on teal).
      await check(page, vp, look);
      await page.getByLabel('Name (optional)').fill('Sam');
      await vis(page.getByRole('tab', { name: 'Pounds (lb)' })).click();
      await vis(page.getByRole('tab', { name: 'ft / in · miles' })).click();
      if (main) await shot(page, '02-about-you');
      await btn(page, 'Add profile picture').click();
      await vis(page.getByRole('radio', { name: 'Teal', exact: true })).click();
      if (main) await shot(page, '03-profile-picture');
      await vis(btn(page, 'Done')).click();
      await settle(page);
      await btn(page, 'Continue').click();

      // Body
      await vis(page.getByRole('tab', { name: 'Male', exact: true })).click();
      await page.getByLabel('Age', { exact: true }).fill('21');
      await page.getByLabel('Height, feet').fill('5');
      await page.getByLabel('Height, inches').fill('10');
      await page.getByLabel('Current weight').fill('195');
      await check(page, vp, look);
      if (main) await shot(page, '04-body');
      await btn(page, 'Continue').click();

      // Goals: empty, then three (the first is the main goal).
      await check(page, vp, look);
      if (main) await shot(page, '05-goals');
      for (const g of [/^Consistent habits/, /^Fat loss/, /^Muscle building/]) await vis(page.getByRole('checkbox', { name: g })).click();
      const checked = await page.getByRole('checkbox', { checked: true }).count();
      const mainBadge = await vis(page.getByRole('checkbox', { name: /^Consistent habits, main goal/ })).count();
      console.log(`    goals ticked: ${checked}; main goal badge on Consistent habits: ${mainBadge ? 'yes' : 'no'}`);
      await check(page, vp, look);
      if (main) await shot(page, '06-goals-selected', true);
      await btn(page, 'Continue').click();

      // Training: six days (Monday–Saturday), intermediate.
      await vis(page.getByRole('tab', { name: 'Intermediate', exact: true })).click();
      for (const d of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) {
        const b = btn(page, d);
        const on = (await b.getAttribute('aria-pressed')) === 'true';
        if (on !== (d !== 'Sunday')) await b.click();
      }
      await check(page, vp, look);
      if (main) await shot(page, '07-training');
      await btn(page, 'Continue').click();

      // Right now: a desk day and 6,000 steps.
      await vis(page.getByRole('button', { name: /^Desk:/ })).click();
      await page.getByLabel('Average daily steps (optional)').fill('6000');
      await check(page, vp, look);
      if (main) await shot(page, '08-right-now');
      await btn(page, 'Continue').click();

      // Food & sleep (optional)
      await page.getByLabel('Usual bedtime').fill('23:00');
      await page.getByLabel('Usual wake time').fill('07:00');
      await check(page, vp, look);
      if (main) await shot(page, '09-food-sleep');
      await btn(page, 'Continue').click();

      // Appearance (optional): Graphite is selected for a new profile.
      await check(page, vp, look);
      if (main) await shot(page, '10-appearance');
      await btn(page, 'Continue').click();

      // Your plan
      await check(page, vp, look);
      const planText = await page.evaluate(() => document.body.innerText);
      const maint = /Maintenance\s+≈ ([\d,]+) kcal/.exec(planText);
      const target = /Daily target\s+([\d,]+) kcal/.exec(planText);
      console.log(`    plan: maintenance ≈ ${maint ? maint[1] : '?'} kcal, daily target ${target ? target[1] : '?'} kcal`);
      if (!maint || maint[1] !== '2,940' || !target || target[1] !== '2,840') {
        failures++;
        console.log('    ✗ expected maintenance ≈ 2,940 and a 2,840 kcal target for the example');
      }
      if (main) {
        await shot(page, '11-plan', true);
        await vis(btn(page, 'Maintenance estimate')).click();
        await vis(btn(page, 'What your goals change')).click();
        await shot(page, '12-plan-details', true);
      }

      // Light: pick it on the Appearance step, walk back to Welcome and forward again.
      await btn(page, 'Back').click();
      await settle(page);
      await vis(page.getByRole('tab', { name: 'Light', exact: true })).click();
      for (let i = 7; i >= 1; i--) {
        await check(page, vp, 'light');
        await btn(page, 'Back').click();
      }
      await check(page, vp, 'light');
      if (vp === 'se' && shots) await shot(page, 'light-01-welcome-se');
      for (let i = 1; i <= 8; i++) {
        await btn(page, i === 1 ? 'Get started' : 'Continue').click();
        await settle(page, 200);
        if (vp === 'se' && shots && i === 3) await shot(page, 'light-05-goals-se');
      }
      await check(page, vp, 'light');
      await btn(page, 'Get started').click();
      await page.waitForURL((u) => !/onboarding/.test(u.pathname), { timeout: 30000 });
      await page
        .getByText(/Good (morning|afternoon|evening), Sam/)
        .first()
        .waitFor({ timeout: 20000 });
      console.log('    finished: Home greets Sam');

      // Settings › Goals uses the same goal picker.
      await page.goto(`${server.origin}${server.base}settings/goals`, { waitUntil: 'load' });
      await settle(page, 800);
      {
        const safe = VIEWPORTS[vp].safe;
        const m = await measure(page, { safeTop: safe.top, safeBottom: safe.bottom });
        const l = await layoutCheck(page);
        note(vp, 'light', 'Settings › Goals', m, { ...l, footerOverlap: null });
      }

      // Text size 130 %: Redo setup from start to end.
      if (vp === 'se' || vp === 'narrow') {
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
        console.log('    redo at 130 %: saved');
      }

      const real = errors.filter((e) => !/favicon|ERR_CONNECTION|net::|Failed to load resource/.test(e));
      console.log(`    console errors: ${real.length ? real.join(' | ') : 'none'}`);
      if (real.length) failures++;
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (shots) fs.writeFileSync(path.join(outdir, 'checks.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${failures ? `✗ ${failures} problem(s)` : '✓ no overflow, footer overlap or console errors'} (Chromium emulation)`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
