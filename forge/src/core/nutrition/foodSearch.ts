/**
 * Pure, allocation-light food search/ranking tuned for USDA-style names
 * ("Chicken, breast, meat only, cooked, roasted"). No React Native imports.
 *
 * Matching: the query and names are tokenised (lowercase, accents/punctuation stripped,
 * simple plural stemming). Every query token must match a name token — as a prefix
 * ("chick" → "chicken") or, for tokens of 4+ letters, as the tail of a compound word
 * ("berry" → "strawberry"). Numbers must match exactly unless they are the last token
 * being typed ("2% milk" does not match "3.25% milkfat").
 *
 * Ranking (strongest first): exact name > name starts with the query (any word order) >
 * the first comma segment — the USDA "head", skipping pure group labels such as
 * "Cereals," / "Nuts," / "Fish," — is fully matched > number of query tokens in that
 * segment > boosted (popular) > recent > shorter name.
 */

export interface FoodSearchOptions {
  /** Max results (default 50). */
  limit?: number;
  /** Ids to rank up (e.g. popular foods). Earlier entries in the Set rank slightly higher. */
  boostIds?: ReadonlySet<string>;
  /** Recently logged ids, most recent first. */
  recentIds?: readonly string[];
}

const DEFAULT_LIMIT = 50;

const STOP_WORDS = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'with', 'in']);

/**
 * Leading USDA group labels that precede the actual food ("Cereals, oats, ...",
 * "Nuts, almonds", "Fish, salmon, ..."). Names starting with one are also matched as if
 * the label were absent. Only labels that do not change what the food is belong here
 * ("Oil, avocado" or "Soup, chicken" must not rank as avocado / chicken).
 * Compared against the tokenised (stemmed) first segment.
 */
const GROUP_LABELS = new Set([
  'alcoholic beverage',
  'beverage',
  'candy',
  'cereal',
  'cereal ready to eat',
  'cheese',
  'crustacean',
  'fish',
  'game meat',
  'leavening agent',
  'mollusk',
  'nut',
  'salad dressing',
  'seed',
  'spice',
  'sweetener',
]);

/** Simple English plural stemming, applied identically to names and queries. */
export function stemToken(t: string): string {
  const n = t.length;
  if (n <= 3 || t.charCodeAt(n - 1) !== 115 /* s */) return t;
  if (n > 4 && t.endsWith('ies')) return t.slice(0, -3) + 'y'; // berries → berry
  if (t.endsWith('sses') || t.endsWith('ches') || t.endsWith('shes') || t.endsWith('xes')) {
    return t.slice(0, -2); // glasses → glass, peaches → peach
  }
  if (t.endsWith('oes')) return t.slice(0, -2); // tomatoes → tomato
  if (t.endsWith('ss') || t.endsWith('us')) return t; // swiss, asparagus, hummus
  return t.slice(0, -1); // eggs → egg
}

// eslint-disable-next-line no-control-regex
const NON_ASCII = /[^\u0000-\u007f]/;
const APOSTROPHES = /['’]/g;

function normalizeText(text: string): string {
  let s = text;
  if (NON_ASCII.test(s)) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return s.toLowerCase().replace(APOSTROPHES, '');
}

const isAlnum = (c: number) => (c >= 97 && c <= 122) || (c >= 48 && c <= 57);

/** Lowercase, strip accents and apostrophes, split on anything non-alphanumeric, stem. */
export function tokenizeFoodText(text: string): string[] {
  const s = normalizeText(text);
  const out: string[] = [];
  let start = -1;
  for (let i = 0; i <= s.length; i++) {
    const alnum = i < s.length && isAlnum(s.charCodeAt(i));
    if (alnum) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      out.push(stemToken(s.slice(start, i)));
      start = -1;
    }
  }
  return out;
}

interface Prepared {
  name: string;
  /** ' tok1 tok2 … ' for fast whole/prefix/suffix checks. */
  joined: string;
  tokens: string[];
  normalized: string;
  /** First top-level comma segment, without parenthesised words. */
  head: string[];
  /** When the name starts with a group label: tokens/head without it. */
  altTokens?: string[];
  altNormalized?: string;
  altHead?: string[];
}

