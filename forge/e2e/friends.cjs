#!/usr/bin/env node
/**
 * Friends flows in Chromium phone emulation against the social stub build
 * (EXPO_PUBLIC_SOCIAL_STUB=1: an in-memory friend world, no network, no Supabase).
 *
 *   node e2e/journeys.cjs --out /tmp/j --keep-build /tmp/stub      # builds the stub PWA once
 *   node e2e/pagesServer.cjs /tmp/stub/site 8351 &
 *   node e2e/friends.cjs http://127.0.0.1:8351/forge /tmp/friends "iPhone 13"
 *   node e2e/friends.cjs http://127.0.0.1:8351/forge /tmp/friends "Pixel 7"
 *
 * 28 checks: profile creation, feed and kudos, importing a shared template, invites (create,
 * type a code, deep link without a profile, malformed link), challenge consent and leaderboard,
 * privacy switches off by default, touch targets, horizontal overflow and console errors.
 * The demo world lives in memory per page load, so the script navigates inside the app (taps
 * and history.back) and only reloads on purpose. Writes <out>/<device>-results.json and
 * screenshots. The real Supabase path is covered by `npm run test:db`, not by this script.
 */
'use strict';

const { chromium, devices } = require('playwright');
const fs = require('fs');

const base = process.argv[2] || 'http://127.0.0.1:8351/forge';
const out = process.argv[3] || require('os').tmpdir() + '/forge-friends';
const deviceName = process.argv[4] || 'iPhone 13';
const tag = deviceName.replace(/\s/g, '');
fs.mkdirSync(out, { recursive: true });

