/**
 * Shape-checked readers for JSON columns (`*_json`).
 *
 * A stored value can have the wrong shape: a backup or synced row from a damaged or hand-edited
 * file, or a newer version that stores more. `parseJson<string[]>(…)` only casts, so a value like
 * `"abc"` used to reach code that called `.filter` or `.join` on it and blanked whole screens
 * (AW-1). These readers check the shape and fall back to the given default, so a bad value costs
 * one setting, never a screen. They never throw.
 *
 * Objects read here are plain copies without `__proto__`, `constructor` or `prototype` keys.
 */

/** Keys that must never be copied from untrusted JSON onto an object. */
export const UNSAFE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** Deepest nesting a stored JSON value may have (Forge's own values nest 3–4 levels). */
export const MAX_JSON_DEPTH = 32;

const NOT_JSON = Symbol('not-json');

/** Parses a column value; NOT_JSON when it isn't a JSON string. */
function parse(s: unknown): unknown {
  if (typeof s !== 'string' || !s) return NOT_JSON;
  try {
    return JSON.parse(s) as unknown;
  } catch {
    return NOT_JSON;
  }
}

export const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Nesting depth of a parsed JSON value (iterative, so a hostile value can't overflow the stack). */
export function jsonDepth(value: unknown, limit = MAX_JSON_DEPTH + 1): number {
  let max = 0;
  const stack: [unknown, number][] = [[value, 0]];
  while (stack.length) {
    const [v, d] = stack.pop()!;
    if (d > max) max = d;
    if (max >= limit) return max;
    if (v && typeof v === 'object') for (const child of Array.isArray(v) ? v : Object.values(v)) if (child && typeof child === 'object') stack.push([child, d + 1]);
  }
  return max;
}

/** A copy of a parsed value with unsafe keys removed at every level (iterative). */
export function withoutUnsafeKeys<T>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  const clean = (v: unknown): unknown => {
    if (!v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(clean);
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (!UNSAFE_KEYS.has(k)) out[k] = clean(x);
    return out;
  };
  return jsonDepth(value) > MAX_JSON_DEPTH ? value : (clean(value) as T);
}

/** Whether a parsed value contains an unsafe key anywhere. */
export function hasUnsafeKeys(value: unknown): boolean {
  const stack: unknown[] = [value];
  let seen = 0;
  while (stack.length && seen++ < 100_000) {
    const v = stack.pop();
    if (!v || typeof v !== 'object') continue;
    if (Array.isArray(v)) stack.push(...v);
    else
      for (const [k, x] of Object.entries(v)) {
        if (UNSAFE_KEYS.has(k)) return true;
        stack.push(x);
      }
  }
  return false;
}

/** Any JSON value, or the fallback when the column isn't valid JSON or nests too deeply. */
export function jsonValue<T>(s: unknown, fallback: T): unknown | T {
  const v = parse(s);
  if (v === NOT_JSON || jsonDepth(v) > MAX_JSON_DEPTH) return fallback;
  return withoutUnsafeKeys(v);
}

/** A plain object (unsafe keys removed), or the fallback. */
export function jsonObject<T extends Record<string, unknown>>(s: unknown, fallback: T): Partial<T> | T {
  const v = jsonValue(s, NOT_JSON);
  return isPlainObject(v) ? (v as Partial<T>) : fallback;
}

/** A plain object, or null when the column is empty or not an object. */
export function jsonObjectOrNull<T extends Record<string, unknown>>(s: unknown): Partial<T> | null {
  const v = jsonValue(s, null);
  return isPlainObject(v) ? (v as Partial<T>) : null;
}

/** An array, or the fallback when the column isn't one. */
export function jsonArray(s: unknown, fallback: unknown[] = []): unknown[] {
  const v = jsonValue(s, NOT_JSON);
  return Array.isArray(v) ? v : fallback;
}

/** An array of strings: non-strings are dropped. The fallback when the column isn't an array. */
export function jsonStrings<T extends string = string>(s: unknown, fallback: T[] = [], opts: { allowed?: readonly string[]; max?: number } = {}): T[] {
  const v = jsonValue(s, NOT_JSON);
  if (!Array.isArray(v)) return fallback;
  const out = v.filter((x): x is T => typeof x === 'string' && (!opts.allowed || opts.allowed.includes(x)));
  return opts.max != null ? out.slice(0, opts.max) : out;
}

/** An array of finite numbers within [min, max] (integers when `int`): others are dropped. */
export function jsonNumbers(s: unknown, fallback: number[] = [], opts: { min?: number; max?: number; int?: boolean } = {}): number[] {
  const v = jsonValue(s, NOT_JSON);
  if (!Array.isArray(v)) return fallback;
  const { min = -Infinity, max = Infinity, int = false } = opts;
  return v.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max && (!int || Number.isInteger(x)));
}

/** An object whose values are all strings (others dropped), or the fallback. */
export function jsonStringRecord(s: unknown, fallback: Record<string, string> = {}): Record<string, string> {
  const v = jsonValue(s, NOT_JSON);
  if (!isPlainObject(v)) return fallback;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v)) if (typeof x === 'string') out[k] = x;
  return out;
}

/** A finite number from a column, or the fallback (NaN, "abc", null and Infinity fall back). */
export function finiteOr(v: unknown, fallback: number, bounds: { min?: number; max?: number } = {}): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  if ((bounds.min != null && n < bounds.min) || (bounds.max != null && n > bounds.max)) return fallback;
  return n;
}

/** A finite number or null. */
export function finiteOrNull(v: unknown, bounds: { min?: number; max?: number } = {}): number | null {
  const n = finiteOr(v, NaN, bounds);
  return Number.isNaN(n) ? null : n;
}

/** One of the allowed strings, or the fallback. */
export function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** One of the allowed strings, or null. */
export function oneOfOrNull<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

/** A string, or null for anything else. */
export const stringOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
