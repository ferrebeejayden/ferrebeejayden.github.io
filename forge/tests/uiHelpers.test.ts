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
    expect(segmentsFit(358, ['4W', '12W', '6M', '1Y', 'All'])).toBe(true); // iPhone 13 width
    expect(segmentsFit(358, ['Week', 'Month'])).toBe(true);
    expect(segmentsFit(0, [])).toBe(true);
  });
  it('switches to label-sized segments when the longest label would be cut off', () => {
    // Six periods on an iPhone 13 (358 px of content) cut "Dates" off as equal segments: seen in
    // the Progress screen, so they size by label there.
    expect(segmentsFit(358, periods)).toBe(false);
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

describe('chart axis labels', () => {
  it('keeps the month where it changes between labelled weeks, and edge labels inside the chart', async () => {
    const { compactWeekLabel } = await import('@/features/analytics/axis');
    const { edgeLabel } = await import('@/ui/chartAxis');
    const weeks = ['Sep 21', 'Sep 28', 'Oct 5', 'Oct 12', 'Oct 19', 'Oct 26', 'Nov 2', 'Nov 9', 'Nov 16', 'Nov 23', 'Nov 30', 'Dec 7', 'Dec 14'];
    const shown = weeks.map((_, i) => (i % 2 ? '' : compactWeekLabel(weeks, i, 2)));
    expect(shown.filter(Boolean)).toEqual(['Sep 21', 'Oct 5', '19', 'Nov 2', '16', '30', 'Dec 14']);
    expect(compactWeekLabel(['Dec 7', 'Dec 14'], 1)).toBe('Dec 14'); // 8 or fewer: always whole
    expect(compactWeekLabel([...weeks.slice(0, 9).map(() => 'Q3 ’26')], 3)).toBe('Q3 ’26');
    expect(edgeLabel(12, 'Sep 21', 300)).toEqual({ x: 0, textAnchor: 'start' });
    expect(edgeLabel(150, 'Oct 5', 300)).toEqual({ x: 150, textAnchor: 'middle' });
    expect(edgeLabel(295, 'Dec 14', 300)).toEqual({ x: 300, textAnchor: 'end' });
  });
});
