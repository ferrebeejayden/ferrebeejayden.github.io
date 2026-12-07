/**
 * Exercise search engine. Pure functions, no database access: `exercises.ts` builds one
 * `SearchDoc` per exercise when it builds its in-memory index and calls `matchQuery` per query.
 *
 * What it understands:
 * - Abbreviations and gym slang ("db", "bb", "kb", "ohp", "rdl", "sldl", "sl dl", "ghr", "bss",
 *   "bp", "cgbp", "lpd", "csr", "tbdl", "hlr", "t2b", "ssb", "hpc", "cg"/"wg"/"ng" grips,
 *   "lat raise", "rear raise", "rev fly", "pec dec", "hammies", "tri", "bi", "chins"...).
 *   The same rewrites are applied to exercise names and aliases, so both sides meet in one
 *   canonical vocabulary.
 * - Partial words while typing (every word may be a prefix), any word order, plurals.
 * - Light typos (one edit for words of 4-7 letters, two for longer words), only when a word has
 *   no exact or prefix match.
 *
 * Ranking tiers (higher wins; within a tier, common movements, then fewer extra words):
 *   exact name > exact alias > name starts with query > alias starts with query >
 *   every word in the name > every word in name + aliases > matched through muscles/equipment.
 * The caller adds personal signals (favourites, how often the user logged it).
 */
import { EQUIPMENT_LABELS, MUSCLE_LABELS, type EquipmentType, type ExerciseCategory, type MovementPattern, type MuscleId } from '@/core/types';

/** Single-word rewrites. Values may be several words. Keys are lower-case, punctuation removed. */
const WORD_SYNONYMS: Record<string, string> = {
  db: 'dumbbell',
  dbs: 'dumbbell',
  dumbell: 'dumbbell',
  dumbel: 'dumbbell',
  dumbells: 'dumbbell',
  bb: 'barbell',
  kb: 'kettlebell',
  kbs: 'kettlebell',
  ezbar: 'ez bar',
  tbar: 't bar',
  trapbar: 'trap bar',
  hex: 'trap',
  smithmachine: 'smith machine',
  plateloaded: 'plate loaded',
  selectorized: 'machine',
  hs: 'hammer strength',
  ohp: 'overhead press',
  rdl: 'romanian deadlift',
  rdls: 'romanian deadlift',
  sldl: 'stiff leg deadlift',
  sldls: 'stiff leg deadlift',
  dl: 'deadlift',
  dls: 'deadlift',
  ghr: 'glute ham raise',
  ghd: 'glute ham',
  bss: 'bulgarian split squat',
  rfess: 'bulgarian split squat',
  cgbp: 'close grip bench press',
  bp: 'bench press',
  mp: 'overhead press',
  ohs: 'overhead squat',
  fsq: 'front squat',
  ssb: 'safety bar',
  lp: 'leg press',
  lpd: 'lat pulldown',
  csr: 'chest supported row',
  bor: 'bent over row',
  tbdl: 'trap bar deadlift',
  hlr: 'hanging leg raise',
  gm: 'good morning',
  pc: 'power clean',
  hpc: 'hang power clean',
  ttb: 'toes to bar',
  t2b: 'toes to bar',
  cg: 'close grip',
  wg: 'wide grip',
  ng: 'neutral grip',
  facepull: 'face pull',
  facepulls: 'face pull',
  hipthrust: 'hip thrust',
  hipthrusts: 'hip thrust',
  hspu: 'handstand push up',
  tgu: 'turkish get up',
  pullup: 'pull up',
  pullups: 'pull up',
  chinup: 'chin up',
  chinups: 'chin up',
  pushup: 'push up',
  pushups: 'push up',
  situp: 'sit up',
  situps: 'sit up',
  stepup: 'step up',
  stepups: 'step up',
  ups: 'up',
  pulldowns: 'pulldown',
  pushdowns: 'pushdown',
  pressdown: 'pushdown',
  pressdowns: 'pushdown',
  skullcrusher: 'skull crusher',
  skullcrushers: 'skull crusher',
  flye: 'fly',
  flyes: 'fly',
  flies: 'fly',
  hammies: 'hamstring',
  hammy: 'hamstring',
  hams: 'hamstring',
  hamstrings: 'hamstring',
  quadriceps: 'quad',
  quadricep: 'quad',
  quads: 'quad',
  tri: 'tricep',
  tris: 'tricep',
  triceps: 'tricep',
  bi: 'bicep',
  bis: 'bicep',
  biceps: 'bicep',
  bicepts: 'bicep',
  deltoid: 'delt',
  deltoids: 'delt',
  delts: 'delt',
  lats: 'lat',
  traps: 'trap',
  trapezius: 'trap',
  glutes: 'glute',
  gluteus: 'glute',
  calves: 'calf',
  calve: 'calf',
  abs: 'ab',
  abdominal: 'ab',
  abdominals: 'ab',
  pecs: 'pec',
  pectoral: 'pec',
  pectorals: 'pec',
  inc: 'incline',
  incl: 'incline',
  dec: 'decline',
  decl: 'decline',
  rev: 'reverse',
  ext: 'extension',
  exts: 'extension',
  sa: 'single arm',
  sl: 'single leg',
  alt: 'alternating',
  bw: 'bodyweight',
  machines: 'machine',
};

