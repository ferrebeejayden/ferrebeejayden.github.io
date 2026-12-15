#!/usr/bin/env node
/**
 * Screenshots of the guided plan builder (Phase 11), walking all three paths through the real
 * UI: recommended for me (every question, the muscle diagram with priority and extra emphasis,
 * split cards with details open, a slot's version sheet, the preview with an exercise being
 * edited, the saved plan), a premade plan to customise, and building from scratch. Chromium
 * emulation only, never a physical device.
 *
 *   node scripts/build-pwa.mjs --base /forge --out dist
 *   NODE_PATH=$(npm root -g) node e2e/builder-shots.cjs dist docs/screenshots/phase11
 *
 * Options
 *   --viewports iphone13,desktop   keys of VIEWPORTS in lib.cjs (iPhone 13 at 2x)
 *   --themes dark,light
 *   --flows recommended,premade,scratch
 *   --port 8241
 *   --report out.json              the in-page audit (overflow, small targets, contrast, clipping) per screenshot
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { VIEWPORTS, serve, newContext, newPage, go, seed, contentHeight, measure } = require('./lib.cjs');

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

const settle = (page, ms = 600) => page.waitForTimeout(ms);
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });

/** Takes one screenshot (and a full-length one when asked and the page scrolls). */
async function snap(run, name, { full = false, top = false } = {}) {
  const { page, vp, theme, outdir, report } = run;
  if (top) {
    // Back to the top of the page (taps further down scroll it).
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('#root *')) if (el.scrollTop > 0) el.scrollTop = 0;
    });
  }
  await settle(page, 500);
  const suffix = `${vp === 'iphone13' ? '' : `-${vp}`}-${theme}`;
  const file = `builder-${name}${suffix}.png`;
  await page.screenshot({ path: path.join(outdir, file) });
  const audit = await measure(page, { safeTop: VIEWPORTS[vp].safe.top, safeBottom: VIEWPORTS[vp].safe.bottom }).catch(() => null);
  if (audit) report.push({ file, docOverflow: audit.docOverflow, offscreen: audit.offscreen.slice(0, 5), small: audit.small.slice(0, 8), contrast: audit.contrast.slice(0, 5), truncated: audit.truncated, ariaState: audit.ariaState });
  if (full && VIEWPORTS[vp].mobile) {
    const h = await contentHeight(page);
    if (h > VIEWPORTS[vp].height + 20) {
      await page.setViewportSize({ width: VIEWPORTS[vp].width, height: h });
      await settle(page, 400);
      await page.screenshot({ path: path.join(outdir, `builder-${name}${suffix}-full.png`) });
      await page.setViewportSize({ width: VIEWPORTS[vp].width, height: VIEWPORTS[vp].height });
      await settle(page, 300);
    }
  }
}

async function start(run, pathName) {
  const { page, server } = run;
  await go(page, server, 'plans/build');
  await page.getByRole('radio', { name: new RegExp(`^${pathName}`) }).click();
  await settle(page, 300);
}

const next = (page, name = 'Next') => button(page, name).click();

/** Recommended for me: every step, the diagram, split details, a version sheet, an exercise edit, the saved plan. */
async function recommended(run) {
  const { page } = run;
  const phone = VIEWPORTS[run.vp].mobile;
  await start(run, 'Recommended for me');
  await snap(run, 'rec-01-path');
  await next(page);
  await snap(run, 'rec-02-week');
  await next(page);
  await snap(run, 'rec-03-goal');
  await next(page);
  await snap(run, 'rec-04-equipment');
  await next(page);
  // Upper chest twice (extra emphasis) from the list, side delts and calves once (priority), calves lagging.
  await page.getByRole('button', { name: /^Upper chest: not chosen/ }).click();
  await page.getByRole('button', { name: /^Upper chest: priority/ }).click();
  await page.getByRole('button', { name: /^Side delts: not chosen/ }).click();
  await page.getByRole('button', { name: /^Calves: not chosen/ }).click();
  await button(page, 'Calves is lagging').click();
  await snap(run, 'rec-05-focus', { full: true, top: true });
  await next(page);
  await snap(run, 'rec-06-style', { full: phone });
  await next(page);
  await page.getByRole('button', { name: /^Show details for/ }).first().click();
  await snap(run, 'rec-07-split', { full: true });
  await next(page, 'Choose workouts');
  await snap(run, 'rec-08-days', { full: phone });
  await page.getByRole('button', { name: /Change version$/ }).first().click();
  await settle(page, 700);
  await snap(run, 'rec-09-version-sheet');
  await page.getByRole('dialog').getByRole('radio').nth(2).click();
  await snap(run, 'rec-10-version-preview');
  await page.getByRole('button', { name: /^Use / }).click();
  await snap(run, 'rec-11-days-changed');
  await next(page, 'Review plan');
  await snap(run, 'rec-12-review', { full: true });
  await page.getByRole('button', { name: /\. Edit$/ }).first().click();
  await settle(page, 600);
  await button(page, 'Increase Reps, high end').click();
  await button(page, 'Increase Warm-up sets').click();
  await snap(run, 'rec-13-exercise-edit');
  await page.keyboard.press('Escape');
  await settle(page, 600);
  await button(page, 'Activate training plan').click();
  await page.waitForURL(/\/training$/, { timeout: 15000 });
  await settle(page, 600);
  await snap(run, 'rec-14-activated');
}

