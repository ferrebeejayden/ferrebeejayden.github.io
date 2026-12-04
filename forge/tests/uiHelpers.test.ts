import { describe, expect, it } from 'vitest';

import { countOf } from '@/core/units';
import { FIGURE_HEIGHT, MIN_LABEL_PX, MUSCLE_MAP_STYLE, muscleLabelMetrics } from '@/ui/muscleMapPaths';
import { inlineTarget, segmentsFit, touch } from '@/ui/tokens';

describe('inlineTarget', () => {
  it('gives a 44 pt box that takes only the text height in the layout', () => {
    for (const lh of [16, 19, 24]) {
      const s = inlineTarget(lh);
      expect(lh + 2 * s.paddingVertical).toBe(touch.min);
      expect(s.marginVertical).toBe(-s.paddingVertical);
    }
    expect(inlineTarget(50).paddingVertical).toBe(0);
  });
});

describe('segmentsFit', () => {
  const periods = ['4W', '12W', '6M', '1Y', 'All', 'Dates'];
  it('keeps equal segments when every label fits', () => {
    expect(segmentsFit(358, periods)).toBe(true); // iPhone 13 width
    expect(segmentsFit(358, ['Week', 'Month'])).toBe(true);
    expect(segmentsFit(0, [])).toBe(true);
  });
  it('switches to label-sized segments when the longest label would be cut off', () => {
    expect(segmentsFit(328, periods)).toBe(false); // 360 pt phone
    expect(segmentsFit(280, ['Hard sets', 'Volume (kg)', 'Workouts'])).toBe(false);
  });
});

describe('countOf', () => {
  it('pluralizes counts', () => {
    expect(countOf(1, 'weigh-in')).toBe('1 weigh-in');
    expect(countOf(3, 'weigh-in')).toBe('3 weigh-ins');
    expect(countOf(0, 'day')).toBe('0 days');
    expect(countOf(2, 'food entry', 'food entries')).toBe('2 food entries');
  });
});

describe('muscle map captions', () => {
  it('keep their design size on a full-size map', () => {
    const m = muscleLabelMetrics(300, 2);
    expect(m.fontSize).toBe(MUSCLE_MAP_STYLE.labelFontSize);
    expect(m.height).toBe(MUSCLE_MAP_STYLE.labelHeight);
    expect(m.baseline).toBe(MUSCLE_MAP_STYLE.labelBaseline);
  });

  it('scale up so a small map never draws them below the minimum size', () => {
    const width = 150;
    const m = muscleLabelMetrics(width, 2);
    const pxPerUnit = width / 300;
    expect(m.fontSize * pxPerUnit).toBeCloseTo(MIN_LABEL_PX);
    expect(m.baseline).toBeGreaterThan(FIGURE_HEIGHT);
    expect(m.baseline).toBeLessThan(FIGURE_HEIGHT + m.height);
  });
});