/** Multi-word rewrites (matched on whole words, longest first). Applied after single-word rewrites. */
const PHRASE_SYNONYMS: [string, string][] = [
  ['shoulder press', 'overhead press'],
  ['single leg deadlift', 'single leg romanian deadlift'],
  ['stiff legged', 'stiff leg'],
  ['one arm', 'single arm'],
  ['one leg', 'single leg'],
  ['lat raise', 'lateral raise'],
  ['side raise', 'lateral raise'],
  ['side lateral raise', 'lateral raise'],
  ['rear raise', 'rear delt fly'],
  ['rear delt raise', 'rear delt fly'],
  ['pull down', 'pulldown'],
  ['push down', 'pushdown'],
  ['skull crush', 'skull crusher'],
  ['hamstring curl', 'leg curl'],
  ['ham curl', 'leg curl'],
  ['military press', 'overhead press'],
  ['farmer walk', 'farmer carry'],
  ['ez curl', 'ez bar curl'],
];

/** Extra muscle words a lifter might search with ("pecs", "back", "core"). */
const MUSCLE_WORDS: Partial<Record<MuscleId, string>> = {
  chest: 'pec',
  lats: 'back',
  upper_back: 'back rhomboid',
  lower_back: 'back erector',
  abs: 'core',
  obliques: 'core',
  front_delts: 'shoulder',
  side_delts: 'shoulder',
  rear_delts: 'shoulder',
  quads: 'thigh',
  hamstrings: 'thigh',
  forearms: 'grip',
};

const FILLER = new Set(['the', 'a', 'an', 'with', 'and', 'on', 'of', 'to', 'for', 'in', 's']);

/** Folds plurals: squats→squat, presses→press, flies→fly, lunges→lunge (not press→pres). */
export function stem(t: string): string {
  if (t.length <= 3) return t;
  if (t.endsWith('ies') && t.length > 4) return `${t.slice(0, -3)}y`;
  if (/(ss|x|z|ch|sh)es$/.test(t)) return t.slice(0, -2);
  if (t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us') && !t.endsWith('is')) return t.slice(0, -1);
  return t;
}

/** Lower-case words with punctuation removed and hyphens split ("Farmer's Pull-Up" → farmers pull up). */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean);
}

const PHRASES = PHRASE_SYNONYMS.map(([from, to]) => [from.split(' '), to.split(' ')] as const).sort((a, b) => b[0].length - a[0].length);

function rewriteWord(w: string): string[] {
  const direct = WORD_SYNONYMS[w];
  if (direct) return direct.split(' ');
  const s = stem(w);
  const viaStem = WORD_SYNONYMS[s];
  return viaStem ? viaStem.split(' ') : [s];
}

/**
 * Rewrites on the words as typed, before single-word synonyms: "sl dl" means stiff-leg (not
 * single-leg) deadlift, and the "dec" in "pec dec" is not "decline".
 */
const RAW_PHRASES: [RegExp, string][] = [
  [/(^| )sl dl( |$)/g, '$1sldl$2'],
  [/(^| )pec (dec|deck|dek)( |$)/g, '$1pec deck$3'],
  [/(^| )pecdec(k?)( |$)/g, '$1pec deck$3'],
];

const PHRASES_BY_FIRST = new Map<string, (typeof PHRASES)[number][]>();
for (const p of PHRASES) PHRASES_BY_FIRST.set(p[0][0], [...(PHRASES_BY_FIRST.get(p[0][0]) ?? []), p]);

const memo = new Map<string, string[]>();

/** Canonical words for a name, alias or query: synonyms applied, plurals folded, filler dropped. */
export function canonicalWords(text: string): string[] {
  const hit = memo.get(text);
  if (hit) return hit;
  if (memo.size > 20_000) memo.clear();
  const out = computeCanonicalWords(text);
  memo.set(text, out);
  return out;
}

