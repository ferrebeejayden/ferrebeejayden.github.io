/**
 * Small seedable random number generator for the rest-time games (mulberry32). The state is a
 * single 32-bit integer kept inside each game's state, so a game is a pure function of its
 * seed and the moves made: the same seed and moves always give the same board (unit tests rely
 * on this). Not for anything security related.
 */

/** Next value in [0, 1) and the next state. */
export function nextRandom(state: number): [value: number, next: number] {
  const next = (state + 0x6d2b79f5) | 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

/** Integer in [0, n) and the next state. */
export function randomInt(state: number, n: number): [value: number, next: number] {
  const [v, next] = nextRandom(state);
  return [Math.min(n - 1, Math.floor(v * n)), next];
}

/** Fisher–Yates shuffle (returns a new array) and the next state. */
export function shuffle<T>(items: readonly T[], state: number): [out: T[], next: number] {
  const out = items.slice();
  let s = state;
  for (let i = out.length - 1; i > 0; i--) {
    const [j, n] = randomInt(s, i + 1);
    s = n;
    [out[i], out[j]] = [out[j], out[i]];
  }
  return [out, s];
}

/** A seed for a new game when the caller doesn't pass one (time and Math.random mixed). */
export function freshSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) | 0;
}
