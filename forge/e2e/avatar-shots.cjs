#!/usr/bin/env node
/**
 * Screenshots of the custom avatar builder, sample avatars, the avatar in the profile header,
 * and the progress photo timeline, schedule and comparison (Forge 1.4). Chromium emulation of
 * phone sizes only; not a physical device.
 *
 *   EXPO_PUBLIC_SOCIAL_STUB=1 node scripts/build-pwa.mjs --base /forge --out /tmp/forge-dist
 *   NODE_PATH=$(npm root -g) node e2e/avatar-shots.cjs /tmp/forge-dist docs/screenshots/phase10
 *
 * Options
 *   --viewports iphone13,pixel7   keys of VIEWPORTS in lib.cjs (390×844 and 412×915)
 *   --only builder,samples,profile,photos   parts to capture
 *   --port 4620
 *
 * Writes <outdir>/avatar/*.jpg and <outdir>/photos/*.jpg (device scale factor 2, JPEG).
 * The "photos" are drawn placeholders (a plain mannequin on a backdrop), never real people.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { serve, newContext, newPage, go, makeBackup } = require('./lib.cjs');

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

/** The eight sample figures of src/features/avatar/samples.ts (normalised), keep in step. */
const FIGURES = {
  "Coach": {"v": 1, "skinTone": "deep", "faceShape": "square", "eyes": "almond", "eyeColor": "dark_brown", "brows": "thick", "mouth": "grin", "hair": "coily_short", "hairColor": "black", "facialHair": "short_beard", "build": "athletic", "top": "tank", "topColor": "black", "bottom": "shorts", "bottomColor": "charcoal", "shoes": "trainers", "shoesColor": "white", "pose": "flex", "background": "gym", "coverColor": "navy", "accentColor": "red", "height": 0.75, "accessories": ["watch"]},
  "Runner": {"v": 1, "skinTone": "light", "faceShape": "heart", "eyes": "lashes", "eyeColor": "green", "brows": "arched", "mouth": "smile", "hair": "ponytail", "hairColor": "copper", "facialHair": "none", "build": "slim", "top": "sports_bra", "topColor": "teal", "bottom": "leggings", "bottomColor": "black", "shoes": "runners", "shoesColor": "white", "pose": "wave", "background": "mint", "coverColor": "navy", "accentColor": "pink", "height": 0.5, "accessories": ["earbuds", "fitness_band"]},
  "Lifter": {"v": 1, "skinTone": "medium_olive", "faceShape": "round", "eyes": "round", "eyeColor": "hazel", "brows": "natural", "mouth": "grin", "hair": "hijab", "hairColor": "dark_brown", "facialHair": "none", "build": "curvy", "top": "long_sleeve", "topColor": "lilac", "bottom": "joggers", "bottomColor": "navy", "shoes": "lifters", "shoesColor": "black", "pose": "hands_on_hips", "background": "lilac", "coverColor": "maroon", "accentColor": "black", "height": 0.25, "accessories": ["lifting_belt"]},
  "Weekend walker": {"v": 1, "skinTone": "very_light", "faceShape": "long", "eyes": "hooded", "eyeColor": "blue", "brows": "straight", "mouth": "calm", "hair": "side_part", "hairColor": "grey", "facialHair": "moustache", "build": "larger", "top": "polo", "topColor": "forest", "bottom": "jeans", "bottomColor": "denim", "shoes": "trainers", "shoesColor": "grey", "pose": "thumbs_up", "background": "sunrise", "coverColor": "navy", "accentColor": "navy", "height": 0.6, "accessories": ["glasses_square", "cap"]},
  "Team captain": {"v": 1, "skinTone": "very_deep", "faceShape": "oval", "eyes": "wide", "eyeColor": "dark_brown", "brows": "natural", "mouth": "laugh", "hair": "braids", "hairColor": "black", "facialHair": "none", "build": "average", "top": "jersey", "topColor": "royal", "bottom": "running_shorts", "bottomColor": "royal", "shoes": "high_tops", "shoesColor": "white", "pose": "arms_crossed", "background": "sky", "coverColor": "navy", "accentColor": "yellow", "height": 0.55, "accessories": ["earrings", "wristbands"]},
  "Night owl": {"v": 1, "skinTone": "light_medium", "faceShape": "diamond", "eyes": "relaxed", "eyeColor": "brown", "brows": "thick", "mouth": "smile", "hair": "turban", "hairColor": "black", "facialHair": "full_beard", "build": "broad", "top": "hoodie", "topColor": "charcoal", "bottom": "track_pants", "bottomColor": "black", "shoes": "boots", "shoesColor": "khaki", "pose": "standing", "background": "night", "coverColor": "orange", "accentColor": "red", "height": 0.85, "accessories": ["watch"]},
  "Climber": {"v": 1, "skinTone": "medium", "faceShape": "oval", "eyes": "happy", "eyeColor": "brown", "brows": "natural", "mouth": "grin", "hair": "afro", "hairColor": "dark_brown", "facialHair": "none", "build": "athletic", "top": "crop_top", "topColor": "orange", "bottom": "bike_shorts", "bottomColor": "black", "shoes": "slides", "shoesColor": "black", "pose": "wave", "background": "peach", "coverColor": "navy", "accentColor": "red", "height": 0.4, "accessories": ["sunglasses", "necklace"]},
  "Commuter": {"v": 1, "skinTone": "light_warm", "faceShape": "square", "eyes": "monolid", "eyeColor": "black", "brows": "focused", "mouth": "smirk", "hair": "quiff", "hairColor": "blonde", "facialHair": "stubble", "build": "average", "top": "zip_jacket", "topColor": "navy", "bottom": "joggers", "bottomColor": "grey", "shoes": "runners", "shoesColor": "black", "pose": "standing", "background": "slate", "coverColor": "navy", "accentColor": "lime", "height": 0.65, "accessories": ["beanie", "towel"]},
};