function computeCanonicalWords(text: string): string[] {
  let raw = words(text).join(' ');
  for (const [re, to] of RAW_PHRASES) raw = raw.replace(re, to);
  const base = raw.split(' ').filter(Boolean).flatMap(rewriteWord);
  const out: string[] = [];
  for (let i = 0; i < base.length; ) {
    const hit = PHRASES_BY_FIRST.get(base[i])?.find(([from]) => from.every((w, j) => base[i + j] === w));
    if (hit) {
      out.push(...hit[1]);
      i += hit[0].length;
    } else out.push(base[i++]);
  }
  return out.filter((w) => !FILLER.has(w));
}

/** Plain words (plurals folded, no synonyms), so the literal spelling also matches. */
function plainWords(text: string): string[] {
  return words(text)
    .map(stem)
    .filter((w) => !FILLER.has(w));
}

export interface SearchSource {
  name: string;
  aliases: string[];
  equipment: EquipmentType;
  primary: MuscleId[];
  secondary: MuscleId[];
  pattern: MovementPattern;
  category: ExerciseCategory;
}

export interface SearchDoc {
  nameKey: string;
  aliasKeys: string[];
  nameWords: Set<string>;
  nameWordCount: number;
  aliasWords: Set<string>;
  /** Equipment, primary muscles, pattern and category. */
  primaryWords: Set<string>;
  /** Secondary muscles. */
  secondaryWords: Set<string>;
  /** Words for the first-listed (main) primary muscle. */
  mainMuscleWords: Set<string>;
  /** Strength-type entry (not cardio, mobility, stretching or rehab). */
  training: boolean;
  /** 0..1, higher for movements most lifters do. */
  popularity: number;
}

const muscleText = (m: MuscleId) => `${MUSCLE_LABELS[m]} ${MUSCLE_WORDS[m] ?? ''}`;

export function buildSearchDoc(e: SearchSource, popularity = 0): SearchDoc {
  const nameCanon = canonicalWords(e.name);
  const aliasCanon = e.aliases.map(canonicalWords);
  const both = (text: string, canon: string[]) => [...canon, ...plainWords(text)];
  return {
    nameKey: nameCanon.join(' '),
    aliasKeys: aliasCanon.map((a) => a.join(' ')),
    nameWords: new Set(both(e.name, nameCanon)),
    nameWordCount: nameCanon.length,
    aliasWords: new Set(e.aliases.flatMap((a, i) => both(a, aliasCanon[i]))),
    primaryWords: new Set([EQUIPMENT_LABELS[e.equipment], ...e.primary.map(muscleText), e.pattern.replace(/_/g, ' '), e.category].flatMap(canonicalWords)),
    secondaryWords: new Set(e.secondary.map(muscleText).flatMap(canonicalWords)),
    mainMuscleWords: new Set(e.primary.slice(0, 1).map(muscleText).flatMap(canonicalWords)),
    training: ['strength', 'calisthenics', 'olympic', 'strongman'].includes(e.category),
    popularity,
  };
}

/** All words the index knows, for prefix and typo expansion. */
export interface Vocabulary {
  words: string[];
  set: Set<string>;
}

export function buildVocabulary(docs: Iterable<SearchDoc>): Vocabulary {
  const set = new Set<string>();
  for (const d of docs) for (const group of [d.nameWords, d.aliasWords, d.primaryWords, d.secondaryWords]) for (const w of group) set.add(w);
  return { words: [...set].sort(), set };
}

/** Damerau-Levenshtein distance (optimal string alignment), stopping early past `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2 = new Array<number>(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    for (let j = 0; j <= b.length; j++) prev2[j] = prev[j];
    prev = cur;
  }
  return prev[b.length];
}

/** How well a vocabulary word matches one query word. */
const EXACT = 3;
const PREFIX = 2;
const FUZZY = 1;

/** Base score per tier; popularity adds up to 400 and personal signals up to 500 on top. */
export const TIER = {
  exactName: 10000,
  exactAlias: 9000,
  namePrefix: 7300,
  aliasPrefix: 7000,
  muscle: 5500,
  allInName: 5300,
  allInAliases: 5000,
  other: 2000,
} as const;

/** Words that, on their own, mean "exercises for this muscle" ("quads", "hammies", "chest", "back"). */
const MUSCLE_QUERY_WORDS = new Set([
  'chest',
  'pec',
  'delt',
  'shoulder',
  'bicep',
  'tricep',
  'forearm',
  'grip',
  'ab',
  'core',
  'oblique',
  'lat',
  'back',
  'trap',
  'rhomboid',
  'erector',
  'glute',
  'quad',
  'hamstring',
  'thigh',
  'adductor',
  'abductor',
  'calf',
  'neck',
]);

