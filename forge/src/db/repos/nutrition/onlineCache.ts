/**
 * Recent online food search results (Open Food Facts, USDA FoodData Central), kept on this
 * device so searching the same words again, or opening one of the results, works offline and
 * doesn't spend another request. Stored in `kv`, which is neither synced nor backed up: it is
 * a cache of public product data, nothing personal beyond the words searched.
 *
 * A few searches are kept, newest first; each search is stored once per source.
 */
import { tableVersion } from '../../bus';
import { db } from '../../driver';
import { kvDelete, kvGet, kvSet, now } from '../../helpers';

export type OnlineSource = 'off' | 'fdc';

export const ONLINE_CACHE_KEY = 'nutrition.online_results';
/** The kv change event screens listen to. */
export const ONLINE_CACHE_TABLE = `kv:${ONLINE_CACHE_KEY}`;
/** Searches kept (per source). */
export const ONLINE_CACHE_SEARCHES = 6;
/** Results older than this are dropped (products change their labels). */
export const ONLINE_CACHE_MAX_AGE_MS = 30 * 24 * 3600 * 1000;
/** Products kept per search (one page of results). */
const ITEMS_PER_SEARCH = 20;

interface CacheEntry {
  q: string;
  source: OnlineSource;
  at: number;
  items: unknown[];
}

interface CacheShape {
  v: 1;
  entries: CacheEntry[];
}

/** "  Fage   Total 0% " → "fage total 0%": the same search however it was typed. */
export const normalizeOnlineQuery = (q: string): string => q.trim().toLowerCase().replace(/\s+/g, ' ');

// The search screen looks the typed words up on every keystroke: parse the stored JSON once
// per change (kvSet emits the key's event; a restore that clears kv emits 'kv').
let memo: { db: object; version: string; entries: CacheEntry[] } | null = null;

function read(): CacheEntry[] {
  const version = `${tableVersion(ONLINE_CACHE_TABLE)}|${tableVersion('kv')}`;
  if (memo && memo.db === db() && memo.version === version) return memo.entries;
  const raw = kvGet<CacheShape | null>(ONLINE_CACHE_KEY, null);
  const entries =
    !raw || raw.v !== 1 || !Array.isArray(raw.entries)
      ? []
      : raw.entries.filter((e): e is CacheEntry => !!e && typeof e.q === 'string' && (e.source === 'off' || e.source === 'fdc') && typeof e.at === 'number' && Array.isArray(e.items));
  memo = { db: db(), version, entries };
  return entries;
}

/**
 * Remembers what a search returned. Empty results aren't stored (a search that found nothing
 * is worth trying again later). Replaces an earlier copy of the same search.
 */
export function cacheOnlineResults<T>(query: string, source: OnlineSource, items: readonly T[], at: number = now()): void {
  const q = normalizeOnlineQuery(query);
  if (!q || !items.length) return;
  const fresh = read().filter((e) => !(e.q === q && e.source === source) && at - e.at < ONLINE_CACHE_MAX_AGE_MS);
  const kept: CacheEntry[] = [{ q, source, at, items: items.slice(0, ITEMS_PER_SEARCH) as unknown[] }];
  const perSource = { off: source === 'off' ? 1 : 0, fdc: source === 'fdc' ? 1 : 0 };
  for (const e of [...fresh].sort((a, b) => b.at - a.at)) {
    if (perSource[e.source] >= ONLINE_CACHE_SEARCHES) continue;
    perSource[e.source]++;
    kept.push(e);
  }
  kvSet(ONLINE_CACHE_KEY, { v: 1, entries: kept } satisfies CacheShape);
}

/** The stored results of a search, or null when it wasn't made lately on this device. */
export function cachedOnlineResults<T>(query: string, source: OnlineSource, at: number = now()): { at: number; items: T[] } | null {
  const q = normalizeOnlineQuery(query);
  if (!q) return null;
  const e = read().find((x) => x.q === q && x.source === source);
  if (!e || at - e.at >= ONLINE_CACHE_MAX_AGE_MS) return null;
  return { at: e.at, items: e.items as T[] };
}

/** Forgets every stored online result. */
export function clearOnlineResults(): void {
  kvDelete(ONLINE_CACHE_KEY);
}
