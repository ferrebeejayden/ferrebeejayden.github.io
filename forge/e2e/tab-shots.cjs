#!/usr/bin/env node
/**
 * Screenshots of the four hub tabs (Training, Nutrition, Health, Profile) with demo data, and
 * each tab's scroll length, for before/after comparisons of the tab layouts.
 *
 *   node scripts/build-pwa.mjs --out dist
 *   NODE_PATH=$(npm root -g) node e2e/tab-shots.cjs dist docs/screenshots/phase9.1/tabs --prefix after
 *
 * Options
 *   --prefix after           file name prefix (<prefix>-<tab>.png, <prefix>-<tab>-full.png)
 *   --viewports iphone13     keys of VIEWPORTS in lib.cjs (non-iPhone 13 files get a -<viewport> suffix)
 *   --themes dark            dark,light
 *   --dpr 2                  device pixel ratio
 *   --port 8231              static server port
 *   --empty                  a fresh profile (nothing logged) instead of the demo data
 *
 * Writes <outdir>/<prefix>-<tab>[-<viewport>][-<theme>].png (viewport) and …-full.png (whole
 * scroll length), and prints the scroll length of each tab in CSS px. Chromium emulation only.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { VIEWPORTS, serve, newContext, newPage, go, seed, contentHeight } = require('./lib.cjs');

const TABS = ['training', 'nutrition', 'health', 'profile'];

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

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/tab-shots.cjs <dist> <outdir> [--prefix after] [--viewports iphone13] [--themes dark] [--dpr 2] [--port 8231] [--empty]');
    process.exit(2);
  }
  const prefix = a.prefix || 'after';
  const vps = String(a.viewports || 'iphone13').split(',');
  const themes = String(a.themes || 'dark').split(',');
  const dpr = Number(a.dpr || 2);
  fs.mkdirSync(outdir, { recursive: true });
  const server = await serve(dist, { port: Number(a.port || 8231), base: '/forge/' });
  const browser = await chromium.launch();
  const lengths = [];
  try {
    for (const vp of vps) {
      const ctx = await newContext(browser, vp, { colorScheme: themes[0] === 'light' ? 'light' : 'dark', dpr });
      const { page, errors } = await newPage(ctx, vp);
      await seed(page, server, { empty: !!a.empty });
      errors.length = 0;
      for (const tab of TABS) {
        for (const theme of themes) {
          await page.emulateMedia({ colorScheme: theme === 'light' ? 'light' : 'dark' });
          await go(page, server, tab);
          await page.waitForTimeout(700);
          const suffix = `${vp === 'iphone13' ? '' : `-${vp}`}${themes.length > 1 || theme !== 'dark' ? `-${theme}` : ''}`;
          await page.screenshot({ path: path.join(outdir, `${prefix}-${tab}${suffix}.png`) });
          const h = await contentHeight(page);
          lengths.push({ viewport: vp, theme, tab, height: h, screens: Number((h / VIEWPORTS[vp].height).toFixed(2)) });
          if (h > VIEWPORTS[vp].height + 20) {
            await page.setViewportSize({ width: VIEWPORTS[vp].width, height: h });
            await page.waitForTimeout(400);
            await page.screenshot({ path: path.join(outdir, `${prefix}-${tab}${suffix}-full.png`) });
            await page.setViewportSize({ width: VIEWPORTS[vp].width, height: VIEWPORTS[vp].height });
            await page.waitForTimeout(200);
          }
        }
      }
      if (errors.length) console.warn(`[${vp}] console errors:\n  ${[...new Set(errors)].slice(0, 10).join('\n  ')}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  console.table(lengths);
  fs.writeFileSync(path.join(outdir, `${prefix}-lengths.json`), `${JSON.stringify(lengths, null, 2)}\n`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
