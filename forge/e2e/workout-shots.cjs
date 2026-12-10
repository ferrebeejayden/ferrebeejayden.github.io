/**
 * Active workout (Phase 11): the opt-in suggestion banner, "Use" and its undo, the swap button
 * and the "Only today / Also change <workout>" choice, the one-line target, and a reps-only and
 * a timed exercise with their own suggestions. Chromium emulation of an iPhone 13 (390×844) at
 * device pixel ratio 2, dark and light: not Safari and not a real phone.
 *
 *   node scripts/build-pwa.mjs --base /forge --out <dist> && node e2e/workout-shots.cjs <dist> [outDir]
 *
 * Demo history (e2e/seed.cjs) plus a saved "Home Core" workout (push-ups and a plank) with two
 * past sessions, so both have last time's numbers and a suggestion. Saves PNGs to
 * docs/screenshots/phase11/ as workout-<shot>-<scheme>.png and fails on console errors.
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { serve, newContext, newPage, seed, go } = require('./lib.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.resolve(process.argv[2] || path.join(ROOT, 'dist'));
const OUT = path.resolve(process.argv[3] || path.join(ROOT, 'docs/screenshots/phase11'));
const PORT = Number(process.env.PORT || 4710);
/** Thursday 10 December 2026, 10:00 in London. */
const NOW = Date.parse('2026-12-10T10:00:00Z');
const DAY = 86400000;
const PUSHUP = 'push-up';
const PLANK = 'plank';

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const settle = (page, ms = 400) => page.waitForTimeout(ms);
const realErrors = (errors) => errors.filter((e) => !/favicon|Failed to load resource/.test(e));

/** Adds "Home Core" (push-ups 8–15, plank) and two past sessions of it. */
function extend(backup) {
  const T = backup.tables;
  const uid = () => crypto.randomUUID();
  const push = (table, r) => {
    const ts = r.updated_at ?? NOW;
    (T[table] = T[table] || []).push({ created_at: ts, updated_at: ts, deleted_at: null, ...r });
    return r.id;
  };
  const gymId = T.gyms[0].id;
  const tid = push('workout_templates', { id: uid(), folder_id: null, name: 'Home Core', notes: null, warmup_notes: null, position: 9 });
  const pe = push('template_exercises', { id: uid(), template_id: tid, exercise_id: PUSHUP, position: 0, superset_group: null, rep_min: 8, rep_max: 15, target_rir: 2, rest_sec: 75, progression: 'double', alternatives_json: '["push-up-incline","push-up-knee"]' });
  const pl = push('template_exercises', { id: uid(), template_id: tid, exercise_id: PLANK, position: 1, superset_group: null, rep_min: null, rep_max: null, target_rir: null, rest_sec: 60, progression: 'double', alternatives_json: '[]' });
  for (const te of [pe, pl]) for (let j = 0; j < 3; j++) push('template_sets', { id: uid(), template_exercise_id: te, position: j, set_type: 'normal', target_reps: null });
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const past = [
    { at: NOW - 6 * DAY, reps: [10, 10, 9], secs: [40, 40, 35] },
    { at: NOW - 3 * DAY, reps: [12, 11, 10], secs: [45, 45, 40] },
  ];
  for (const p of past) {
    const sid = uid();
    const started = p.at - 2 * 3600000;
    let t = started + 60000;
    const logs = [
      { ex: PUSHUP, name: 'Push-Up', metric: 'reps_only', vals: p.reps.map((r) => ({ reps: r })) },
      { ex: PLANK, name: 'Plank', metric: 'duration', vals: p.secs.map((s) => ({ duration_sec: s })) },
    ];
    logs.forEach((l, i) => {
      const logId = uid();
      push('exercise_logs', { id: logId, session_id: sid, exercise_id: l.ex, exercise_name: l.name, position: i, superset_group: null, load_type: 'none', metric: l.metric, gym_id: gymId, settings_json: '{}', rest_sec: 60, rep_min: 8, rep_max: 15, target_rir: 2, performed_at: t, updated_at: started + 3600000 });
      l.vals.forEach((v, j) => {
        t += 120000;
        push('sets', { id: uid(), exercise_log_id: logId, session_id: sid, exercise_id: l.ex, position: j, set_type: 'normal', weight_kg: null, reps: null, duration_sec: null, rir: 2, side: 'both', completed: 1, completed_at: t, rest_sec: 60, performed_at: t, updated_at: started + 3600000, ...v });
      });
    });
    push('workout_sessions', { id: sid, name: 'Home Core', template_id: tid, scheduled_id: null, program_id: null, gym_id: gymId, started_at: started, ended_at: t, duration_sec: Math.round((t - started) / 1000), date: day(started), bodyweight_kg: null, source: 'app', rating: 4, notes: null, updated_at: started + 3600000 });
  }
  backup.meta.homeCore = tid;
}

async function shot(page, name, scheme) {
  await settle(page, 450);
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `workout-${name}-${scheme}.png`);
  await page.screenshot({ path: file, type: 'png' });
  return file;
}

/** Scrolls the workout's scroll view so the element sits `offset` px below its top. */
async function scrollToEl(page, loc, offset = 70) {
  await loc.waitFor({ timeout: 10000 });
  await page.evaluate(
    ({ el, offset }) => {
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      if (!p) return;
      p.scrollTop = Math.max(0, el.getBoundingClientRect().top - p.getBoundingClientRect().top + p.scrollTop - offset);
    },
    { el: await loc.elementHandle(), offset },
  );
  await settle(page, 400);
}

