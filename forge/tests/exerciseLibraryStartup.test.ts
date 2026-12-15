/**
 * Start-up must not build the bundled exercise library (about 100 ms on a mid-range phone, before
 * Home shows). The plan hooks that Home and Training use import the builder's answers and the
 * specific-equipment helpers, so importing those must leave it unbuilt; it is built only when an
 * exclusion is actually worked out. Runs in its own module graph, so nothing built it earlier.
 */
import { describe, expect, it } from 'vitest';

import { isLibraryBuilt } from '@/data/exercises/library';
import { prefillAnswers } from '@/features/plans/builder/answers';
import { itemExclusions } from '@/features/plans/equipment';

describe('exercise library stays unbuilt at start-up', () => {
  it('importing the builder answers and the equipment helpers does not build it', () => {
    expect(typeof prefillAnswers).toBe('function');
    expect(isLibraryBuilt()).toBe(false);
  });

  it('no missing items needs no library', () => {
    expect(itemExclusions([]).size).toBe(0);
    expect(itemExclusions(null).size).toBe(0);
    expect(isLibraryBuilt()).toBe(false);
  });

  it('a missing item builds it on first use and excludes what needs that item', () => {
    const out = itemExclusions(['leg_press']);
    expect(isLibraryBuilt()).toBe(true);
    expect([...out].some((id) => id.startsWith('leg-press'))).toBe(true);
  });
});
