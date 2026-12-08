#!/usr/bin/env node
/**
 * Renders the Forge app icon (an original SVG mark: a chamfered, forged "F" with two strike shards, in
 * a restrained steel blue #8AA9E3 on neutral graphite #0B0C0E; 1.3.0 replaced the lime mark) to every
 * PNG the PWA and the native app need, using the
 * Chromium that ships with Playwright. Output is committed, so builds don't need a browser.
 *
 *   node scripts/pwa-icons.cjs
 *
 * Writes assets/pwa/{icon.svg, icon-maskable.svg, icons/*.png, splash/*.png} and refreshes
 * the native placeholders in assets/images (icon, adaptive icon layers, splash icon, favicon).
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'assets/pwa');
const BG = '#0B0C0E';

// ── The mark (1024 × 1024 design grid) ────────────────────────────────────────────────────
// Chamfered "F" (top-left corner cut, bar ends slanted like a struck blade) followed by two
// "strike" shards on the same slant: the energy coming off the hammer blow.
const F_PATH = 'M392 232H720L680 342H472V452H640L604 552H472V792H352V272Z';
const SHARDS = 'M676 452H718L682 552H640Z M746 452H772L736 552H710Z';
// Visual centre of F + shards is x≈562; shift so the composition sits in the middle.
const GLYPH_SHIFT = -50;

function defs() {
  return `<defs>
    <radialGradient id="bg" cx="50%" cy="36%" r="78%">
      <stop offset="0" stop-color="#1C1F25"/>
      <stop offset="0.55" stop-color="#111316"/>
      <stop offset="1" stop-color="${BG}"/>
    </radialGradient>
    <linearGradient id="mark" x1="0.15" y1="0" x2="0.85" y2="1">
      <stop offset="0" stop-color="#E4ECFA"/>
      <stop offset="0.42" stop-color="#A9C0EA"/>
      <stop offset="1" stop-color="#6F8FCF"/>
    </linearGradient>
    <linearGradient id="edge" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.10"/>
      <stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0.03"/>
      <stop offset="1" stop-color="#FFFFFF" stop-opacity="0.06"/>
    </linearGradient>
    <filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="34"/></filter>
  </defs>`;
}

function glyph({ scale = 1, glow = true, mono = null } = {}) {
  const t = `translate(512 512) scale(${scale}) translate(-512 -512) translate(${GLYPH_SHIFT} 0)`;
  if (mono) return `<g transform="${t}"><path d="${F_PATH} ${SHARDS}" fill="${mono}"/></g>`;
  return `<g transform="${t}">
    ${glow ? `<path d="${F_PATH} ${SHARDS}" fill="#8AA9E3" opacity="0.16" filter="url(#glow)"/>` : ''}
    <path d="${F_PATH}" fill="url(#mark)"/>
    <path d="${SHARDS}" fill="url(#mark)" opacity="0.92"/>
    <path d="M392 232H720L712 254H384L392 232Z" fill="#FFFFFF" opacity="0.22"/>
  </g>`;
}

/** variant: 'tile' (rounded, transparent corners), 'full' (full-bleed square), 'adaptive-fg', 'mono', 'glyph' */
function svg(variant) {
  const head = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">`;
  switch (variant) {
    case 'tile':
      return `${head}${defs()}<rect width="1024" height="1024" rx="228" fill="url(#bg)"/><rect x="3" y="3" width="1018" height="1018" rx="225" fill="none" stroke="url(#edge)" stroke-width="6"/>${glyph()}</svg>`;
    case 'full':
      return `${head}${defs()}<rect width="1024" height="1024" fill="url(#bg)"/>${glyph()}</svg>`;
    case 'maskable':
      // Keep everything inside the 80 % safe circle (radius 410).
      return `${head}${defs()}<rect width="1024" height="1024" fill="url(#bg)"/>${glyph({ scale: 0.86 })}</svg>`;
    case 'adaptive-fg':
      // Android adaptive icons crop to a 66 % circle.
      return `${head}${defs()}${glyph({ scale: 0.62, glow: false })}</svg>`;
    case 'adaptive-bg':
      return `${head}${defs()}<rect width="1024" height="1024" fill="url(#bg)"/></svg>`;
    case 'mono':
      return `${head}${glyph({ scale: 0.62, mono: '#FFFFFF' })}</svg>`;
    case 'glyph':
      return `${head}${defs()}${glyph({ glow: false })}</svg>`;
    default:
      throw new Error(variant);
  }
}