async function seedWith(page, server, patch) {
  const backup = makeBackup({});
  const prof = backup.tables.profile[0];
  if (patch.avatar !== undefined) prof.avatar_json = patch.avatar ? JSON.stringify(patch.avatar) : null;
  if (patch.notifications) {
    const pref = backup.tables.preferences[0];
    pref.notifications_json = JSON.stringify({ ...JSON.parse(pref.notifications_json || '{}'), ...patch.notifications });
  }
  await go(page, server, 'settings/data');
  const chooser = page.waitForEvent('filechooser', { timeout: 15000 });
  await page.getByText('Restore a Forge backup', { exact: true }).click();
  const fc = await chooser;
  await fc.setFiles({ name: 'forge-demo-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole('button', { name: 'Restore', exact: true }).click({ timeout: 15000 });
  await page.getByText(/Restored [\d,]+ items/).waitFor({ timeout: 30000 });
  await page.waitForTimeout(1800);
  return backup;
}

const shot = (page, file) => page.screenshot({ path: file, type: 'jpeg', quality: 82 });

async function builder(page, server, out, suffix) {
  await go(page, server, 'settings/avatar?kind=figure');
  await page.waitForTimeout(600);
  await shot(page, path.join(out, `builder-face${suffix}.jpg`));
  for (const tab of ['Hair', 'Body', 'Clothes', 'Extras', 'Pose']) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await page.waitForTimeout(500);
    await shot(page, path.join(out, `builder-${tab.toLowerCase()}${suffix}.jpg`));
  }
  // Further down the Hair tab: colours and facial hair.
  await page.getByRole('tab', { name: 'Hair', exact: true }).click();
  await page.waitForTimeout(400);
  await page.mouse.move(200, 700);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(500);
  await shot(page, path.join(out, `builder-hair-colours${suffix}.jpg`));
}

/** The sample sheet written by tests/avatarPreview.gen.test.ts (FORGE_AVATAR_PREVIEW_OUT). */
async function samples(page, sheet, out, suffix) {
  if (!sheet || !fs.existsSync(sheet)) {
    console.warn(`samples: no sheet at ${sheet}; run the preview generator first`);
    return;
  }
  await page.goto(`file://${path.resolve(sheet)}`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, `samples${suffix}.jpg`), type: 'jpeg', quality: 86, fullPage: true });
}

async function profile(page, server, out, suffix) {
  await go(page, server, 'profile');
  await page.waitForTimeout(800);
  await shot(page, path.join(out, `profile-header${suffix}.jpg`));
  await go(page, server, '');
  await page.waitForTimeout(800);
  await shot(page, path.join(out, `home-header${suffix}.jpg`));
}

/**
 * A placeholder "photo": a plain grey mannequin on a wall, never a real person. `k` shifts the
 * shape and position a little between sessions so the comparison and the ghost have something
 * to show.
 */
