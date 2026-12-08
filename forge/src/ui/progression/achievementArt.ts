/**
 * Achievement badge art (pure, no React Native; unit tested in tests/achievementsUi.test.ts):
 * an original line glyph for each achievement icon key, a frame per tier and the colours.
 * AchievementIcon draws it with react-native-svg; the achievement share card draws the same
 * geometry as an SVG string (achievementBadgeSvg), so the badge looks the same in both.
 *
 * Glyphs are drawn on a 24-unit grid as stroked paths (round caps and joins; a part may be
 * filled). Frames are drawn in a 64-unit box. Each tier has its own outline, so a tier never
 * relies on colour alone:
 *
 *   1 ring · 2 double ring · 3 hexagon · 4 notched octagon · 5 twelve-point seal with an inner ring
 *
 * Locked badges keep the tier's outline (dashed, muted) so you can see what you're aiming for.
 */
import type { AchievementIcon, AchievementTier } from '@/core/progression/achievements';

import { contrastRatio, mixColor, readableOn } from '../color';
import type { Palette } from '../tokens';

export interface GlyphPart {
  d: string;
  /** Filled instead of stroked. */
  fill?: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** A circle as a path (react-native-svg and the share card both take paths). */
export function circlePath(cx: number, cy: number, r: number): string {
  return `M${r2(cx - r)} ${r2(cy)} A${r2(r)} ${r2(r)} 0 1 0 ${r2(cx + r)} ${r2(cy)} A${r2(r)} ${r2(r)} 0 1 0 ${r2(cx - r)} ${r2(cy)} Z`;
}

/** Glyphs on a 24 × 24 grid. Original drawings in simple geometry; no third-party icon set. */
export const ACHIEVEMENT_GLYPHS: Record<AchievementIcon, readonly GlyphPart[]> = {
  // Barbell: bar, two plates a side.
  workout: [{ d: 'M2.5 12h3.2 M8.6 12h6.8 M18.3 12h3.2 M5.7 8v8 M8.6 5.8v12.4 M15.4 5.8v12.4 M18.3 8v8' }],
  // Cup with handles on a short stem and base.
  record: [{ d: 'M7.5 4.5h9v3.8a4.5 4.5 0 0 1-9 0z M7.5 6.2H5.2a2.4 2.4 0 0 0 2.6 3.6 M16.5 6.2h2.3a2.4 2.4 0 0 1-2.6 3.6 M12 12.8v3.6 M9.6 16.4h4.8 M8.4 19.5h7.2' }],
  // Calendar with a run of three days joined.
  streak: [{ d: 'M4.5 6.5h15v13h-15z M4.5 10h15 M8.5 4v4 M15.5 4v4 M8 15h8' }, { d: `${circlePath(8, 15, 1.6)} ${circlePath(12, 15, 1.6)} ${circlePath(16, 15, 1.6)}`, fill: true }],
  // Rings with a centre.
  target: [{ d: `${circlePath(12, 12, 8)} ${circlePath(12, 12, 4.5)}` }, { d: circlePath(12, 12, 1.6), fill: true }],
  // Clipboard with a tick.
  plan: [{ d: 'M6 5.5h12v15H6z M9.5 3.8h5v3.2h-5z M9.2 13.6l2.1 2.1 3.9-4.1' }],
  // Two chevrons under a diamond.
  rank: [{ d: 'M6.5 15.2l5.5-4.4 5.5 4.4 M6.5 19.6l5.5-4.4 5.5 4.4' }, { d: 'M12 3.2l2.6 2.6L12 8.4 9.4 5.8z', fill: true }],
  // Arrow up over a step.
  level: [{ d: 'M12 4.5l5.5 5.8h-3.3v5.2H9.8v-5.2H6.5z', fill: true }, { d: 'M6.5 19.5h11' }],
  // Heart with a pulse through it.
  cardio: [{ d: 'M12 19.6s-7.2-4.4-7.2-9.9a3.9 3.9 0 0 1 7.2-2.1 3.9 3.9 0 0 1 7.2 2.1c0 5.5-7.2 9.9-7.2 9.9z M7.4 12.4h2.2l1.4-2.4 2 4.3 1.4-1.9h2.2' }],
  // Range of motion: a lever turning about a joint, with its arc.
  mobility: [{ d: 'M4.5 17.5a7.5 7.5 0 0 1 15 0 M12 17.5l4.6-5.6 M17.2 9.4l2.3 0.1-0.1 2.3' }, { d: circlePath(12, 17.5, 1.7), fill: true }],
  // A calm face: how you feel today.
  checkin: [{ d: `${circlePath(12, 12, 8)} M9 14.3c1.6 1.6 4.4 1.6 6 0` }, { d: `${circlePath(9.3, 10, 1.1)} ${circlePath(14.7, 10, 1.1)}`, fill: true }],
  // Crescent moon and a small star.
  sleep: [{ d: 'M16.8 15.6A7.2 7.2 0 1 1 9.9 5.1a5.6 5.6 0 0 0 6.9 10.5z' }, { d: 'M17.6 4l0.7 1.6 1.6 0.7-1.6 0.7-0.7 1.6-0.7-1.6-1.6-0.7 1.6-0.7z', fill: true }],
  // Leaf with its vein.
  rest: [{ d: 'M5.5 18.5C5.5 10.6 10.4 5.5 18.5 5.5c0 8.1-5.1 13-13 13z M5.5 18.5l7.6-7.6' }],
  // A disc in six segments: every group covered.
  groups: [{ d: `${circlePath(12, 12, 8)} M12 4v16 M5.07 8l13.86 8 M5.07 16l13.86-8` }],
  // Circular arrow coming back round.
  comeback: [{ d: 'M5.2 13.2a7 7 0 1 0 2.2-6.4 M7.2 3.6v3.6h3.6' }],
};

/** Stroke width of glyphs on their 24 grid. */
export const GLYPH_STROKE = 2;

// ───────────────────────── Frames ─────────────────────────

/** Each tier's outline, in plain words (screen readers and tests). */
export const TIER_SHAPES: Record<AchievementTier, string> = { 1: 'ring', 2: 'double ring', 3: 'hexagon', 4: 'notched octagon', 5: 'seal' };

const poly = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${r2(x)} ${r2(y)}`).join(' L')} Z`;
const ring = (n: number, r: number, start: number, cx = 32, cy = 32): [number, number][] =>
  Array.from({ length: n }, (_, k) => {
    const a = ((start + (360 / n) * k) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });

export interface TierFrame {
  /** The outline (filled with the badge colour, stroked with the edge). */
  outer: string;
  /** Inner detail lines (stroked thin, no fill), or null. */
  inner: string | null;
}

/** The frame of a tier in a 64 × 64 box. */
export function tierFrame(tier: AchievementTier): TierFrame {
  switch (tier) {
    case 1:
      return { outer: circlePath(32, 32, 29), inner: null };
    case 2:
      return { outer: circlePath(32, 32, 29), inner: circlePath(32, 32, 24.5) };
    case 3:
      return { outer: poly(ring(6, 30.5, -90)), inner: circlePath(32, 32, 23) };
    case 4: {
      // An octagon with a short notch at the middle of each side.
      const pts = ring(8, 30.5, -112.5);
      const notches = ring(8, 26.6, -90)
        .map(([x, y], k) => {
          const [ox, oy] = ring(8, 30.2, -90)[k];
          return `M${r2(ox)} ${r2(oy)} L${r2(x)} ${r2(y)}`;
        })
        .join(' ');
      return { outer: poly(pts), inner: `${circlePath(32, 32, 22.5)} ${notches}` };
    }
    case 5: {
      // Twelve shallow points: a seal, not a spiky star, so the glyph stays clear.
      const pts = Array.from({ length: 24 }, (_, k) => {
        const rr = k % 2 === 0 ? 31 : 27.4;
        const a = ((15 * k - 90) * Math.PI) / 180;
        return [32 + rr * Math.cos(a), 32 + rr * Math.sin(a)] as [number, number];
      });
      return { outer: poly(pts), inner: `${circlePath(32, 32, 23)} ${circlePath(32, 32, 20.5)}` };
    }
  }
}

/** Where the glyph sits in the 64 box: a 26-unit square in the middle. */
export const GLYPH_BOX = { x: 19, y: 19, size: 26 } as const;

// ───────────────────────── Colours ─────────────────────────

/** Hues per tier (dark looks, light looks): bronze, teal, blue, violet, gold. */
export const TIER_HUES: Record<AchievementTier, [dark: string, light: string]> = {
  1: ['#D9A27A', '#8C5530'],
  2: ['#4FD1B5', '#0A7A63'],
  3: ['#5AA9FF', '#2361C9'],
  4: ['#B39BFF', '#6A47D6'],
  5: ['#FFD86B', '#8A6200'],
};

export interface BadgeColors {
  /** Inside of the frame. */
  fill: string;
  /** Outline (≥ 3:1 on the card, WCAG non-text contrast). */
  stroke: string;
  /** Glyph and inner rings (≥ 3:1 on the fill). */
  ink: string;
  /** Second colour for the holographic tint (progression effects). */
  sheen: string;
}

type ColorSource = Pick<Palette, 'mode' | 'surface' | 'surface2' | 'text' | 'textFaint' | 'textMuted' | 'accent2' | 'borderStrong'>;

/**
 * Colours of a badge on the palette's card surface. Earned: tinted with the tier's hue, outline
 * and glyph at least 3:1. Locked: neutral, the outline and glyph in the faint text colour (still
 * 3:1 for the outline, so the tier's shape reads).
 */
export function achievementBadgeColors(c: ColorSource, tier: AchievementTier, earned: boolean): BadgeColors {
  const light = c.mode === 'light';
  if (!earned) {
    const fill = c.surface2;
    const stroke = readableOn(c.textFaint, c.surface, 3);
    return { fill, stroke, ink: readableOn(c.textFaint, fill, 3), sheen: fill };
  }
  const [dark, lightHue] = TIER_HUES[tier];
  const hue = light ? lightHue : dark;
  const fill = mixColor(c.surface, hue, light ? 0.12 : 0.18);
  const stroke = readableOn(hue, c.surface, 3);
  const tinted = readableOn(hue, fill, 3);
  const ink = contrastRatio(tinted, fill) >= 3 ? tinted : c.text;
  const sheen = mixColor(hue, tier >= 4 ? (light ? '#FFD86B' : '#FFF6D8') : c.accent2, 0.5);
  return { fill, stroke, ink, sheen };
}

// ───────────────────────── As an SVG string (share card) ─────────────────────────

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]!);

