/**
 * Pure helpers for the progression components (no React Native imports; unit tested in
 * tests/progressionUi.test.ts): XP bar and segment maths, value text for screen readers, rank
 * glyph shapes and colours, and the level-up overlay's timing.
 *
 * The components only draw what they are given. Levels, XP and ranks come from the
 * progression engine (docs/13-PROGRESSION.md); nothing here invents a number.
 */
import { contrastRatio, mixColor, readableOn } from '../color';
import type { MotionLevel, Palette } from '../tokens';

/** Exercise mastery ranks, lowest first. */
export const RANKS = ['E', 'D', 'C', 'B', 'A', 'S'] as const;
export type MasteryRank = (typeof RANKS)[number];

export type BadgeSize = 'sm' | 'md' | 'lg';

const finite = (n: number) => (Number.isFinite(n) ? n : 0);

/** Share of a level done: `value` of `max` clamped to 0–1 (0 for a missing or zero `max`). */
export function xpFraction(value: number, max: number): number {
  const m = finite(max);
  if (m <= 0) return 0;
  return Math.max(0, Math.min(1, finite(value) / m));
}

/** Segment count for a segmented bar: whole numbers from 2 to 24, or 0 for a continuous bar. */
export function clampSegments(n: number | null | undefined): number {
  if (!n || !Number.isFinite(n) || n < 2) return 0;
  return Math.min(24, Math.round(n));
}

/** How full each segment is (0–1) for a bar `fraction` full with `segments` segments. */
export function segmentFills(fraction: number, segments: number): number[] {
  const n = clampSegments(segments);
  if (!n) return [];
  const f = Math.max(0, Math.min(1, finite(fraction))) * n;
  return Array.from({ length: n }, (_, i) => Math.max(0, Math.min(1, f - i)));
}

/** Width of each segment so `n` segments and the gaps between them fill `width` exactly. */
export function segmentWidth(width: number, n: number, gap: number): number {
  const k = clampSegments(n);
  if (!k || width <= 0) return 0;
  return Math.max(0, (width - gap * (k - 1)) / k);
}

const fmt = (n: number) => Math.round(finite(n)).toLocaleString('en-GB');

/** "340 of 500 XP": the value a screen reader announces for an XP bar. */
export function xpValueText(value: number, max: number, unit = 'XP'): string {
  return `${fmt(value)} of ${fmt(max)}${unit ? ` ${unit}` : ''}`;
}

/** "+120 XP" / "−40 XP" (a true minus sign) / "0 XP". Text passes through unchanged. */
export function formatDelta(delta: number | string, unit = 'XP'): string {
  if (typeof delta === 'string') return delta;
  const n = Math.round(finite(delta));
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return `${sign}${fmt(Math.abs(n))}${unit ? ` ${unit}` : ''}`;
}

/**
 * The level-up animation runs only when the level went up (and not on the first render):
 * the bar fills to the end, empties and fills to the new value.
 */
export function wrapsLevel(prevLevel: number | null | undefined, level: number | null | undefined): boolean {
  return prevLevel != null && level != null && Number.isFinite(prevLevel) && Number.isFinite(level) && level > prevLevel;
}

// ───────────────────────── Ranks ─────────────────────────

/** Each rank has its own outline, so ranks never rely on colour (or the letter) alone. */
export type RankShape = 'circle' | 'square' | 'diamond' | 'hexagon' | 'shield' | 'star';
export const RANK_SHAPES: Record<MasteryRank, RankShape> = { E: 'circle', D: 'square', C: 'diamond', B: 'hexagon', A: 'shield', S: 'star' };

export const rankIndex = (r: MasteryRank) => RANKS.indexOf(r);
export const isRank = (v: unknown): v is MasteryRank => typeof v === 'string' && (RANKS as readonly string[]).includes(v);

/** Hues per rank (dark and light looks). E is neutral; the top two are warm. */
const RANK_HUES: Record<MasteryRank, [dark: string, light: string]> = {
  E: ['#9AA4B2', '#5A616C'],
  D: ['#4FD1B5', '#0A7A63'],
  C: ['#5AA9FF', '#2361C9'],
  B: ['#A78BFA', '#6A47D6'],
  A: ['#F5B94A', '#9A5B00'],
  S: ['#FFD86B', '#8A6200'],
};

export interface EmblemColors {
  /** Inside of the shape. */
  fill: string;
  /** Outline (≥ 3:1 on the card, WCAG non-text contrast). */
  stroke: string;
  /** Letter or number (≥ 4.5:1 on the fill). */
  ink: string;
  /** Second colour for the holographic tint (progression effects). */
  sheen: string;
}

/** Strength of the holographic sheen across the middle of an emblem (over its fill). */
export const EMBLEM_SHEEN_ALPHA = { dark: 0.26, light: 0.22 } as const;

/**
 * Colours for an emblem in `hue` on the palette's card surface. The sheen shifts toward the
 * look's secondary colour (a holographic cast), or toward `sheenWith` (pale gold for the top
 * ranks: gold toward teal reads as olive). The letter is checked on the fill and on the middle
 * of the sheen.
 */
