/**
 * Plate Merge: a sliding merge puzzle on a 4 × 4 rack. Every move slides all plates one way;
 * two equal plates that meet join into the next heavier plate (1.25 → 2.5 → 5 → … → 640),
 * each plate at most once per move. After a move that changed anything a new light plate
 * appears on a free spot (seeded RNG, so the same seed and moves give the same game). Loading
 * a 640 plate is the goal; the game can continue afterwards. No moves left ends it.
 *
 * Tiles keep an id across moves so the screen can slide them. Pure: no timers, no storage.
 */
import type { Dir } from '../input';
import { nextRandom, randomInt } from '../rng';

export const MERGE_SIZE = 4;
/** Level of the goal plate (640). */
export const GOAL_LEVEL = 9;
/** Chance a new plate is the second-lightest one instead of the lightest. */
const HEAVY_SPAWN = 0.1;

export interface Tile {
  id: number;
  /** 0 = 1.25, 1 = 2.5, … each level doubles. */
  level: number;
  row: number;
  col: number;
  /** Made by a merge on the last move (for a short pop). */
  merged: boolean;
  /** Appeared after the last move. */
  fresh: boolean;
}

export interface MergeState {
  size: number;
  tiles: Tile[];
  score: number;
  moves: number;
  /** The goal plate has been made (shown once; `keepGoing` dismisses it). */
  won: boolean;
  keepGoing: boolean;
  over: boolean;
  nextId: number;
  rng: number;
}

/** Plate weight for a level: 1.25, 2.5, 5, 10, 20, 40, 80, 160, 320, 640, 1280 … */
export function plateValue(level: number): number {
  return 1.25 * 2 ** level;
}

/** Short label that fits on a tile ("1.25", "640", "10k"). */
export function plateLabel(level: number): string {
  const v = plateValue(level);
  if (v >= 10000) return `${Math.round(v / 1000)}k`;
  return String(v);
}

/** Points for making a plate of `level` (doubling, so later merges count for more). */
export function mergePoints(level: number): number {
  return 2 ** (level + 1);
}

function freeCells(tiles: readonly Tile[], size: number): number[] {
  const taken = new Set(tiles.map((t) => t.row * size + t.col));
  const out: number[] = [];
  for (let i = 0; i < size * size; i++) if (!taken.has(i)) out.push(i);
  return out;
}

/** Adds one new plate on a random free cell (unchanged when the rack is full). */
export function spawn(s: MergeState): MergeState {
  const free = freeCells(s.tiles, s.size);
  if (!free.length) return s;
  const [k, r1] = randomInt(s.rng, free.length);
  const [p, r2] = nextRandom(r1);
  const cell = free[k];
  const tile: Tile = { id: s.nextId, level: p < HEAVY_SPAWN ? 1 : 0, row: Math.floor(cell / s.size), col: cell % s.size, merged: false, fresh: true };
  return { ...s, tiles: [...s.tiles, tile], nextId: s.nextId + 1, rng: r2 };
}

export function newMerge(seed: number, size = MERGE_SIZE): MergeState {
  const empty: MergeState = { size, tiles: [], score: 0, moves: 0, won: false, keepGoing: false, over: false, nextId: 1, rng: seed | 0 };
  return spawn(spawn(empty));
}

/** Level grid (null = empty), `grid[row][col]`. */
export function toGrid(s: Pick<MergeState, 'size' | 'tiles'>): (number | null)[][] {
  const g = Array.from({ length: s.size }, () => Array<number | null>(s.size).fill(null));
  for (const t of s.tiles) g[t.row][t.col] = t.level;
  return g;
}

/**
 * Slides one line towards index 0 and merges equal neighbours once each:
 * [a, a, a, a] → [a+1, a+1], [a, a, a] → [a+1, a], [a, a, b+1… ] never chains in one move.
 */