export interface PreparedQuery {
  /** Canonical query (typos replaced by their closest word) for whole-phrase comparisons. */
  key: string;
  /** Per query word: matching vocabulary words → match quality. */
  words: Map<string, number>[];
  typos: number;
  /** Every word names a muscle group. */
  muscleOnly: boolean;
  /** "Starts with" tiers apply: several words, or one word still being typed (not yet a whole known word). */
  phrase: boolean;
}

/** Expands the query against the vocabulary. Null when there is nothing to search for. */
export function prepareQuery(query: string, vocab: Vocabulary): PreparedQuery | null {
  const canon = canonicalWords(query);
  if (!canon.length) return null;
  const keyWords: string[] = [];
  const out: Map<string, number>[] = [];
  let typos = 0;
  canon.forEach((w, i) => {
    const m = new Map<string, number>();
    const last = i === canon.length - 1;
    if (vocab.set.has(w)) m.set(w, EXACT);
    // Earlier words must be at least two letters to act as a prefix ("t bar" keeps "t" exact).
    if (last || w.length >= 2) for (const v of vocab.words) if (v.length > w.length && v.startsWith(w)) m.set(v, PREFIX);
    let best = w;
    if (!m.size && w.length >= 4) {
      const max = w.length >= 8 ? 2 : 1;
      let bestD = max + 1;
      for (const v of vocab.words) {
        const d = editDistance(w, v, max);
        // A typo in the word being typed may also be a typo of a longer word's start.
        const dp = last && v.length > w.length ? editDistance(w, v.slice(0, w.length), max) : max + 1;
        const dd = Math.min(d, dp);
        if (dd <= max) {
          m.set(v, FUZZY);
          if (dd < bestD) ((bestD = dd), (best = dd === d ? v : v.slice(0, w.length)));
        }
      }
      if (m.size) typos++;
    }
    keyWords.push(best);
    out.push(m);
  });
  return { key: keyWords.join(' '), words: out, typos, muscleOnly: keyWords.every((w) => MUSCLE_QUERY_WORDS.has(w)), phrase: canon.length > 1 || !vocab.set.has(canon[0]) };
}

function bestIn(set: Set<string>, m: Map<string, number>): number {
  let best = 0;
  for (const w of set) {
    const q = m.get(w);
    if (q && q > best && (best = q) === EXACT) break;
  }
  return best;
}

/** Relevance of one document for a prepared query, or null when it does not match. */
export function matchQuery(doc: SearchDoc, q: PreparedQuery): number | null {
  let inName = 0;
  let inAliasOrName = 0;
  let inPrimary = 0;
  let penalty = 0;
  for (const m of q.words) {
    const n = bestIn(doc.nameWords, m);
    const a = n === EXACT ? n : Math.max(n, bestIn(doc.aliasWords, m));
    const p = bestIn(doc.primaryWords, m);
    const best = a || p || bestIn(doc.secondaryWords, m);
    if (!best) return null;
    if (n) inName++;
    if (a) inAliasOrName++;
    if (p) inPrimary++;
    if (best === PREFIX) penalty += 40;
    if (best === FUZZY) penalty += 250;
  }
  const total = q.words.length;
  const extra = Math.max(0, doc.nameWordCount - inName) * 25;
  let score: number;
  if (doc.nameKey === q.key) score = TIER.exactName;
  else if (doc.aliasKeys.includes(q.key)) score = TIER.exactAlias;
  else if (q.phrase && doc.nameKey.startsWith(q.key)) score = TIER.namePrefix - extra;
  else if (q.phrase && doc.aliasKeys.some((k) => k.startsWith(q.key))) score = TIER.aliasPrefix;
  else if (inName === total) score = TIER.allInName - extra;
  else if (inAliasOrName === total) score = TIER.allInAliases;
  else score = TIER.other + inAliasOrName * 400 + inPrimary * 150;
  if (q.muscleOnly && score < TIER.exactAlias) {
    // "quads", "hammies", "chest": exercises that train it, most common first, beat names that merely contain the word.
    score = Math.max(Math.min(score, TIER.allInName), inPrimary === total ? TIER.muscle : TIER.other);
    if (doc.training) score += 100;
    if (q.words.every((m) => bestIn(doc.mainMuscleWords, m))) score += 100;
  }
  return score - penalty + doc.popularity * 400;
}
