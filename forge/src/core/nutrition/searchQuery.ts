/**
 * Food search query helpers (audit NU-1, NU-2). Pure TypeScript, no React Native imports.
 *
 *  - `parseAmountQuery`: "2 eggs", "150g chicken", "chicken breast 200 g", "½ cup oats" → the
 *    amount and the words to search for. "2% milk" and "7 up" stay as they are.
 *  - `applyAliases`: everyday, British and shorthand words mapped to the wording the bundled
 *    USDA names use ("yoghurt" → "yogurt", "pb" → "peanut butter", "mince" → "ground"). Every
 *    target was checked against the bundled foods; an alias only changes what is searched for,
 *    it never adds a food.
 *  - `editDistance` / `correctTokens`: typo tolerance against the words that actually occur in
 *    the food names ("chiken brest" → "chicken breast").
 */
import { compareRanked, foodVocabulary, queryTokens, rankFoods, stemToken, type FoodSearchOptions } from './foodSearch';

// ───────────────────────── Amounts ─────────────────────────

/** Units a typed amount can carry. Count words ("2 eggs") have no unit. */
export type AmountUnit = 'g' | 'oz' | 'ml' | 'fl oz' | 'cup' | 'tbsp' | 'tsp' | 'slice' | 'piece' | 'serving' | 'scoop';

export interface QueryAmount {
  quantity: number;
  /** null = a plain count ("2 eggs", "3 bananas"). */
  unit: AmountUnit | null;
  /** The amount as typed, tidied ("150 g", "2"). */
  label: string;
}

const UNIT_WORDS: [RegExp, AmountUnit, number][] = [
  [/^(g|gr|grams?|grammes?)$/, 'g', 1],
  [/^(kg|kgs|kilos?|kilograms?|kilogrammes?)$/, 'g', 1000],
  [/^(oz|ounces?)$/, 'oz', 1],
  [/^(lb|lbs|pounds?)$/, 'oz', 16],
  [/^(ml|mls|millilit(?:er|re)s?)$/, 'ml', 1],
  [/^(l|lit(?:er|re)s?)$/, 'ml', 1000],
  [/^(fl ?oz|fluid ounces?)$/, 'fl oz', 1],
  [/^(cups?)$/, 'cup', 1],
  [/^(tbsps?|tbs|tablespoons?)$/, 'tbsp', 1],
  [/^(tsps?|teaspoons?)$/, 'tsp', 1],
  [/^(slices?)$/, 'slice', 1],
  [/^(pieces?|pcs?)$/, 'piece', 1],
  [/^(servings?|portions?)$/, 'serving', 1],
  [/^(scoops?)$/, 'scoop', 1],
];
const UNIT_PATTERN =
  'fl ?oz|fluid ounces?|kilogrammes?|kilograms?|kilos?|kgs?|grammes?|grams?|gr|g|ounces?|oz|pounds?|lbs?|millilit(?:er|re)s?|mls?|lit(?:er|re)s?|l|cups?|tbsps?|tbs|tablespoons?|tsps?|teaspoons?|slices?|pieces?|pcs?|servings?|portions?|scoops?';
const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const NUMBER = '(\\d+(?:[.,]\\d+)?(?:\\s+\\d+\\/\\d+)?|\\d+\\/\\d+|[½¼¾⅓⅔⅛]|half(?:\\s+an?)?)';
// "150g chicken", "2 eggs", "1 cup of rice", "½ cup oats"; the number must not be glued to a
// letter or a percent sign ("7up", "2% milk").
const LEADING = new RegExp(`^${NUMBER}(?:\\s*(${UNIT_PATTERN})\\b\\.?)?(?![\\d%a-z])\\s*(?:x\\s+)?(?:of\\s+)?(.*[a-z].*)$`, 'i');
// "chicken breast 150 g" (a trailing amount needs a unit: "chicken 2" is more likely a name).
const TRAILING = new RegExp(`^(.*[a-z].*?)\\s+${NUMBER}\\s*(${UNIT_PATTERN})\\.?$`, 'i');

function parseNumber(s: string): number {
  const t = s.trim().toLowerCase();
  if (t.startsWith('half')) return 0.5;
  if (FRACTIONS[t]) return FRACTIONS[t];
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(t);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = /^(\d+)\/(\d+)$/.exec(t);
  if (frac) return Number(frac[2]) > 0 ? Number(frac[1]) / Number(frac[2]) : NaN;
  return Number(t.replace(',', '.'));
}

function unitFor(word: string | undefined): { unit: AmountUnit; factor: number } | null {
  if (!word) return null;
  const w = word.toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ');
  for (const [re, unit, factor] of UNIT_WORDS) if (re.test(w)) return { unit, factor };
  return null;
}

const round = (v: number) => Math.round(v * 100) / 100;