export function slideLine(line: readonly (Tile | null)[]): { out: { tile: Tile; from: Tile[]; merged: boolean }[]; points: number } {
  const items = line.filter((t): t is Tile => !!t);
  const out: { tile: Tile; from: Tile[]; merged: boolean }[] = [];
  let points = 0;
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    const b = items[i + 1];
    if (b && a.level === b.level) {
      const level = a.level + 1;
      out.push({ tile: { ...a, level }, from: [a, b], merged: true });
      points += mergePoints(level);
      i++;
    } else {
      out.push({ tile: a, from: [a], merged: false });
    }
  }
  return { out, points };
}

/** Cells of each line in move order: index 0 is the edge the plates slide towards. */
function lines(size: number, dir: Dir): [row: number, col: number][][] {
  const idx = Array.from({ length: size }, (_, i) => i);
  return idx.map((k) =>
    idx.map((i): [number, number] => {
      switch (dir) {
        case 'left':
          return [k, i];
        case 'right':
          return [k, size - 1 - i];
        case 'up':
          return [i, k];
        case 'down':
          return [size - 1 - i, k];
      }
    }),
  );
}

/** Slides every plate without adding a new one. `moved` is false when nothing could move. */
export function slide(s: MergeState, dir: Dir): { state: MergeState; moved: boolean; merges: number } {
  const at = new Map<number, Tile>();
  for (const t of s.tiles) at.set(t.row * s.size + t.col, t);
  const tiles: Tile[] = [];
  let points = 0;
  let merges = 0;
  let moved = false;
  for (const cells of lines(s.size, dir)) {
    const line = cells.map(([r, c]) => at.get(r * s.size + c) ?? null);
    const res = slideLine(line);
    points += res.points;
    res.out.forEach((o, i) => {
      const [row, col] = cells[i];
      if (o.merged) merges++;
      if (o.merged || o.tile.row !== row || o.tile.col !== col) moved = true;
      tiles.push({ ...o.tile, row, col, merged: o.merged, fresh: false });
    });
  }
  if (!moved) return { state: s, moved: false, merges: 0 };
  const won = s.won || tiles.some((t) => t.level >= GOAL_LEVEL);
  return { state: { ...s, tiles, score: s.score + points, moves: s.moves + 1, won }, moved: true, merges };
}

/** Is any move possible? (A free cell, or two equal plates side by side.) */
export function canMove(s: Pick<MergeState, 'size' | 'tiles'>): boolean {
  if (s.tiles.length < s.size * s.size) return true;
  const g = toGrid(s);
  for (let r = 0; r < s.size; r++)
    for (let c = 0; c < s.size; c++) {
      const v = g[r][c];
      if ((c + 1 < s.size && g[r][c + 1] === v) || (r + 1 < s.size && g[r + 1][c] === v)) return true;
    }
  return false;
}

/** A full move: slide, then (if anything moved) a new plate, then check for no moves left. */
export function move(s: MergeState, dir: Dir): { state: MergeState; moved: boolean; merges: number } {
  if (s.over || (s.won && !s.keepGoing)) return { state: s, moved: false, merges: 0 };
  const r = slide(s, dir);
  if (!r.moved) return r;
  const next = spawn(r.state);
  return { state: { ...next, over: !canMove(next) }, moved: true, merges: r.merges };
}

export function keepGoing(s: MergeState): MergeState {
  return s.won ? { ...s, keepGoing: true } : s;
}

/** Heaviest plate on the rack (level), or -1 when empty. */
export function topLevel(s: Pick<MergeState, 'tiles'>): number {
  return s.tiles.reduce((m, t) => Math.max(m, t.level), -1);
}

/** Test helper and puzzle setup: a state from a level grid (null = empty). */
export function fromGrid(grid: (number | null)[][], seed = 1): MergeState {
  const size = grid.length;
  const tiles: Tile[] = [];
  let id = 1;
  grid.forEach((row, r) => row.forEach((level, c) => level != null && tiles.push({ id: id++, level, row: r, col: c, merged: false, fresh: false })));
  return { size, tiles, score: 0, moves: 0, won: tiles.some((t) => t.level >= GOAL_LEVEL), keepGoing: false, over: false, nextId: id, rng: seed | 0 };
}
