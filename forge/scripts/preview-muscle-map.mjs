#!/usr/bin/env node
/**
 * Writes a standalone HTML (+ one SVG) preview of the muscle map with a few sample
 * intensity patterns, so the path data can be eyeballed without running the app.
 *
 *   node scripts/preview-muscle-map.mjs [outDir]
 *
 * Imports the TypeScript data modules directly via Node's built-in type stripping
 * (Node >= 22.18; on 22.6–22.17 run with `--experimental-strip-types`). Mirrors the
 * colouring rules of src/ui/MuscleMap.tsx without importing React.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.argv[2] ?? join(tmpdir(), 'forge-muscle-preview'));

let paths;
let color;
try {
  paths = await import(join(root, 'src/ui/muscleMapPaths.ts'));
  color = await import(join(root, 'src/ui/color.ts'));
} catch (err) {
  console.error('Could not import the .ts modules. Use Node >= 22.18 or pass --experimental-strip-types.');
  throw err;
}
const {
  BODY_VIEWBOX,
  FIGURE_WIDTH,
  FIGURE_HEIGHT,
  FRONT_OUTLINE,
  BACK_OUTLINE,
  FRONT_MUSCLES,
  BACK_MUSCLES,
  FRONT_UNTRACKED,
  BACK_UNTRACKED,
  MUSCLE_MAP_STYLE: STYLE,
} = paths;
const { mixColor } = color;

// Dark theme tokens (src/ui/tokens.ts): card surface, surface3, bg, lime accent.
const THEME = {
  background: '#16181C',
  base: '#2A2E35',
  outline: '#0B0C0E',
  accent: '#C6F36B',
};

function figure(view, { intensities = {}, primary, secondary, palette, colors }, dx) {
  const c = { ...THEME, ...colors };
  const body = c.body ?? mixColor(c.background, c.base, STYLE.bodyMix);
  const second = c.secondary ?? mixColor(c.base, c.accent, 0.45);
  const fillFor = (m) => {
    if (palette) return palette[m];
    if (primary || secondary) {
      if (primary?.includes(m)) return c.accent;
      if (secondary?.includes(m)) return second;
      return c.base;
    }
    const t = intensities[m] ?? 0;
    return t > 0 ? mixColor(c.base, c.accent, t) : c.base;
  };
  const outline = view === 'front' ? FRONT_OUTLINE : BACK_OUTLINE;
  const muscles = view === 'front' ? FRONT_MUSCLES : BACK_MUSCLES;
  const sil = outline.map((d) => `<path d="${d}"/>`).join('');
  const untracked = (view === 'front' ? FRONT_UNTRACKED : BACK_UNTRACKED)
    .map((d) => `<path d="${d}" fill="${c.base}"/>`)
    .join('');
  const mus = muscles
    .map(({ muscle, d }) => `<path d="${d}" fill="${fillFor(muscle)}"><title>${muscle}</title></path>`)
    .join('');
  return (
    `<g transform="translate(${dx} 0)">` +
    // Outline pass (thick stroke) then fill pass → one clean silhouette from overlapping parts.
    `<g fill="none" stroke="${c.outline}" stroke-width="${STYLE.outlineWidth}" stroke-linejoin="round">${sil}</g>` +
    `<g fill="${body}">${sil}</g>` +
    `<g stroke="${c.outline}" stroke-width="${STYLE.muscleStrokeWidth}" stroke-linejoin="round">${untracked}${mus}</g>` +
    `<text x="${FIGURE_WIDTH / 2}" y="${STYLE.labelBaseline}" fill="${c.label ?? mixColor(c.base, '#9aa0a8', 0.85)}" font-size="${STYLE.labelFontSize}" font-weight="600" font-family="system-ui" text-anchor="middle" letter-spacing="0.6">${view === 'front' ? 'Front' : 'Back'}</text>` +
    `</g>`
  );
}

function svg(sample, width) {
  const w = FIGURE_WIDTH * 2;
  const h = FIGURE_HEIGHT + STYLE.labelHeight;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${width}" height="${(width * h) / w}">` +
    figure('front', sample, 0) +
    figure('back', sample, FIGURE_WIDTH) +
    `</svg>`
  );
}

const ALL = [...new Set([...FRONT_MUSCLES, ...BACK_MUSCLES].map((m) => m.muscle))];
const samples = [
  { title: 'Untrained', intensities: {} },
  {
    title: 'Push day (heat map)',
    intensities: { chest: 1, front_delts: 0.85, triceps: 0.75, side_delts: 0.4, abs: 0.15 },
  },
  {
    title: 'Pull day (heat map)',
    intensities: { lats: 1, upper_back: 0.9, rear_delts: 0.7, biceps: 0.8, forearms: 0.5, traps: 0.45, lower_back: 0.25 },
  },
  {
    title: 'Leg day (heat map)',
    intensities: {
      quads: 1,
      glutes: 0.9,
      hamstrings: 0.6,
      adductors: 0.55,
      calves: 0.4,
      abductors: 0.3,
      lower_back: 0.3,
      hip_flexors: 0.2,
    },
  },
  { title: 'Bench press — primary / secondary', primary: ['chest'], secondary: ['front_delts', 'triceps'] },
  { title: 'Gradient over every muscle', intensities: Object.fromEntries(ALL.map((m, i) => [m, (i + 1) / ALL.length])) },
  {
    title: 'Debug: one hue per muscle',
    palette: Object.fromEntries(ALL.map((m, i) => [m, `hsl(${Math.round((i * 360) / ALL.length)} 70% 55%)`])),
  },
];

const cards = samples
  .map(
    (s) =>
      `<figure><figcaption>${s.title}</figcaption>${svg(s, 340)}</figure>`,
  )
  .join('\n');

const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Muscle map preview</title>
<style>
  body { margin: 0; padding: 24px; background: #0B0C0E; color: #E6E8EB; font: 13px system-ui, sans-serif; }
  .grid { display: grid; grid-template-columns: repeat(3, 372px); gap: 16px; }
  figure { margin: 0; padding: 16px; background: #16181C; border-radius: 16px; }
  figcaption { margin-bottom: 10px; color: #9AA0A8; }
  .big { margin-top: 16px; }
</style></head>
<body>
<div class="grid">${cards}</div>
<figure class="big"><figcaption>Large — push day</figcaption>${svg(samples[1], 900)}</figure>
<figure class="big"><figcaption>Large — debug hues</figcaption>${svg(samples[samples.length - 1], 900)}</figure>
</body></html>`;

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'index.html'), html);
writeFileSync(join(outDir, 'muscle-map.svg'), svg(samples[1], 600));
console.log(`Wrote ${join(outDir, 'index.html')} (viewBox per figure: ${BODY_VIEWBOX})`);
