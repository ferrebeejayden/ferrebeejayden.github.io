#!/usr/bin/env node
/**
 * Key flows on the exported web build: taps needed, and whether the result survives a reload.
 *
 *   node e2e/flows.cjs <dist> <outdir> [--port 8208] [--base /] [--viewport iphone13] [--only a,b]
 *
 * Each flow runs in a fresh browser profile seeded with the demo backup (see seed.cjs), counts
 * the taps from the screen where the flow starts, and checks what the app shows afterwards,
 * including after a full page reload where it matters. Writes <outdir>/flows.json and a
 * screenshot per flow. Chromium phone emulation, so it says nothing about real-device touch,
 * iOS Safari quirks or installed-PWA behaviour.
 *
 * To add a flow, append to FLOWS: { id, title, owner?, run({ page, server, tap, meta }) } returning
 * { ok, detail }. Count every user tap with tap(locator). A flow with an owner checks another
 * workstream's code and is reported without failing the run.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { serve, newContext, newPage, go, seed } = require('./lib.cjs');

const FLUSH_MS = 1800; // the app debounces its IndexedDB save
// Every flow runs on the same Monday morning (a training day in the demo plan: Upper A), as the
// journey suites do. Before this the flows used the real date, so "start today's planned workout"
// could only pass on a training day. --now <ISO time> picks another moment.
const FLOW_T0 = Date.parse('2026-12-14T09:30:00Z');
// Today's water on Home: the Water tile ("Water today 1.08 L…", the 1.8 Home) or the daily quest
// ("2.5 L water. 1.08 L / 2.5 L", the 1.6–1.7 Home, which the demo backup keeps: a restored older
// backup with an untouched Home keeps the Home it had).
const WATER_READING = /^Water |\bwater\. /;

/** @type {{ id: string, title: string, owner?: string, run: (x: any) => Promise<{ ok: boolean, detail: string }> }[]} */
const FLOWS = [
  {
    id: 'start-planned',
    title: "Start today's planned workout from Training; it survives a reload",
    async run({ page, server, tap }) {
      // 1.3: today's workout leads the Training tab (Home shows it only as an optional widget).
      await go(page, server, '/training');
      await tap(page.getByRole('button', { name: 'Start workout', exact: true }).first());
      await page.waitForURL(/\/workout/, { timeout: 10000 });
      await page.waitForTimeout(FLUSH_MS);
      await page.reload({ waitUntil: 'load' });
      await go(page, server, '/training');
      const resume = await page.getByRole('button', { name: 'Resume workout', exact: true }).isVisible();
      return { ok: resume, detail: resume ? 'Training shows Resume workout after reload' : 'draft lost on reload' };
    },
  },
  {
    id: 'start-template',
    title: 'Start a saved workout that is not planned today, from the Training tab',
    async run({ page, server, tap }) {
      // 1.5: the Training dashboard links to My workouts instead of listing them (3 taps; 2 in 1.4).
      await go(page, server, '/');
      await tap(page.getByRole('tab', { name: /Training/ }).first());
      await tap(page.getByRole('link', { name: 'My workouts', exact: true }).or(page.getByRole('button', { name: 'My workouts', exact: true })).first());
      await tap(page.getByRole('button', { name: 'Start Upper A', exact: true }).first());
      await page.waitForURL(/\/workout/, { timeout: 10000 });
      return { ok: true, detail: page.url().replace(server.origin, '') };
    },
  },
  {
    id: 'log-water',
    title: 'Log a glass of water from Home; it persists',
    async run({ page, server, tap }) {
      await go(page, server, '/');
      const tile = page.getByRole('button', { name: WATER_READING }).first();
      const before = await tile.getAttribute('aria-label');
      await tap(page.getByRole('button', { name: /^Add .* of water$/ }).first());
      await page.waitForTimeout(FLUSH_MS);
      await page.reload({ waitUntil: 'load' });
      await go(page, server, '/');
      const after = await page
        .getByRole('button', { name: WATER_READING })
        .first()
        .getAttribute('aria-label');
      return { ok: before !== after, detail: `${before} -> ${after}` };
    },
  },
  {
    id: 'pause-repeat-resume',
    title: 'Pause the program, repeat the last workout from Home, resume in the same week',
    async run({ page, server, tap, meta }) {
      await go(page, server, `/programs/${meta.programId}`);
      const weekBefore = (
        await page
          .getByText(/^Week \d+ of \d+$/)
          .first()
          .innerText()
      ).trim();
      await tap(page.getByRole('button', { name: 'Pause', exact: true }).first());
      await tap(page.getByRole('button', { name: 'Pause', exact: true }).last()); // confirm dialog
      await page.getByText(/Paused in week \d+/).waitFor({ timeout: 5000 });
      const pausedText = await page
        .getByText(/Paused in week \d+/)
        .first()
        .innerText();
      await page.waitForTimeout(FLUSH_MS); // go() is a full page load; let the save land first
      await go(page, server, '/training');
      const repeat = page.getByRole('button', { name: /^Repeat last workout/ }).first();
      const repeatVisible = await repeat.isVisible();
      const homeTaps = repeatVisible ? 1 : null;
      await go(page, server, `/programs/${meta.programId}`);
      await tap(page.getByRole('button', { name: /^Resume week \d+$/ }).first());
      await page
        .getByText(/^Week \d+ of \d+$/)
        .first()
        .waitFor({ timeout: 5000 });
      const weekAfter = (
        await page
          .getByText(/^Week \d+ of \d+$/)
          .first()
          .innerText()
      ).trim();
      await page.waitForTimeout(FLUSH_MS);
      // Repeat last: one tap from Training when nothing is planned today.
      await go(page, server, '/training');
      let repeated = false;
      if (!(await page.getByRole('button', { name: 'Start workout', exact: true }).isVisible())) {
        await page
          .getByRole('button', { name: /^Repeat last workout/ })
          .first()
          .click();
        repeated =
          /\/workout/.test(page.url()) ||
          !!(await page.waitForURL(/\/workout/, { timeout: 5000 }).then(
            () => true,
            () => false,
          ));
      }
      return {
        ok: repeatVisible && weekBefore === weekAfter,
        detail: `before pause: "${weekBefore}"; ${pausedText}; Repeat on Training while paused: ${repeatVisible ? `yes (${homeTaps} tap)` : 'no'}; after resume: "${weekAfter}"${repeated ? '; repeat opened /workout' : ''}`,
      };
    },
  },
  {
    id: 'shift-undo',
    title: 'Shift the program schedule by a day, then undo',
    async run({ page, server, tap, meta }) {
      await go(page, server, `/programs/${meta.programId}`);
      await tap(page.getByRole('button', { name: 'Shift schedule', exact: true }).first());
      await tap(page.getByText('Push back 1 day', { exact: true }).first());
      const toast = await page.getByText('Schedule moved 1 day later').first().isVisible();
      await tap(page.getByRole('button', { name: 'Undo', exact: true }).first());
      return { ok: toast, detail: toast ? 'toast with Undo shown' : 'no confirmation' };
    },
  },
  {
    id: 'redo-onboarding',
    title: 'Redo setup from Goals, change the weight unit, save; Units shows it after reload',
    async run({ page, server, tap }) {
      await go(page, server, '/settings/goals');
      await tap(page.getByRole('button', { name: 'Redo full setup', exact: true }).first());
      await page.waitForURL(/onboarding/, { timeout: 10000 });
      await tap(page.getByRole('button', { name: 'Continue', exact: true }).first());
      const nameValue = await page
        .getByLabel('Name (optional)')
        .first()
        .inputValue()
        .catch(() => '');
      await tap(page.getByRole('tab', { name: 'Pounds (lb)' }).first());
      for (let i = 0; i < 12; i++) {
        const save = page.getByRole('button', { name: 'Save changes', exact: true });
        if (await save.isVisible()) {
          await tap(save.first());
          break;
        }
        // A step with a question this profile never answered (1.6 asks current training on its own
        // and never guesses it) can't continue unanswered: skip it, as someone only changing units would.
        const cont = page.getByRole('button', { name: 'Continue', exact: true }).first();
        if (await cont.isDisabled()) await tap(page.getByRole('button', { name: /^Skip/ }).first());
        else await tap(cont);
      }
      await page.getByText('Setup saved').first().waitFor({ timeout: 5000 });
      await page.waitForTimeout(FLUSH_MS);
      await page.reload({ waitUntil: 'load' });
      await go(page, server, '/settings/units');
      const lb = await page.getByRole('tab', { name: 'Pounds (lb)' }).first().getAttribute('aria-selected');
      return { ok: lb === 'true' && !!nameValue, detail: `name prefilled: "${nameValue}"; Pounds selected after reload: ${lb}` };
    },
  },
  {
    id: 'history-search-share',
    title: 'Search history, open a workout, share it',
    async run({ page, server, tap }) {
      await go(page, server, '/history');
      await tap(page.getByLabel('Search history').first());
      await page.getByLabel('Search history').first().fill('Deadlift');
      await page.waitForTimeout(600);
      const cards = page.getByRole('button', { name: /, \d+ sets/ });
      const n = await cards.count();
      await tap(cards.first());
      await page.waitForURL(/\/history\/./, { timeout: 10000 });
      await tap(page.getByRole('button', { name: /^Share/ }).first());
      const said = await page
        .getByText(/Copied to the clipboard|Saved as a text file/)
        .first()
        .waitFor({ timeout: 5000 })
        .then(
          () => true,
          () => false,
        );
      return { ok: n > 0 && said, detail: `${n} cards rendered for "Deadlift"; share fallback confirmed: ${said}` };
    },
  },
  {
    id: 'template-edit-keeps-history',
    title: 'Rename a template and save; the logged workout keeps its name and sets',
    async run({ page, server, tap, meta }) {
      await go(page, server, `/history/${meta.lastSessionId}`);
      await page.waitForTimeout(300);
      const before = await page.locator('#root').innerText();
      const name = Object.entries(meta.templateIds)
        .map(([k, id]) => ({ id, name: k.replace(/^(upper|lower)([AB])$/, (_, a, b) => `${a[0].toUpperCase()}${a.slice(1)} ${b}`) }))
        .find((t) => before.includes(t.name));
      if (!name) return { ok: false, detail: 'could not find the template of the last workout' };
      await go(page, server, `/templates/${name.id}`);
      const field = page.getByLabel('Name', { exact: true }).first();
      await tap(field);
      await field.fill(`${name.name} (edited)`);
      await tap(page.getByRole('button', { name: 'Save changes', exact: true }).first());
      await page.waitForTimeout(FLUSH_MS);
      await page.reload({ waitUntil: 'load' });
      await go(page, server, `/history/${meta.lastSessionId}`);
      await page.waitForTimeout(300);
      const after = await page.locator('#root').innerText();
      if (before === after && !after.includes('(edited)')) return { ok: true, detail: 'history detail identical after the template edit' };
      const a = before.split('\n');
      const b = after.split('\n');
      const gone = a.filter((l) => !b.includes(l)).slice(0, 4);
      const added = b.filter((l) => !a.includes(l)).slice(0, 4);
      return { ok: false, detail: `history detail changed: -${JSON.stringify(gone)} +${JSON.stringify(added)}` };
    },
  },
  {
    id: 'reload-right-after-write',
    owner: 'pwa',
    title: 'Log water, then reload 100 ms later (closing or refreshing the tab right after a change)',
    async run({ page, server, tap }) {
      await go(page, server, '/');
      const before = await page
        .getByRole('button', { name: WATER_READING })
        .first()
        .getAttribute('aria-label');
      await tap(page.getByRole('button', { name: /^Add .* of water$/ }).first());
      await page.reload({ waitUntil: 'load' }); // tap() already waited 250 ms
      await go(page, server, '/');
      const after = await page
        .getByRole('button', { name: WATER_READING })
        .first()
        .getAttribute('aria-label');
      return { ok: before !== after, detail: before !== after ? 'kept' : `lost: still "${after}" after the reload` };
    },
  },
];

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) o[a.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    else o._.push(a);
  }
  return o;
}

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/flows.cjs <dist> <outdir> [--port 8208] [--base /] [--viewport iphone13] [--only a,b]');
    process.exit(2);
  }
  const vp = String(a.viewport || 'iphone13');
  const only = a.only ? new Set(String(a.only).split(',')) : null;
  const now = a.now ? Date.parse(String(a.now)) : FLOW_T0;
  if (!Number.isFinite(now)) throw new Error(`--now: not a date: ${a.now}`);
  fs.mkdirSync(outdir, { recursive: true });
  const server = await serve(path.resolve(dist), { port: Number(a.port || 8208), base: a.base || '/' });
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const f of FLOWS.filter((x) => !only || only.has(x.id))) {
      const ctx = await newContext(browser, vp);
      await ctx.clock.install({ time: now });
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.origin });
      const { page, errors } = await newPage(ctx, vp);
      let taps = 0;
      const tap = async (loc) => {
        taps++;
        try {
          await loc.click({ timeout: 10000 });
        } catch (e) {
          throw new Error(`tap ${taps} on ${loc}: ${String(e.message).split('\n')[0]}`);
        }
        await page.waitForTimeout(250);
      };
      const t0 = Date.now();
      let r;
      try {
        const meta = await seed(page, server, { now });
        errors.length = 0;
        r = await f.run({ page, server, tap, meta });
      } catch (e) {
        r = { ok: false, detail: `error: ${String(e.message).split('\n')[0]}` };
      }
      await page.screenshot({ path: path.join(outdir, `${f.id}.png`) }).catch(() => {});
      results.push({ id: f.id, owner: f.owner, title: f.title, ok: r.ok, taps, detail: r.detail, ms: Date.now() - t0, consoleErrors: errors.slice(0, 5) });
      console.log(`${r.ok ? 'PASS' : 'FAIL'} ${f.id}${f.owner ? ` [${f.owner}]` : ''} (${taps} taps) ${r.detail}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  fs.writeFileSync(path.join(outdir, 'flows.json'), JSON.stringify({ viewport: vp, generated: new Date().toISOString(), results }, null, 2));
  // Flows with an owner check another workstream's code; they report but don't fail the run.
  if (results.some((r) => !r.ok && !r.owner)) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
