/**
 * What the user has already been shown: the overall level, each attribute level and each
 * exercise's mastery rank, stored in kv under `progression.seen`. A level-up is anything in the
 * current state above that. Levels come from all history, so the first time progression runs
 * (or after a restore) the current levels are written silently: years of past workouts don't
 * turn into a burst of level-ups, and the next one shows after the next workout that earns it.
 *
 * Seen values only go up (markSeen keeps the higher of the two), so a level lost by deleting a
 * workout and earned again isn't shown twice.
 */
import { RANKS, type Attribute, type Rank } from '@/core/progression/rules';
import type { ProgressionState } from '@/core/progression/types';
import { kvDelete, kvGet, kvSet } from '@/db/helpers';

export const SEEN_KEY = 'progression.seen';

export interface SeenLevels {
  overall: number;
  attributes: Partial<Record<Attribute, number>>;
  /** Mastery rank per exercise id (only ranks above E are kept). */
  ranks: Record<string, Rank>;
}

export type LevelUp =
  | { kind: 'overall'; level: number; from: number }
  | { kind: 'attribute'; attribute: Attribute; label: string; level: number; from: number }
  | { kind: 'rank'; exerciseId: string; name: string; rank: Rank; from: Rank };

const rankIndex = (r: Rank | undefined) => (r ? RANKS.indexOf(r) : 0);
const isRank = (v: unknown): v is Rank => typeof v === 'string' && (RANKS as readonly string[]).includes(v);
const level = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : 1);

/** The levels and ranks of a state, as they would be stored. */
export function seenOf(state: ProgressionState): SeenLevels {
  const ranks: Record<string, Rank> = {};
  for (const m of state.mastery) if (m.rank !== 'E') ranks[m.exerciseId] = m.rank;
  return {
    overall: state.overall.level,
    attributes: Object.fromEntries(state.attributes.map((a) => [a.key, a.level])),
    ranks,
  };
}

/** The stored seen levels, or null when nothing has been stored yet. */
export function readSeen(): SeenLevels | null {
  const v = kvGet<unknown>(SEEN_KEY, null);
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const attributes: Partial<Record<Attribute, number>> = {};
  if (o.attributes && typeof o.attributes === 'object') for (const [k, n] of Object.entries(o.attributes)) attributes[k as Attribute] = level(n);
  const ranks: Record<string, Rank> = {};
  if (o.ranks && typeof o.ranks === 'object') for (const [k, r] of Object.entries(o.ranks)) if (isRank(r)) ranks[k] = r;
  return { overall: level(o.overall), attributes, ranks };
}

/** Level-ups from `seen` to `state`: overall first, then attributes, then exercise ranks. Pure. */
export function levelUpsBetween(seen: SeenLevels | null, state: ProgressionState): LevelUp[] {
  if (!seen) return [];
  const out: LevelUp[] = [];
  if (state.overall.level > seen.overall) out.push({ kind: 'overall', level: state.overall.level, from: seen.overall });
  for (const a of state.attributes) {
    const from = seen.attributes[a.key] ?? 1;
    if (a.level > from) out.push({ kind: 'attribute', attribute: a.key, label: a.label, level: a.level, from });
  }
  const ranks = state.mastery
    .filter((m) => rankIndex(m.rank) > rankIndex(seen.ranks[m.exerciseId]))
    .sort((a, b) => rankIndex(b.rank) - rankIndex(a.rank) || (a.exerciseId < b.exerciseId ? -1 : a.exerciseId > b.exerciseId ? 1 : 0));
  for (const m of ranks) out.push({ kind: 'rank', exerciseId: m.exerciseId, name: m.name, rank: m.rank, from: seen.ranks[m.exerciseId] ?? 'E' });
  return out;
}

/** Level-ups not shown yet (none until the seen levels exist: see ensureSeen). */
export function levelUps(state: ProgressionState): LevelUp[] {
  return levelUpsBetween(readSeen(), state);
}

/** Merges `state` into the stored seen levels, keeping the higher value of each. */
export function markSeen(state: ProgressionState): void {
  const prev = readSeen();
  const next = seenOf(state);
  if (prev) {
    next.overall = Math.max(next.overall, prev.overall);
    for (const [k, n] of Object.entries(prev.attributes) as [Attribute, number][]) next.attributes[k] = Math.max(next.attributes[k] ?? 1, n);
    for (const [id, r] of Object.entries(prev.ranks)) if (rankIndex(r) > rankIndex(next.ranks[id])) next.ranks[id] = r;
  }
  kvSet(SEEN_KEY, next);
}

/**
 * Stores the current levels silently when nothing is stored yet (first run, after deleting all
 * data or restoring a backup). Returns true when it wrote them. Cheap when they exist.
 */
export function ensureSeen(state: ProgressionState): boolean {
  if (readSeen()) return false;
  kvSet(SEEN_KEY, seenOf(state));
  return true;
}

/** Forgets the seen levels, so the next ensureSeen stores them again silently. */
export function forgetSeen(): void {
  kvDelete(SEEN_KEY);
}
