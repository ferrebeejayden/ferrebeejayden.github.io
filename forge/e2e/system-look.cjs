/**
 * The System look and the progression components in the PWA (Chromium emulation with iPhone 13
 * and Pixel 7 profiles at device pixel ratio 2; not Safari and not a real phone). Picks System
 * in Settings › Appearance, checks that it brings its style (glass panels, subtle glow, display
 * type, progression effects), opens the level-up preview and lets it close on its own, then
 * captures Home, Training, Settings › Appearance and the onboarding look step in System, and
 * Home and the Style section in a dark (Graphite) and a light look with the standard style.
 * Saves JPEGs to docs/screenshots/phase10/system/.
 *
 *   EXPO_PUBLIC_SOCIAL_STUB=1 node scripts/build-pwa.mjs --base /forge --out dist && node e2e/system-look.cjs [dist]
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { serve, newContext, newPage, seed, go, measure } = require('./lib.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIST = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'dist');
const OUT = process.env.OUT || path.join(ROOT, 'docs/screenshots/phase10/system');
const PORT = Number(process.env.PORT || 4610);
/** [file suffix, viewport key] */
const SIZES = [
  ['390', 'iphone13'],
  ['412', 'pixel7'],
];

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const settle = (page, ms = 400) => page.waitForTimeout(ms);

const pageBg = (page) =>
  page.evaluate(() => {
    const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
    return `#${m
      .slice(0, 3)
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')}`;
  });

const scrollTop = (page) =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) if (el.scrollTop) el.scrollTop = 0;
  });

/** Scrolls a section heading to the top of the screen (below the header). */
const toHeading = (page, text) =>
  page.evaluate((t) => {
    const el = [...document.querySelectorAll('#root [role="heading"]')].find((e) => e.innerText.trim() === t);
    if (!el) return false;
    el.scrollIntoView({ block: 'start' });
    // Leave room for the sticky header.
    let p = el.parentElement;
    while (p && !(p.scrollHeight > p.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
    if (p) p.scrollTop -= 96;
    return true;
  }, text);

/** Whether a segmented option is selected (`group` is the Segmented's accessible name). */
const segSelected = (page, group, option) =>
  page
    .getByRole('tablist', { name: group, exact: true })
    .getByRole('tab', { name: option, exact: true })
    .getAttribute('aria-selected')
    .then((v) => v === 'true');

/** The font family the screen title is drawn in. */
const titleFont = (page) =>
  page.evaluate(() => {
    const h = [...document.querySelectorAll('#root [role="heading"]')].find((e) => e.getBoundingClientRect().height > 0);
    return h ? getComputedStyle(h).fontFamily : '';
  });

async function shot(page, name) {
  await settle(page, 350);
  await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 82 });
}

/** Walks a seeded profile's onboarding forward to the look step (answers are prefilled). */
async function toLookStep(page) {
  for (let i = 0; i < 10; i++) {
    if (await page.getByText('Pick a look', { exact: true }).count()) return true;
    const next = page.getByRole('button', { name: /^(Continue|Get started|Next)$/ }).last();
    if (!(await next.count())) return false;
    await next.click({ timeout: 8000 });
    await settle(page, 450);
  }
  return page.getByText('Pick a look', { exact: true }).count();
}