function amountLabel(quantity: number, unit: AmountUnit | null): string {
  const q = String(round(quantity));
  if (!unit) return q;
  if (unit === 'slice' || unit === 'piece' || unit === 'serving' || unit === 'scoop' || unit === 'cup') return `${q} ${unit}${quantity === 1 ? '' : 's'}`;
  return `${q} ${unit}`;
}

/**
 * Splits an amount off a search query. Returns null when there is none, or when the number is
 * part of the food's name in a way the caller should check (see `smartSearchFoods`).
 */
export function parseAmountQuery(query: string): { amount: QueryAmount; text: string } | null {
  const q = query.trim().replace(/\s+/g, ' ');
  if (!q) return null;
  let m = LEADING.exec(q);
  let num: string | undefined;
  let unitWord: string | undefined;
  let text: string | undefined;
  if (m) [, num, unitWord, text] = m;
  else {
    m = TRAILING.exec(q);
    if (!m) return null;
    [, text, num, unitWord] = m;
  }
  const n = parseNumber(num ?? '');
  if (!Number.isFinite(n) || n <= 0 || n > 10000) return null;
  const u = unitFor(unitWord);
  if (unitWord && !u) return null;
  const words = (text ?? '').trim();
  // At least one real word is left to search for ("7 up" stays a name).
  if (!/[a-z]{3}/i.test(words)) return null;
  const quantity = round(n * (u?.factor ?? 1));
  return { amount: { quantity, unit: u?.unit ?? null, label: amountLabel(quantity, u?.unit ?? null) }, text: words };
}

// ───────────────────────── Aliases ─────────────────────────

/**
 * Words people type → the words the bundled names use. Multi-word keys first (longest match
 * wins). Targets are only words that occur in the bundled food names.
 */
export const FOOD_ALIASES: Readonly<Record<string, string>> = {
  // Shorthand
  pb: 'peanut butter',
  oj: 'orange juice',
  evoo: 'olive oil',
  bbq: 'barbecue',
  'mac n cheese': 'macaroni cheese',
  'mac and cheese': 'macaroni cheese',
  'mac & cheese': 'macaroni cheese',
  'spag bol': 'spaghetti meat sauce',
  'spaghetti bolognese': 'spaghetti meat sauce',
  bolognese: 'spaghetti meat sauce',
  'chick peas': 'chickpeas',
  donut: 'doughnut',
  donuts: 'doughnuts',
  jello: 'gelatin dessert',
  ketchup: 'catsup',
  coke: 'carbonated cola',
  'diet coke': 'carbonated low calorie cola',
  soda: 'carbonated',
  milkshake: 'milk shake',
  milkshakes: 'milk shakes',
  'iced tea': 'tea ready to drink',
  // British and other English
  yoghurt: 'yogurt',
  yoghurts: 'yogurts',
  porridge: 'oats',
  mince: 'ground',
  minced: 'ground',
  'beef mince': 'ground beef',
  'minced beef': 'ground beef',
  'turkey mince': 'ground turkey',
  'pork mince': 'ground pork',
  wholemeal: 'whole wheat',
  wholegrain: 'whole grain',
  'semi skimmed': 'reduced fat',
  'semi-skimmed': 'reduced fat',
  skimmed: 'skim',
  'full fat milk': 'whole milk',
  crisps: 'potato chips',
  courgette: 'zucchini',
  courgettes: 'zucchini',
  aubergine: 'eggplant',
  aubergines: 'eggplant',
  prawn: 'shrimp',
  prawns: 'shrimp',
  rocket: 'arugula',
  swede: 'rutabaga',
  mangetout: 'edible podded peas',
  'snow peas': 'edible podded peas',
  'sugar snap peas': 'edible podded peas',
  beetroot: 'beets',
  capsicum: 'sweet peppers',
  'bell pepper': 'sweet peppers',
  'bell peppers': 'sweet peppers',
  'jacket potato': 'baked potato',
  biscuit: 'cookie',
  biscuits: 'cookies',
  sweets: 'candies',
  'ice lolly': 'ice pop',
  'fish fingers': 'fish sticks',
  cornflakes: 'corn flakes',
};

const ALIAS_KEYS = Object.keys(FOOD_ALIASES).sort((a, b) => b.split(' ').length - a.split(' ').length || b.length - a.length);

/** The query with aliases replaced (whole words, case-insensitive); the same string when none apply. */
export function applyAliases(text: string): string {
  let s = ` ${text.toLowerCase().replace(/\s+/g, ' ').trim()} `;
  for (const k of ALIAS_KEYS) {
    const needle = ` ${k} `;
    if (s.includes(needle)) s = s.split(needle).join(` ${FOOD_ALIASES[k]} `);
  }
  return s.trim();
}

// ───────────────────────── Typos ─────────────────────────

/**
 * Optimal-string-alignment distance (insertions, deletions, substitutions and swaps of two
 * neighbouring letters), giving up early: returns `max + 1` as soon as it must exceed `max`.
 */
export function editDistance(a: string, b: string, max = 2): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  let prev2: number[] = [];
  let prev: number[] = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return Math.min(prev[lb], max + 1);
}

