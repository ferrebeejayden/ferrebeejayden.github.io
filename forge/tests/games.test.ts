import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { remainingMs, startTimer, pauseTimer } from '@/core/training/timer';
import { db } from '@/db/driver';
import { kvGet } from '@/db/helpers';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { GAME_IDS, GAMES, isBetter, parseBest } from '@/features/games/catalogue';
import { labelOn, faceColor, matchedCardBg, plateColors } from '@/features/games/colors';
import { gamesEnabled, nextTickMs, showPlayEntry } from '@/features/games/gate';
import { keyDir, swipeDir } from '@/features/games/input';
import { canMove, fromGrid, GOAL_LEVEL, keepGoing, mergePoints, move, newMerge, plateLabel, plateValue, slide, toGrid, topLevel } from '@/features/games/merge/logic';
import { flip, isFaceUp, MEMORY_FACES, MEMORY_PAIRS, newMemory, settle } from '@/features/games/memory/logic';
import { ANTICIPATION_MS, arm, average, cancel, MAX_DELAY_MS, MIN_DELAY_MS, newReaction, show, tap } from '@/features/games/reaction/logic';
import { nextRandom, randomInt, shuffle } from '@/features/games/rng';
import { newSnake, placeFood, step, tickMs, turn, type SnakeState } from '@/features/games/snake/logic';
import { __resetGamesForTests, BEST_KEY, inProgress, useGames } from '@/features/games/store';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';
import { contrastRatio } from '@/ui/color';
import { palette, THEME_IDS } from '@/ui/tokens';

import { freshDb } from './helpers/db';

const ROOT = join(__dirname, '..');

// ───────────── RNG ─────────────