async function startSaved(page, server, templateId) {
  await go(page, server, `templates/${templateId}`);
  await page.getByRole('button', { name: 'Start workout', exact: true }).first().click();
  await page.waitForURL(/\/workout/, { timeout: 20000 });
  await page.getByRole('checkbox', { name: /^Complete / }).first().waitFor({ timeout: 20000 });
  await settle(page, 900);
}

async function discard(page) {
  await page.getByRole('button', { name: 'Discard workout', exact: true }).last().click();
  await page.getByRole('button', { name: 'Discard', exact: true }).last().click();
  await page.waitForURL((u) => !/\/workout/.test(u.pathname), { timeout: 15000 });
  await settle(page, 500);
}

async function run(browser, server, scheme) {
  const ctx = await newContext(browser, 'iphone13', { dpr: 2, colorScheme: scheme });
  await ctx.clock.install({ time: NOW });
  const { page, errors } = await newPage(ctx, 'iphone13');
  const meta = await seed(page, server, { now: NOW, weeks: 4, seed: 42, extend });
  const files = [];

  // ── Saved workout with suggestions ──
  await startSaved(page, server, meta.templateIds.upperA);
  const banners = page.getByText(/^(Try|Hold|Deload:|Make it harder)/);
  check(`${scheme}: a suggestion banner shows`, (await banners.count()) > 0, `${await banners.count()} banners`);
  // Exercise names as the library has them, from each card's swap button.
  const names = (await page.getByRole('button', { name: /^Swap .+ for another exercise$/ }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).map((l) => l.replace(/^Swap | for another exercise$/g, ''));
  const [benchName, rowName] = names;
  check(`${scheme}: a swap button on every exercise`, names.length === 5, names.join(', '));
  const row = page.getByRole("button", { name: `Swap ${rowName} for another exercise` }).first();
  await scrollToEl(page, row, 150);
  const target = page.getByText(/^\d+–\d+ reps · RIR \d · \d:\d\d rest$/).first();
  check(`${scheme}: one-line target without a plan box`, (await target.count()) > 0, (await target.count()) ? await target.innerText() : 'none');
  files.push(await shot(page, 'suggestion', scheme));

  // "Use" on the row: the remaining sets take the suggestion; the banner offers Undo.
  const use = page.getByRole('button', { name: new RegExp(`^Use suggestion for ${rowName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }).first();
  if (await use.count()) {
    await use.click();
    await settle(page, 500);
    check(`${scheme}: "Use" shows Undo`, (await page.getByRole('button', { name: `Undo the suggestion for ${rowName}` }).count()) > 0);
    files.push(await shot(page, 'suggestion-used', scheme));
  } else check(`${scheme}: "Use" on the row`, false, 'no Use button');

  // ── Swap: picker, then "Only today" or "Also change Upper A" ──
  const swapBtn = page.getByRole('button', { name: `Swap ${benchName} for another exercise` }).first();
  await swapBtn.scrollIntoViewIfNeeded();
  await swapBtn.click();
  await page.waitForURL(/\/exercises\/pick/, { timeout: 15000 });
  const replacing = new URL(page.url()).searchParams.get('replacing');
  check(`${scheme}: picker opens with replacing=`, replacing === 'bench-press-barbell', String(replacing));
  await page.getByLabel('Search exercises').fill('incline dumbbell press');
  await settle(page, 900);
  const pick = page.getByRole('checkbox', { name: /^Incline .*Dumbbell/ }).first();
  if (!(await pick.count())) console.log('picker rows:', await page.getByRole('checkbox').evaluateAll((els) => els.slice(0, 8).map((e) => e.getAttribute('aria-label'))));
  const picked = ((await pick.getAttribute('aria-label')) || '').split(',')[0];
  await pick.click();
  await page.getByRole('button', { name: 'Also change Upper A', exact: true }).waitFor({ timeout: 10000 }).catch(() => {});
  const also = await page.getByRole('button', { name: /Also change Upper A|in the saved workout Upper A/ }).count();
  check(`${scheme}: swap asks "Only today" or "Also change Upper A"`, also > 0);
  files.push(await shot(page, 'swap-choice', scheme));
  await page.getByRole('button', { name: /only today$/ }).first().click();
  await settle(page, 700);
  check(`${scheme}: swapped for today, "In place of" shown`, (await page.getByText(`In place of ${benchName}`, { exact: true }).count()) > 0);
  check(`${scheme}: swapped to ${picked}`, (await page.getByRole("button", { name: `Swap ${picked} for another exercise` }).count()) > 0);
  await page.getByRole("button", { name: `Swap ${picked} for another exercise` }).first().scrollIntoViewIfNeeded();
  files.push(await shot(page, 'swapped', scheme));
  await discard(page);

  // ── Reps-only and timed exercises ──
  await startSaved(page, server, meta.homeCore);
  const reps = await page.getByText(/^Try \d+ reps$/).count();
  const time = await page.getByText(/^Try (\d+ s|\d+:\d\d)$/).count();
  check(`${scheme}: push-ups suggest reps, plank suggests time`, reps > 0 && time > 0, `reps ${reps}, time ${time}`);
  files.push(await shot(page, 'reps-time', scheme));
  await scrollToEl(page, page.getByRole("button", { name: /^Swap Plank/ }).first(), 60);
  files.push(await shot(page, 'timed', scheme));
  await discard(page);

  const errs = realErrors(errors);
  check(`${scheme}: no console errors`, errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
  return files;
}

async function main() {
  const server = await serve(DIST, { port: PORT, base: '/forge/' });
  const browser = await chromium.launch();
  const files = [];
  try {
    for (const scheme of ['dark', 'light']) files.push(...(await run(browser, server, scheme)));
  } finally {
    await browser.close();
    await server.close();
  }
  console.log(`\n${files.length} screenshots:\n${files.map((f) => `  ${path.relative(ROOT, f)}`).join('\n')}`);
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