/** Start from a premade plan: the ranked list, its days, fill every day, the review. */
async function premade(run) {
  const { page } = run;
  await start(run, 'Start from a premade plan');
  await next(page);
  await snap(run, 'pre-01-plans', { full: VIEWPORTS[run.vp].mobile });
  await page.getByRole('button', { name: /Fits:/ }).first().click();
  await snap(run, 'pre-02-days');
  await button(page, 'Fill every day for me').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Fill every day', exact: true }).click();
  await snap(run, 'pre-03-filled');
  await next(page, 'Review plan');
  await snap(run, 'pre-04-review');
}

/** Build from scratch: empty days, fill every day, one day with your own exercises, the review. */
async function scratch(run) {
  const { page } = run;
  await start(run, 'Build from scratch');
  for (let i = 0; i < 6; i++) await next(page);
  await next(page, 'Choose workouts');
  await snap(run, 'scr-01-days-empty');
  await page.getByRole('button', { name: /Choose a version$/ }).first().click();
  await settle(page, 700);
  await snap(run, 'scr-02-version-sheet');
  await page.keyboard.press('Escape');
  await settle(page, 500);
  await button(page, 'Fill every day for me').click();
  await snap(run, 'scr-03-filled');
  await page.getByRole('button', { name: /Change version$/ }).last().click();
  await settle(page, 700);
  await page.getByRole('radio', { name: /^Your own exercises/ }).click();
  await page.getByRole('button', { name: 'Use your own exercises' }).click();
  await next(page, 'Review plan');
  await snap(run, 'scr-04-review-own', { full: VIEWPORTS[run.vp].mobile });
}

const FLOWS = { recommended, premade, scratch };

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/builder-shots.cjs <dist> <outdir> [--viewports iphone13,desktop] [--themes dark,light] [--flows recommended,premade,scratch] [--port 8241]');
    process.exit(2);
  }
  const vps = String(a.viewports || 'iphone13,desktop').split(',');
  const themes = String(a.themes || 'dark,light').split(',');
  const flows = String(a.flows || 'recommended,premade,scratch').split(',');
  fs.mkdirSync(outdir, { recursive: true });
  const server = await serve(dist, { port: Number(a.port || 8241), base: '/forge/' });
  const browser = await chromium.launch();
  const report = [];
  let failed = false;
  try {
    for (const vp of vps) {
      // Desktop: dark only (the layout is what differs); phones: every theme asked for.
      for (const theme of vp === 'iphone13' ? themes : themes.slice(0, 1)) {
        const ctx = await newContext(browser, vp, { colorScheme: theme === 'light' ? 'light' : 'dark', dpr: vp === 'iphone13' ? 2 : undefined });
        const { page, errors } = await newPage(ctx, vp);
        await seed(page, server);
        errors.length = 0;
        for (const f of flows) {
          try {
            await FLOWS[f]({ page, server, vp, theme, outdir, report });
          } catch (e) {
            failed = true;
            console.error(`[${vp} ${theme} ${f}] ${String(e.message || e).split('\n')[0]}`);
            await page.screenshot({ path: path.join(outdir, `builder-error-${f}-${vp}-${theme}.png`) }).catch(() => {});
          }
        }
        if (errors.length) console.warn(`[${vp} ${theme}] console errors:\n  ${[...new Set(errors)].slice(0, 10).join('\n  ')}`);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  const issues = report.filter((r) => r.docOverflow || r.offscreen.length || r.small.length || r.contrast.length || r.truncated.length || r.ariaState.length);
  if (a.report) fs.writeFileSync(String(a.report), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`${report.length} screenshots, ${issues.length} with audit findings${a.report ? ` (see ${a.report})` : ''}`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
