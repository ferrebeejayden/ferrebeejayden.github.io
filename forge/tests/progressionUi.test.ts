/** Pure helpers behind the progression components (src/ui/progression/model.ts). */
import { describe, expect, it } from 'vitest';

import {
  clampSegments,
  EMBLEM_SIZES,
  formatDelta,
  isRank,
  levelPlatePath,
  OVERLAY_MAX_MS,
  overlayTimeline,
  RANK_SHAPES,
  rankIndex,
  rankLabel,
  rankPath,
  RANKS,
  segmentFills,
  segmentWidth,
  wrapsLevel,
  xpFraction,
  xpValueText,
} from '@/ui/progression/model';

describe('XP bar maths', () => {
  it('xpFraction clamps to 0–1 and survives bad input', () => {
    expect(xpFraction(340, 500)).toBeCloseTo(0.68);
    expect(xpFraction(0, 500)).toBe(0);
    expect(xpFraction(600, 500)).toBe(1);
    expect(xpFraction(-20, 500)).toBe(0);
    expect(xpFraction(10, 0)).toBe(0);
    expect(xpFraction(NaN, 100)).toBe(0);
    expect(xpFraction(50, Infinity)).toBe(0);
  });

  it('clampSegments: 0 (continuous) below 2, whole numbers up to 24', () => {
    expect(clampSegments(undefined)).toBe(0);
    expect(clampSegments(null)).toBe(0);
    expect(clampSegments(0)).toBe(0);
    expect(clampSegments(1)).toBe(0);
    expect(clampSegments(2)).toBe(2);
    expect(clampSegments(9.6)).toBe(10);
    expect(clampSegments(100)).toBe(24);
    expect(clampSegments(NaN)).toBe(0);
  });

  it('segmentFills fills whole segments, then a part, then empties', () => {
    expect(segmentFills(0.5, 4)).toEqual([1, 1, 0, 0]);
    const f = segmentFills(0.68, 10);
    expect(f.slice(0, 6)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(f[6]).toBeCloseTo(0.8);
    expect(f.slice(7)).toEqual([0, 0, 0]);
    expect(segmentFills(0, 5)).toEqual([0, 0, 0, 0, 0]);
    expect(segmentFills(1, 3)).toEqual([1, 1, 1]);
    expect(segmentFills(2, 3)).toEqual([1, 1, 1]);
    expect(segmentFills(0.5, 1)).toEqual([]);
  });

  it('segment fills always add up to the bar total', () => {
    for (const n of [2, 5, 10, 12, 24])
      for (const fr of [0, 0.01, 0.33, 0.5, 0.999, 1]) {
        const sum = segmentFills(fr, n).reduce((a, b) => a + b, 0);
        expect(sum / n).toBeCloseTo(fr, 6);
      }
  });

  it('segmentWidth splits the width exactly between segments and gaps', () => {
    expect(segmentWidth(100, 4, 4)).toBe(22);
    for (const [w, n, g] of [
      [320, 10, 3],
      [241, 7, 2],
      [90, 24, 1],
    ])
      expect(segmentWidth(w, n, g) * n + g * (n - 1)).toBeCloseTo(w, 6);
    expect(segmentWidth(0, 5, 2)).toBe(0);
    expect(segmentWidth(100, 1, 2)).toBe(0);
    expect(segmentWidth(10, 24, 2)).toBe(0);
  });

  it('value text and deltas read naturally', () => {
    expect(xpValueText(340, 500)).toBe('340 of 500 XP');
    expect(xpValueText(1234.4, 5000)).toBe('1,234 of 5,000 XP');
    expect(xpValueText(3, 5, 'sessions')).toBe('3 of 5 sessions');
    expect(xpValueText(3, 5, '')).toBe('3 of 5');
    expect(formatDelta(120)).toBe('+120 XP');
    expect(formatDelta(-40)).toBe('−40 XP');
    expect(formatDelta(0)).toBe('0 XP');
    expect(formatDelta(1500, '')).toBe('+1,500');
    expect(formatDelta('+2 this month')).toBe('+2 this month');
  });

  it('the level-up fill plays only when the level went up', () => {
    expect(wrapsLevel(4, 5)).toBe(true);
    expect(wrapsLevel(5, 5)).toBe(false);
    expect(wrapsLevel(6, 5)).toBe(false);
    expect(wrapsLevel(null, 5)).toBe(false);
    expect(wrapsLevel(undefined, undefined)).toBe(false);
  });
});

describe('ranks', () => {
  it('E to S in order, each with its own shape', () => {
    expect(RANKS).toEqual(['E', 'D', 'C', 'B', 'A', 'S']);
    expect(new Set(Object.values(RANK_SHAPES)).size).toBe(RANKS.length);
    expect(rankIndex('E')).toBe(0);
    expect(rankIndex('S')).toBe(5);
    expect(isRank('B')).toBe(true);
    expect(isRank('F')).toBe(false);
    expect(isRank(3)).toBe(false);
    expect(rankLabel('A')).toBe('Rank A');
  });

  it('draws a distinct closed outline per rank at every size', () => {
    for (const size of Object.values(EMBLEM_SIZES).map((s) => s.box)) {
      const paths = RANKS.map((r) => rankPath(RANK_SHAPES[r], size, 1));
      expect(new Set(paths).size).toBe(RANKS.length);
      for (const p of paths) {
        expect(p).toMatch(/^M/);
        expect(p.trim().endsWith('Z')).toBe(true);
        // Every coordinate stays inside the box.
        const nums = p.match(/-?\d+(\.\d+)?/g)!.map(Number);
        for (const n of nums) expect(n).toBeGreaterThanOrEqual(0);
        expect(Math.max(...nums)).toBeLessThanOrEqual(size);
      }
    }
    expect(levelPlatePath(44)).toMatch(/^M.*Z$/);
  });

  it('sizes grow sm → md → lg and meet the 44 pt target at md', () => {
    expect(EMBLEM_SIZES.sm.box).toBeLessThan(EMBLEM_SIZES.md.box);
    expect(EMBLEM_SIZES.md.box).toBeLessThan(EMBLEM_SIZES.lg.box);
    expect(EMBLEM_SIZES.md.box).toBeGreaterThanOrEqual(44);
  });
});

describe('level-up overlay timing', () => {
  it('never stays up longer than 1.5 s', () => {
    expect(OVERLAY_MAX_MS).toBe(1500);
    for (const m of ['full', 'reduced', 'off'] as const)
      for (const d of [undefined, 200, 1400, 1500, 5000, NaN]) {
        const t = overlayTimeline(m, d);
        expect(t.total).toBeLessThanOrEqual(1500);
        expect(t.total).toBeGreaterThanOrEqual(800);
        expect(t.enter + t.exit).toBeLessThan(t.total);
      }
  });

  it('moves only with full motion (reduced and off are static)', () => {
    expect(overlayTimeline('full')).toEqual({ enter: 220, exit: 140, total: 1400 });
    expect(overlayTimeline('reduced')).toEqual({ enter: 0, exit: 0, total: 1400 });
    expect(overlayTimeline('off')).toEqual({ enter: 0, exit: 0, total: 1400 });
  });
});