const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok, extra });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices[deviceName] });
  const page = await ctx.newPage();
  const errors = [];
  // "Failed to load resource" console lines are reported by URL from the responses instead.
  page.on('console', (m) => m.type() === 'error' && !/^Failed to load resource/.test(m.text()) && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const deepLinks = [];
  page.on('response', (r) => {
    if (r.status() < 400) return;
    // GitHub Pages answers a deep link (/forge/social) with 404.html, which forwards to the app.
    if (r.status() === 404 && r.request().isNavigationRequest()) return void deepLinks.push(new URL(r.url()).pathname);
    errors.push(`${r.status()} ${r.url()}`);
  });
  const shot = async (name) => page.screenshot({ path: `${out}/${tag}-${name}.png` });
  const text = (t) => page.getByText(t, { exact: false }).filter({ visible: true }).first();
  const wait = (ms = 500) => page.waitForTimeout(ms);
  const tap = async (t) => {
    await text(t).click();
    await wait();
  };
  const tab = async (name) => {
    await page.getByRole('tab', { name }).click();
    await wait();
  };
  const visible = async (t, timeout = 8000) => {
    try {
      await text(t).waitFor({ state: 'visible', timeout });
      return true;
    } catch {
      return false;
    }
  };
  const back = async () => {
    await page.goBack();
    await wait(800);
  };
  const smallTargets = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[role=button],[role=switch],[role=tab],button,a')]
        .map((el) => ({ r: el.getBoundingClientRect(), t: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30) }))
        .filter((x) => x.r.width > 0 && x.r.height > 0 && x.r.bottom > 0 && x.r.top < window.innerHeight && (x.r.height < 43.5 || x.r.width < 43.5))
        .map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`),
    );

  // 1. First visit: profile creation, then the feed (demo: Sam befriends you and shares a template).
  await page.goto(`${base}/social`);
  check('Friends opens with a profile form for a new account', await visible('Create your Friends profile', 20000));
  await shot('01-create-profile');
  await page.getByLabel('Handle').fill('Jay Lifts!');
  check('Handle input is normalised', (await page.getByLabel('Handle').inputValue()) === 'jaylifts');
  await page.getByLabel('Handle').fill('jay_lifts');
  await page.getByLabel('Display name').fill('Jay');
  await tap('Create profile');
  check('Feed shows after creating a profile', await visible('Shared with you'));
  check('Friend’s workout post visible', await visible('finished a workout'));
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('02-feed');
  const giveKudos = page.getByRole('button', { name: /Give kudos/ }).first();
  await giveKudos.click();
  await wait();
  check('Kudos toggles on', (await page.getByRole('button', { name: /Remove kudos/ }).count()) > 0);
  const small = await smallTargets();
  check('Touch targets ≥ 44 on the feed', small.length === 0, small.join('; '));
  check('No horizontal overflow on the feed', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));

  // 2. Shared template: preview, then import as a copy.
  await tap('Sam’s Push Day');
  check('Shared template preview', await visible('Import as my copy'));
  check('Preview lists the new custom exercise', await visible('New to your library'));
  await shot('03-shared-preview');
  await tap('Import as my copy');
  check('Import opens the imported template', await visible('Half-Kneeling Cable Y-Raise'));
  await shot('04-imported-template');
  await back();

  // 3. Friends tab, invite creation.
  check('Back on the Friends hub', await visible('Post a workout'));
  await tab('Friends');
  check('Friends list shows Sam', await visible('@sam_lifts'));
  await shot('05-friends');
  await tap('Invite a friend');
  await visible('Create invite link');
  await tap('3');
  await shot('06-invite-options');
  await tap('Create invite link');
  check('Invite code and link shown', await visible('/forge/invite/'));
  await shot('07-invite-created');
  await back();

  // 4. Redeem Alex's code by typing it.
  await tab('Friends');
  await page.getByLabel('Invite code').fill('squa-t234-5678');
  await tap('Open');
  check('Invite landing shows the inviter', await visible('Accept', 10000));
  await shot('08-invite-landing');
  await tap('Accept');
  check('Accepting adds the friend', await visible('now friends'));
  await tab('Friends');
  check('Alex is now a friend', await visible('@alex'));

  // 5. Challenges: joining asks for "Appear in challenges" first.
  await tab('Challenges');
  check('Challenge list', await visible('December consistency'));
  await shot('09-challenges');
  await tap('December consistency');
  await tap('Join challenge');
  check('Join asks to appear in challenges', await visible('Appear in challenges?'));
  await shot('10-join-consent');
  await tap('Turn on');
  check('Leaderboard after joining', await visible('Leaderboard'));
  await wait(800);
  await shot('11-leaderboard');
  await back();

  // 6. Settings: everything starts off except what the challenge flow turned on.
  await page.getByRole('button', { name: 'Friends settings and privacy' }).click();
  check('Privacy settings', await visible('What friends can see'));
  const states = await page.getByRole('switch').evaluateAll((els) => els.map((e) => e.getAttribute('aria-checked') ?? String(e.checked)));
  // Share workouts, Share PRs, Appear in challenges, Share my drawn avatar, then the five progression switches.
  check('Sharing switches start off (only “Appear in challenges” on, from the join flow)', JSON.stringify(states) === JSON.stringify(['false', 'false', 'true', ...Array(6).fill('false')]), JSON.stringify(states));
  await shot('12-settings');
  await page.getByRole('switch').first().click();
  await wait(600);
  check('Turning on workout sharing reveals the auto-post switch', await visible('Post my workouts automatically'));
  const smallS = await smallTargets();
  check('Touch targets ≥ 44 on settings', smallS.length === 0, smallS.join('; '));
  await back();

  // 7. Post screen with no workouts logged on this device.
  await tab('Feed');
  await tap('Post a workout');
  check('Post screen with no workouts', await visible('No finished workouts yet'));
  await shot('13-post-empty');

  // 8. Deep link opened by someone without a profile yet (reload = fresh demo world).
  await page.goto(`${base}/invite/SQUAT2345678`);
  check('Deep link asks for a profile first', await visible('Create your Friends profile', 15000));
  await page.getByLabel('Handle').fill('new_friend');
  await page.getByLabel('Display name').fill('Robin');
  await tap('Create profile');
  check('…then shows the invite', await visible('Accept'));
  await shot('14-deeplink-invite');
  await page.goto(`${base}/invite/ZZZZ`);
  check('Incomplete invite link handled', await visible('incomplete', 15000));

  check('No console errors or failed requests', errors.length === 0, errors.length ? errors.slice(0, 5).join(' | ') : `deep links answered by 404.html: ${deepLinks.join(', ') || 'none'}`);
  await browser.close();
  fs.writeFileSync(`${out}/${tag}-results.json`, JSON.stringify({ results, errors, deepLinks }, null, 2));
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
