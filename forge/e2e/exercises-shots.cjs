#!/usr/bin/env node
/**
 * Phase 11 screenshots of the exercise library work: the exercise guide (About tab), the
 * builder's swap sheet, the picker in replace mode (tiers with reasons), the filter sheet
 * (movement and Show hidden) and a gym's "Not available here" equipment. Demo data; the gym
 * gets the Smith machine marked as not available through its own screen first.
 *
 *   node scripts/build-pwa.mjs --base /forge --out dist
 *   NODE_PATH=$(npm root -g) node e2e/exercises-shots.cjs dist docs/screenshots/phase11
 *
 * Options
 *   --themes dark,light   colour schemes
 *   --port 8241           static server port
 *   --only detail,picker  names of shots to take
 *
 * Writes <outdir>/exercises-<shot>-<theme>.png (iPhone 13, 390×844, deviceScaleFactor 2).
 * Chromium emulation only — not a substitute for checking on a real phone.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { serve, newContext, newPage, go, seed, contentHeight, VIEWPORTS } = require('./lib.cjs');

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

const VP = 'iphone13';

async function snap(page, file, { full = false } = {}) {
  await page.waitForTimeout(500);
  if (full) {
    const h = await contentHeight(page);
    if (h > VIEWPORTS[VP].height + 20) {
      await page.setViewportSize({ width: VIEWPORTS[VP].width, height: h });
      await page.waitForTimeout(500);
      await page.screenshot({ path: file });
      await page.setViewportSize({ width: VIEWPORTS[VP].width, height: VIEWPORTS[VP].height });
      await page.waitForTimeout(200);
      return;
    }
  }
  await page.screenshot({ path: file });
}

/** Marks the Smith machine as not available at the demo gym, through the gym screen. */
async function markSmithUnavailable(page, server) {
  await go(page, server, 'gyms');
  await page.getByText('City Gym', { exact: true }).first().click();
  await page.waitForTimeout(800);
  const chip = page.getByLabel(/^Smith machine: available/i);
  if (await chip.count()) await chip.first().click();
  await page.waitForTimeout(400);
}

const SHOTS = {
  async gym(page, server, out) {
    await go(page, server, 'gyms');
    await page.getByText('City Gym', { exact: true }).first().click();
    await page.waitForTimeout(800);
    await snap(page, out('gym'), { full: true });
  },
  async detail(page, server, out) {
    await go(page, server, 'exercises/incline-press-dumbbell');
    await page.waitForTimeout(800);
    await snap(page, out('detail'));
    await snap(page, out('detail-full'), { full: true });
  },
  async picker(page, server, out) {
    await go(page, server, 'templates');
    await page.getByText('Upper B', { exact: true }).first().click();
    await page.waitForTimeout(1000);
    // The exercise's sheet: Swap (same movement, with reasons), then Choose any exercise (picker).
    await page.getByRole('button', { name: /^1\. Incline Bench Press/ }).click();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: /^Swap for another/ }).first().click();
    await page.waitForTimeout(900);
    await snap(page, out('swap'));
    await page.getByRole('button', { name: 'Choose any exercise' }).click();
    await page.waitForTimeout(1500);
    await snap(page, out('picker'));
    await snap(page, out('picker-full'), { full: true });
  },
  async filters(page, server, out) {
    await go(page, server, 'exercises');
    await page.getByRole('button', { name: /^Filters/ }).first().click();
    await page.waitForTimeout(700);
    // The first view already shows the new Movement section.
    await snap(page, out('filters'));
    const hidden = page.getByText('Show hidden exercises', { exact: true }).first();
    await hidden.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await snap(page, out('filters-hidden'));
  },
};

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/exercises-shots.cjs <dist> <outdir> [--themes dark,light] [--port 8241] [--only detail,picker,filters,gym]');
    process.exit(2);
  }
  const themes = String(a.themes || 'dark,light').split(',');
  const only = a.only ? String(a.only).split(',') : Object.keys(SHOTS);
  fs.mkdirSync(outdir, { recursive: true });
  const server = await serve(dist, { port: Number(a.port || 8241), base: '/forge/' });
  const browser = await chromium.launch();
  try {
    for (const theme of themes) {
      const ctx = await newContext(browser, VP, { colorScheme: theme, dpr: 2 });
      const { page, errors } = await newPage(ctx, VP);
      await seed(page, server);
      await markSmithUnavailable(page, server);
      errors.length = 0;
      for (const name of only) {
        const out = (shot) => path.join(outdir, `exercises-${shot}-${theme}.png`);
        try {
          await SHOTS[name](page, server, out);
        } catch (e) {
          console.warn(`[${theme}] ${name} failed: ${String(e.message || e).split('\n')[0]}`);
        }
      }
      if (errors.length) console.warn(`[${theme}] console errors:\n  ${[...new Set(errors)].slice(0, 10).join('\n  ')}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
