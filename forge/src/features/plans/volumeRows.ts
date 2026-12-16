/**
 * Which areas the weekly-sets breakdown lists (1.6, TR-11). Pure, so it can be tested without
 * rendering.
 */
import type { AreaSets } from '@/core/training/planResolve';
import type { FocusArea, FocusLevel, MuscleGroup } from '@/core/types';

/**
 * The breakdown's rows, grouped (1.6, TR-11). Major areas are always shown. Minor ones (upper
 * chest, forearms, traps, lower back, abs, obliques) only when chosen as a focus or trained
 * directly: as rows of zeros they read as gaps, though no plan needs direct work for them.
 */
const LAYOUT: readonly { group: MuscleGroup; major: readonly FocusArea[]; minor: readonly FocusArea[] }[] = [
  { group: 'Chest', major: ['chest'], minor: ['upper_chest'] },
  { group: 'Back', major: ['lats', 'upper_back'], minor: ['traps', 'lower_back'] },
  { group: 'Shoulders', major: ['front_delts', 'side_delts', 'rear_delts'], minor: [] },
  { group: 'Arms', major: ['biceps', 'triceps'], minor: ['forearms'] },
  { group: 'Legs', major: ['quads', 'hamstrings', 'glutes', 'calves'], minor: [] },
  { group: 'Core', major: [], minor: ['abs', 'obliques'] },
];
export const MAJOR_AREAS: readonly FocusArea[] = LAYOUT.flatMap((g) => g.major);
export const MINOR_AREAS: readonly FocusArea[] = LAYOUT.flatMap((g) => g.minor);

/** Which areas the breakdown lists as rows, and the minor ones that only get help from other lifts. */
export function breakdownRows(areas: readonly AreaSets[], focus: Partial<Record<FocusArea, FocusLevel>>): { group: MuscleGroup; rows: AreaSets[] }[] {
  const by = new Map(areas.map((a) => [a.area, a]));
  return LAYOUT.map(({ group, major, minor }) => ({
    group,
    rows: [...major, ...minor.filter((a) => focus[a] || (by.get(a)?.direct ?? 0) > 0)].map((a) => by.get(a) ?? { area: a, direct: 0, secondary: 0, total: 0 }),
  })).filter((g) => g.rows.length);
}

