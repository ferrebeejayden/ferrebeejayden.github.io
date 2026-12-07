/**
 * Pure helpers for "My workouts" on the Training tab: ordering (favourites first), workout
 * collections (filter chips and grouped sections) and the "last done" text on a card.
 * No database access, so they are unit tested directly.
 */
import { diffDays, MONTHS_SHORT, parseDay, type DayKey } from '@/core/dates';

/** The fields of a saved workout these helpers need (a TemplateSummary or TemplateCard). */
export interface WorkoutLike {
  id: string;
  name: string;
  folder_id: string | null;
  favorite: number | boolean;
}

export interface CollectionLike {
  id: string;
  name: string;
}

const isFav = (w: WorkoutLike) => !!w.favorite;

/** Favourites first; otherwise the order given (the user's own order). Stable. */
export function orderWorkouts<T extends WorkoutLike>(list: readonly T[]): T[] {
  return list
    .map((w, i) => ({ w, i }))
    .sort((a, b) => Number(isFav(b.w)) - Number(isFav(a.w)) || a.i - b.i)
    .map((x) => x.w);
}

/** Filter keys: everything, favourites, one collection, or workouts in no collection. */
export type CollectionFilter = 'all' | 'favorites' | 'none' | `folder:${string}`;

export const folderFilter = (id: string): CollectionFilter => `folder:${id}`;

/** A workout is in "no collection" when it has none or its collection was deleted. */
function inNoCollection(w: WorkoutLike, folders: readonly CollectionLike[]): boolean {
  return !w.folder_id || !folders.some((f) => f.id === w.folder_id);
}

export interface FilterChip {
  key: CollectionFilter;
  label: string;
  count: number;
}

/**
 * Chips above the list: All, Favourites (when there are any), each collection, and "No
 * collection" (when collections exist and some workouts are in none). Empty collections are
 * kept so a new collection is visible before anything is moved into it.
 */
export function collectionChips(list: readonly WorkoutLike[], folders: readonly CollectionLike[]): FilterChip[] {
  const chips: FilterChip[] = [{ key: 'all', label: 'All', count: list.length }];
  const favs = list.filter(isFav).length;
  if (favs) chips.push({ key: 'favorites', label: 'Favourites', count: favs });
  for (const f of folders) chips.push({ key: folderFilter(f.id), label: f.name, count: list.filter((w) => w.folder_id === f.id).length });
  const none = list.filter((w) => inNoCollection(w, folders)).length;
  if (folders.length && none) chips.push({ key: 'none', label: 'No collection', count: none });
  return chips;
}

/** Workouts matching a filter, favourites first. An unknown collection falls back to all. */
export function filterWorkouts<T extends WorkoutLike>(list: readonly T[], filter: CollectionFilter, folders: readonly CollectionLike[]): T[] {
  let out: readonly T[] = list;
  if (filter === 'favorites') out = list.filter(isFav);
  else if (filter === 'none') out = list.filter((w) => inNoCollection(w, folders));
  else if (filter.startsWith('folder:')) {
    const id = filter.slice('folder:'.length);
    if (folders.some((f) => f.id === id)) out = list.filter((w) => w.folder_id === id);
  }
  return orderWorkouts(out);
}

/** The filter to use when the chosen one no longer exists (a collection was deleted). */
export function validFilter(filter: CollectionFilter, list: readonly WorkoutLike[], folders: readonly CollectionLike[]): CollectionFilter {
  if (filter === 'all') return filter;
  return collectionChips(list, folders).some((c) => c.key === filter) ? filter : 'all';
}

export interface WorkoutGroup<T> {
  key: string;
  /** Heading; null for a single untitled list. */
  title: string | null;
  folderId: string | null;
  list: T[];
}

/**
 * "All" grouped for display: favourites first (from any collection), then each collection in
 * order, then the rest ("Other" when collections exist). Every workout appears exactly once.
 */
export function groupWorkouts<T extends WorkoutLike>(list: readonly T[], folders: readonly CollectionLike[]): WorkoutGroup<T>[] {
  const favs = list.filter(isFav);
  const rest = list.filter((w) => !isFav(w));
  const groups: WorkoutGroup<T>[] = [];
  const titled = favs.length > 0 || folders.some((f) => rest.some((w) => w.folder_id === f.id));
  if (favs.length) groups.push({ key: 'favorites', title: 'Favourites', folderId: null, list: favs });
  for (const f of folders) {
    const inFolder = rest.filter((w) => w.folder_id === f.id);
    if (inFolder.length) groups.push({ key: `folder:${f.id}`, title: f.name, folderId: f.id, list: inFolder });
  }
  const other = rest.filter((w) => inNoCollection(w, folders));
  if (other.length) groups.push({ key: 'none', title: titled ? (folders.length ? 'Other' : 'All workouts') : null, folderId: null, list: other });
  return groups;
}

/**
 * When a saved workout was last done, as a card shows it: "Today", "Yesterday", "3 days ago",
 * "2 weeks ago", then the date ("Oct 3", or "Oct 3, 2025" in another year).
 */
export function lastDoneText(day: DayKey | null | undefined, today: DayKey): string {
  if (!day) return 'Not done yet';
  const n = diffDays(day, today);
  if (n <= 0) return 'Today';
  if (n === 1) return 'Yesterday';
  if (n < 7) return `${n} days ago`;
  if (n < 28) {
    const w = Math.floor(n / 7);
    return w === 1 ? '1 week ago' : `${w} weeks ago`;
  }
  const d = parseDay(day);
  const label = `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
  return day.slice(0, 4) === today.slice(0, 4) ? label : `${label}, ${d.getFullYear()}`;
}

/** The line on a card: "Last done today", "Last done 2 weeks ago", "Last done Oct 3", "Not done yet". */
export function lastDoneLine(day: DayKey | null | undefined, today: DayKey): string {
  if (!day) return 'Not done yet';
  const t = lastDoneText(day, today);
  return `Last done ${/^(Today|Yesterday)$|ago$/.test(t) ? t.toLowerCase() : t}`;
}
