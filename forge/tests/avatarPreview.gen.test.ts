/**
 * Opt-in preview of the avatar art, not a regular test:
 *   FORGE_AVATAR_PREVIEW_OUT=/some/dir npx vitest run tests/avatarPreview.gen.test.ts
 * Writes avatars.html: the sample figures (full body and round crop) and one row per
 * catalogue (every option on the default figure), for checking the drawing by eye.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { AvatarFigure } from '@/core/avatar/figure';
import { ACCESSORIES, BACKGROUNDS, BOTTOMS, BROWS, BUILDS, DEFAULT_FIGURE, EYES, FACE_SHAPES, FACIAL_HAIR, HAIR_COLORS, HAIR_STYLES, MOUTHS, POSES, SHOES, SKIN_TONES, TOPS } from '@/features/avatar/catalog';
import { figureSvg, focusBox } from '@/features/avatar/render';
import { SAMPLE_FIGURES } from '@/features/avatar/samples';

const OUT = process.env.FORGE_AVATAR_PREVIEW_OUT;

describe.runIf(!!OUT)('avatar preview', () => {
  it('writes avatars.html', () => {
    const dir = OUT!;
    mkdirSync(dir, { recursive: true });
    const base: AvatarFigure = { ...DEFAULT_FIGURE, accessories: [] };
    const cell = (svg: string, label: string) => `<figure>${svg}<figcaption>${label}</figcaption></figure>`;
    const row = (title: string, items: string[]) => `<h2>${title}</h2><div class="row">${items.join('')}</div>`;
    const variants = (key: keyof AvatarFigure, list: readonly { id: string; label: string }[], region: Parameters<typeof focusBox>[1] | 'full' = 'head', extra: Partial<AvatarFigure> = {}) =>
      list.map((o) => {
        const fig = { ...base, ...extra, [key]: o.id } as AvatarFigure;
        return cell(region === 'full' ? figureSvg(fig, 'full', { size: 220 }) : figureSvg(fig, region === 'head' ? 'bust' : 'full', { size: 120, box: region === 'head' ? undefined : focusBox(fig, region) }), o.label);
      });
    const html = `<!doctype html><meta charset="utf-8"><title>Avatars</title><style>
      body{font:13px system-ui;background:#16181c;color:#eee;margin:16px}
      .row{display:flex;flex-wrap:wrap;gap:10px}
      figure{margin:0;text-align:center}
      figure svg{background:#22252b;border-radius:12px;display:block}
      h2{font-size:15px;margin:18px 0 8px}
    </style>
    ${row('Samples', SAMPLE_FIGURES.map((s) => cell(figureSvg(s.figure, 'full', { size: 560 }), s.name)))}
    ${row('Samples round', SAMPLE_FIGURES.map((s) => cell(figureSvg(s.figure, 'bust', { size: 96, round: true }) + figureSvg(s.figure, 'bust', { size: 40, round: true }), s.name)))}
    ${row('Hair', variants('hair', HAIR_STYLES))}
    ${row('Hair on long figure', variants('hair', HAIR_STYLES.filter((h) => ['long_straight', 'long_wavy', 'long_curly', 'braids', 'locs', 'hijab', 'ponytail', 'bob'].includes(h.id)), 'full'))}
    ${row('Hair colours', variants('hairColor', HAIR_COLORS, 'head', { hair: 'long_wavy' }))}
    ${row('Skin', variants('skinTone', SKIN_TONES))}
    ${row('Faces', variants('faceShape', FACE_SHAPES, 'head', { hair: 'bald' }))}
    ${row('Faces with hair and beards', FACE_SHAPES.flatMap((f) => (['crew', 'afro', 'hijab', 'long_wavy', 'turban'] as const).map((h, i) => cell(figureSvg({ ...base, faceShape: f.id, hair: h, facialHair: i === 1 ? 'full_beard' : i === 4 ? 'short_beard' : 'none' }, 'bust', { size: 96 }), `${f.label} ${h}`))))}
    ${row('Eyes', variants('eyes', EYES, 'eyes'))}
    ${row('Brows', variants('brows', BROWS, 'eyes'))}
    ${row('Mouths', variants('mouth', MOUTHS, 'mouth'))}
    ${row('Facial hair', variants('facialHair', FACIAL_HAIR, 'face'))}
    ${row('Builds', variants('build', BUILDS, 'full'))}
    ${row('Tops', variants('top', TOPS, 'torso'))}
    ${row('Bottoms', variants('bottom', BOTTOMS, 'legs'))}
    ${row('Shoes', variants('shoes', SHOES, 'feet'))}
    ${row('Poses', variants('pose', POSES, 'full'))}
    ${row('Accessories', ACCESSORIES.map((a) => cell(figureSvg({ ...base, accessories: [a.id] }, a.focus === 'head' ? 'bust' : 'full', { size: 120, box: a.focus === 'head' ? undefined : focusBox({ ...base, accessories: [a.id] }, a.focus === 'torso' ? 'torso' : 'waist') }), a.label)))}
    ${row('Backgrounds', variants('background', BACKGROUNDS, 'head'))}
    ${row('Heights', [0, 0.25, 0.5, 0.75, 1].map((h) => cell(figureSvg({ ...base, height: h }, 'full', { size: 220 }), String(h))))}`;
    writeFileSync(join(dir, 'avatars.html'), html);
    // A phone-width sheet of the samples (docs screenshots): full figures in two columns, then
    // the round profile crops at 64 and 36 pt.
    writeFileSync(
      join(dir, 'samples.html'),
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sample avatars</title><style>
        body{font:14px -apple-system,system-ui,sans-serif;background:#0f1114;color:#eef0f3;margin:0;padding:20px 16px}
        h1{font-size:22px;margin:0 0 4px} p{color:#a1a7b0;margin:0 0 14px;font-size:13px}
        .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
        .card{background:#1a1d22;border-radius:16px;padding:8px 8px 10px;text-align:center}
        .card svg{width:100%;height:auto;display:block;border-radius:12px}
        .card b{display:block;margin-top:6px;font-size:13px}
        .round{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-top:16px}
        .round.small{gap:8px}
      </style><h1>Sample avatars</h1><p>Drawn on the device from the catalogue; invented people.</p>
      <div class="grid">${SAMPLE_FIGURES.map((s) => `<div class="card">${figureSvg(s.figure, 'full', { size: 300 })}<b>${s.name}</b></div>`).join('')}</div>
      <div class="round">${SAMPLE_FIGURES.map((s) => figureSvg(s.figure, 'bust', { size: 64, round: true })).join('')}</div>
      <div class="round small">${SAMPLE_FIGURES.map((s) => figureSvg(s.figure, 'bust', { size: 36, round: true })).join('')}</div>`,
    );
    // One large page per sample, for close inspection.
    SAMPLE_FIGURES.forEach((s, i) => writeFileSync(join(dir, `sample-${i}.html`), `<!doctype html><body style="margin:0;background:#22252b"><div class="row">${figureSvg(s.figure, 'full', { size: 900 })}${figureSvg(s.figure, 'bust', { size: 300, round: true })}</div><h2>x</h2>`));
    expect(html.length).toBeGreaterThan(1000);
  });
});
