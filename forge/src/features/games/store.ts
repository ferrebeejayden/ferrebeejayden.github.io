/**
 * Rest-time games state: which game is on screen, each game in progress, pause, and best
 * scores. Everything but the best scores lives in memory only, so a game survives going back
 * to the workout and returning (the module outlives the screen) without any storage writes.
 * Best scores are read once from the kv table and written only when a game ends with a new
 * best, so playing never adds database work during a workout.
 *
 * Independence: this store never imports or writes the rest timer or the workout draft. The
 * timer is timestamp-based and runs whatever the games do (tests/games.test.ts checks both).
 * Games are just for fun: no XP, levels, achievements or rewards come from them.
 */
import { create } from 'zustand';

import { hasDb } from '@/db/driver';
import { kvGet, kvSet } from '@/db/helpers';

import { GAMES, isBetter, parseBest, type BestScores, type GameId } from './catalogue';
import type { Dir } from './input';
import { keepGoing, move, newMerge, type MergeState } from './merge/logic';
import { flip, newMemory, settle, type MemoryState } from './memory/logic';
import { cancel as cancelReaction, newReaction, show, tap, type ReactionState } from './reaction/logic';
import { freshSeed } from './rng';
import { newSnake, step, turn, type SnakeState } from './snake/logic';

export const BEST_KEY = 'games.best';

export interface GamesState {
  /** Game on screen; null shows the list of games. */
  current: GameId | null;
  /** Snake is paused (it is the only game that moves on its own). */
  paused: boolean;
  snake: SnakeState | null;
  merge: MergeState | null;
  memory: MemoryState | null;
  reaction: ReactionState | null;
  best: BestScores;
  bestLoaded: boolean;
  /** The game whose last finish set a new best (for a "New best" label). */
  newBest: GameId | null;
}

interface GamesActions {
  /** Show a game (continuing the one in progress, or starting one) or, with null, the list. */
  choose: (id: GameId | null) => void;
  newGame: (id: GameId, seed?: number) => void;
  pause: () => void;
  resume: () => void;
  /** The screen was left or hidden: Snake pauses, a reaction round is dropped, a missed pair turns back. */
  suspend: () => void;
  snakeTurn: (d: Dir) => void;
  snakeTick: () => void;
  /** Returns whether the plates moved. */
  mergeMove: (d: Dir) => boolean;
  mergeKeepGoing: () => void;
  memoryFlip: (i: number) => void;
  memorySettle: () => void;
  reactionTap: (now: number) => void;
  reactionShow: (now: number) => void;
  loadBest: () => void;
  clearBest: () => void;
}

export type GamesStore = GamesState & GamesActions;

const initial = (): GamesState => ({ current: null, paused: false, snake: null, merge: null, memory: null, reaction: null, best: {}, bestLoaded: false, newBest: null });

function fresh(id: GameId, seed: number): Partial<GamesState> {
  switch (id) {
    case 'snake':
      return { snake: newSnake(seed) };
    case 'merge':
      return { merge: newMerge(seed) };
    case 'memory':
      return { memory: newMemory(seed) };
    case 'reaction':
      return { reaction: newReaction(seed) };
  }
}

/** Score that counts towards the best for a game in its current state (null = nothing to record). */
export function scoreFor(s: GamesState, id: GameId): number | null {
  switch (id) {
    case 'snake':
      return s.snake && s.snake.score > 0 ? s.snake.score : null;
    case 'merge':
      return s.merge && s.merge.score > 0 ? s.merge.score : null;
    case 'memory':
      return s.memory?.done ? s.memory.moves : null;
    case 'reaction':
      return s.reaction?.phase === 'result' ? s.reaction.lastMs : null;
  }
}