async function mannequin(ctx, view, k) {
  const w = 1 - k * 0.035;
  const dx = (k - 1) * 5;
  const body = '#8A94A1';
  const shade = '#727C89';
  const shorts = '#39424F';
  const front = `
    <ellipse cx="150" cy="72" rx="23" ry="28" fill="${body}"/>
    <rect x="140" y="94" width="20" height="18" rx="6" fill="${body}"/>
    <path d="M${150 - 46 * w} 116 Q150 104 ${150 + 46 * w} 116 L${150 + 36 * w} 206 Q150 214 ${150 - 36 * w} 206 Z" fill="${body}"/>
    <path d="M${150 - 46 * w} 118 Q${150 - 64 * w} 170 ${150 - 60 * w} 228 L${150 - 48 * w} 230 Q${150 - 48 * w} 172 ${150 - 34 * w} 140 Z" fill="${shade}"/>
    <path d="M${150 + 46 * w} 118 Q${150 + 64 * w} 170 ${150 + 60 * w} 228 L${150 + 48 * w} 230 Q${150 + 48 * w} 172 ${150 + 34 * w} 140 Z" fill="${shade}"/>
    <path d="M${150 - 38 * w} 204 L${150 + 38 * w} 204 L${150 + 40 * w} 252 L152 252 L150 236 L148 252 L${150 - 40 * w} 252 Z" fill="${shorts}"/>
    <path d="M${150 - 38 * w} 250 L148 250 L144 352 L${150 - 30 * w} 352 Z" fill="${body}"/>
    <path d="M152 250 L${150 + 38 * w} 250 L${150 + 30 * w} 352 L156 352 Z" fill="${body}"/>`;
  const side = `
    <ellipse cx="152" cy="72" rx="21" ry="28" fill="${body}"/>
    <rect x="142" y="94" width="18" height="18" rx="6" fill="${body}"/>
    <path d="M${150 - 22 * w} 116 Q150 106 ${150 + 24 * w} 118 Q${150 + 30 * w} 160 ${150 + 26 * w} 206 L${150 - 22 * w} 206 Q${150 - 28 * w} 160 ${150 - 22 * w} 116 Z" fill="${body}"/>
    <path d="M144 120 Q132 170 138 226 L150 228 Q150 172 158 130 Z" fill="${shade}"/>
    <path d="M${150 - 24 * w} 204 L${150 + 27 * w} 204 L${150 + 24 * w} 252 L${150 - 24 * w} 252 Z" fill="${shorts}"/>
    <path d="M${150 - 20 * w} 250 L${150 + 20 * w} 250 L${150 + 12} 352 L${150 - 10} 352 Z" fill="${body}"/>
    <path d="M140 350 L168 350 L170 358 L140 358 Z" fill="${shade}"/>`;
  const shape = view === 'side' ? side : front;
  // Scaled so the mannequin stands roughly where the app's outline is (head near the top, feet
  // near the bottom), as a person following the guide would.
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
    <body style="margin:0;background:#cfc9bf">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400" width="450" height="600" style="display:block">
      <defs><linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ded9d0"/><stop offset="1" stop-color="#c4bdb2"/></linearGradient></defs>
      <rect width="300" height="400" fill="url(#wall)"/>
      <rect y="384" width="300" height="16" fill="#a59c8f"/>
      <ellipse cx="${150 + dx}" cy="390" rx="54" ry="5" fill="#000" opacity="0.12"/>
      <g transform="translate(${150 + dx} 60) scale(1.18) translate(-150 -72)">${shape}</g>
    </svg></body></html>`;
  const p = await ctx.newPage();
  await p.setViewportSize({ width: 450, height: 600 });
  await p.setContent(html);
  const buf = await p.screenshot({ type: 'jpeg', quality: 80 });
  await p.close();
  return buf;
}

async function photoSession(page, ctx, server, out, suffix, daysAgo, k, capture) {
  await go(page, server, 'body/photo-session');
  await page.waitForTimeout(500);
  for (let i = 0; i < daysAgo; i++) await page.getByRole('button', { name: 'Previous day', exact: true }).click();
  if (capture) await shot(page, path.join(out, `session-setup${suffix}.jpg`));
  await page.getByRole('button', { name: /^Start: / }).click();
  await page.waitForTimeout(400);
  for (const view of ['front', 'side', 'back']) {
    const chooser = page.waitForEvent('filechooser', { timeout: 15000 });
    await page.getByRole('button', { name: 'Choose', exact: true }).click();
    const fc = await chooser;
    await fc.setFiles({ name: `${view}-${k}.jpg`, mimeType: 'image/jpeg', buffer: await mannequin(ctx, view, k) });
    await page.getByRole('button', { name: view === 'back' ? 'Check and save' : 'Next view', exact: true }).waitFor({ timeout: 15000 });
    await page.waitForTimeout(700);
    if (capture && view === 'front') await shot(page, path.join(out, `session-capture-ghost${suffix}.jpg`));
    if (capture && view === 'side') {
      await page.getByRole('button', { name: 'Strong last photo' }).click().catch(() => {});
      await page.waitForTimeout(300);
      await shot(page, path.join(out, `session-capture-side${suffix}.jpg`));
    }
    await page.getByRole('button', { name: view === 'back' ? 'Check and save' : 'Next view', exact: true }).click();
    await page.waitForTimeout(400);
  }
  if (capture) await shot(page, path.join(out, `session-review${suffix}.jpg`));
  await page.getByRole('button', { name: /^Save (\d+ photos|photo)$/ }).click();
  await page.getByText('Update my avatar').waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  if (capture) await shot(page, path.join(out, `session-done${suffix}.jpg`));
}

async function photos(page, ctx, server, out, suffix) {
  await photoSession(page, ctx, server, out, suffix, 28, 0, false);
  await photoSession(page, ctx, server, out, suffix, 14, 1, false);
  await photoSession(page, ctx, server, out, suffix, 0, 2, true);
  await page.waitForTimeout(1500);

  await go(page, server, 'body/photos');
  await page.waitForTimeout(1200);
  await shot(page, path.join(out, `timeline${suffix}.jpg`));
  await page.mouse.move(200, 600);
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(500);
  await shot(page, path.join(out, `timeline-scrolled${suffix}.jpg`));
  await page.mouse.wheel(0, -2000);
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await page.waitForTimeout(800);
  await shot(page, path.join(out, `schedule-sheet${suffix}.jpg`));

  await go(page, server, 'body/photo-compare');
  await page.waitForTimeout(1200);
  await shot(page, path.join(out, `compare-side-by-side${suffix}.jpg`));
  await page.mouse.move(200, 600);
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(500);
  await shot(page, path.join(out, `compare-stats${suffix}.jpg`));
  await page.mouse.wheel(0, -2000);
  await page.waitForTimeout(300);
  await page.getByText('Slider', { exact: true }).click();
  await page.waitForTimeout(600);
  // Move the split a little off centre with the buttons, then show the whole slider.
  await page.getByRole('button', { name: 'Show more of the right photo' }).click();
  await page.getByRole('button', { name: 'Show more of the right photo' }).click();
  await page.mouse.move(200, 500);
  await page.mouse.wheel(0, 360);
  await page.waitForTimeout(500);
  await shot(page, path.join(out, `compare-slider${suffix}.jpg`));

  await go(page, server, 'settings/notifications');
  await page.waitForTimeout(800);
  const section = page.getByText('Progress photo reminders', { exact: true });
  await section.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(400);
  await shot(page, path.join(out, `settings-notifications${suffix}.jpg`));
}

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/avatar-shots.cjs <dist> <outdir> [--viewports iphone13,pixel7] [--only builder,samples,profile,photos] [--port 4620]');
    process.exit(2);
  }
  const vps = String(a.viewports || 'iphone13,pixel7').split(',');
  const only = new Set(String(a.only || 'builder,samples,profile,photos').split(','));
  const avatarOut = path.join(outdir, 'avatar');
  const photosOut = path.join(outdir, 'photos');
  fs.mkdirSync(avatarOut, { recursive: true });
  fs.mkdirSync(photosOut, { recursive: true });
  const server = await serve(dist, { port: Number(a.port || 4620), base: '/forge/' });
  const browser = await chromium.launch();
  try {
    for (const vp of vps) {
      const suffix = vp === 'iphone13' ? '-390' : vp === 'pixel7' ? '-412' : `-${vp}`;
      const ctx = await newContext(browser, vp, { colorScheme: 'dark', dpr: 2 });
      const { page, errors } = await newPage(ctx, vp);
      await seedWith(page, server, {
        avatar: { kind: 'figure', figure: FIGURES.Coach },
        notifications: { progress_photos: { enabled: true, schedule: 'weekly', weekday: 6, time: '09:00', everyDays: 28, views: ['front', 'side', 'back'] } },
      });
      errors.length = 0;
      if (only.has('builder')) await builder(page, server, avatarOut, suffix);
      if (only.has('samples')) await samples(page, a.samples, avatarOut, suffix);
      if (only.has('profile')) await profile(page, server, avatarOut, suffix);
      if (only.has('photos')) await photos(page, ctx, server, photosOut, suffix);
      if (errors.length) console.warn(`[${vp}] console errors:\n  ${[...new Set(errors)].slice(0, 10).join('\n  ')}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
