#!/usr/bin/env node
/**
 * Screenshots of exercise education, the library filters and the muscle map, with demo data.
 *
 *   EXPO_PUBLIC_SOCIAL_STUB=1 node scripts/build-pwa.mjs --base /forge --out dist
 *   NODE_PATH=$(npm root -g) node e2e/education-shots.cjs dist docs/screenshots/phase10
 *
 * Options
 *   --viewports iphone13,pixel7   keys of VIEWPORTS in lib.cjs (390×844 and 412×915)
 *   --theme dark                  dark or light
 *   --dpr 2                       device pixel ratio
 *   --port 4630                   static server port
 *   --only name,name              only these shots
 *
 * Writes <outdir>/education/<shot>-<viewport>.jpg and <outdir>/muscles/<shot>-<viewport>.jpg.
 * The demo backup gets two placeholder video links (a YouTube address with a dummy id and an
 * example.com page), so the link cards can be shown; nothing is loaded from either.
 * Chromium emulation only — not a substitute for checking on a real phone.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { VIEWPORTS, serve, newContext, newPage, go, seed } = require('./lib.cjs');

const PULLDOWN = 'lat-pulldown-wide-grip';
const EQUIPMENT_ID = '5d2f3c1a-7b4e-4f6a-9c8d-1e2f3a4b5c6d';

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

/** Placeholder links on the pulldown: the user's own (YouTube form, dummy id) and the machine's. */
function extend(backup) {
  const T = backup.tables;
  const now = Date.now();
  const gymId = T.gyms[0].id;
  const row = (r) => ({ created_at: now, updated_at: now, deleted_at: null, ...r });
  (T.exercise_prefs = T.exercise_prefs || []).push(row({ id: PULLDOWN, video_url: 'https://www.youtube.com/watch?v=xxxxxxxxxxx' }));
  (T.equipment = T.equipment || []).push(
    row({ id: EQUIPMENT_ID, gym_id: gymId, name: 'Lat pulldown (station 3)', kind: 'cable', increment_kg: 5, video_url: 'https://example.com/city-gym/lat-pulldown-setup' }),
  );
  (T.equipment_settings = T.equipment_settings || []).push(
    row({ id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', exercise_id: PULLDOWN, gym_id: gymId, equipment_id: EQUIPMENT_ID, values_json: JSON.stringify({ Seat: '4', 'Thigh pad': '3' }), last_used_at: now }),
  );
  backup.meta.gymId = gymId;
}

const settle = (page, ms = 500) => page.waitForTimeout(ms);

/** Scrolls the app's main scroll view so `text` sits near the top of the screen. */
async function scrollTo(page, text, offset = 90) {
  const loc = page.getByText(text, { exact: true }).first();
  await loc.waitFor({ timeout: 8000 });
  await page.evaluate(
    ({ el, offset }) => {
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      if (!p) return;
      const top = el.getBoundingClientRect().top - p.getBoundingClientRect().top + p.scrollTop - offset;
      p.scrollTop = Math.max(0, top);
    },
    { el: await loc.elementHandle(), offset },
  );
  await settle(page, 500);
}

async function scrollTop(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('#root *')) if (el.scrollTop > 0) el.scrollTop = 0;
  });
  await settle(page, 400);
}

