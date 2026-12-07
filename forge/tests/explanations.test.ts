import { describe, expect, it } from 'vitest';

import { EXPLANATION_SOURCES, EXPLANATIONS } from '@/core/explanations';

describe('coaching explanations', () => {
  it('have unique keys across areas', () => {
    const seen = new Map<string, string>();
    const dupes: string[] = [];
    for (const [area, map] of Object.entries(EXPLANATION_SOURCES))
      for (const k of Object.keys(map)) {
        if (seen.has(k)) dupes.push(`${k} in ${seen.get(k)} and ${area}`);
        seen.set(k, area);
      }
    expect(dupes).toEqual([]);
  });

  it('are short, plain and complete', () => {
    for (const [k, e] of Object.entries(EXPLANATIONS) as [string, { title: string; body: readonly string[]; tip?: string }][]) {
      expect(e.title.length, k).toBeGreaterThan(2);
      expect(e.body.length, k).toBeGreaterThan(0);
      expect(e.body.length, `${k} is too long`).toBeLessThanOrEqual(4);
      for (const p of e.body) expect(p.length, `${k} paragraph too long`).toBeLessThan(420);
    }
  });
});