export const useGames = create<GamesStore>((set, get) => {
  /** Saves a new best (the only storage write games make). */
  const record = (id: GameId) => {
    const s = get();
    const v = scoreFor(s, id);
    if (v == null) return;
    if (!s.bestLoaded) get().loadBest();
    const best = get().best;
    if (!isBetter(id, v, best[id])) return;
    const next = { ...best, [id]: v };
    set({ best: next, newBest: id });
    if (hasDb()) kvSet(BEST_KEY, next);
  };

  return {
    ...initial(),

    choose: (id) => {
      const s = get();
      if (id === s.current) return;
      get().suspend();
      if (id && !get()[id]) set({ ...fresh(id, freshSeed()), newBest: null });
      set({ current: id });
    },

    newGame: (id, seed = freshSeed()) => {
      // A game abandoned part way still counts for the best score it reached (Snake, Plate Merge).
      if (id === 'snake' || id === 'merge') record(id);
      set({ ...fresh(id, seed), paused: false, newBest: null });
    },

    pause: () => {
      const sn = get().snake;
      if (get().current === 'snake' && sn?.started && !sn.over) set({ paused: true });
    },
    resume: () => set({ paused: false }),

    suspend: () => {
      const s = get();
      const patch: Partial<GamesState> = {};
      if (s.snake?.started && !s.snake.over) patch.paused = true;
      if (s.reaction && (s.reaction.phase === 'waiting' || s.reaction.phase === 'go')) patch.reaction = cancelReaction(s.reaction);
      if (s.memory?.pending) patch.memory = settle(s.memory);
      if (Object.keys(patch).length) set(patch);
    },

    snakeTurn: (d) => {
      const s = get();
      if (!s.snake || s.snake.over) return;
      // A direction while paused resumes, so the player can carry on straight from the controls.
      set({ snake: turn(s.snake, d), paused: false });
    },
    snakeTick: () => {
      const s = get();
      if (!s.snake || s.paused || !s.snake.started || s.snake.over) return;
      const next = step(s.snake);
      set({ snake: next });
      if (next.over) record('snake');
    },

    mergeMove: (d) => {
      const m = get().merge;
      if (!m) return false;
      const r = move(m, d);
      if (!r.moved) return false;
      set({ merge: r.state });
      if (r.state.over || (r.state.won && !m.won)) record('merge');
      return true;
    },
    mergeKeepGoing: () => {
      const m = get().merge;
      if (m) set({ merge: keepGoing(m) });
    },

    memoryFlip: (i) => {
      const m = get().memory;
      if (!m) return;
      const next = flip(m, i);
      if (next === m) return;
      set({ memory: next });
      if (next.done) record('memory');
    },
    memorySettle: () => {
      const m = get().memory;
      if (m?.pending) set({ memory: settle(m) });
    },

    reactionTap: (now) => {
      const r = get().reaction;
      if (!r) return;
      const next = tap(r, now);
      set({ reaction: next, newBest: next.phase === 'waiting' ? null : get().newBest });
      if (next.phase === 'result') record('reaction');
    },
    reactionShow: (now) => {
      const r = get().reaction;
      if (r?.phase === 'waiting') set({ reaction: show(r, now) });
    },

    loadBest: () => {
      if (get().bestLoaded) return;
      const best = hasDb() ? parseBest(kvGet<unknown>(BEST_KEY, {})) : {};
      set({ best: { ...best, ...get().best }, bestLoaded: true });
    },
    clearBest: () => {
      set({ best: {}, newBest: null, bestLoaded: true });
      if (hasDb()) kvSet(BEST_KEY, {});
    },
  };
});

/** Is a game part way through (for "Continue" on the list)? */
export function inProgress(s: GamesState, id: GameId): boolean {
  switch (id) {
    case 'snake':
      return !!s.snake?.started && !s.snake.over;
    case 'merge':
      return !!s.merge && s.merge.moves > 0 && !s.merge.over;
    case 'memory':
      return !!s.memory && s.memory.moves > 0 && !s.memory.done;
    case 'reaction':
      return false;
  }
}

/** Display label for a best score. */
export const bestText = (id: GameId, v: number | undefined) => (v == null ? 'No best yet' : GAMES[id].bestLabel(v));

/** Tests only: forget everything, as a fresh app start would. */
export function __resetGamesForTests(): void {
  useGames.setState(initial());
}
