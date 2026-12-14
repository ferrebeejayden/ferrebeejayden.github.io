#!/usr/bin/env node
/**
 * Before/after screenshots of the training screens (Phase 11): the Training tab with demo data
 * and empty, explore plans, the plan builder, My workouts, the exercise library and one exercise,
 * progress, and the first onboarding screen on a fresh profile. Chromium emulation only.
 *
 *   node scripts/build-pwa.mjs --base /forge --out dist
 *   NODE_PATH=$(npm root -g) node e2e/training-shots.cjs dist docs/screenshots/phase11 --prefix before
 *
 * Options
 *   --prefix before        file name prefix (<prefix>-<name>.png, <prefix>-<name>-full.png)
 *   --viewports iphone13   keys of VIEWPORTS in lib.cjs (non-iPhone 13 files get a -<viewport> suffix)
 *   --themes dark          dark,light
 *   --port 8233            static server port
 *   --only training,plans  names of SHOTS to take
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { VIEWPORTS, serve, newContext, newPage, go, seed, contentHeight } = require('./lib.cjs');

/** name → route; `empty` uses a fresh onboarded profile, `fresh` a never-onboarded one. */
const SHOTS = [
  { name: 'training', route: 'training' },
  { name: 'training-empty', route: 'training', empty: true },
  { name: 'plans', route: 'plans' },
  { name: 'plan-builder', route: 'plans/build' },
  { name: 'my-workouts', route: 'templates' },
  { name: 'exercises', route: 'exercises' },
  { name: 'exercise-detail', route: 'exercises/bench-press-barbell' },
  { name: 'progress', route: 'progress' },
  { name: 'onboarding', route: 'onboarding', fresh: true },
];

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

async function shoot(page, server, vp, theme, shot, outdir, prefix, themes, lengths) {
  await page.emulateMedia({ colorScheme: theme === 'light' ? 'light' : 'dark' });
  await go(page, server, shot.route);
  await page.waitForTimeout(900);
  const suffix = `${vp === 'iphone13' ? '' : `-${vp}`}${themes.length > 1 || theme !== 'dark' ? `-${theme}` : ''}`;
  await page.screenshot({ path: path.join(outdir, `${prefix}-${shot.name}${suffix}.png`) });
  const h = await contentHeight(page);
  lengths.push({ viewport: vp, theme, shot: shot.name, height: h, screens: Number((h / VIEWPORTS[vp].height).toFixed(2)) });
  if (h > VIEWPORTS[vp].height + 20 && h < 12000) {
    await page.setViewportSize({ width: VIEWPORTS[vp].width, height: h });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(outdir, `${prefix}-${shot.name}${suffix}-full.png`) });
    await page.setViewportSize({ width: VIEWPORTS[vp].width, height: VIEWPORTS[vp].height });
    await page.waitForTimeout(200);
  }
}

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/training-shots.cjs <dist> <outdir> [--prefix before] [--viewports iphone13] [--themes dark] [--port 8233] [--only a,b]');
    process.exit(2);
  }
  const prefix = a.prefix || 'after';
  const vps = String(a.viewports || 'iphone13').split(',');
  const themes = String(a.themes || 'dark').split(',');
  const only = a.only ? new Set(String(a.only).split(',')) : null;
  const shots = SHOTS.filter((s) => !only || only.has(s.name));
  fs.mkdirSync(outdir, { recursive: true });
  const server = await serve(dist, { port: Number(a.port || 8233), base: '/forge/' });
  const browser = await chromium.launch();
  const lengths = [];
  try {
    for (const vp of vps) {
      for (const kind of ['demo', 'empty', 'fresh']) {
        const group = shots.filter((s) => (kind === 'fresh' ? s.fresh : kind === 'empty' ? s.empty : !s.fresh && !s.empty));
        if (!group.length) continue;
        const ctx = await newContext(browser, vp, { colorScheme: themes[0] === 'light' ? 'light' : 'dark', dpr: 2 });
        const { page, errors } = await newPage(ctx, vp);
        if (kind !== 'fresh') await seed(page, server, { empty: kind === 'empty' });
        errors.length = 0;
        for (const shot of group) for (const theme of themes) await shoot(page, server, vp, theme, shot, outdir, prefix, themes, lengths);
        if (errors.length) console.warn(`[${vp} ${kind}] console errors:\n  ${[...new Set(errors)].slice(0, 10).join('\n  ')}`);
        await ctx.close();
      }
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
