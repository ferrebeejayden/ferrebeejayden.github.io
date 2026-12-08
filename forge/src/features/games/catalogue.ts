/**
 * The rest-time games: names, one-line descriptions and how best scores compare. Games are
 * just for fun: they never give XP, levels, achievements or rewards, and the only thing kept is
 * a best score per game on this device.
 */
export const GAME_IDS = ['snake', 'merge', 'memory', 'reaction'] as const;
export type GameId = (typeof GAME_IDS)[number];

export interface GameInfo {
  id: GameId;
  name: string;
  blurb: string;
  /** Higher or lower best score wins. */
  better: 'higher' | 'lower';
  /** "Best 24", "Best 14 moves", "Best 231 ms". */
  bestLabel: (v: number) => string;
  /** Runs on a clock (pauses when hidden); the others wait for the next move. */
  realtime: boolean;
}

export const GAMES: Record<GameId, GameInfo> = {
  snake: { id: 'snake', name: 'Snake', blurb: 'Eat, grow, don’t hit the walls or yourself.', better: 'higher', bestLabel: (v) => `Best ${v}`, realtime: true },
  merge: { id: 'merge', name: 'Plate Merge', blurb: 'Slide matching plates together to load heavier ones.', better: 'higher', bestLabel: (v) => `Best ${v.toLocaleString('en-GB')}`, realtime: false },
  memory: { id: 'memory', name: 'Memory match', blurb: 'Find the pairs in as few moves as you can.', better: 'lower', bestLabel: (v) => `Best ${v} moves`, realtime: false },
  reaction: { id: 'reaction', name: 'Reaction', blurb: 'Tap the moment the panel changes colour.', better: 'lower', bestLabel: (v) => `Best ${v} ms`, realtime: true },
};

export type BestScores = Partial<Record<GameId, number>>;

/** Is `value` a new best for `id`? */
export function isBetter(id: GameId, value: number, best: number | undefined): boolean {
  if (!Number.isFinite(value)) return false;
  if (best == null) return GAMES[id].better === 'lower' ? true : value > 0;
  return GAMES[id].better === 'higher' ? value > best : value < best;
}

/** Stored best scores → only known games with finite, non-negative numbers. */
export function parseBest(raw: unknown): BestScores {
  const out: BestScores = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const id of GAME_IDS) {
    const v = (raw as Record<string, unknown>)[id];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[id] = v;
  }
  return out;
}
