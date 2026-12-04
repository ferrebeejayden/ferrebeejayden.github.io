import { describe, expect, it } from 'vitest';

import { pageWindow } from '@/core/paging';

describe('pageWindow', () => {
  it('shows everything when the list is shorter than a page', () => {
    expect(pageWindow(0, 30, 30)).toEqual({ visible: 0, remaining: 0, next: 0 });
    expect(pageWindow(12, 30, 30)).toEqual({ visible: 12, remaining: 0, next: 12 });
    expect(pageWindow(30, 30, 30)).toEqual({ visible: 30, remaining: 0, next: 30 });
  });

  it('reveals one page per step until every item is visible', () => {
    const total = 365;
    let shown = 30;
    const steps: number[] = [];
    for (;;) {
      const w = pageWindow(total, shown, 30);
      steps.push(w.visible);
      expect(w.visible + w.remaining).toBe(total);
      if (!w.remaining) break;
      shown = w.next;
    }
    expect(steps[0]).toBe(30);
    expect(steps[steps.length - 1]).toBe(total);
    expect(steps.length).toBe(Math.ceil(total / 30));
  });

  it('keeps what was revealed when the list grows or shrinks', () => {
    expect(pageWindow(400, 90, 30)).toEqual({ visible: 90, remaining: 310, next: 120 });
    expect(pageWindow(50, 90, 30)).toEqual({ visible: 50, remaining: 0, next: 50 });
    expect(pageWindow(100, 0, 30).visible).toBe(30);
  });
});
