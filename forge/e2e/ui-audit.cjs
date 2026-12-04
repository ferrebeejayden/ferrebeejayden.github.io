#!/usr/bin/env node
/**
 * Mobile UI audit and screenshot set for the exported web build.
 *
 *   npx expo export --platform web --output-dir dist
 *   node e2e/ui-audit.cjs dist /tmp/forge-audit [options]
 *
 * Options
 *   --port 8208                static server port
 *   --base /forge/             serve under a base path (GitHub Pages project site)
 *   --viewports se,iphone13,promax,pixel7,small,desktop   (keys of VIEWPORTS in lib.cjs)
 *   --themes dark,light        dark/light via prefers-color-scheme (the seed sets theme "system")
 *   --routes home,history      only these route ids (see ROUTES below)
 *   --full                     also save a full-length screenshot of each screen
 *   --weeks 6 --sessions 0     demo data size (see seed.cjs)
 *
 * For every viewport it opens a fresh browser profile, restores the demo backup through the
 * app's own Export & import screen, then visits each route in each theme and records:
 *   - horizontal overflow (document scrollWidth > innerWidth, and elements past the edges),
 *   - interactive elements smaller than 44×44 CSS px,
 *   - text below WCAG AA contrast against its actual background,
 *   - tabs, switches, radios and checkboxes that don't expose aria-selected / aria-checked,
 *   - text truncated with an ellipsis (for review), and console / page errors.
 * Output: <outdir>/report.json, <outdir>/summary.md and <outdir>/<viewport>/<theme>/<route>.png.
 *
 * To add a screen, append to ROUTES: { id, path } where path may use the seeded ids
 * (meta.templateIds, meta.programId, meta.lastSessionId); `prepare(page)` can open a sheet.
 * Chromium emulation only — not a substitute for checking on a real iPhone and Android phone.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { VIEWPORTS, serve, newContext, newPage, go, seed, measure, contentHeight } = require('./lib.cjs');

/** @type {{ id: string, path: string | ((m: any) => string), owner?: string, prepare?: (page: import('playwright').Page) => Promise<void> }[]} */
const ROUTES = [
  { id: 'home', path: '/' },
  { id: 'training', path: '/training', owner: 'workout' },
  { id: 'nutrition', path: '/nutrition', owner: 'nutrition' },
  { id: 'health', path: '/health', owner: 'health' },
  { id: 'profile', path: '/profile' },
  { id: 'onboarding', path: '/onboarding' },
  { id: 'settings-goals', path: '/settings/goals' },
  { id: 'settings-units', path: '/settings/units' },
  { id: 'settings-appearance', path: '/settings/appearance' },
  { id: 'settings-notifications', path: '/settings/notifications' },
  { id: 'settings-dashboard', path: '/settings/dashboard' },
  { id: 'settings-data', path: '/settings/data' },
  { id: 'settings-ai', path: '/settings/ai' },
  { id: 'settings-about', path: '/settings/about' },
  { id: 'template', path: (m) => `/templates/${m.templateIds.upperA}` },
  {
    id: 'template-exercise-sheet',
    path: (m) => `/templates/${m.templateIds.upperA}`,
    prepare: async (page) => {
      await page.getByText('Barbell Bench Press').first().click();
      await page.waitForTimeout(500);
    },
  },
  { id: 'template-new', path: '/templates/new' },
  { id: 'program', path: (m) => `/programs/${m.programId}` },
  { id: 'program-edit', path: (m) => `/programs/edit?id=${m.programId}` },
  { id: 'history', path: '/history' },
  { id: 'history-detail', path: (m) => `/history/${m.lastSessionId}` },
  { id: 'report', path: '/progress/report' },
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

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/ui-audit.cjs <dist> <outdir> [--port 8208] [--base /] [--viewports …] [--themes dark,light] [--routes …] [--full]');
    process.exit(2);
  }
  const vps = String(a.viewports || Object.keys(VIEWPORTS).join(',')).split(',');
  const themes = String(a.themes || 'dark,light').split(',');
  const only = a.routes ? new Set(String(a.routes).split(',')) : null;
  const routes = ROUTES.filter((r) => !only || only.has(r.id));
  fs.mkdirSync(outdir, { recursive: true });
  const server = await serve(dist, { port: Number(a.port || 8208), base: a.base || '/' });
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const vp of vps) {
      const ctx = await newContext(browser, vp, { colorScheme: 'dark' });
      const { page, errors } = await newPage(ctx, vp);
      let meta;
      try {
        meta = await seed(page, server, { weeks: Number(a.weeks || 6), sessions: Number(a.sessions || 0) });
      } catch (e) {
        console.error(`[${vp}] seeding failed: ${e.message}`);
        await page.screenshot({ path: path.join(outdir, `${vp}-seed-failure.png`) });
        await ctx.close();
        continue;
      }
      errors.length = 0;
      for (const r of routes) {
        const p = typeof r.path === 'function' ? r.path(meta) : r.path;
        try {
          await page.emulateMedia({ colorScheme: themes[0] === 'light' ? 'light' : 'dark' });
          await go(page, server, p);
          if (r.prepare) await r.prepare(page);
        } catch (e) {
          results.push({ viewport: vp, route: r.id, theme: themes[0], error: `navigation: ${e.message.split('\n')[0]}` });
          continue;
        }
        for (const theme of themes) {
          await page.emulateMedia({ colorScheme: theme === 'light' ? 'light' : 'dark' });
          await page.waitForTimeout(250);
          const m = await measure(page);
          const dir = path.join(outdir, vp, theme);
          fs.mkdirSync(dir, { recursive: true });
          await page.screenshot({ path: path.join(dir, `${r.id}.png`) });
          if (a.full) {
            const h = await contentHeight(page);
            if (h > VIEWPORTS[vp].height + 20) {
              await page.setViewportSize({ width: VIEWPORTS[vp].width, height: h });
              await page.waitForTimeout(300);
              await page.screenshot({ path: path.join(dir, `${r.id}-full.png`) });
              await page.setViewportSize({ width: VIEWPORTS[vp].width, height: VIEWPORTS[vp].height });
              await page.waitForTimeout(200);
            }
          }
          results.push({ viewport: vp, route: r.id, theme, ...m, errors: errors.splice(0) });
        }
        process.stdout.write('.');
      }
      process.stdout.write(` ${vp}\n`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  fs.writeFileSync(path.join(outdir, 'report.json'), JSON.stringify(results, null, 1));
  fs.writeFileSync(path.join(outdir, 'summary.md'), summarize(results));
  const bad = results.filter((r) => r.error || r.docOverflow || r.offscreen?.length || r.errors?.length);
  console.log(
    `\n${results.length} screen checks · overflow ${results.filter((r) => r.docOverflow || r.offscreen?.length).length} · small targets ${results.reduce((n, r) => n + (r.small?.length || 0), 0)} · contrast ${results.reduce((n, r) => n + (r.contrast?.length || 0), 0)} · missing ARIA state ${results.reduce((n, r) => n + (r.ariaState?.length || 0), 0)} · console errors ${results.reduce((n, r) => n + (r.errors?.length || 0), 0)}`,
  );
  console.log(`report: ${path.join(outdir, 'summary.md')}`);
  process.exitCode = bad.some((r) => r.error) ? 1 : 0;
}

function summarize(results) {
  const lines = [
    '# Forge UI audit',
    '',
    `Generated ${new Date().toISOString()} (Chromium emulation).`,
    '',
    '| Viewport | Theme | Screen | Overflow | <44px targets | Contrast < AA | Missing ARIA state | Console errors |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const r of results) {
    if (r.error) {
      lines.push(`| ${r.viewport} | ${r.theme} | ${r.route} | ERROR: ${r.error} | | | | |`);
      continue;
    }
    lines.push(
      `| ${r.viewport} | ${r.theme} | ${r.route} | ${r.docOverflow ? `YES (${r.scrollWidth}>${r.innerWidth})` : r.offscreen.length ? `${r.offscreen.length} el.` : '—'} | ${r.small.length || '—'} | ${r.contrast.length || '—'} | ${r.ariaState?.length || '—'} | ${r.errors.length || '—'} |`,
    );
  }
  const agg = (key, fmt) => {
    const m = new Map();
    for (const r of results) for (const x of r[key] || []) m.set(fmt(x), (m.get(fmt(x)) || 0) + 1);
    return [...m.entries()].sort((x, y) => y[1] - x[1]);
  };
  lines.push('', '## Small touch targets (distinct, with count of screens)', '');
  for (const [k, n] of agg('small', (x) => `${x.role} "${x.text}" ${x.w}×${x.h}`).slice(0, 80)) lines.push(`- ${k} — ${n}`);
  lines.push('', '## Contrast below AA (distinct)', '');
  for (const [k, n] of agg('contrast', (x) => `"${x.text}" ${x.ratio}:1 (needs ${x.need}) ${x.fg} on ${x.bg} @${x.size}px`).slice(0, 60)) lines.push(`- ${k} — ${n}`);
  lines.push('', '## Controls without ARIA state (distinct)', '');
  for (const [k, n] of agg('ariaState', (x) => x).slice(0, 40)) lines.push(`- ${k} — ${n}`);
  lines.push('', '## Elements past the screen edge', '');
  for (const [k, n] of agg('offscreen', (x) => `"${x.text}" left ${x.left} right ${x.right}`).slice(0, 40)) lines.push(`- ${k} — ${n}`);
  lines.push('', '## Truncated text (review)', '');
  for (const [k, n] of agg('truncated', (x) => x).slice(0, 40)) lines.push(`- ${k} — ${n}`);
  lines.push('', '## Console errors', '');
  for (const [k, n] of agg('errors', (x) => x).slice(0, 40)) lines.push(`- ${k} — ${n}`);
  return lines.join('\n') + '\n';
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { ROUTES };
