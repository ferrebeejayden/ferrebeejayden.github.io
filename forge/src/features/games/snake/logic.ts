/**
 * Snake: pure game rules. The board is `w × h` cells; the snake moves one cell per step, grows
 * by one when it eats, and the game ends when the head leaves the board or runs into the body.
 * Food is placed with the seeded RNG kept in the state, so a seed plus the same turns always
 * plays out the same way. The screen calls `step` on a timer only while the game is visible
 * and not paused; nothing here knows about time, the rest timer or the workout.
 */
import type { Dir } from '../input';
import { randomInt } from '../rng';

export type { Dir };
export interface Point {
  x: number;
  y: number;
}

export interface SnakeState {
  w: number;
  h: number;
  /** Head first. */
  snake: Point[];
  /** Direction of the last step. */
  dir: Dir;
  /** Turns waiting for the next steps (at most two, so a quick double turn isn't lost). */
  queue: Dir[];
  /** Null once the board is full (won). */
  food: Point | null;
  score: number;
  /** The first turn starts the game, so it never runs before the player is ready. */
  started: boolean;
  over: boolean;
  won: boolean;
  steps: number;
  rng: number;
}

export const SNAKE_SIZE = 15;
const START_LENGTH = 3;
const QUEUE_MAX = 2;

const DELTA: Record<Dir, Point> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };

/** Food goes on a random free cell (null when there is none: the snake fills the board). */
export function placeFood(snake: readonly Point[], w: number, h: number, rng: number): [food: Point | null, rng: number] {
  const taken = new Set(snake.map((p) => p.y * w + p.x));
  const free = w * h - taken.size;
  if (free <= 0) return [null, rng];
  const [k, next] = randomInt(rng, free);
  let seen = 0;
  for (let i = 0; i < w * h; i++) {
    if (taken.has(i)) continue;
    if (seen === k) return [{ x: i % w, y: Math.floor(i / w) }, next];
    seen++;
  }
  return [null, next];
}

export function newSnake(seed: number, w = SNAKE_SIZE, h = SNAKE_SIZE): SnakeState {
  const y = Math.floor(h / 2);
  const x = Math.floor(w / 3);
  const snake = Array.from({ length: START_LENGTH }, (_, i) => ({ x: x - i, y }));
  const [food, rng] = placeFood(snake, w, h, seed | 0);
  return { w, h, snake, dir: 'right', queue: [], food, score: 0, started: false, over: false, won: false, steps: 0, rng };
}

/**
 * Queues a turn. Reversing into the body and repeating the current heading are ignored; the
 * check is against the last queued direction, so "up then left" within one step both count.
 */
export function turn(s: SnakeState, d: Dir): SnakeState {
  if (s.over) return s;
  const last = s.queue.length ? s.queue[s.queue.length - 1] : s.dir;
  if (!s.started) {
    // The first press only starts the game when it isn't straight back into the body.
    if (d === OPPOSITE[s.dir]) return s;
    return { ...s, started: true, queue: d === s.dir ? [] : [d] };
  }
  if (d === last || d === OPPOSITE[last] || s.queue.length >= QUEUE_MAX) return s;
  return { ...s, queue: [...s.queue, d] };
}

/** One step: move, eat (grow, score, new food) or end the game on a wall or the body. */
export function step(s: SnakeState): SnakeState {
  if (!s.started || s.over) return s;
  const [dir, ...queue] = s.queue.length ? s.queue : [s.dir];
  const d = DELTA[dir];
  const head = s.snake[0];
  const next = { x: head.x + d.x, y: head.y + d.y };
  const out = next.x < 0 || next.y < 0 || next.x >= s.w || next.y >= s.h;
  const eats = !!s.food && next.x === s.food.x && next.y === s.food.y;
  // The tail moves out of the way this step unless the snake grows, so the head may enter it.
  const body = eats ? s.snake : s.snake.slice(0, -1);
  const bites = body.some((p) => p.x === next.x && p.y === next.y);
  if (out || bites) return { ...s, dir, queue, over: true, steps: s.steps + 1 };
  const snake = [next, ...body];
  if (!eats) return { ...s, snake, dir, queue, steps: s.steps + 1 };
  const [food, rng] = placeFood(snake, s.w, s.h, s.rng);
  const won = !food;
  return { ...s, snake, dir, queue, food, rng, score: s.score + 1, won, over: won, steps: s.steps + 1 };
}

/** Step interval: starts relaxed and speeds up as the snake grows. */
export function tickMs(score: number): number {
  return Math.max(85, 165 - score * 4);
}
