/**
 * Settings › Appearance in the PWA (Chromium with an iPhone 13 profile; emulation, not Safari):
 * presets, a custom background and card colour with the contrast note, the colour sliders,
 * layout / text / motion / navigation / widget settings, persistence across a reload, and the
 * rest of the app re-theming. Saves screenshots to docs/screenshots/phase9.1/appearance/.
 *
 *   npm run build:pwa && node e2e/appearance.cjs
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { serve, newContext, newPage, seed, go, measure, contentHeight } = require('./lib.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.OUT || path.join(ROOT, 'docs/screenshots/phase9.1/appearance');
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

/** Page background as #rrggbb. */
const pageBg = (page) =>
  page.evaluate(() => {
    const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
    return `#${m
      .slice(0, 3)
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')}`;
  });

/** The app's screen background (the Screen view under the header), sampled from the root. */
const screenBg = (page) =>
  page.evaluate(() => {
    const rgb = (s) => s.match(/\d+/g)?.map(Number) ?? [];
    for (const el of document.querySelectorAll('#root div')) {
      const r = el.getBoundingClientRect();
      if (r.width >= window.innerWidth - 1 && r.height >= window.innerHeight * 0.8) {
        const [cr, cg, cb, a] = rgb(getComputedStyle(el).backgroundColor);
        if (a === undefined || a > 0) return `#${[cr, cg, cb].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      }
    }
    return null;
  });

/** Scrolls every scroll view back to the top. */
const scrollTop = (page) =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) if (el.scrollTop) el.scrollTop = 0;
  });

/** Scrolls a section heading to the top of the screen. */
const toHeading = (page, text) =>
  page.evaluate((t) => {
    const el = [...document.querySelectorAll('#root [role="heading"]')].find((e) => e.innerText.trim() === t);
    el?.scrollIntoView({ block: 'start' });
  }, text);

async function selected(page, role, name) {
  const el = page.getByRole(role, { name, exact: true }).first();
  return (await el.getAttribute(role === 'tab' ? 'aria-selected' : 'aria-checked')) === 'true';
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve(path.join(ROOT, 'dist'), { port: 4393, base: '/forge/' });
  const browser = await chromium.launch();
  const shot = async (page, name, opts = {}) => {
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT, `${name}.png`), ...opts });
  };
  try {
    const ctx = await newContext(browser, 'iphone13', { dpr: 2 });
    const { page, errors } = await newPage(ctx, 'iphone13');
    await seed(page, server);
    await go(page, server, 'settings/appearance');

    // The demo profile follows the device; turn that off to pick looks directly.
    await page.getByRole('switch', { name: 'Match device' }).click();
    await page.waitForTimeout(300);
    check('Match device off', !(await selected(page, 'switch', 'Match device')));
    check('Graphite selected after leaving Match device', await page.getByRole('radio', { name: /^Graphite\./ }).getAttribute('aria-checked').then((v) => v === 'true'));
    await scrollTop(page);
    await shot(page, '01-gallery');
    // The whole screen in one image.
    await page.setViewportSize({ width: 390, height: await contentHeight(page) });
    await shot(page, '02-appearance-full-length');
    await page.setViewportSize({ width: 390, height: 844 });
    await scrollTop(page);
    const audit = await measure(page, { safeTop: 47, safeBottom: 34 });
    check('gallery: no overflow, small targets or low contrast', !audit.docOverflow && !audit.small.length && !audit.contrast.length && !audit.ariaState.length, JSON.stringify({ small: audit.small.slice(0, 3), contrast: audit.contrast.slice(0, 3), aria: audit.ariaState.slice(0, 3) }));

    // Presets re-theme the app at once.
    const looks = { 'Midnight Blue': '#070b14', 'Royal Purple': '#0c0914', Paper: '#f5f2ec', 'True Black': '#000000', 'Forge Original': '#0b0c0e', Graphite: '#0f1012' };
    for (const [name, bg] of Object.entries(looks)) {
      await page.getByRole('radio', { name: new RegExp(`^${name}\\.`) }).click();
      await page.waitForTimeout(250);
      check(`preset ${name}: page background ${bg}`, (await pageBg(page)) === bg, await pageBg(page));
    }

    // Light / dark / true black keeps the colour family.
    await page.getByRole('radio', { name: /^Royal Purple\./ }).click();
    await page.getByRole('tab', { name: 'Light', exact: true }).click();
    await page.waitForTimeout(250);
    check('Light mode from Royal Purple shows Light', (await pageBg(page)) === '#f4f5f7');
    await page.getByRole('tab', { name: 'Dark', exact: true }).click();
    await page.waitForTimeout(250);
    check('back to Dark returns to Royal Purple', (await pageBg(page)) === '#0c0914');
    await page.getByRole('radio', { name: /^Graphite\./ }).click();

    // Custom background: a colour too bright for a dark look is adjusted, and the editor says so.
    await page.getByRole('button', { name: /^Background/ }).click();
    const dialog = page.locator('[aria-modal="true"]').last();
    await page.getByRole('textbox', { name: 'Hex colour' }).fill('#6A6A8A');
    await page.waitForTimeout(400);
    const note = page.getByText('Adjusted for readable text').first();
    check('contrast note for a too-light background', await note.isVisible());
    const bgAfter = await pageBg(page);
    check('custom background is applied, adjusted darker', bgAfter !== '#6a6a8a' && bgAfter !== '#0f1012', bgAfter);
    // Slider by keyboard: Lightness down five steps.
    const light = page.getByRole('slider', { name: 'Lightness' });
    const before = await light.getAttribute('aria-valuenow');
    await light.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(600);
    check('lightness slider steps with the keyboard', Number(await light.getAttribute('aria-valuenow')) === Number(before) - 5, `${before} → ${await light.getAttribute('aria-valuenow')}`);
    // Slider by pointer: drag hue to the right end.
    const hue = page.getByRole('slider', { name: 'Hue' });
    const box = await hue.boundingBox();
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const hueNow = Number(await hue.getAttribute('aria-valuenow'));
    check('hue slider follows a drag', hueNow > 150 && hueNow < 260, String(hueNow));
    // Back to a bright colour so the screenshot shows the note.
    await page.getByRole('textbox', { name: 'Hex colour' }).fill('#7A7AA8');
    await page.getByRole('textbox', { name: 'Hex colour' }).blur();
    await page.waitForTimeout(500);
    await scrollTop(page);
    await shot(page, '03-custom-editor-contrast-note');
    const sheetAudit = await measure(page, { safeTop: 47, safeBottom: 34 });
    check('editor sheet: no small targets or low contrast', !sheetAudit.small.length && !sheetAudit.contrast.length, JSON.stringify({ small: sheetAudit.small.slice(0, 3), contrast: sheetAudit.contrast.slice(0, 3) }));
    await dialog.getByRole('button', { name: 'Done' }).click();
    await page.waitForTimeout(300);
    const customBg = await pageBg(page);
    check('look is now Custom', await page.getByRole('radio', { name: /^Custom\./ }).getAttribute('aria-checked').then((v) => v === 'true'));

    // Cards: a deep blue card colour (fine as it is: no note).
    await page.getByRole('button', { name: /^Cards/ }).click();
    await page.getByRole('textbox', { name: 'Hex colour' }).fill('#1B2238');
    await page.waitForTimeout(400);
    check('a readable card colour gets no note', (await page.locator('[aria-modal="true"]').last().getByText('Adjusted for readable text').count()) === 0);
    await page.locator('[aria-modal="true"]').last().getByRole('button', { name: 'Done' }).click();
    await page.waitForTimeout(300);

    // Accent: a custom colour that needs fitting (dark navy on a dark look).
    await page.getByRole('radio', { name: 'Custom colour…' }).first().click();
    await page.getByRole('textbox', { name: 'Hex colour' }).fill('#2040A0');
    await page.waitForTimeout(400);
    check('contrast note for a dark custom accent', await page.getByText('Adjusted for readable text').first().isVisible());
    await page.locator('[aria-modal="true"]').last().getByRole('button', { name: 'Done' }).click();
    await page.waitForTimeout(300);

    // Layout, text, motion, navigation and widgets.
    const tabs = ['Compact', 'Round', 'Strong', 'Reduced', 'Selected', 'Translucent', 'Outlined', 'Colour'];
    await scrollTop(page);
    for (const t of tabs) await page.getByRole('tab', { name: t, exact: true }).click();
    await page.getByRole('button', { name: 'Increase Text size' }).click();
    await page.waitForTimeout(300);
    const sel = async () => Promise.all(tabs.map((t) => selected(page, 'tab', t)));
    check('layout, motion, navigation and widget choices are selected', (await sel()).every(Boolean));
    await toHeading(page, 'Layout');
    await shot(page, '04-layout-text-motion');
    await toHeading(page, 'Navigation');
    await shot(page, '05-navigation-widgets');

    // Reload: everything persisted.
    await page.waitForTimeout(1800); // debounced IndexedDB flush
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(1200);
    check('after reload: choices kept', (await sel()).every(Boolean), JSON.stringify(await sel()));
    check('after reload: text size 110%', await page.getByText('110%', { exact: true }).isVisible());
    check('after reload: custom background kept', (await pageBg(page)) === customBg, `${await pageBg(page)} vs ${customBg}`);
    check('after reload: Custom look selected', await page.getByRole('radio', { name: /^Custom\./ }).getAttribute('aria-checked').then((v) => v === 'true'));

    // The rest of the app uses the custom look.
    for (const route of ['', 'training']) {
      await go(page, server, route);
      check(`/${route} uses the custom background`, (await screenBg(page)) === customBg, String(await screenBg(page)));
    }
    await shot(page, '06-training-custom-compact-translucent');

    // Reset to default (Graphite), then the same screen in three looks.
    await go(page, server, 'settings/appearance');
    await page.getByRole('button', { name: 'Reset appearance to default' }).click();
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await page.waitForTimeout(400);
    check('reset: Graphite, standard layout', (await pageBg(page)) === '#0f1012' && (await selected(page, 'tab', 'Standard')));
    for (const [name, file] of [
      ['Graphite', '07-training-graphite'],
      ['Royal Purple', '08-training-royal-purple'],
      ['Paper', '09-training-paper'],
    ]) {
      await go(page, server, 'settings/appearance');
      await page.getByRole('radio', { name: new RegExp(`^${name}\\.`) }).click();
      await page.waitForTimeout(1600);
      await go(page, server, 'training');
      await shot(page, file);
      const a = await measure(page, { safeTop: 47, safeBottom: 34, contrastOnly: true });
      check(`Training in ${name}: no low-contrast text`, !a.contrast.length, JSON.stringify(a.contrast.slice(0, 3)));
    }
    check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await browser.close();
    await server.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