/**
 * The badge as SVG markup at (x, y), `size` px square, for standalone SVG documents (the
 * achievement share card). Same geometry and colours as AchievementIcon (earned, no effects).
 */
export function achievementBadgeSvg(icon: AchievementIcon, tier: AchievementTier, colors: BadgeColors, at: { x: number; y: number; size: number }): string {
  const k = at.size / 64;
  const f = tierFrame(tier);
  const g = GLYPH_BOX.size / 24;
  const parts = (ACHIEVEMENT_GLYPHS[icon] ?? ACHIEVEMENT_GLYPHS.workout)
    .map((p) =>
      p.fill
        ? `<path d="${esc(p.d)}" fill="${colors.ink}"/>`
        : `<path d="${esc(p.d)}" fill="none" stroke="${colors.ink}" stroke-width="${GLYPH_STROKE}" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join('');
  return [
    `<g transform="translate(${r2(at.x)} ${r2(at.y)}) scale(${r2(k)})">`,
    `<path d="${f.outer}" fill="${colors.fill}" stroke="${colors.stroke}" stroke-width="2" stroke-linejoin="round"/>`,
    f.inner ? `<path d="${f.inner}" fill="none" stroke="${colors.stroke}" stroke-opacity="0.55" stroke-width="1"/>` : '',
    `<g transform="translate(${GLYPH_BOX.x} ${GLYPH_BOX.y}) scale(${r2(g)})">${parts}</g>`,
    '</g>',
  ].join('');
}