/** Longest typo Forge fixes: one for words of 4–6 letters, two from 7. */
export const maxTypos = (len: number): number => (len < 4 ? 0 : len < 7 ? 1 : 2);

/**
 * Replaces query words that match nothing with the closest word in `vocab` (word → how many
 * names use it). A word is kept when it occurs, or (the word being typed, last) starts one.
 * Ties go to the more common word, then the shorter. Returns null when nothing changed.
 */
export function correctTokens(tokens: readonly string[], vocab: ReadonlyMap<string, number>): string[] | null {
  let changed = false;
  const out = tokens.map((t, i) => {
    const last = i === tokens.length - 1;
    if (vocab.has(t)) return t;
    const max = maxTypos(t.length);
    if (!max || /^\d+$/.test(t)) return t;
    let best: string | null = null;
    let bestD = max + 1;
    // (max + 0.5 is a prefix match at the limit; anything above was rejected.)
    let bestN = 0;
    for (const [w, n] of vocab) {
      if (last && w.length > t.length && w.startsWith(t)) return t; // still typing a real word
      if (t.length >= 4 && w.length > t.length && w.endsWith(t)) return t; // "berry" in "strawberry"
      if (Math.abs(w.length - t.length) > max && !(last && w.length > t.length)) continue;
      let d = editDistance(t, w, max);
      // The word being typed may be a misspelt start of a longer word ("chik" → "chicken"),
      // ranked just behind whole-word matches at the same distance.
      if (last && d > max && w.length > t.length) {
        const p = editDistance(t, w.slice(0, t.length), max);
        if (p <= max) d = p + 0.5;
      }
      if (d > max + 0.5) continue;
      if (d < bestD || (d === bestD && (n > bestN || (n === bestN && best != null && w.length < best.length)))) {
        best = w;
        bestD = d;
        bestN = n;
      }
    }
    if (best == null) return t;
    changed = true;
    return best;
  });
  return changed ? out : null;
}

// ───────────────────────── Putting it together ─────────────────────────

export interface SmartSearchResult<T> {
  items: T[];
  /** What was searched instead when no food matched the words as typed ("chicken breast"), else null. */
  corrected: string | null;
  /** An amount typed with the food ("2 eggs" → 2), taken out of the search words. */
  amount: QueryAmount | null;
}

/** Ranks every variant and keeps each item's best score. */
function rankVariants<T extends { id: string; name: string }>(items: readonly T[], variants: readonly string[], opts: FoodSearchOptions): T[] {
  const best = new Map<string, { item: T; score: number }>();
  for (const v of new Set(variants)) {
    for (const r of rankFoods(items, v, opts)) {
      const prev = best.get(r.item.id);
      if (!prev || r.score > prev.score) best.set(r.item.id, r);
    }
  }
  return [...best.values()]
    .sort(compareRanked)
    .slice(0, opts.limit ?? 50)
    .map((r) => r.item);
}

/**
 * Food search as people type it: an amount is split off ("150 g chicken" searches "chicken"),
 * aliases are searched as well as the words typed, and when nothing matches, misspelt words
 * are corrected against the words the names actually use. The pure ranking is `rankFoods`.
 */
export function smartSearchFoods<T extends { id: string; name: string }>(items: readonly T[], query: string, opts: FoodSearchOptions = {}): SmartSearchResult<T> {
  let text = query.trim();
  let amount: QueryAmount | null = null;
  const parsed = parseAmountQuery(text);
  if (parsed) {
    // "100 grand bar", "3 musketeers": when the number is part of a matching name, keep it
    // ("2% milk" in a name doesn't count: a percentage isn't a count).
    const num = /^\d+/.exec(text)?.[0];
    const inName = num ? new RegExp(`(^|[^\\d.,])${num}(?![\\d%.,])`) : null;
    const numberInName = !!inName && rankFoods(items, query, { ...opts, limit: 5 }).some((r) => inName.test(r.item.name));
    if (!numberInName) {
      amount = parsed.amount;
      text = parsed.text;
    }
  }
  const found = rankVariants(items, [text, applyAliases(text)], opts);
  if (found.length) return { items: found, corrected: null, amount };
  const aliased = applyAliases(text);
  const tokens = queryTokens(aliased);
  const fixed = correctTokens(tokens, foodVocabulary(items));
  if (!fixed) return { items: [], corrected: null, amount };
  const corrected = fixed.join(' ');
  const hits = rankVariants(items, [corrected, applyAliases(corrected)], opts);
  // Shown as typed, with only the misspelt words swapped ("protien pancakes" → "protein pancakes").
  const swaps = new Map(tokens.flatMap((t, i) => (fixed[i] !== t ? [[t, fixed[i]] as const] : [])));
  const shown = aliased.toLowerCase().replace(/[a-z0-9]+/g, (w) => swaps.get(stemToken(w)) ?? w);
  return { items: hits, corrected: hits.length ? shown : null, amount };
}
