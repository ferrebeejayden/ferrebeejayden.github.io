#!/usr/bin/env node
/**
 * Screenshots of progression on Friends, in Chromium phone emulation (not physical devices).
 *
 *   EXPO_PUBLIC_SOCIAL_STUB=1 node scripts/build-pwa.mjs --base /forge --out /tmp/stub
 *   node scripts/build-pwa.mjs --base /forge --out /tmp/plain
 *   NODE_PATH=$(npm root -g) node e2e/progression-social-shots.cjs /tmp/stub /tmp/plain docs/screenshots/phase10/social
 *
 * The stub build uses the in-memory stand-in Friends server and its demo friends (Sam, Jo). Its
 * people and numbers are test fixtures, and so is "your" progression: the page sets
 * `__FORGE_PROGRESSION_STATE__` (read only by stub builds) because the progression engine isn't
 * wired into this build yet. The plain build has no server configured and shows the honest
 * "not configured" state. Writes <out>/<nn>-<screen>-<viewport>.jpg and <out>/results.json
 * (overflow, small touch targets and console errors per shot).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { serve, newContext, newPage, go, measure } = require('./lib.cjs');

const [stubDir, plainDir, outDir = 'docs/screenshots/phase10/social'] = process.argv.slice(2);
if (!stubDir || !plainDir) {
  console.error('usage: node e2e/progression-social-shots.cjs <stub dist> <plain dist> [outdir]');
  process.exit(2);
}
const PORT = 4650;
const VIEWPORTS = [
  { key: 'iphone13', tag: '390x844' },
  { key: 'pixel7', tag: '412x915' },
];

// ───────────── Fixture: "your" progression (stub builds only) ─────────────

const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function addDays(k, n) {
  const d = new Date(`${k}T12:00:00`);
  d.setDate(d.getDate() + n);
  return key(d);
}
function fixtureState() {
  const today = key(new Date());
  const monday = addDays(today, -((new Date(`${today}T12:00:00`).getDay() + 6) % 7));
  const lp = (level) => ({ level, xp: level * 120, levelXp: level * 100, nextXp: level * 140, toNext: 0.5 });
  const mastery = (exerciseId, name, level, rank) => ({
    ...lp(level),
    exerciseId,
    name,
    category: 'strength',
    rank,
    next: null,
    days: 10,
    workingSets: 40,
    recordDays: 2,
    firstDate: addDays(today, -80),
    lastDate: today,
  });
  const events = [];
  const session = (day, id, extra = []) => {
    events.push(
      { day, source: 'training_day', xp: 25, attribute: 'consistency' },
      { day, source: 'working_sets', xp: 40, attribute: 'strength', sessionId: id },
      { day, source: 'plan', xp: 15, attribute: null, sessionId: id },
    );
    for (const s of extra) events.push({ day, source: s, xp: 20, attribute: 'strength', sessionId: id });
  };
  for (const [w, days] of [
    [3, [0, 2, 4]],
    [2, [0, 3]],
    [1, [0, 2, 4]],
  ])
    days.forEach((d, i) => session(addDays(monday, -7 * w + d), `w${w}-${i}`, i === 1 ? ['improvement'] : []));
  session(monday, 'w0-0', ['record', 'improvement']);
  if (today > monday) session(addDays(monday, 1) > today ? today : addDays(monday, 1), 'w0-1');
  const ATTR = { strength: ['Strength', 9], endurance: ['Endurance', 5], consistency: ['Consistency', 8], mobility: ['Mobility', 3], recovery: ['Recovery', 4] };
  return {
    asOf: today,
    overall: { ...lp(11), levelSince: addDays(today, -6) },
    attributes: Object.entries(ATTR).map(([k, [label, level]]) => ({ ...lp(level), key: k, label, last28Xp: 300, weekly: [], levelSince: null })),
    mastery: [
      mastery('bench-press-barbell', 'Bench Press (Barbell)', 11, 'C'),
      mastery('back-squat-barbell', 'Back Squat (Barbell)', 9, 'D'),
      mastery('romanian-deadlift-barbell', 'Romanian Deadlift (Barbell)', 6, 'D'),
      mastery('deadlift-barbell', 'Deadlift (Barbell)', 4, 'E'),
    ],
    streak: { weeks: 3, best: 5, target: 3, thisWeek: 2, onBreak: false },
    bySource: {},
    weekly: [],
    last28Xp: 1200,
    milestones: [],
    counts: { workouts: 34, trainingDays: 34, workingSets: 400, records: 12, cardioMinutes: 0, mobilityDays: 0, restDays: 0, checkins: 0, sleepGoalNights: 0, habitsDone: 0 },
    duplicateSessions: [],
    events,
  };
}

// ───────────── Helpers ─────────────

const results = [];
fs.mkdirSync(outDir, { recursive: true });

async function shot(page, errors, name, tag) {
  await page.waitForTimeout(700);
  const file = path.join(outDir, `${name}-${tag}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 82 });
  const m = await measure(page, {});
  results.push({ shot: path.basename(file), overflow: m.docOverflow, small: m.small, offscreen: m.offscreen, errors: [...errors] });
  console.log(
    `${m.docOverflow || m.small.length || errors.length ? 'CHECK' : 'ok   '} ${path.basename(file)}${m.small.length ? ` small: ${JSON.stringify(m.small).slice(0, 200)}` : ''}${errors.length ? ` errors: ${errors.slice(0, 2).join(' | ')}` : ''}`,
  );
}

const text = (page, t) => page.getByText(t, { exact: false }).filter({ visible: true }).first();
async function visible(page, t, timeout = 15000) {
  await text(page, t).waitFor({ state: 'visible', timeout });
}
async function tap(page, t) {
  await text(page, t).click();
  await page.waitForTimeout(600);
}
/** Scrolls the screen's scroll view so `t` sits near the top, below the header. */
async function scrollTo(page, t, offset = 110) {
  const el = page.getByText(t, { exact: true }).filter({ visible: true }).first();
  await el.waitFor({ state: 'visible', timeout: 15000 });
  const vp = page.viewportSize();
  await page.mouse.move(vp.width / 2, vp.height / 2);
  // Wheel the screen's scroll view (whatever element it is) until `t` sits below the header.
  for (let i = 0; i < 6; i++) {
    const box = await el.boundingBox();
    if (!box || Math.abs(box.y - offset) < 8) break;
    await page.mouse.wheel(0, box.y - offset);
    await page.waitForTimeout(350);
  }
}

