#!/usr/bin/env node
/**
 * History list performance with a large history.
 *
 *   node e2e/history-perf.cjs <dist> <outdir> [--sessions 1000] [--port 8208] [--base /]
 *
 * Restores a demo backup with N workouts (through the app's own restore screen), opens
 * History at iPhone 13 size and records: time to the first card, DOM size, the time and
 * long tasks needed to scroll through every workout, and search latency. Writes
 * <outdir>/history-perf.json. Chromium phone emulation; absolute numbers depend on the machine,
 * so compare builds on the same machine in the same run.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const { serve, newContext, newPage, go, seed } = require('./lib.cjs');

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
}

async function main() {
  const [dist, outdir] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !(all[i - 1] || '').startsWith('--'));
  if (!dist || !outdir) {
    console.error('usage: node e2e/history-perf.cjs <dist> <outdir> [--sessions 1000] [--port 8208]');
    process.exit(2);
  }
  const sessions = Number(arg('sessions', '1000'));
  const port = Number(arg('port', '8208'));
  const base = arg('base', '/');
  fs.mkdirSync(outdir, { recursive: true });
  const server = await serve(path.resolve(dist), { port, base });
  const browser = await chromium.launch();
  const result = { sessions, dist: path.resolve(dist) };
  try {
    const ctx = await newContext(browser, 'iphone13');
    const { page, errors } = await newPage(ctx, 'iphone13');
    const t0 = Date.now();
    const meta = await seed(page, server, { weeks: 6, sessions });
    result.seedMs = Date.now() - t0;
    result.seededSessions = meta.sessions;

    // Open History fresh (full page load) and time the first card.
    await go(page, server, '');
    await page.evaluate(() => {
      window.__longTasks = [];
      try {
        new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__longTasks.push(e.duration))).observe({ type: 'longtask', buffered: false });
      } catch {}
    });
    const tNav = Date.now();
    await go(page, server, 'history');
    await page.getByText(/sets/).first().waitFor({ timeout: 30000 });
    result.firstCardMs = Date.now() - tNav;
    result.domNodesInitial = await page.evaluate(() => document.querySelectorAll('*').length);
    result.cardsInitial = await page.evaluate(() => document.querySelectorAll('[data-history-card]').length || [...document.querySelectorAll('[role="button"]')].filter((e) => /sets/.test(e.innerText || '')).length);

    // Scroll to the end, repeatedly, until no new cards load.
    await page.evaluate(() => {
      window.__longTasks = [];
      try {
        new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__longTasks.push(e.duration))).observe({ type: 'longtask', buffered: false });
      } catch {}
    });
    const tScroll = Date.now();
    let lastHeight = 0;
    let stable = 0;
    // "No growth for ~1 s" means the end: under load a page can take longer than a few frames.
    for (let i = 0; i < 400 && stable < 8; i++) {
      const h = await page.evaluate(() => {
        const scrollers = [...document.querySelectorAll('div')].filter((d) => {
          const st = getComputedStyle(d);
          return (st.overflowY === 'auto' || st.overflowY === 'scroll') && d.scrollHeight > d.clientHeight + 10;
        });
        const s = scrollers.sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
        if (!s) return 0;
        s.scrollTop = s.scrollHeight;
        return s.scrollHeight;
      });
      await page.waitForTimeout(120);
      if (h === lastHeight) stable++;
      else stable = 0;
      lastHeight = h;
    }
    result.scrollToEndMs = Date.now() - tScroll;
    result.scrollHeight = lastHeight;
    result.longTasksDuringScroll = await page.evaluate(() => ({
      count: window.__longTasks.length,
      totalMs: Math.round(window.__longTasks.reduce((a, b) => a + b, 0)),
      maxMs: Math.round(Math.max(0, ...window.__longTasks)),
    }));
    result.domNodesAfterScroll = await page.evaluate(() => document.querySelectorAll('*').length);
    result.endReached = await page.evaluate(() => /No more workouts|That['’]s everything|Oldest workout/i.test(document.body.innerText));
    await page.screenshot({ path: path.join(outdir, 'history-end.png') });

    // Search latency: type a term and wait for the list to change.
    await go(page, server, 'history');
    await page.getByText(/sets/).first().waitFor({ timeout: 30000 });
    const search = page.getByPlaceholder(/Search/);
    const tSearch = Date.now();
    await search.fill('Deadlift');
    await page.waitForFunction(() => [...document.querySelectorAll('div')].some((d) => /Deadlift/.test(d.innerText || '')), null, { timeout: 15000 });
    await page.waitForTimeout(50);
    result.searchMs = Date.now() - tSearch;
    await page.screenshot({ path: path.join(outdir, 'history-search.png') });
    result.consoleErrors = errors;
  } finally {
    await browser.close();
    server.close();
  }
  fs.writeFileSync(path.join(outdir, 'history-perf.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
