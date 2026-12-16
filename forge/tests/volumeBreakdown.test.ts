/**
 * The weekly breakdown's rows (1.6, TR-11). Every major area always has a row; the minor ones
 * (upper chest, forearms, traps, lower back, abs, obliques) only when chosen as a focus or trained
 * directly. As rows of zeros they read as gaps, though no plan needs direct work for them.
 */
import { describe, expect, it } from 'vitest';

import type { AreaSets } from '@/core/training/planResolve';
import { FOCUS_AREAS, type FocusArea } from '@/core/types';
import { breakdownRows, MAJOR_AREAS, MINOR_AREAS } from '@/features/plans/volumeRows';

const sets = (over: Partial<Record<FocusArea, [number, number]>> = {}): AreaSets[] =>
  FOCUS_AREAS.map((area) => {
    const [direct, secondary] = over[area] ?? [0, 0];
    return { area, direct, secondary, total: direct + secondary };
  });
const rowsOf = (g: ReturnType<typeof breakdownRows>) => g.flatMap((x) => x.rows.map((r) => r.area));

describe('volume breakdown rows', () => {
  it('splits every focus area into major or minor, once', () => {
    expect([...MAJOR_AREAS, ...MINOR_AREAS].sort()).toEqual([...FOCUS_AREAS].sort());
    expect(MAJOR_AREAS).toEqual(['chest', 'lats', 'upper_back', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves']);
  });

  it('always lists the major areas, even at zero, and leaves out minor ones that only get help', () => {
    const g = breakdownRows(sets({ traps: [0, 6], forearms: [0, 1], abs: [0, 2] }), {});
    expect(rowsOf(g)).toEqual(MAJOR_AREAS);
    expect(g.map((x) => x.group)).toEqual(['Chest', 'Back', 'Shoulders', 'Arms', 'Legs']);
  });

  it('lists a minor area trained directly or chosen as a focus, in its group', () => {
    const g = breakdownRows(sets({ upper_chest: [2, 0], abs: [3, 1] }), { forearms: 'priority' });
    expect(rowsOf(g)).toEqual(['chest', 'upper_chest', 'lats', 'upper_back', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'forearms', 'quads', 'hamstrings', 'glutes', 'calves', 'abs']);
    expect(g.find((x) => x.group === 'Core')!.rows.map((r) => [r.area, r.direct, r.total])).toEqual([['abs', 3, 4]]);
  });
});
