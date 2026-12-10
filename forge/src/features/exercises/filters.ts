/**
 * The exercise library's discovery filters as plain data (pure; no React): which muscles,
 * equipment, exercise types, movement patterns and difficulty levels are picked, the quick scope
 * (favourites, recent, my gym…), sort order and the archived and hidden switches. `ExerciseBrowser` keeps one of these in
 * state; this module turns it into a search filter, counts what is active and lists removable
 * chips. Filters only narrow what is shown: resetting them never touches favourites, gyms or
 * saved machine settings.
 */
import { MUSCLE_GROUPS, MUSCLE_LABELS, EQUIPMENT_LABELS, MOVEMENT_PATTERNS, type Difficulty, type EquipmentType, type ExerciseCategory, type MovementPattern, type MuscleGroup, type MuscleId } from '@/core/types';
import type { ExerciseFilter, ExerciseIndexItem } from '@/db/repos/exercises';

import { PATTERN_LABELS } from './pictograms';

export type Scope = 'all' | 'favorites' | 'recent' | 'frequent' | 'custom' | 'gym';
export type BrowserSort = 'relevance' | 'recent' | 'name';

export interface BrowserFilters {
  /** Quick muscle-group chip (used when no individual muscles are picked). */
  group: MuscleGroup | null;
  /** Individual muscles (any of them, as primary or secondary). */
  muscles: MuscleId[];
  equipment: EquipmentType[];
  categories: ExerciseCategory[];
  /** Movement patterns (any of them): "Squat", "Hip hinge", "Row"… */
  patterns: MovementPattern[];
  levels: Difficulty[];
  scope: Scope;
  sort: BrowserSort;
  showArchived: boolean;
  /** Also list exercises the person hid (they are left out otherwise). */
  showHidden: boolean;
}

export const EMPTY_FILTERS: BrowserFilters = {
  group: null,
  muscles: [],
  equipment: [],
  categories: [],
  patterns: [],
  levels: [],
  scope: 'all',
  sort: 'relevance',
  showArchived: false,
  showHidden: false,
};

/** Movement patterns in the filter sheet, in the library's order, with plain names. */
export const PATTERN_OPTIONS: { value: MovementPattern; label: string }[] = MOVEMENT_PATTERNS.filter((p) => p !== 'other').map((p) => ({ value: p, label: PATTERN_LABELS[p] }));

export const CATEGORY_LABELS: Record<ExerciseCategory, string> = {
  strength: 'Strength',
  olympic: 'Olympic lifts',
  calisthenics: 'Calisthenics',
  plyometric: 'Plyometrics',
  strongman: 'Strongman',
  cardio: 'Cardio',
  mobility: 'Mobility',
  stretching: 'Stretching',
  rehab: 'Rehab',
};

export const LEVEL_LABELS: Record<Difficulty, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
export const LEVELS: Difficulty[] = ['beginner', 'intermediate', 'advanced'];

export const SCOPE_LABELS: Record<Scope, string> = { all: 'All', favorites: 'Favourites', recent: 'Recent', frequent: 'Most used', custom: 'My exercises', gym: 'My gym' };
export const SORT_LABELS: Record<BrowserSort, string> = { relevance: 'Most used', recent: 'Recent', name: 'A–Z' };

/** Muscles for the filter sheet, by group; muscles outside the six groups (neck) go under "Other". */
export const MUSCLE_SECTIONS: { title: string; muscles: MuscleId[] }[] = [
  ...(Object.keys(MUSCLE_GROUPS) as MuscleGroup[]).map((g) => ({ title: g, muscles: [...MUSCLE_GROUPS[g]] as MuscleId[] })),
  { title: 'Other', muscles: (Object.keys(MUSCLE_LABELS) as MuscleId[]).filter((m) => !(Object.values(MUSCLE_GROUPS) as readonly (readonly MuscleId[])[]).some((ms) => ms.includes(m))) },
];

