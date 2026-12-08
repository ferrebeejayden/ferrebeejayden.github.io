/**
 * Memory match: pairs of fitness pictures dealt face down (seeded shuffle). Turn two cards per
 * move; a pair stays face up, a miss is shown briefly and turned back. Fewer moves is better.
 *
 * A miss leaves `pending` set with both cards showing. The screen turns them back after a
 * moment (`settle`), and turning a third card settles straight away, so a fast player is never
 * made to wait. Pure: no timers, no storage.
 */
import { shuffle } from '../rng';

/** Pictures used for the cards (drawn with the app's icon set). */
export const MEMORY_FACES = ['barbell', 'bicycle', 'walk', 'water', 'heart', 'stopwatch', 'trophy', 'flame', 'nutrition', 'bed', 'footsteps', 'medal'] as const;
export type MemoryFace = (typeof MEMORY_FACES)[number];

export const FACE_LABELS: Record<MemoryFace, string> = {
  barbell: 'Barbell',
  bicycle: 'Bike',
  walk: 'Walk',
  water: 'Water',
  heart: 'Heart',
  stopwatch: 'Stopwatch',
  trophy: 'Trophy',
  flame: 'Flame',
  nutrition: 'Apple',
  bed: 'Sleep',
  footsteps: 'Steps',
  medal: 'Medal',
};

export const MEMORY_PAIRS = 8;

export interface MemoryCard {
  /** Position on the board. */
  index: number;
  face: MemoryFace;
  matched: boolean;
}

export interface MemoryState {
  cards: MemoryCard[];
  /** Face-up cards that aren't matched yet (0, 1 or 2 indexes). */
  open: number[];
  /** Two open cards that don't match, waiting to be turned back. */
  pending: boolean;
  moves: number;
  pairs: number;
  /** Every pair found. */
  done: boolean;
  rng: number;
}

export function newMemory(seed: number, pairs = MEMORY_PAIRS): MemoryState {
  const n = Math.max(2, Math.min(MEMORY_FACES.length, pairs));
  const [faces, r1] = shuffle(MEMORY_FACES, seed | 0);
  const chosen = faces.slice(0, n);
  const [deck, r2] = shuffle([...chosen, ...chosen], r1);
  return { cards: deck.map((face, index) => ({ index, face, matched: false })), open: [], pending: false, moves: 0, pairs: 0, done: false, rng: r2 };
}

/** Turns a missed pair face down again. */
export function settle(s: MemoryState): MemoryState {
  return s.pending ? { ...s, open: [], pending: false } : s;
}

/** Turns card `i` face up (ignored for matched or already open cards). */
export function flip(s: MemoryState, i: number): MemoryState {
  if (s.done) return s;
  const base = settle(s);
  const card = base.cards[i];
  if (!card || card.matched || base.open.includes(i)) return base;
  if (base.open.length === 0) return { ...base, open: [i] };
  const first = base.open[0];
  const moves = base.moves + 1;
  if (base.cards[first].face !== card.face) return { ...base, open: [first, i], pending: true, moves };
  const cards = base.cards.map((c) => (c.index === first || c.index === i ? { ...c, matched: true } : c));
  const pairs = base.pairs + 1;
  return { ...base, cards, open: [], pending: false, moves, pairs, done: pairs * 2 === cards.length };
}

/** Is card `i` showing its face? */
export const isFaceUp = (s: MemoryState, i: number) => s.cards[i].matched || s.open.includes(i);