/** Single pass: tokens plus, per token, its top-level comma segment and paren depth. */
function prepare(name: string): Prepared {
  const s = normalizeText(name);
  const tokens: string[] = [];
  const head: string[] = [];
  const second: string[] = [];
  let firstLen = 0;
  let depth = 0;
  let seg = 0;
  let start = -1;
  for (let i = 0; i <= s.length; i++) {
    const c = i < s.length ? s.charCodeAt(i) : 32;
    if (isAlnum(c)) {
      if (start < 0) start = i;
      continue;
    }
    if (start >= 0) {
      const tok = stemToken(s.slice(start, i));
      tokens.push(tok);
      if (seg === 0) {
        firstLen++;
        if (depth === 0) head.push(tok);
      } else if (seg === 1 && depth === 0) second.push(tok);
      start = -1;
    }
    if (c === 40 /* ( */) depth++;
    else if (c === 41 /* ) */) depth = depth > 0 ? depth - 1 : 0;
    else if (c === 44 /* , */ && depth === 0) seg++;
  }
  const normalized = tokens.join(' ');
  const p: Prepared = { name, joined: ' ' + normalized + ' ', tokens, normalized, head };
  if (seg > 0 && second.length && GROUP_LABELS.has(head.join(' '))) {
    p.altTokens = tokens.slice(firstLen);
    p.altNormalized = p.altTokens.join(' ');
    p.altHead = second;
  }
  return p;
}

const prepCache = new WeakMap<object, Prepared>();

function prepared(item: { name: string }): Prepared {
  let p = prepCache.get(item);
  if (!p || p.name !== item.name) {
    p = prepare(item.name);
    prepCache.set(item, p);
  }
  return p;
}

interface QueryToken {
  t: string;
  /** Prefix / compound-tail matches allowed (false for numbers that are not last). */
  partial: boolean;
}

/** 0 = no match, 1 = partial (prefix / compound tail), 2 = whole token. */
function tokenMatch(joined: string, q: QueryToken): 0 | 1 | 2 {
  if (joined.includes(' ' + q.t + ' ')) return 2;
  if (!q.partial) return 0;
  if (joined.includes(' ' + q.t)) return 1;
  if (q.t.length >= 4 && joined.includes(q.t + ' ')) return 1;
  return 0;
}

/** How well the first q.length name tokens are the query tokens (any order): 0..1050. */
function startsScore(tokens: readonly string[], q: readonly QueryToken[]): number {
  const k = q.length;
  if (tokens.length < k) return 0;
  let credit = 0;
  let ordered = true;
  for (let i = 0; i < k; i++) {
    const { t, partial } = q[i];
    let best = 0;
    for (let j = 0; j < k; j++) {
      if (tokens[j] === t) {
        best = 1;
        break;
      }
      if (partial && i === k - 1 && best === 0 && tokens[j].startsWith(t)) best = 0.6;
    }
    credit += best;
    if (tokens[i] !== t && !(partial && i === k - 1 && tokens[i].startsWith(t))) ordered = false;
  }
  return (credit / k) * 1000 + (ordered && credit === k ? 50 : 0);
}

/** Head-segment coverage (every head word matched by the query) plus query words in it. */
function headScore(head: readonly string[], q: readonly QueryToken[]): number {
  if (!head.length) return 0;
  let covered = 2; // 2 = every head word equals a query word, 1 = some only by prefix
  for (const ht of head) {
    let m = 0;
    for (let i = 0; i < q.length; i++) {
      if (q[i].t === ht) {
        m = 2;
        break;
      }
      if (q[i].partial && i === q.length - 1 && ht.startsWith(q[i].t)) m = 1;
    }
    if (m < covered) covered = m;
    if (covered === 0) break;
  }
  let inHead = 0;
  for (const { t, partial } of q) {
    for (const ht of head) {
      if (ht === t || (partial && ht.startsWith(t))) {
        inHead++;
        break;
      }
    }
  }
  return (covered === 2 ? 400 : covered === 1 ? 250 : 0) + inHead * 40;
}

const boostRankCache = new WeakMap<ReadonlySet<string>, Map<string, number>>();