// ───────────── Shots ─────────────

async function stubShots(browser, vp) {
  const server = await serve(stubDir, { port: PORT, base: '/forge/' });
  const ctx = await newContext(browser, vp.key, { colorScheme: 'dark', dpr: 2 });
  await ctx.addInitScript((state) => {
    window.__FORGE_PROGRESSION_STATE__ = state;
  }, fixtureState());
  const { page, errors } = await newPage(ctx, vp.key);
  try {
    await go(page, server, 'social');
    await visible(page, 'Create your Friends profile', 30000);
    await page.getByLabel('Handle').fill('jay_lifts');
    await page.getByLabel('Display name').fill('Jay');
    await tap(page, 'Create profile');
    await visible(page, 'Shared with you');

    // 1. Friends settings: the new progression switches (all off until chosen).
    await page.getByRole('button', { name: 'Friends settings and privacy' }).click();
    await visible(page, 'Share level and attributes');
    await scrollTo(page, 'Progression');
    await shot(page, errors, '01-settings-progression-off', vp.tag);
    for (const name of ['Share level and attributes', 'Share mastery ranks', 'Share streak', 'Appear on leaderboards']) {
      await page.getByRole('switch', { name }).click();
      await page.waitForTimeout(700);
    }
    await scrollTo(page, 'Progression');
    await shot(page, errors, '02-settings-progression-on', vp.tag);
    await page.goBack();
    await page.waitForTimeout(800);

    // 2. The feed: a friend's PR shows their mastery rank because they share mastery.
    await scrollTo(page, 'set a PR', 160);
    await shot(page, errors, '03-feed-pr-rank', vp.tag);

    // 3. A friend's profile with shared progression.
    await page.getByRole('tab', { name: 'Friends' }).click();
    await page.waitForTimeout(600);
    await tap(page, 'Sam Rivera');
    await visible(page, 'Top mastery ranks');
    await shot(page, errors, '04-friend-profile', vp.tag);
    await scrollTo(page, 'Pinned achievements', 300);
    await shot(page, errors, '05-friend-profile-more', vp.tag);

    // 4. Compare: only what both share.
    await tap(page, 'Compare with me');
    await visible(page, 'Exercises you both share');
    await shot(page, errors, '06-compare', vp.tag);
    await page.goBack();
    await page.waitForTimeout(600);
    await page.goBack();
    await page.waitForTimeout(800);

    // 5. Progression leaderboard (you opted in above).
    await page.getByRole('tab', { name: 'Challenges' }).click();
    await page.waitForTimeout(600);
    await tap(page, 'Progression leaderboards');
    await visible(page, 'Training days, up to 7 a week.');
    await visible(page, 'Sam Rivera');
    await shot(page, errors, '07-leaderboard-consistency', vp.tag);
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await visible(page, 'planned');
    await shot(page, errors, '08-leaderboard-plan', vp.tag);
    await page.goBack();
    await page.waitForTimeout(800);

    // 6. A progress challenge: consent, then its board.
    await page.getByRole('tab', { name: 'Challenges' }).click();
    await page.waitForTimeout(600);
    await tap(page, 'Four weeks of training days');
    await tap(page, 'Join challenge');
    await visible(page, 'Appear in challenges?');
    await shot(page, errors, '09-progress-challenge-consent', vp.tag);
    await tap(page, 'Turn on');
    await visible(page, 'Leaderboard');
    await visible(page, 'Jo Okafor');
    await shot(page, errors, '10-progress-challenge', vp.tag);
  } finally {
    await ctx.close();
    await server.close();
  }
}

async function plainShots(browser, vp) {
  const server = await serve(plainDir, { port: PORT, base: '/forge/' });
  const ctx = await newContext(browser, vp.key, { colorScheme: 'dark', dpr: 2 });
  const { page, errors } = await newPage(ctx, vp.key);
  try {
    await go(page, server, 'social');
    await visible(page, 'Friends needs the optional Forge server', 30000);
    await shot(page, errors, '11-not-configured', vp.tag);
  } finally {
    await ctx.close();
    await server.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const vp of VIEWPORTS) {
      await stubShots(browser, vp);
      await plainShots(browser, vp);
    }
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ note: 'Chromium emulation only; stub Friends server and fixture progression for 01–10', results }, null, 2));
  const bad = results.filter((r) => r.overflow || r.errors.length);
  process.exit(bad.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