/** Adds or removes one value. */
export function toggle<T>(list: readonly T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

/** The group a muscle belongs to (null for muscles outside the six groups). */
export function groupOf(m: MuscleId): MuscleGroup | null {
  return (Object.keys(MUSCLE_GROUPS) as MuscleGroup[]).find((g) => (MUSCLE_GROUPS[g] as readonly MuscleId[]).includes(m)) ?? null;
}

/** Filters opened from a muscle map tap: that muscle, with its group chip highlighted. */
export function filtersForMuscle(m: MuscleId | null | undefined): BrowserFilters {
  return m ? { ...EMPTY_FILTERS, group: groupOf(m), muscles: [m] } : EMPTY_FILTERS;
}

/** Muscles the search matches: picked muscles, else the group's, else none (all). */
export function muscleFilter(f: BrowserFilters): MuscleId[] | undefined {
  if (f.muscles.length) return f.muscles;
  return f.group ? [...MUSCLE_GROUPS[f.group]] : undefined;
}

/**
 * How many filters narrow or reorder the list (the number on the Filters button): each picked
 * muscle (or the group chip when none is picked), equipment, type, movement and level, a scope
 * other than All, a sort other than the default, and showing archived or hidden exercises.
 */
export function activeFilterCount(f: BrowserFilters): number {
  return (
    (f.muscles.length || (f.group ? 1 : 0)) +
    f.equipment.length +
    f.categories.length +
    (f.patterns?.length ?? 0) +
    f.levels.length +
    (f.scope !== 'all' ? 1 : 0) +
    (f.sort !== 'relevance' ? 1 : 0) +
    (f.showArchived ? 1 : 0) +
    (f.showHidden ? 1 : 0)
  );
}

/** Filters set only in the sheet (not visible as header chips), as removable chips. */
export function sheetChips(f: BrowserFilters): { key: string; label: string; remove: (f: BrowserFilters) => BrowserFilters }[] {
  const out: { key: string; label: string; remove: (f: BrowserFilters) => BrowserFilters }[] = [];
  // Muscles from outside the highlighted group are only visible in the sheet.
  for (const m of f.muscles) if (!f.group || groupOf(m) !== f.group) out.push({ key: `m:${m}`, label: MUSCLE_LABELS[m], remove: (x) => ({ ...x, muscles: x.muscles.filter((y) => y !== m) }) });
  for (const e of f.equipment) out.push({ key: `e:${e}`, label: EQUIPMENT_LABELS[e], remove: (x) => ({ ...x, equipment: x.equipment.filter((y) => y !== e) }) });
  for (const c of f.categories) out.push({ key: `c:${c}`, label: CATEGORY_LABELS[c], remove: (x) => ({ ...x, categories: x.categories.filter((y) => y !== c) }) });
  for (const p of f.patterns ?? []) out.push({ key: `p:${p}`, label: PATTERN_LABELS[p], remove: (x) => ({ ...x, patterns: (x.patterns ?? []).filter((y) => y !== p) }) });
  for (const l of f.levels) out.push({ key: `l:${l}`, label: LEVEL_LABELS[l], remove: (x) => ({ ...x, levels: x.levels.filter((y) => y !== l) }) });
  if (f.sort !== 'relevance') out.push({ key: 'sort', label: `Sort: ${SORT_LABELS[f.sort]}`, remove: (x) => ({ ...x, sort: 'relevance' }) });
  if (f.showArchived) out.push({ key: 'archived', label: 'Showing archived', remove: (x) => ({ ...x, showArchived: false }) });
  if (f.showHidden) out.push({ key: 'hidden', label: 'Showing hidden', remove: (x) => ({ ...x, showHidden: false }) });
  return out;
}

/**
 * The search filter for the current state. `gymKit` is the equipment at the chosen gym (for
 * the My gym scope): picked equipment is limited to it, and with nothing picked everything
 * there (always including bodyweight) is allowed.
 */
export function toExerciseFilter(f: BrowserFilters, query: string, gymKit: readonly EquipmentType[] | null): ExerciseFilter {
  const gym = f.scope === 'gym' && gymKit ? gymKit : null;
  const equipment = gym ? (f.equipment.length ? f.equipment.filter((e) => gym.includes(e)) : [...gym]) : f.equipment;
  const q = query.trim();
  return {
    query: q,
    muscles: muscleFilter(f),
    // Picked equipment that the gym doesn't have leaves bodyweight, which every gym has.
    equipment: equipment.length ? equipment : gym ? ['bodyweight'] : undefined,
    categories: f.categories.length ? f.categories : undefined,
    patterns: f.patterns?.length ? f.patterns : undefined,
    levels: f.levels.length ? f.levels : undefined,
    favoritesOnly: f.scope === 'favorites',
    customOnly: f.scope === 'custom',
    includeArchived: f.showArchived,
    excludeHidden: !f.showHidden,
    sort: q ? 'relevance' : f.scope === 'recent' ? 'recent' : f.scope === 'frequent' ? 'frequent' : f.sort === 'relevance' ? 'frequent' : f.sort,
  };
}

/** Recent and Most used keep only exercises that have been logged. */
export function applyScope(items: ExerciseIndexItem[], scope: Scope): ExerciseIndexItem[] {
  if (scope === 'recent') return items.filter((i) => i.lastUsed);
  if (scope === 'frequent') return items.filter((i) => i.uses > 0);
  return items;
}