const SHOTS = [
  {
    dir: 'education',
    name: 'exercise-demo',
    run: async (page, server) => {
      await go(page, server, '/exercises/bench-press-barbell');
      await settle(page, 1300); // part-way through a repetition
    },
  },
  {
    dir: 'education',
    name: 'exercise-demo-reduced-motion',
    reducedMotion: true,
    run: async (page, server) => {
      await go(page, server, '/exercises/back-squat-barbell');
    },
  },
  {
    dir: 'education',
    name: 'exercise-setup-steps',
    run: async (page, server) => {
      await go(page, server, '/exercises/back-squat-barbell');
      await scrollTo(page, 'Equipment and setup');
    },
  },
  {
    dir: 'education',
    name: 'exercise-videos',
    run: async (page, server) => {
      await go(page, server, '/exercises/bench-press-barbell');
      await scrollTo(page, 'Videos');
    },
  },
  {
    dir: 'education',
    name: 'user-video-link',
    run: async (page, server) => {
      await go(page, server, `/exercises/${PULLDOWN}`);
      await scrollTo(page, 'Videos');
    },
  },
  {
    dir: 'education',
    name: 'video-link-sheet',
    run: async (page, server) => {
      await go(page, server, '/exercises/bench-press-barbell');
      await scrollTo(page, 'Videos');
      await page.getByRole('button', { name: /^Add a video link for / }).first().click();
      await settle(page, 600);
      await page.getByLabel('Video link', { exact: true }).fill('https://youtu.be/xxxxxxxxxxx?t=42');
      await settle(page, 400);
    },
  },
  {
    dir: 'education',
    name: 'machine-video',
    run: async (page, server, meta) => {
      await go(page, server, `/gyms/${meta.gymId}?machine=${EQUIPMENT_ID}`);
      await settle(page, 900);
      await scrollTo(page, 'Notes', 120);
    },
  },
  {
    dir: 'education',
    name: 'filters-sheet',
    run: async (page, server) => {
      await go(page, server, '/exercises');
      await page.getByRole('button', { name: /^Filters/ }).first().click();
      await settle(page, 600);
      for (const label of ['Beginner', 'Dumbbell']) {
        await page.getByRole('button', { name: label, exact: true }).first().click();
        await settle(page, 200);
      }
    },
  },
  {
    dir: 'education',
    name: 'filters-muscles',
    run: async (page, server) => {
      await go(page, server, '/exercises');
      await page.getByRole('button', { name: /^Filters/ }).first().click();
      await settle(page, 600);
      await scrollTo(page, 'Muscles', 140);
      for (const label of ['Glutes', 'Hamstrings']) {
        await page.getByRole('button', { name: label, exact: true }).last().click();
        await settle(page, 200);
      }
    },
  },
  {
    dir: 'education',
    name: 'filters-active',
    run: async (page, server) => {
      await go(page, server, '/exercises');
      await page.getByRole('button', { name: /^Filters/ }).first().click();
      await settle(page, 600);
      for (const label of ['Beginner', 'Dumbbell']) {
        await page.getByRole('button', { name: label, exact: true }).first().click();
        await settle(page, 200);
      }
      await scrollTo(page, 'Muscles', 140);
      await page.getByRole('button', { name: 'Glutes', exact: true }).last().click();
      await settle(page, 200);
      await page.getByRole('button', { name: /^Show \d+ results?$/ }).first().click();
      await settle(page, 800);
    },
  },
  {
    dir: 'muscles',
    name: 'muscle-map',
    run: async (page, server) => {
      await go(page, server, '/progress/muscles');
      await settle(page, 600);
    },
  },
  {
    dir: 'muscles',
    name: 'muscle-selected-front',
    run: async (page, server) => {
      await go(page, server, '/progress/muscles?muscle=quads');
      await page.getByRole('tab', { name: 'Front', exact: true }).click();
      await settle(page, 500);
      await scrollTo(page, 'Last 4 weeks', 70);
    },
  },
  {
    dir: 'muscles',
    name: 'muscle-selected-back',
    run: async (page, server) => {
      await go(page, server, '/progress/muscles?muscle=lats');
      await page.getByRole('tab', { name: 'Back', exact: true }).click();
      await settle(page, 500);
      await scrollTo(page, 'Last 4 weeks', 70);
    },
  },
  {
    dir: 'muscles',
    name: 'muscle-detail',
    run: async (page, server) => {
      await go(page, server, '/progress/muscles');
      await page.getByRole('button', { name: /^Quads:/ }).first().click();
      await settle(page, 900);
    },
  },
  {
    dir: 'muscles',
    name: 'muscle-detail-exercises',
    run: async (page, server) => {
      await go(page, server, '/progress/muscles?muscle=chest');
      await scrollTo(page, 'Exercises that trained it', 80);
    },
  },
];

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/education-shots.cjs <dist> <outdir> [--viewports iphone13,pixel7] [--theme dark] [--dpr 2] [--port 4630] [--only a,b]');
    process.exit(2);
  }
  const vps = String(a.viewports || 'iphone13,pixel7').split(',');
  const theme = a.theme === 'light' ? 'light' : 'dark';
  const dpr = Number(a.dpr || 2);
  const only = a.only ? new Set(String(a.only).split(',')) : null;
  const server = await serve(dist, { port: Number(a.port || 4630), base: '/forge/' });
  const browser = await chromium.launch();
  const problems = [];
  try {
    for (const vp of vps) {
      for (const reducedMotion of [false, true]) {
        const shots = SHOTS.filter((s) => !!s.reducedMotion === reducedMotion && (!only || only.has(s.name)));
        if (!shots.length) continue;
        const ctx = await newContext(browser, vp, { colorScheme: theme, dpr, reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
        const { page, errors } = await newPage(ctx, vp);
        const meta = await seed(page, server, { extend });
        for (const s of shots) {
          try {
            await s.run(page, server, meta);
            const dir = path.join(outdir, s.dir);
            fs.mkdirSync(dir, { recursive: true });
            const file = path.join(dir, `${s.name}-${vp}.jpg`);
            await page.screenshot({ path: file, type: 'jpeg', quality: 82 });
            console.log(`${VIEWPORTS[vp].label}: ${file}`);
          } catch (e) {
            problems.push(`${vp} ${s.name}: ${e.message.split('\n')[0]}`);
          }
          if (errors.length) problems.push(`${vp} ${s.name}: console ${errors.splice(0).join(' | ')}`);
          await scrollTop(page);
        }
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