describe('seeded RNG', () => {
  it('is deterministic for a seed and stays in [0, 1)', () => {
    let a = 123;
    let b = 123;
    for (let i = 0; i < 500; i++) {
      const [va, na] = nextRandom(a);
      const [vb, nb] = nextRandom(b);
      expect(va).toBe(vb);
      expect(va).toBeGreaterThanOrEqual(0);
      expect(va).toBeLessThan(1);
      a = na;
      b = nb;
    }
    expect(nextRandom(1)[0]).not.toBe(nextRandom(2)[0]);
  });

  it('randomInt covers the range and shuffle is a permutation', () => {
    const seen = new Set<number>();
    let s = 9;
    for (let i = 0; i < 400; i++) {
      const [v, n] = randomInt(s, 6);
      seen.add(v);
      s = n;
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    const [out] = shuffle([1, 2, 3, 4, 5, 6, 7, 8], 42);
    expect([...out].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(shuffle([1, 2, 3, 4, 5, 6, 7, 8], 42)[0]).toEqual(out);
  });
});

describe('direction input', () => {
  it('reads swipes and keys', () => {
    expect(swipeDir(40, 5)).toBe('right');
    expect(swipeDir(-40, 5)).toBe('left');
    expect(swipeDir(3, -30)).toBe('up');
    expect(swipeDir(3, 30)).toBe('down');
    expect(swipeDir(5, 5)).toBeNull();
    expect(keyDir('ArrowUp')).toBe('up');
    expect(keyDir('a')).toBe('left');
    expect(keyDir('D')).toBe('right');
    expect(keyDir('x')).toBeNull();
  });
});

// ───────────── Snake ─────────────

const snakeAt = (over: Partial<SnakeState>): SnakeState => ({ ...newSnake(1), ...over });

describe('Snake rules', () => {
  it('starts still, facing right, with food on a free cell', () => {
    const s = newSnake(5);
    expect(s.started).toBe(false);
    expect(s.snake).toEqual([
      { x: 5, y: 7 },
      { x: 4, y: 7 },
      { x: 3, y: 7 },
    ]);
    expect(s.snake.some((p) => p.x === s.food!.x && p.y === s.food!.y)).toBe(false);
    expect(step(s)).toBe(s); // doesn't move before the first turn
  });

  it('the first turn starts it; reversing into the body is ignored', () => {
    const s = newSnake(5);
    expect(turn(s, 'left')).toBe(s);
    const up = turn(s, 'up');
    expect(up.started).toBe(true);
    expect(up.queue).toEqual(['up']);
    const right = turn(s, 'right');
    expect(right.started).toBe(true);
    expect(right.queue).toEqual([]);
    // Once moving: no reversal, no repeat, at most two queued turns.
    expect(turn(up, 'down').queue).toEqual(['up']);
    expect(turn(up, 'up').queue).toEqual(['up']);
    const two = turn(up, 'left');
    expect(two.queue).toEqual(['up', 'left']);
    expect(turn(two, 'down').queue).toEqual(['up', 'left']);
  });

  it('moves one cell per step and applies queued turns in order', () => {
    let s = turn(newSnake(5), 'right');
    s = step(s);
    expect(s.snake[0]).toEqual({ x: 6, y: 7 });
    expect(s.snake).toHaveLength(3);
    s = turn(turn(s, 'up'), 'left');
    s = step(s);
    expect(s.snake[0]).toEqual({ x: 6, y: 6 });
    s = step(s);
    expect(s.snake[0]).toEqual({ x: 5, y: 6 });
    expect(s.dir).toBe('left');
  });

  it('eats: grows by one, scores, and places new food off the snake', () => {
    let s = snakeAt({ started: true, food: { x: 6, y: 7 } });
    s = step(s);
    expect(s.score).toBe(1);
    expect(s.snake).toHaveLength(4);
    expect(s.food).not.toBeNull();
    expect(s.snake.some((p) => p.x === s.food!.x && p.y === s.food!.y)).toBe(false);
  });

  it('ends on a wall', () => {
    let s = snakeAt({ started: true, snake: [{ x: 14, y: 3 }, { x: 13, y: 3 }, { x: 12, y: 3 }], food: { x: 0, y: 0 } });
    s = step(s);
    expect(s.over).toBe(true);
    expect(s.won).toBe(false);
    expect(step(s)).toBe(s);
    expect(turn(s, 'up')).toBe(s);
  });

  it('ends when it bites its body, but may follow its own tail', () => {
    const bite = snakeAt({
      started: true,
      dir: 'left',
      snake: [
        { x: 2, y: 2 },
        { x: 3, y: 2 },
        { x: 3, y: 3 },
        { x: 2, y: 3 },
        { x: 1, y: 3 },
        { x: 1, y: 2 },
        { x: 1, y: 1 },
      ],
      food: { x: 10, y: 10 },
    });
    expect(step(bite).over).toBe(true);
    const loop = snakeAt({
      started: true,
      dir: 'left',
      queue: ['down'],
      snake: [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
        { x: 2, y: 2 },
        { x: 1, y: 2 },
      ],
      food: { x: 10, y: 10 },
    });
    const next = step(loop);
    expect(next.over).toBe(false);
    expect(next.snake[0]).toEqual({ x: 1, y: 2 });
  });

  it('wins when the snake fills the board', () => {
    const s: SnakeState = {
      w: 2,
      h: 2,
      snake: [
        { x: 1, y: 0 },
        { x: 0, y: 0 },
        { x: 0, y: 1 },
      ],
      dir: 'right',
      queue: ['down'],
      food: { x: 1, y: 1 },
      score: 0,
      started: true,
      over: false,
      won: false,
      steps: 0,
      rng: 3,
    };
    const end = step(s);
    expect(end.won).toBe(true);
    expect(end.over).toBe(true);
    expect(end.food).toBeNull();
    expect(placeFood(end.snake, 2, 2, 1)[0]).toBeNull();
  });

  it('a seed and the same turns always play out the same way', () => {
    const play = (seed: number) => {
      let s = turn(newSnake(seed), 'up');
      const turns = ['left', 'down', 'right', 'up'] as const;
      for (let i = 0; i < 60 && !s.over; i++) {
        if (i % 5 === 0) s = turn(s, turns[(i / 5) % 4]);
        s = step(s);
      }
      return s;
    };
    expect(play(77)).toEqual(play(77));
    expect(newSnake(1).food).not.toEqual(newSnake(2).food);
  });

  it('speeds up as it grows, with a floor', () => {
    expect(tickMs(0)).toBeGreaterThan(tickMs(5));
    expect(tickMs(500)).toBe(85);
  });
});

// ───────────── Plate Merge ─────────────

describe('Plate Merge rules', () => {
  const left = (g: (number | null)[][]) => slide(fromGrid(g), 'left');

  it('labels plates by doubling weights from 1.25', () => {
    expect([0, 1, 2, 3, 4, 9].map(plateLabel)).toEqual(['1.25', '2.5', '5', '10', '20', '640']);
    expect(plateValue(GOAL_LEVEL)).toBe(640);
    expect(plateLabel(14)).toBe('20k');
  });

  it('slides and merges each plate at most once per move', () => {
    const r = left([
      [0, 0, null, null],
      [0, 0, 0, 0],
      [0, 0, 0, null],
      [1, 0, 0, null],
    ]);
    expect(r.moved).toBe(true);
    expect(toGrid(r.state)).toEqual([
      [1, null, null, null],
      [1, 1, null, null],
      [1, 0, null, null],
      [1, 1, null, null],
    ]);
    expect(r.merges).toBe(5);
    expect(r.state.score).toBe(5 * mergePoints(1));
  });

  it('merges from the side it slides to, in every direction', () => {
    const g = [
      [0, 0, 0, null],
      [null, null, null, null],
      [null, null, null, null],
      [null, null, null, null],
    ];
    expect(toGrid(slide(fromGrid(g), 'right').state)[0]).toEqual([null, null, 0, 1]);
    const col = [[0], [0], [0], [null]].map((r) => [...r, null, null, null]);
    expect(toGrid(slide(fromGrid(col), 'down').state).map((r) => r[0])).toEqual([null, null, 0, 1]);
    expect(toGrid(slide(fromGrid(col), 'up').state).map((r) => r[0])).toEqual([1, 0, null, null]);
  });

  it('a move that changes nothing adds no plate and counts as no move', () => {
    const s = fromGrid([
      [0, 1, null, null],
      [null, null, null, null],
      [null, null, null, null],
      [null, null, null, null],
    ]);
    const r = move(s, 'left');
    expect(r.moved).toBe(false);
    expect(r.state).toBe(s);
    const ok = move(s, 'right');
    expect(ok.moved).toBe(true);
    expect(ok.state.tiles).toHaveLength(3);
    expect(ok.state.moves).toBe(1);
  });

  it('keeps tile ids across a slide (the screen animates by id)', () => {
    const s = fromGrid([
      [null, null, 2, null],
      [null, null, null, null],
      [null, null, null, null],
      [null, null, null, null],
    ]);
    const id = s.tiles[0].id;
    const r = slide(s, 'left');
    expect(r.state.tiles[0]).toMatchObject({ id, row: 0, col: 0, level: 2 });
  });

  it('ends when the rack is full and no two neighbours match', () => {
    const stuck = fromGrid([
      [0, 1, 0, 1],
      [1, 0, 1, 0],
      [0, 1, 0, 1],
      [1, 0, 1, 0],
    ]);
    expect(canMove(stuck)).toBe(false);
    // One free cell; after sliding right the new plate (1.25 or 2.5) can't match its neighbours.
    const r = move(
      fromGrid([
        [2, 3, 2, 3],
        [3, 2, 3, 2],
        [2, 3, 2, 3],
        [2, 3, 2, null],
      ]),
      'right',
    );
    expect(r.moved).toBe(true);
    expect(r.state.tiles).toHaveLength(16);
    expect(r.state.over).toBe(true);
    expect(move(r.state, 'left').moved).toBe(false);
  });

  it('wins on the goal plate and waits for "Keep going"', () => {
    const r = move(
      fromGrid([
        [8, 8, null, null],
        [null, null, null, null],
        [null, null, null, null],
        [null, null, null, null],
      ]),
      'left',
    );
    expect(r.state.won).toBe(true);
    expect(topLevel(r.state)).toBe(GOAL_LEVEL);
    expect(move(r.state, 'right').moved).toBe(false);
    const going = keepGoing(r.state);
    expect(move(going, 'right').moved).toBe(true);
  });

  it('a seed and the same moves give the same game', () => {
    const play = (seed: number) => {
      let s = newMerge(seed);
      for (const d of ['left', 'up', 'right', 'down', 'left', 'left', 'up', 'right'] as const) s = move(s, d).state;
      return s;
    };
    expect(newMerge(3).tiles).toHaveLength(2);
    expect(play(11)).toEqual(play(11));
    expect(play(11)).not.toEqual(play(12));
  });
});

// ───────────── Memory match ─────────────

describe('Memory match rules', () => {
  const pairOf = (s: ReturnType<typeof newMemory>, i: number) => s.cards.findIndex((c) => c.index !== i && c.face === s.cards[i].face);
  const missOf = (s: ReturnType<typeof newMemory>, i: number) => s.cards.findIndex((c) => c.face !== s.cards[i].face);

  it('deals each picture exactly twice, the same way for a seed', () => {
    const s = newMemory(21);
    expect(s.cards).toHaveLength(MEMORY_PAIRS * 2);
    const counts = new Map<string, number>();
    for (const c of s.cards) counts.set(c.face, (counts.get(c.face) ?? 0) + 1);
    expect([...counts.values()].every((n) => n === 2)).toBe(true);
    expect(counts.size).toBe(MEMORY_PAIRS);
    expect([...counts.keys()].every((f) => (MEMORY_FACES as readonly string[]).includes(f))).toBe(true);
    expect(newMemory(21)).toEqual(s);
    expect(newMemory(22).cards.map((c) => c.face)).not.toEqual(s.cards.map((c) => c.face));
  });

  it('a pair stays up and counts one move', () => {
    let s = newMemory(4);
    s = flip(s, 0);
    expect(s.open).toEqual([0]);
    expect(s.moves).toBe(0);
    s = flip(s, pairOf(s, 0));
    expect(s.cards[0].matched).toBe(true);
    expect(s.pairs).toBe(1);
    expect(s.moves).toBe(1);
    expect(s.open).toEqual([]);
    expect(flip(s, 0)).toBe(s); // a matched card can't be turned again
  });

  it('a miss shows both, then turns back; a third card settles it at once', () => {
    let s = flip(newMemory(4), 0);
    const miss = missOf(s, 0);
    s = flip(s, miss);
    expect(s.pending).toBe(true);
    expect(isFaceUp(s, 0) && isFaceUp(s, miss)).toBe(true);
    expect(s.moves).toBe(1);
    expect(settle(s)).toMatchObject({ pending: false, open: [] });
    const third = s.cards.findIndex((c) => c.index !== 0 && c.index !== miss);
    const after = flip(s, third);
    expect(after.pending).toBe(false);
    expect(after.open).toEqual([third]);
  });

  it('is done when every pair is found', () => {
    let s = newMemory(9);
    const seen = new Set<number>();
    for (const c of s.cards) {
      if (seen.has(c.index)) continue;
      const j = pairOf(s, c.index);
      seen.add(c.index).add(j);
      s = flip(flip(s, c.index), j);
    }
    expect(s.done).toBe(true);
    expect(s.moves).toBe(MEMORY_PAIRS);
    expect(flip(s, 0)).toBe(s);
  });
});

// ───────────── Reaction ─────────────

describe('Reaction rules', () => {
  it('waits a seeded random time, then times the tap', () => {
    let s = tap(newReaction(5), 0);
    expect(s.phase).toBe('waiting');
    expect(s.delayMs).toBeGreaterThanOrEqual(MIN_DELAY_MS);
    expect(s.delayMs).toBeLessThanOrEqual(MAX_DELAY_MS);
    expect(arm(newReaction(5)).delayMs).toBe(s.delayMs);
    s = show(s, 10_000);
    expect(s).toMatchObject({ phase: 'go', goAt: 10_000 });
    s = tap(s, 10_243.4);
    expect(s).toMatchObject({ phase: 'result', lastMs: 243, rounds: 1, recent: [243] });
  });

  it('tapping before the change, or impossibly fast, is too soon and not counted', () => {
    const early = tap(arm(newReaction(1)), 500);
    expect(early.phase).toBe('early');
    expect(early.rounds).toBe(0);
    const guess = tap(show(arm(newReaction(1)), 1000), 1000 + ANTICIPATION_MS - 1);
    expect(guess.phase).toBe('early');
    expect(guess.lastMs).toBeNull();
    expect(tap(early, 600).phase).toBe('waiting');
  });

  it('drops the round in progress when cancelled (paused or hidden)', () => {
    expect(cancel(arm(newReaction(1))).phase).toBe('ready');
    expect(cancel(show(arm(newReaction(1)), 5)).phase).toBe('ready');
    const done = tap(show(arm(newReaction(1)), 0), 300);
    expect(cancel(done)).toBe(done);
  });

  it('averages the last five results', () => {
    let s = newReaction(2);
    for (const ms of [300, 200, 250, 350, 400, 150]) s = tap(show(tap(s, 0), 0), ms);
    expect(s.recent).toEqual([200, 250, 350, 400, 150]);
    expect(average(s)).toBe(270);
    expect(average(newReaction(1))).toBeNull();
  });
});

// ───────────── Scores and settings ─────────────

describe('best scores and the settings gate', () => {
  it('compares bests the right way for each game', () => {
    expect(isBetter('snake', 5, 4)).toBe(true);
    expect(isBetter('snake', 0, undefined)).toBe(false);
    expect(isBetter('memory', 12, 14)).toBe(true);
    expect(isBetter('memory', 14, 12)).toBe(false);
    expect(isBetter('reaction', 180, 200)).toBe(true);
    expect(parseBest({ snake: 4, merge: -1, reaction: 'x', other: 3 })).toEqual({ snake: 4 });
    expect(GAME_IDS.every((id) => GAMES[id].name.length > 0)).toBe(true);
  });

  it('original names: the merge puzzle is Plate Merge', () => {
    expect(GAMES.merge.name).toBe('Plate Merge');
    const src = readFileSync(join(ROOT, 'src/features/games/catalogue.ts'), 'utf8');
    expect(src).not.toMatch(/2048/);
  });

  it('"Play while resting" shows only while rest counts down and games are on', () => {
    const t = startTimer(1000, 90);
    expect(showPlayEntry(t, 2000, true)).toBe(true);
    expect(showPlayEntry(t, 2000, false)).toBe(false);
    expect(showPlayEntry(t, 1000 + 90_000, true)).toBe(false);
    expect(showPlayEntry(pauseTimer(t, 5000), 999_999, true)).toBe(true);
    expect(showPlayEntry(null, 2000, true)).toBe(false);
  });

  it('the countdown redraws once per displayed second, never while paused', () => {
    const t = startTimer(0, 60);
    expect(nextTickMs(t, 250, false)).toBe(754);
    expect(nextTickMs(t, 1000, false)).toBe(1004);
    expect(nextTickMs(pauseTimer(t, 100), 200, true)).toBeNull();
    expect(nextTickMs(t, 61_000, false)).toBeNull();
    expect(nextTickMs(t, 61_300, true)).toBe(704);
    expect(nextTickMs(null, 0, true)).toBeNull();
  });

  describe('with a database', () => {
    beforeEach(async () => {
      await freshDb();
    });

    it('the Workout settings switch turns the games off and on', () => {
      expect(getPreferences().progression.minigames).toBe(true);
      expect(gamesEnabled(getPreferences())).toBe(true);
      updatePreferences({ progression: { ...getPreferences().progression, minigames: false } });
      expect(gamesEnabled(getPreferences())).toBe(false);
      // Other progression switches are untouched.
      expect(getPreferences().progression.levels).toBe(true);
      updatePreferences({ progression: { ...getPreferences().progression, minigames: true } });
      expect(gamesEnabled(getPreferences())).toBe(true);
      expect(gamesEnabled(undefined)).toBe(true);
    });
  });
});

// ───────────── Store: pause, resume, memory only ─────────────

describe('games store', () => {
  const g = () => useGames.getState();

  beforeEach(async () => {
    await freshDb();
    __resetGamesForTests();
  });

  it('keeps each game in memory when switching games or leaving the screen', () => {
    g().choose('snake');
    expect(g().current).toBe('snake');
    g().snakeTurn('up');
    g().snakeTick();
    g().snakeTick();
    const snake = g().snake;
    expect(snake?.steps).toBe(2);
    g().choose('merge');
    expect(g().paused).toBe(true); // Snake paused when it went out of view
    g().mergeMove('left');
    g().mergeMove('up');
    const merge = g().merge;
    g().choose(null);
    g().choose('snake');
    expect(g().snake).toBe(snake);
    expect(g().merge).toBe(merge);
    expect(inProgress(g(), 'snake')).toBe(true);
    g().snakeTick();
    expect(g().snake).toBe(snake); // still paused
    g().resume();
    g().snakeTick();
    expect(g().snake?.steps).toBe(3);
  });

  it('pause stops Snake; a direction resumes it', () => {
    g().choose('snake');
    g().snakeTurn('down');
    g().pause();
    expect(g().paused).toBe(true);
    const before = g().snake;
    g().snakeTick();
    expect(g().snake).toBe(before);
    g().snakeTurn('left');
    expect(g().paused).toBe(false);
  });

  it('suspend drops a reaction round and settles a missed memory pair', () => {
    g().choose('reaction');
    g().reactionTap(0);
    expect(g().reaction?.phase).toBe('waiting');
    g().choose('memory');
    expect(g().reaction?.phase).toBe('ready');
    const m = g().memory!;
    g().memoryFlip(0);
    g().memoryFlip(m.cards.findIndex((c) => c.face !== m.cards[0].face));
    expect(g().memory?.pending).toBe(true);
    g().suspend();
    expect(g().memory?.pending).toBe(false);
  });

  it('writes a best score only when it improves', () => {
    const row = () => db().get<{ value: string; updated_at: number }>('SELECT value, updated_at FROM kv WHERE key = ?', [BEST_KEY]);
    g().choose('snake');
    expect(row()).toBeUndefined();
    // Food straight ahead, then the wall.
    const s0 = g().snake!;
    useGames.setState({ snake: { ...s0, food: { x: s0.snake[0].x + 1, y: s0.snake[0].y } } });
    g().snakeTurn('right');
    g().snakeTick();
    expect(g().snake!.score).toBe(1);
    // The next food lands anywhere free (the seed is random): move it off the row, so nothing
    // else is eaten on the way to the wall (it sometimes was, and the best became 2).
    const s1 = g().snake!;
    const head = s1.snake[0];
    useGames.setState({ snake: { ...s1, food: { x: head.x, y: head.y > 0 ? head.y - 1 : head.y + 1 } } });
    for (let i = 0; i < 20 && !g().snake!.over; i++) g().snakeTick();
    expect(g().snake!.over).toBe(true);
    expect(kvGet(BEST_KEY, {})).toEqual({ snake: 1 });
    expect(g().newBest).toBe('snake');
    const first = row()!;
    // A worse game: no write.
    g().newGame('snake', 5);
    g().snakeTurn('up');
    for (let i = 0; i < 20 && !g().snake!.over; i++) g().snakeTick();
    expect(g().snake!.score).toBe(0);
    expect(row()).toEqual(first);
    // Fresh start (best read from kv once).
    __resetGamesForTests();
    g().loadBest();
    expect(g().best.snake).toBe(1);
    g().clearBest();
    expect(kvGet(BEST_KEY, null)).toEqual({});
  });
});

// ───────────── Independence from the timer and the workout ─────────────

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

describe('games never touch the rest timer or the workout draft', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date('2026-12-08T10:00:00Z') });
    vi.stubGlobal('localStorage', memoryStorage());
    await freshDb();
    __resetGamesForTests();
    useWorkout.setState({ draft: null, undoStack: [], meta: { mode: 'live', lastAction: null } });
    useRestTimer.setState({ timer: null });
  });
  afterEach(() => {
    useRestTimer.getState().skip();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('a whole session of play leaves the timer, the draft and their saved copies alone, and the timer keeps counting', () => {
    useWorkout.getState().startEmpty('Push');
    useRestTimer.getState().start(120, { label: 'Bench Press', reason: 'Next: Bench Press · Set 2' });
    const timer = useRestTimer.getState().timer;
    const draft = useWorkout.getState().draft;
    const kvRow = (k: string) => db().get<{ value: string; updated_at: number }>('SELECT value, updated_at FROM kv WHERE key = ?', [k]);
    const savedTimer = kvRow('rest_timer');
    const savedDraft = kvRow('active_workout');
    const lsTimer = localStorage.getItem('forge.rest_timer.v1');
    const lsDraft = localStorage.getItem('forge.active_workout.v1');
    expect(savedTimer && savedDraft && lsTimer && lsDraft).toBeTruthy();
    let timerChanges = 0;
    let draftChanges = 0;
    const offT = useRestTimer.subscribe(() => timerChanges++);
    const offW = useWorkout.subscribe(() => draftChanges++);

    const g = useGames.getState;
    const start = Date.now();
    g().choose('snake');
    g().snakeTurn('up');
    for (let i = 0; i < 200; i++) {
      if (i % 7 === 0) g().snakeTurn((['left', 'down', 'right', 'up'] as const)[(i / 7) % 4]);
      g().snakeTick();
      vi.advanceTimersByTime(100);
      if (g().snake!.over) g().newGame('snake', i);
    }
    g().pause();
    vi.advanceTimersByTime(5_000); // paused game: the rest still counts down
    g().choose('merge');
    for (let i = 0; i < 120; i++) g().mergeMove((['left', 'up', 'right', 'down'] as const)[i % 4]);
    g().choose('memory');
    for (let i = 0; i < 40; i++) g().memoryFlip(i % 16);
    g().choose('reaction');
    for (let i = 0; i < 20; i++) {
      g().reactionTap(i * 1000);
      g().reactionShow(i * 1000 + 400);
      g().reactionTap(i * 1000 + 650);
    }
    g().suspend();
    g().choose(null);

    offT();
    offW();
    expect(timerChanges).toBe(0);
    expect(draftChanges).toBe(0);
    expect(useRestTimer.getState().timer).toBe(timer);
    expect(useWorkout.getState().draft).toBe(draft);
    expect(kvRow('rest_timer')).toEqual(savedTimer);
    expect(kvRow('active_workout')).toEqual(savedDraft);
    expect(localStorage.getItem('forge.rest_timer.v1')).toBe(lsTimer);
    expect(localStorage.getItem('forge.active_workout.v1')).toBe(lsDraft);
    // Timestamp-based: 25 s of play (20 s running, 5 s paused) took 25 s off the rest.
    const elapsed = Date.now() - start;
    expect(elapsed).toBe(25_000);
    expect(remainingMs(timer!, Date.now())).toBe(120_000 - elapsed);
  });

  it('game code does not import the timer or workout stores (the rest bar only reads the timer and offers its buttons)', () => {
    const dir = join(ROOT, 'src/features/games');
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else files.push(p);
      }
    };
    walk(dir);
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/@\/state\/workout/);
      expect(src, f).not.toMatch(/@\/core\/progression/); // no XP, levels or achievements from games
      if (!f.endsWith('GameRestBar.tsx')) expect(src, f).not.toMatch(/@\/state\/timer/);
    }
    // The route reads whether a workout exists (to go back to it) and never changes it.
    const route = readFileSync(join(ROOT, 'src/app/workout/games.tsx'), 'utf8');
    expect(route).not.toMatch(/useWorkout\.getState|useRestTimer/);
    // The workout screen loads only the tiny gate module, not the games.
    const panel = readFileSync(join(ROOT, 'src/features/workout/RestTimerPanel.tsx'), 'utf8');
    expect(panel.match(/@\/features\/games\/[\w/]+/g)).toEqual(['@/features/games/gate']);
  });
});

// ───────────── Colours on every look ─────────────

describe('game colours follow every look', () => {
  it('plate labels are readable (4.5:1) on every theme, and memory pictures keep 3:1', () => {
    for (const id of THEME_IDS) {
      const c = palette(id, 'theme');
      for (let level = 0; level <= 13; level++) {
        const k = plateColors(c, level);
        expect(contrastRatio(k.fg, k.bg), `${id} level ${level}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const bg of [c.surface, matchedCardBg(c)])
        for (const f of MEMORY_FACES) expect(contrastRatio(faceColor(c, f, bg), bg), `${id} ${f}`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(labelOn(c, c.accent), c.accent)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
