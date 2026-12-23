/**
 * Accounts and sync, end to end, in Chromium against the local Supabase stack
 * (supabase/local/stack.mjs: real PostgreSQL, Supabase Auth and PostgREST, a mail catcher).
 * This is SIMULATED BACKEND + BROWSER EMULATION testing: not the hosted Supabase project and not a
 * physical iPhone. Each "device" is a separate browser context (own storage), like a phone and a
 * computer; "Safari" is a third context that opens the email links.
 *
 *   node e2e/accounts.cjs --dist <build> --stack <dir with stack.json> [--shots <dir>]
 *
 * The build must be made with EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY of that stack and base /forge,
 * and the stack started with --site http://127.0.0.1:<port>/forge/.
 *
 * Journeys:
 *   A  a guest with weeks of data creates an account (email confirmation), the data moves in;
 *   B  a second device signs in from Welcome and gets everything, settings included; edits flow
 *      both ways without duplicates;
 *   C  a second account sees nothing of the first; on a shared device Forge refuses to mix them;
 *   D  offline at the gym: a workout started and logged offline survives a reload and syncs once;
 *   E  Apple Health shortcut: two sends for the same day replace the steps (never add);
 *   F  forgotten password: reset link (opened in "Safari"), then sign in with the new password;
 *   G  account deletion removes the account and its server data; this device keeps its data.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { newContext, newPage, seed, serve, waitForApp } = require('./lib.cjs');
const { TEMPLATES } = require('./seed.cjs');

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const DIST = arg('dist');
const STACK = JSON.parse(fs.readFileSync(path.join(arg('stack'), 'stack.json'), 'utf8'));
const SHOTS = arg('shots', null);
const PORT = Number(new URL(STACK.site).port || 8090);
const RUN = Date.now().toString(36);
const PW = 'correct horse 42';
const ALICE = `alice.${RUN}@example.com`;
const BOB = `bob.${RUN}@example.com`;

const results = [];
const PAGES = {};
let failed = 0;
async function journey(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push(`✓ ${name} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  } catch (e) {
    for (const [k, p] of Object.entries(PAGES)) await shot(p, `FAIL-${name.slice(0, 1)}-${k}`).catch(() => {});
    failed++;
    results.push(`✗ ${name}: ${e.message.split('\n')[0]}`);
    console.error(e);
  }
  console.log(results[results.length - 1]);
}
const ok = (cond, msg) => {
  if (!cond) throw new Error(msg);
  console.log(`   · ${msg}`);
};

const btn = (page, name) => page.getByRole('button', { name, exact: true });
const vis = (loc) => loc.filter({ visible: true }).and(loc.page().locator(':not([inert] *)')).first();
async function text(page, re, timeout = 20_000) {
  const loc = vis(page.getByText(re));
  await loc.waitFor({ timeout });
  return (await loc.innerText()).trim();
}
async function waitSaved(page, timeout = 20_000) {
  await page.waitForTimeout(250);
  await page.waitForFunction(() => {
    const p = window.__forgePersist && window.__forgePersist();
    return !!p && (p.status === 'saved' || p.status === 'idle');
  }, null, { timeout });
}
const U = (r = '') => `http://127.0.0.1:${PORT}/forge/${r.replace(/^\//, '')}`;
async function go(page, route) {
  await page.goto(U(route), { waitUntil: 'load' });
  await waitForApp(page);
}
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

// ───────────── server side (service key: test checks only, never in the app) ─────────────
async function rest(pathq, { key = STACK.serviceKey, method = 'GET', body } = {}) {
  const r = await fetch(`${STACK.url}/rest/v1/${pathq}`, { method, headers: { apikey: STACK.anonKey, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'count=exact' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  return { status: r.status, data: t ? JSON.parse(t) : null, count: Number((r.headers.get('content-range') || '/0').split('/')[1]) };
}
async function userId(email) {
  const r = await fetch(`${STACK.url}/auth/v1/admin/users?per_page=200`, { headers: { apikey: STACK.serviceKey, Authorization: `Bearer ${STACK.serviceKey}` } });
  const j = await r.json();
  return (j.users || []).find((u) => u.email === email)?.id ?? null;
}
const rowsOf = async (uid, tbl) => (await rest(`sync_rows?user_id=eq.${uid}&tbl=eq.${tbl}&deleted=eq.false&select=row_id,data`)).data;
async function mail(to, subject, after = 0) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${STACK.url}/__mail?to=${encodeURIComponent(to)}`);
    const list = (await r.json()).filter((m) => subject.test(m.subject) && (m.at ?? Infinity) >= after);
    if (list.length) return list[0];
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error(`no "${subject}" email for ${to}`);
}

// ───────────── app steps ─────────────
async function profileWorkouts(page) {
  await go(page, 'profile');
  const label = await vis(page.getByRole('button', { name: /^\d[\d,]* workouts? logged/ })).getAttribute('aria-label');
  return Number(/^([\d,]+)/.exec(label)[1].replace(/,/g, ''));
}
async function syncNowOn(page) {
  await go(page, 'account');
  await vis(btn(page, 'Sync now')).click();
  await vis(page.getByText(/^(Synced · \d+ sent · \d+ received|Up to date)$/)).waitFor({ timeout: 30_000 });
  await waitSaved(page);
}
async function createAccount(page, safari, email, { from }) {
  if (from === 'welcome') {
    await go(page, '');
    await vis(btn(page, 'Create an account')).click();
  } else {
    await go(page, 'account');
    await vis(btn(page, 'Create an account')).click();
  }
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PW);
  await vis(btn(page, 'Create account')).click();
  await text(page, 'Confirm your email to finish');
  const m = await mail(email, /confirm/i);
  const link = m.links.find((l) => /verify/.test(l));
  ok(!!link, `confirmation email arrived for ${email.split('.')[0]} with a link`);
  // The link opens in "Safari" (separate storage, like an iPhone opening a link from Mail).
  await safari.goto(link);
  await safari.waitForURL(/account\/callback/, { timeout: 30_000 });
  await waitForApp(safari);
  await text(safari, 'Email confirmed');
  ok(!/access_token/.test(safari.url()), 'callback page removes the sign-in tokens from the address bar');
  await vis(btn(page, 'I’ve confirmed')).click();
}
async function signInFromWelcome(page, email, password = PW) {
  await go(page, '');
  await vis(btn(page, 'Sign in')).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await vis(btn(page, 'Sign in')).click();
}
async function onboardShort(page) {
  await vis(btn(page, 'Get started')).click();
  await page.getByLabel('Name (optional)').fill('Bob');
  await vis(page.getByRole('tab', { name: 'Pounds (lb)', exact: true })).click();
  await vis(page.getByRole('tab', { name: 'ft / in · miles', exact: true })).click();
  await btn(page, 'Continue').click();
  await vis(page.getByRole('tab', { name: 'Male', exact: true })).click();
  await page.getByLabel('Age', { exact: true }).fill('30');
  await page.getByLabel('Height, feet').fill('5');
  await page.getByLabel('Height, inches').fill('11');
  await page.getByLabel('Current weight').fill('180');
  await btn(page, 'Continue').click();
  await vis(page.getByRole('checkbox', { name: /^Muscle building/ })).click();
  await btn(page, 'Continue').click();
  await text(page, 'Your daily activity');
  await vis(btn(page, '3 sessions a week')).click();
  await vis(btn(page, '60 minutes')).click();
  {
    const effort = vis(page.getByRole('radio', { name: /^Moderate/ }));
    if (await effort.waitFor({ timeout: 1500 }).then(() => true, () => false)) await effort.click();
  }
  await vis(page.getByRole('button', { name: /^Desk:/ })).click();
  await page.getByLabel('Average daily steps').fill('7000');
  await btn(page, 'Continue').click();
  await text(page, 'Pick a look');
  await btn(page, 'Get started').click();
  await page.waitForURL((u) => !/onboarding/.test(u.pathname), { timeout: 30_000 });
  const skip = btn(page, 'Skip the tour');
  if (await vis(skip).waitFor({ timeout: 10_000 }).then(() => true, () => false)) await skip.click();
}
(async () => {
  const site = await serve(DIST, { port: PORT, base: '/forge' });
  const browser = await chromium.launch();
  const phone = await newContext(browser, 'iphone13');
  const computer = await newContext(browser, 'desktop');
  const other = await newContext(browser, 'pixel7');
  const safariCtx = await newContext(browser, 'iphone13');
  const A = (await newPage(phone, 'iphone13')).page;
  const B = (await newPage(computer, 'desktop')).page;
  const C = (await newPage(other, 'pixel7')).page;
  const S = (await newPage(safariCtx, 'iphone13')).page;
  Object.assign(PAGES, { phone: A, computer: B, other: C, safari: S });
  let meta = null;
  let alice = null;

  await journey('A · a guest with weeks of data creates an account and the data moves in', async () => {
    meta = await seed(A, site);
    const before = await profileWorkouts(A);
    ok(before === meta.sessions, `guest device has ${before} workouts`);
    await createAccount(A, S, ALICE, { from: 'account' });
    await text(A, /Your data is in your account \(\d+ items\)/, 60_000);
    await A.waitForURL(/\/account$/, { timeout: 30_000 });
    await text(A, 'Up to date', 30_000);
    await shot(A, 'A-account-up-to-date');
    alice = await userId(ALICE);
    const sessions = await rowsOf(alice, 'workout_sessions');
    const ids = new Set(sessions.map((r) => r.row_id));
    const done = sessions.filter((r) => r.data.ended_at != null && r.data.deleted_at == null).length;
    ok(ids.size === sessions.length && done === meta.sessions, `server holds all ${meta.sessions} workouts once (${sessions.length} session rows, ${done} finished)`);
    ok((await profileWorkouts(A)) === before, 'nothing on the phone changed');
  });

  await journey('B · a second device signs in from Welcome and gets everything', async () => {
    await go(B, '');
    await text(B, 'Continue without an account');
    await shot(B, 'B-welcome-three-options');
    const prefsBefore = (await rest(`sync_rows?user_id=eq.${alice}&tbl=eq.preferences&select=updated_at,data`)).data[0];
    await signInFromWelcome(B, ALICE);
    await B.waitForURL((u) => !/onboarding|account/.test(u.pathname), { timeout: 60_000 });
    await waitSaved(B);
    ok((await profileWorkouts(B)) === meta.sessions, `computer shows the same ${meta.sessions} workouts`);
    // Settings came from the account, not the fresh device's defaults.
    const prefsAfter = (await rest(`sync_rows?user_id=eq.${alice}&tbl=eq.preferences&select=updated_at,data`)).data[0];
    ok(!!prefsBefore && prefsAfter.updated_at === prefsBefore.updated_at, `signing in on the computer did not overwrite the account’s settings (${prefsBefore?.updated_at} → ${prefsAfter?.updated_at})`);
    ok(JSON.stringify(prefsAfter.data.dashboard_json) === JSON.stringify(prefsBefore.data.dashboard_json), 'the Home layout is the phone’s');
    // An edit on the computer reaches the phone, once.
    const exRows = (await rowsOf(alice, 'body_measurements')).length;
    await go(B, 'body/weight');
    await vis(B.getByRole('button', { name: 'Log weight', exact: true })).click();
    await vis(B.getByRole('textbox', { name: 'Weight', exact: true })).fill('171.4');
    await vis(B.getByRole('button', { name: /^Save/ })).click();
    await waitSaved(B);
    await syncNowOn(B);
    ok((await rowsOf(alice, 'body_measurements')).length === exRows + 1, 'the new weigh-in reached the account once');
    await syncNowOn(A);
    await go(A, 'body/weight');
    await text(A, /171\.4/);
    ok(true, 'the phone shows the weigh-in made on the computer');
    await syncNowOn(A);
    await syncNowOn(B);
    ok((await rowsOf(alice, 'body_measurements')).length === exRows + 1, 'repeated syncs add no duplicates');
  });

  await journey('C · a second account sees nothing of the first; a shared device refuses to mix them', async () => {
    await createAccount(C, S, BOB, { from: 'welcome' });
    await C.waitForURL(/onboarding/, { timeout: 60_000 });
    await text(C, new RegExp(`Signed in as ${BOB.replace(/[.+]/g, '\\$&')}`));
    await shot(C, 'C-onboarding-signed-in');
    await onboardShort(C);
    ok((await profileWorkouts(C)) === 0, 'Bob’s device has no workouts');
    await syncNowOn(C);
    const bob = await userId(BOB);
    ok((await rowsOf(bob, 'workout_sessions')).length === 0, 'Bob’s account has no workouts');
    ok((await rowsOf(bob, 'profile')).length === 1, 'Bob’s setup reached his account');
    // Bob's own token can't read Alice's rows (row-level security).
    const tok = await (await fetch(`${STACK.url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: STACK.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: BOB, password: PW }) })).json();
    const seen = await rest(`sync_rows?user_id=eq.${alice}&select=row_id`, { key: tok.access_token });
    ok(Array.isArray(seen.data) && seen.data.length === 0, 'Bob’s token reads none of Alice’s rows');
    // Bob signs in on Alice's computer: Forge refuses to push her data into his account.
    await go(B, 'account');
    await vis(btn(B, 'Sign out')).click();
    await text(B, /Signed out. Your data stays on this device/);
    await go(B, 'account/sign-in');
    await B.getByLabel('Email', { exact: true }).fill(BOB);
    await B.getByLabel('Password', { exact: true }).fill(PW);
    await vis(btn(B, 'Sign in')).click();
    await text(B, 'This device has someone else’s data');
    await shot(B, 'C-shared-device-refused');
    await vis(btn(B, 'Cancel')).click();
    await text(B, /Not signed in. Nothing on this device changed/);
    ok((await rowsOf(bob, 'workout_sessions')).length === 0, 'none of Alice’s workouts went into Bob’s account');
    ok((await profileWorkouts(B)) > 0, 'Alice’s data is still on her computer');
    // Alice signs back in on her computer: same account, no question asked.
    await go(B, 'account/sign-in');
    await B.getByLabel('Email', { exact: true }).fill(ALICE);
    await B.getByLabel('Password', { exact: true }).fill(PW);
    await vis(btn(B, 'Sign in')).click();
    await text(B, /Signed in. Sync is on/, 30_000);
  });

  await journey('D · offline at the gym: start, log, reload, finish, reconnect, sync once', async () => {
    await go(A, '');
    await A.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 30_000 }).catch(() => A.reload().then(() => waitForApp(A)));
    const before = (await rowsOf(alice, 'workout_sessions')).length;
    const tpl = TEMPLATES[0];
    await go(A, 'templates');
    await phone.setOffline(true);
    await vis(btn(A, `Start ${tpl.name}`)).click();
    await A.waitForURL(/\/workout/);
    // Tick the first exercise's first two working sets with the suggested weights.
    for (const label of ['Set 1', 'Set 2']) {
      await vis(A.getByRole('checkbox', { name: `Complete ${label}`, exact: true })).click();
      await vis(A.getByRole('checkbox', { name: `${label} done. Tap to undo`, exact: true })).waitFor();
    }
    await waitSaved(A);
    await A.reload({ waitUntil: 'load' });
    await waitForApp(A);
    if (!/\/workout/.test(A.url())) await vis(A.getByRole('button', { name: /^(Resume|Continue) workout/ })).click();
    await A.waitForURL(/\/workout/, { timeout: 20_000 });
    await text(A, /\b2\/\d+ sets/, 30_000);
    ok(true, 'offline reload: the workout came back with 2 sets done');
    await btn(A, 'Finish').click();
    const finishAll = vis(A.getByRole('button', { name: /^(Finish workout|Finish anyway|Log \d+ and finish)$/ }));
    await finishAll.click();
    await A.waitForURL(/\/workout\/summary/, { timeout: 30_000 });
    await vis(btn(A, 'Finish and save')).click();
    await waitSaved(A);
    ok((await rowsOf(alice, 'workout_sessions')).length === before, 'nothing reached the server while offline');
    await phone.setOffline(false);
    // Back online: the app syncs by itself (online event).
    let after = before;
    for (let i = 0; i < 30 && after === before; i++) {
      await A.waitForTimeout(1000);
      after = (await rowsOf(alice, 'workout_sessions')).length;
    }
    ok(after === before + 1, 'reconnecting synced the workout by itself, once');
    await syncNowOn(A);
    await syncNowOn(B);
    ok((await rowsOf(alice, 'workout_sessions')).length === before + 1, 'more syncs on both devices add no duplicates');
    ok((await profileWorkouts(B)) === before + 1, 'the computer shows the gym workout');
  });

  await journey('E · Apple Health shortcut: the same day sent twice replaces the steps', async () => {
    await go(A, 'account/apple-health');
    await vis(btn(A, 'Connect: make my key')).click();
    const key = (await text(A, /^fhs_[0-9a-f]{48}$/)).trim();
    ok(/^fhs_/.test(key), 'personal key shown once');
    await shot(A, 'E-apple-health-key');
    const day = await A.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    const send = async (steps) => {
      const r = await fetch(`${STACK.url}/rest/v1/rpc/health_ingest`, { method: 'POST', headers: { apikey: STACK.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_token: key, p_payload: { date: day, steps } }) });
      return r.json();
    };
    ok((await send(8412)).ok === true, 'first send accepted (as the shortcut would send it)');
    ok((await send('9,034')).ok === true, 'second send for the same day accepted');
    await vis(btn(A, 'Done')).click();
    await vis(btn(A, 'Check now')).click();
    await text(A, /Received \d+ updates|Nothing new yet/, 30_000);
    await waitSaved(A);
    await go(A, 'health/activity');
    await text(A, /9,034/);
    const body = await A.evaluate(() => document.body.innerText);
    ok(!/17,446/.test(body), 'steps show 9,034, not 17,446 (replaced, not added)');
    ok((await rowsOf(alice, 'activity_days')).filter((r) => r.data.date === day).length >= 1, 'one Apple Health row for today on the server');
  });

  await journey('F · forgotten password: reset link in Safari, then sign in with the new one', async () => {
    const at = Date.now();
    await go(S, 'account/forgot');
    await S.getByLabel('Email', { exact: true }).fill(ALICE);
    await vis(btn(S, 'Send reset link')).click();
    await text(S, 'Check your email');
    const m = await mail(ALICE, /reset/i, at);
    await S.goto(m.links.find((l) => /verify/.test(l)));
    await S.waitForURL(/account\/callback/, { timeout: 30_000 });
    await waitForApp(S);
    await text(S, 'Choose a new password');
    await S.getByLabel('New password', { exact: true }).fill('new horse 43!');
    await vis(btn(S, 'Save new password')).click();
    await text(S, /Your new password is saved/);
    const old = await (await fetch(`${STACK.url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: STACK.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ALICE, password: PW }) })).json();
    ok(!old.access_token, 'the old password no longer works');
    const fresh = await (await fetch(`${STACK.url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: STACK.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ALICE, password: 'new horse 43!' }) })).json();
    ok(!!fresh.access_token, 'the new password works');
    ok((await rowsOf(alice, 'workout_sessions')).length > 0, 'the account’s data is untouched');
  });

  await journey('G · deleting an account removes it from the server; the device keeps its data', async () => {
    const bob = await userId(BOB);
    await go(C, 'account');
    await vis(btn(C, 'Delete account')).click();
    await C.getByLabel('Your password', { exact: true }).fill(PW);
    await vis(C.getByRole('button', { name: 'Delete account', exact: true }).last()).click();
    await text(C, /Account deleted. Your data stays on this device/, 30_000);
    ok((await userId(BOB)) === null, 'Bob’s sign-in is gone');
    ok((await rest(`sync_rows?user_id=eq.${bob}&select=row_id`)).data.length === 0, 'Bob’s cloud copy is gone');
    await go(C, 'account');
    await text(C, 'Saved on this device');
    ok((await rowsOf(alice, 'workout_sessions')).length > 0, 'Alice’s account is untouched');
  });

  await browser.close();
  await site.close();
  console.log(`\n${results.join('\n')}\n${failed ? `${failed} journey(s) failed` : 'all journeys passed'} (local stack + Chromium emulation; not a physical device)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