async function levelUp(page, name, { waitClose = true } = {}) {
  await toHeading(page, 'Style');
  await settle(page);
  await page.getByRole('button', { name: 'Preview level-up', exact: true }).click();
  await settle(page, 380);
  const dialog = page.getByRole('button', { name: 'Continue', exact: true });
  check(`${name}: level-up preview opens`, await dialog.isVisible());
  await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 82 });
  if (waitClose) {
    await settle(page, 1500);
    check(`${name}: closes on its own within 1.5 s`, !(await dialog.isVisible().catch(() => false)));
  } else {
    await dialog.click();
    await settle(page, 300);
    check(`${name}: Continue closes it`, !(await dialog.isVisible().catch(() => false)));
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve(DIST, { port: PORT, base: '/forge/' });
  const browser = await chromium.launch();
  try {
    for (const [w, vp] of SIZES) {
      const main = w === '390';
      // ── System ──
      {
        const ctx = await newContext(browser, vp, { dpr: 2 });
        const { page, errors } = await newPage(ctx, vp);
        await seed(page, server);
        await go(page, server, 'settings/appearance');
        await page.getByRole('switch', { name: 'Match device' }).click();
        await settle(page, 300);
        await scrollTop(page);
        await page.getByRole('radio', { name: /^System\./ }).click();
        await settle(page, 900);
        check(`${w}: System selected`, (await page.getByRole('radio', { name: /^System\./ }).getAttribute('aria-checked')) === 'true');
        check(`${w}: midnight background`, (await pageBg(page)) === '#03060d', await pageBg(page));
        check(`${w}: glass panels on`, await segSelected(page, 'Panels', 'Glass'));
        check(`${w}: subtle glow on`, await segSelected(page, 'Glow', 'Subtle'));
        check(`${w}: display type on`, await segSelected(page, 'Headings and numbers', 'Display'));
        check(`${w}: progression effects on`, (await page.getByRole('switch', { name: 'Progression effects' }).getAttribute('aria-checked')) === 'true');
        check(`${w}: headings in the display face`, /ForgeDisplay/.test(await titleFont(page)), await titleFont(page));
        await scrollTop(page);
        await shot(page, `system-appearance-${w}`);
        await toHeading(page, 'Style');
        await shot(page, `system-style-${w}`);
        const audit = await measure(page, { safeTop: 0, safeBottom: 0 });
        check(
          `${w}: Style section has no overflow, small targets or low contrast`,
          !audit.docOverflow && !audit.small.length && !audit.contrast.length,
          JSON.stringify({ small: audit.small.slice(0, 3), contrast: audit.contrast.slice(0, 3) }),
        );
        await levelUp(page, `system-levelup-${w}`, { waitClose: main });

        // Reload: the choice is saved.
        await go(page, server, '/');
        check(`${w}: System kept after a reload`, (await pageBg(page)) === '#03060d');
        await shot(page, `system-home-${w}`);
        await go(page, server, 'training');
        await shot(page, `system-training-${w}`);
        await go(page, server, 'onboarding');
        const reached = await toLookStep(page);
        check(`${w}: onboarding look step reached`, reached);
        check(
          `${w}: onboarding shows System selected`,
          (await page
            .getByRole('radio', { name: /^System/ })
            .first()
            .getAttribute('aria-checked')) === 'true',
        );
        await shot(page, `system-onboarding-look-${w}`);
        check(`${w}: no page errors in System`, !errors.filter((e) => !/favicon|Failed to load resource/.test(e)).length, errors.slice(0, 3).join(' | '));
        await ctx.close();
      }

      // ── Reduced motion: the static level-up (System, iPhone size only) ──
      if (main) {
        const ctx = await newContext(browser, vp, { dpr: 2, reducedMotion: 'reduce' });
        const { page } = await newPage(ctx, vp);
        await seed(page, server);
        await go(page, server, 'settings/appearance');
        await page.getByRole('switch', { name: 'Match device' }).click();
        await settle(page, 300);
        await page.getByRole('radio', { name: /^System\./ }).click();
        await settle(page, 700);
        await levelUp(page, `system-levelup-reduced-motion-${w}`);
        await ctx.close();
      }

      // ── Dark (Graphite) and light looks with the standard style ──
      {
        const ctx = await newContext(browser, vp, { dpr: 2 });
        const { page } = await newPage(ctx, vp);
        await seed(page, server);
        for (const [look, scheme] of [
          ['graphite', 'dark'],
          ['light', 'light'],
        ]) {
          await page.emulateMedia({ colorScheme: scheme });
          await go(page, server, '/');
          await shot(page, `${look}-home-${w}`);
          await go(page, server, 'settings/appearance');
          await toHeading(page, 'Style');
          await shot(page, `${look}-style-${w}`);
          const audit = await measure(page, { safeTop: 0, safeBottom: 0 });
          check(
            `${w} ${look}: Style section has no overflow, small targets or low contrast`,
            !audit.docOverflow && !audit.small.length && !audit.contrast.length,
            JSON.stringify({ small: audit.small.slice(0, 3), contrast: audit.contrast.slice(0, 3) }),
          );
          if (main) await levelUp(page, `${look}-levelup-${w}`, { waitClose: false });
        }
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