// iPhone portrait launch screens: CSS size × pixel ratio (2026 line-up and recent models).
const SPLASH = [
  { w: 375, h: 667, r: 2, devices: 'iPhone SE (2nd/3rd gen), 8' },
  { w: 375, h: 812, r: 3, devices: 'iPhone X, XS, 11 Pro, 12 mini, 13 mini' },
  { w: 414, h: 896, r: 2, devices: 'iPhone XR, 11' },
  { w: 414, h: 896, r: 3, devices: 'iPhone XS Max, 11 Pro Max' },
  { w: 390, h: 844, r: 3, devices: 'iPhone 12, 12 Pro, 13, 13 Pro, 14, 16e' },
  { w: 428, h: 926, r: 3, devices: 'iPhone 12 Pro Max, 13 Pro Max, 14 Plus' },
  { w: 393, h: 852, r: 3, devices: 'iPhone 14 Pro, 15, 15 Pro, 16' },
  { w: 430, h: 932, r: 3, devices: 'iPhone 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus' },
  { w: 402, h: 874, r: 3, devices: 'iPhone 16 Pro, 17, 17 Pro' },
  { w: 440, h: 956, r: 3, devices: 'iPhone 16 Pro Max, 17 Pro Max' },
  { w: 420, h: 912, r: 3, devices: 'iPhone Air' },
];

function splashHtml(s) {
  const icon = Math.round(s.w * 0.26);
  return `<!doctype html><html><head><style>
    html,body{margin:0;width:${s.w}px;height:${s.h}px;background:${BG};}
    body{display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif}
    .w{margin-top:${Math.round(icon * 0.22)}px;color:#F2F4F7;font-weight:700;font-size:${Math.round(icon * 0.2)}px;letter-spacing:${(icon * 0.05).toFixed(1)}px;opacity:.92}
  </style></head><body><img width="${icon}" height="${icon}" src="data:image/svg+xml;base64,${Buffer.from(svg('tile')).toString('base64')}"><div class="w">FORGE</div></body></html>`;
}

async function renderSvg(page, markup, size, file, { transparent = false } = {}) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<!doctype html><html><head><style>html,body{margin:0;background:transparent}img{display:block}</style></head><body><img width="${size}" height="${size}" src="data:image/svg+xml;base64,${Buffer.from(markup).toString('base64')}"></body></html>`,
  );
  await page.waitForFunction(() => document.images[0]?.complete);
  await page.screenshot({ path: file, omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
}

async function main() {
  fs.mkdirSync(path.join(OUT, 'icons'), { recursive: true });
  fs.mkdirSync(path.join(OUT, 'splash'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'icon.svg'), svg('tile'));
  fs.writeFileSync(path.join(OUT, 'icon-maskable.svg'), svg('maskable'));
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const jobs = [
    ['tile', 192, 'icons/icon-192.png', true],
    ['tile', 512, 'icons/icon-512.png', true],
    ['maskable', 192, 'icons/maskable-192.png', false],
    ['maskable', 512, 'icons/maskable-512.png', false],
    ['full', 180, 'icons/apple-touch-icon.png', false],
    ['tile', 32, 'icons/favicon-32.png', true],
    ['tile', 16, 'icons/favicon-16.png', true],
    ['tile', 196, 'icons/favicon-196.png', true],
  ];
  for (const [variant, size, rel, transparent] of jobs) await renderSvg(page, svg(variant), size, path.join(OUT, rel), { transparent });
  // Native placeholders → Forge mark.
  const img = (f) => path.join(ROOT, 'assets/images', f);
  await renderSvg(page, svg('full'), 1024, img('icon.png'));
  await renderSvg(page, svg('adaptive-fg'), 1024, img('android-icon-foreground.png'), { transparent: true });
  await renderSvg(page, svg('adaptive-bg'), 1024, img('android-icon-background.png'));
  await renderSvg(page, svg('mono'), 1024, img('android-icon-monochrome.png'), { transparent: true });
  await renderSvg(page, svg('glyph'), 512, img('splash-icon.png'), { transparent: true });
  await renderSvg(page, svg('tile'), 48, img('favicon.png'), { transparent: true });

  const meta = [];
  for (const s of SPLASH) {
    const name = `splash/iphone-${s.w * s.r}x${s.h * s.r}.png`;
    await page.setViewportSize({ width: s.w, height: s.h });
    const p2 = await browser.newPage({ deviceScaleFactor: s.r, viewport: { width: s.w, height: s.h } });
    await p2.setContent(splashHtml(s));
    await p2.waitForFunction(() => document.images[0]?.complete && document.fonts.status === 'loaded');
    await p2.screenshot({ path: path.join(OUT, name) });
    await p2.close();
    meta.push({ href: name, media: `(device-width: ${s.w}px) and (device-height: ${s.h}px) and (-webkit-device-pixel-ratio: ${s.r}) and (orientation: portrait)`, devices: s.devices });
  }
  fs.writeFileSync(path.join(OUT, 'splash.json'), JSON.stringify(meta, null, 2) + '\n');
  await browser.close();
  console.log(`icons: ${jobs.length} PWA + 6 native, splash: ${SPLASH.length} → ${path.relative(ROOT, OUT)}`);
}

if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });

module.exports = { svg, SPLASH };