function boostRanks(ids: ReadonlySet<string>): Map<string, number> {
  let m = boostRankCache.get(ids);
  if (!m || m.size !== ids.size) {
    m = new Map();
    let i = 0;
    for (const id of ids) m.set(id, i++);
    boostRankCache.set(ids, m);
  }
  return m;
}

/** Normalised query tokens (stop words dropped unless that leaves nothing, de-duplicated). */
export function queryTokens(query: string): string[] {
  const all = tokenizeFoodText(query);
  const kept = all.filter((t) => !STOP_WORDS.has(t));
  return [...new Set(kept.length ? kept : all)];
}

const NUMERIC = /^[0-9]+$/;

/**
 * Ranks `items` against `query`. Returns [] for an empty query (callers show popular or
 * recent foods themselves). Deterministic for equal scores (shorter name, then
 * alphabetical, then id).
 */
export function searchFoods<T extends { id: string; name: string }>(items: readonly T[], query: string, opts: FoodSearchOptions = {}): T[] {
  return rankFoods(items, query, opts).map((s) => s.item);
}

/** `searchFoods` with each item's score (higher is better), best first, at most `limit`. */
export function rankFoods<T extends { id: string; name: string }>(items: readonly T[], query: string, opts: FoodSearchOptions = {}): { item: T; score: number }[] {
  const limit = opts.limit ?? DEFAULT_LIMIT;
  const words = queryTokens(query);
  if (!words.length || limit <= 0) return [];
  const q: QueryToken[] = words.map((t, i) => ({ t, partial: i === words.length - 1 || !NUMERIC.test(t) }));
  const qNorm = words.join(' ');

  const boostSize = opts.boostIds?.size ?? 0;
  const boost = boostSize ? boostRanks(opts.boostIds!) : undefined;
  let recent: Map<string, number> | undefined;
  if (opts.recentIds?.length) {
    recent = new Map();
    opts.recentIds.forEach((id, i) => {
      if (!recent!.has(id)) recent!.set(id, i);
    });
  }
  const recentSpan = Math.max(1, (opts.recentIds?.length ?? 1) - 1);

  const scored: { item: T; score: number }[] = [];
  outer: for (const item of items) {
    const p = prepared(item);
    let exactWords = 0;
    for (const qt of q) {
      const m = tokenMatch(p.joined, qt);
      if (m === 0) continue outer;
      if (m === 2) exactWords++;
    }

    let score = exactWords * 20;
    if (p.normalized === qNorm) score += 10000;
    else if (p.altNormalized === qNorm) score += 5000;

    let starts = startsScore(p.tokens, q);
    let head = headScore(p.head, q);
    if (p.altTokens && p.altHead) {
      starts = Math.max(starts, startsScore(p.altTokens, q));
      head = Math.max(head, headScore(p.altHead, q));
    }
    score += starts + head;

    if (boost) {
      const r = boost.get(item.id);
      if (r !== undefined) score += 300 - (100 * r) / boostSize;
    }
    if (recent) {
      const r = recent.get(item.id);
      // Recently logged foods first: above popular staples (≤ 300) at equal text relevance.
      if (r !== undefined) score += 400 - (150 * r) / recentSpan;
    }
    score -= item.name.length * 0.5;
    scored.push({ item, score });
  }

  scored.sort(compareRanked);
  return scored.length > limit ? scored.slice(0, limit) : scored;
}

/** Same order as the result list: higher score, then shorter name, then name, then id. */
export function compareRanked<T extends { id: string; name: string }>(a: { item: T; score: number }, b: { item: T; score: number }): number {
  return b.score - a.score || a.item.name.length - b.item.name.length || (a.item.name < b.item.name ? -1 : a.item.name > b.item.name ? 1 : 0) || (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0);
}

const vocabCache = new WeakMap<object, Map<string, number>>();

/**
 * Every word used in the items' names (as search tokens) with how many names use it, cached
 * per list: the vocabulary typo correction picks from.
 */
export function foodVocabulary(items: readonly { name: string }[]): Map<string, number> {
  let v = vocabCache.get(items);
  if (v) return v;
  v = new Map();
  for (const it of items) for (const t of new Set(prepared(it).tokens)) v.set(t, (v.get(t) ?? 0) + 1);
  vocabCache.set(items, v);
  return v;
}