export function emblemColors(c: Pick<Palette, 'mode' | 'surface' | 'text' | 'accent2'>, hue: string, sheenWith?: string): EmblemColors {
  const light = c.mode === 'light';
  const fill = mixColor(c.surface, hue, light ? 0.1 : 0.16);
  const stroke = readableOn(hue, c.surface, 3);
  const sheen = mixColor(hue, sheenWith ?? c.accent2, 0.5);
  const mid = mixColor(fill, sheen, light ? EMBLEM_SHEEN_ALPHA.light : EMBLEM_SHEEN_ALPHA.dark);
  // The letter takes the hue where it reads at 4.5:1 on both, otherwise the text colour.
  const tinted = readableOn(hue, fill, 4.5);
  const ink = contrastRatio(tinted, fill) >= 4.5 && contrastRatio(tinted, mid) >= 4.5 ? tinted : c.text;
  return { fill, stroke, ink, sheen };
}

export function rankColors(c: Pick<Palette, 'mode' | 'surface' | 'text' | 'accent2'>, rank: MasteryRank): EmblemColors {
  const [dark, light] = RANK_HUES[rank];
  const warm = rank === 'A' || rank === 'S';
  return emblemColors(c, c.mode === 'light' ? light : dark, warm ? (c.mode === 'light' ? '#FFD86B' : '#FFF6D8') : undefined);
}

/** Pixel sizes of the emblems. */
export const EMBLEM_SIZES: Record<BadgeSize, { box: number; font: number; caption: number }> = {
  sm: { box: 28, font: 13, caption: 0 },
  md: { box: 44, font: 19, caption: 0 },
  lg: { box: 76, font: 30, caption: 10 },
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const poly = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${r2(x)} ${r2(y)}`).join(' L')} Z`;

/**
 * SVG path of a rank's outline in a `size` box, inset by `inset` (half the stroke). Every
 * shape is original, simple geometry: ring, rounded square, diamond, hexagon, crest, star.
 */
export function rankPath(shape: RankShape, size: number, inset = 1): string {
  const s = size;
  const i = inset;
  const c = s / 2;
  const R = c - i;
  switch (shape) {
    case 'circle':
      return `M${r2(c - R)} ${r2(c)} A${r2(R)} ${r2(R)} 0 1 0 ${r2(c + R)} ${r2(c)} A${r2(R)} ${r2(R)} 0 1 0 ${r2(c - R)} ${r2(c)} Z`;
    case 'square': {
      const a = i + s * 0.08;
      const b = s - a;
      const k = s * 0.16;
      return `M${r2(a + k)} ${r2(a)} L${r2(b - k)} ${r2(a)} Q${r2(b)} ${r2(a)} ${r2(b)} ${r2(a + k)} L${r2(b)} ${r2(b - k)} Q${r2(b)} ${r2(b)} ${r2(b - k)} ${r2(b)} L${r2(a + k)} ${r2(b)} Q${r2(a)} ${r2(b)} ${r2(a)} ${r2(b - k)} L${r2(a)} ${r2(a + k)} Q${r2(a)} ${r2(a)} ${r2(a + k)} ${r2(a)} Z`;
    }
    case 'diamond':
      return poly([
        [c, i],
        [s - i, c],
        [c, s - i],
        [i, c],
      ]);
    case 'hexagon':
      return poly(Array.from({ length: 6 }, (_, k) => [c + R * Math.cos(((60 * k - 90) * Math.PI) / 180), c + R * Math.sin(((60 * k - 90) * Math.PI) / 180)] as [number, number]));
    case 'shield':
      return poly([
        [s * 0.14 + i, s * 0.1 + i],
        [s * 0.86 - i, s * 0.1 + i],
        [s * 0.86 - i, s * 0.56],
        [c, s - i],
        [s * 0.14 + i, s * 0.56],
      ]);
    case 'star': {
      // Eight points, shallow: a seal rather than a spiky star, so the letter stays clear.
      const inner = R * 0.8;
      return poly(
        Array.from({ length: 16 }, (_, k) => {
          const rr = k % 2 === 0 ? R : inner;
          const a = ((22.5 * k - 90) * Math.PI) / 180;
          return [c + rr * Math.cos(a), c + rr * Math.sin(a)] as [number, number];
        }),
      );
    }
  }
}

/** Outline of the level emblem: a square with chamfered corners (a status-window plate). */
export function levelPlatePath(size: number, inset = 1): string {
  const i = inset;
  const s = size;
  const k = s * 0.24;
  return poly([
    [i + k, i],
    [s - i - k, i],
    [s - i, i + k],
    [s - i, s - i - k],
    [s - i - k, s - i],
    [i + k, s - i],
    [i, s - i - k],
    [i, i + k],
  ]);
}

/** "Rank B", for labels and screen readers. */
export const rankLabel = (r: MasteryRank) => `Rank ${r}`;

// ───────────────────────── Level-up overlay ─────────────────────────

/** Longest the celebration stays up on its own (ms). */
export const OVERLAY_MAX_MS = 1500;

export interface OverlayTimeline {
  /** Fade and scale in. */
  enter: number;
  /** Fade out before it closes on its own. */
  exit: number;
  /** When it closes on its own (from showing), including `exit`. Never more than 1.5 s. */
  total: number;
}

/**
 * Timing of the level-up overlay for a motion level. Full motion: a 220 ms entrance and a
 * 140 ms fade out; reduced or no motion: it simply appears and disappears (no movement).
 */
export function overlayTimeline(motionLevel: MotionLevel, duration = 1400): OverlayTimeline {
  const total = Math.max(800, Math.min(OVERLAY_MAX_MS, Number.isFinite(duration) ? duration : 1400));
  if (motionLevel !== 'full') return { enter: 0, exit: 0, total };
  return { enter: 220, exit: 140, total };
}
