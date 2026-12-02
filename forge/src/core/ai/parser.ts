/**
 * Deterministic conversational workout logger. Turns short spoken/typed phrases into
 * structured actions. It only ever records what the user said — when something is
 * ambiguous it returns a clarification instead of guessing. Works offline; the optional
 * LLM assistant can call the same action schema.
 *
 * Examples:
 *   "Incline MTS press, warm-up 40 per side for 10" → select exercise + warm-up 40×10 (per side)
 *   "60 for 11"                                     → log set 60×11 on the current exercise
 *   "Going to 70, aiming for 6-8"                   → plan next working set: 70, target 6–8
 *   "Got 7"                                         → complete the planned set with 7 reps
 */
import type { LoadType, SetType, Side } from '../types';

export type WeightUnitHint = 'kg' | 'lb' | null;

export type LogAction =
  | { type: 'select_exercise'; query: string; exerciseId: string | null; candidates: { id: string; name: string }[] }
  | { type: 'log_set'; setType: SetType | null; weight: number | null; unit: WeightUnitHint; reps: number | null; rir: number | null; rpe: number | null; side: Side | null; durationSec: number | null; loadHint: LoadType | null; bodyweight: boolean }
  | { type: 'plan_set'; weight: number | null; unit: WeightUnitHint; repMin: number | null; repMax: number | null; loadHint: LoadType | null }
  | { type: 'complete_planned'; reps: number | null; rir: number | null; rpe: number | null }
  | { type: 'rest'; sec: number }
  | { type: 'note'; text: string }
  | { type: 'undo' }
  | { type: 'clarify'; question: string };

export interface ExerciseCandidate {
  id: string;
  name: string;
  aliases?: string[];
  /** In the current workout (strongly preferred). */
  inWorkout?: boolean;
  /** Times used (tie-breaker). */
  uses?: number;
}

export interface ParseContext {
  exercises: ExerciseCandidate[];
  /** Whether an exercise is currently in focus (so bare "60 for 11" has a target). */
  hasFocus: boolean;
  /** A planned (targeted but not completed) set exists on the focus exercise. */
  hasPlanned: boolean;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  hundred: 100, a: 1, an: 1,
};

/** Lower-case, unify dashes/×, spell numbers ("seven" → 7, "twenty five" → 25). */
export function normalizeUtterance(text: string): string {
  let t = ` ${text.toLowerCase()} `
    .replace(/[–—−]/g, '-')
    .replace(/×/g, ' x ')
    .replace(/(\d)\s*x\s*(\d)/g, '$1 x $2')
    .replace(/(\d)(kg|kgs|kilo|kilos|lb|lbs|pounds?)\b/g, '$1 $2')
    .replace(/[!?;]/g, ' ');
  // "twenty five" → 25
  t = t.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-](one|two|three|four|five|six|seven|eight|nine)\b/g, (_, a: string, b: string) => String(NUMBER_WORDS[a] + NUMBER_WORDS[b]));
  t = t.replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)\b/g, (w) => String(NUMBER_WORDS[w]));
  return t.replace(/\s+/g, ' ').trim();
}

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const UNIT = String.raw`(?:\s*(kg|kgs|kilos?|lbs?|pounds?))?`;

function unitOf(s: string | undefined): WeightUnitHint {
  if (!s) return null;
  return s.startsWith('k') ? 'kg' : 'lb';
}

function loadHintOf(t: string): LoadType | null {
  if (/\b(per side|a side|each side|on each side|per arm side)\b/.test(t)) return 'per_side';
  if (/\b(per dumbbell|each dumbbell|dumbbells? of|each hand|per hand)\b/.test(t)) return 'per_dumbbell';
  if (/\b(assisted|assistance)\b/.test(t)) return 'assisted';
  if (/\b(plate|pin|stack)\b/.test(t) && /\bstack\b/.test(t)) return 'stack';
  return null;
}

function setTypeOf(t: string): SetType | null {
  if (/\bwarm[\s-]?ups?\b|\bwarming up\b/.test(t)) return 'warmup';
  if (/\bdrop ?set\b|\bdropped to\b/.test(t)) return 'drop';
  if (/\bto failure\b|\bfailure\b/.test(t)) return 'failure';
  if (/\bamrap\b|\bas many as\b/.test(t)) return 'amrap';
  if (/\brest[\s-]?pause\b/.test(t)) return 'rest_pause';
  if (/\bmyo\b/.test(t)) return 'myo';
  if (/\b(working|work|top) set\b/.test(t)) return 'normal';
  return null;
}

function effortOf(t: string): { rir: number | null; rpe: number | null } {
  const rpe = t.match(/\brpe\s*(?:of\s*)?(\d+(?:\.\d+)?)/) ?? t.match(/(\d+(?:\.\d+)?)\s*rpe\b/);
  const rir = t.match(/\brir\s*(?:of\s*)?(\d+(?:\.\d+)?)/) ?? t.match(/(\d+(?:\.\d+)?)\s*(?:reps?\s*)?(?:in (?:the )?(?:tank|reserve)|rir\b|left)/);
  const failure = /\bto failure\b|\bnothing left\b|\bcouldn'?t (?:do|get) (?:another|more)\b/.test(t);
  return { rir: rir ? Number(rir[1]) : failure ? 0 : null, rpe: rpe ? Number(rpe[1]) : null };
}

function sideOf(t: string): Side | null {
  if (/\bleft\b/.test(t)) return 'left';
  if (/\bright\b/.test(t)) return 'right';
  return null;
}

function durationOf(t: string): number | null {
  const m = t.match(/(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m)\b/);
  if (!m) return null;
  const v = Number(m[1]);
  return Math.round(m[2].startsWith('m') ? v * 60 : v);
}

/** Splits "incline mts press, warm-up 40 per side for 10" into exercise part + set part. */
function splitExercise(t: string): { exercise: string | null; rest: string } {
  const comma = t.indexOf(',');
  if (comma > 0) {
    const head = t.slice(0, comma).trim();
    if (!/\d/.test(head) && head.split(' ').length <= 8 && !/^(going|got|did|rest|note|aiming|warm)/.test(head)) return { exercise: head, rest: t.slice(comma + 1).trim() };
  }
  // "bench press 100 for 5" → exercise words before the first number / set keyword.
  const m = t.match(/^([a-z][a-z\s'()-]*?)\s+(?=(?:warm[\s-]?up|\d|bodyweight|bw\b))/);
  if (m && !/^(going|got|did|done|rest|aiming|then|now|and|so|ok|okay|just|i|warm|for|at|with|set)\b/.test(m[1].trim()) && !/\b(bodyweight|body weight|bw|for|at|with|reps?|x|by)$/.test(m[1].trim())) return { exercise: m[1].trim(), rest: t.slice(m[0].length).trim() };
  return { exercise: null, rest: t };
}

const STOP = new Set(['the', 'a', 'an', 'on', 'with', 'machine', 'exercise', 'my', 'some', 'do', 'doing', 'now', 'next', 'start', 'starting', 'lets', "let's"]);
const SYNONYMS: Record<string, string> = { db: 'dumbbell', dbs: 'dumbbell', dumbbells: 'dumbbell', bb: 'barbell', ohp: 'overhead press', rdl: 'romanian deadlift', rdls: 'romanian deadlift', pulldowns: 'pulldown', 'pull-down': 'pulldown', pushdowns: 'pushdown', curls: 'curl', raises: 'raise', presses: 'press', rows: 'row', flyes: 'fly', flies: 'fly', squats: 'squat', lunges: 'lunge', extensions: 'extension', 'hammer strength': 'hammer strength' };

export function exerciseTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .map((w) => SYNONYMS[w] ?? w)
    .join(' ')
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
}

/** Ranks exercises for a spoken name. Returns best matches (score 0–1). */
export function matchExercise(query: string, list: ExerciseCandidate[]): { id: string; name: string; score: number }[] {
  const q = exerciseTokens(query);
  if (!q.length) return [];
  const out: { id: string; name: string; score: number }[] = [];
  for (const e of list) {
    let best = 0;
    for (const n of [e.name, ...(e.aliases ?? [])]) {
      const toks = exerciseTokens(n);
      if (!toks.length) continue;
      let hit = 0;
      for (const w of q) if (toks.some((t) => t === w || (w.length >= 4 && (t.startsWith(w) || w.startsWith(t))))) hit++;
      const recall = hit / q.length;
      const precision = hit / toks.length;
      const s = recall * 0.75 + precision * 0.25;
      if (s > best) best = s;
    }
    if (best <= 0) continue;
    out.push({ id: e.id, name: e.name, score: Math.min(1, best + (e.inWorkout ? 0.15 : 0) + Math.min(0.05, (e.uses ?? 0) * 0.005)) });
  }
  return out.sort((a, b) => b.score - a.score || a.name.length - b.name.length);
}

/** Parse one utterance into actions. */
export function parseUtterance(input: string, ctx: ParseContext): LogAction[] {
  const t = normalizeUtterance(input);
  if (!t) return [];
  if (/^(undo|scratch that|delete (?:that|last)(?: set)?)\b/.test(t)) return [{ type: 'undo' }];
  const note = t.match(/^(?:note|notes|remember)[:\s]+(.+)$/);
  if (note) return [{ type: 'note', text: input.replace(/^\s*(note|notes|remember)[:\s]+/i, '').trim() }];
  const rest = t.match(/^rest(?:ing)?\s+(?:for\s+)?(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m)?\b/);
  if (rest) {
    const v = Number(rest[1]);
    return [{ type: 'rest', sec: Math.round(rest[2]?.startsWith('m') || (!rest[2] && v <= 10) ? v * 60 : v) }];
  }

  const actions: LogAction[] = [];
  const { exercise, rest: body } = splitExercise(t);
  if (exercise) {
    const ranked = matchExercise(exercise, ctx.exercises);
    const top = ranked[0];
    const confident = top && top.score >= 0.6 && (!ranked[1] || top.score - ranked[1].score >= 0.08 || top.score >= 0.95);
    actions.push({ type: 'select_exercise', query: exercise, exerciseId: confident ? top.id : null, candidates: ranked.slice(0, 5).map(({ id, name }) => ({ id, name })) });
    if (!confident) return [...actions, { type: 'clarify', question: ranked.length ? `Which exercise did you mean by “${exercise}”?` : `I couldn’t find “${exercise}” in your library. Pick it or create it.` }];
  }

  const b = body;
  if (!b) return actions;
  const effort = effortOf(b);
  const loadHint = loadHintOf(b);

  // Plan: "going to 70, aiming for 6-8" / "next set 70 for 6 to 8" / "try 70".
  const plan = b.match(new RegExp(String.raw`\b(?:going (?:to|up to)|go(?:ing)? up to|next(?: set)?(?: is| at)?|try(?:ing)?|plan(?:ning)?|aim(?:ing)? for)\s+${NUM}${UNIT}`));
  const range = b.match(/\b(?:aim(?:ing)? for|target(?:ing)?|for|shooting for|between)\s+(\d+)\s*(?:-|to)\s*(\d+)\b/);
  if (plan || (range && /\baim|target|shoot/.test(b))) {
    const weight = plan ? Number(plan[1]) : null;
    actions.push({ type: 'plan_set', weight, unit: unitOf(plan?.[2]), repMin: range ? Number(range[1]) : null, repMax: range ? Number(range[2]) : null, loadHint });
    return actions;
  }

  // Complete planned: "got 7", "did 7", "7 reps", "managed 7", "hit 8".
  const got = b.match(/^(?:(?:i\s+)?(?:got|did|managed|hit|made|finished(?: with)?)\s+)(\d+)(?:\s*reps?)?\b/) ?? (ctx.hasPlanned ? b.match(/^(\d+)\s*reps?\b(?!\s*(?:at|with|@))/) : null);
  if (got && !b.match(new RegExp(String.raw`\b(?:at|with|@|for)\s+${NUM}`))) {
    if (!ctx.hasPlanned && !ctx.hasFocus && !exercise) return [...actions, { type: 'clarify', question: 'Which exercise was that for?' }];
    actions.push({ type: 'complete_planned', reps: Number(got[1]), rir: effort.rir, rpe: effort.rpe });
    return actions;
  }

  // Log a set: "40 per side for 10", "60 for 11", "100 x 5", "8 reps at 60", "bodyweight for 12", "12 reps".
  const bw = /\b(bodyweight|body weight|bw)\b/.test(b);
  const wr = b.match(new RegExp(String.raw`${NUM}${UNIT}(?:\s+(?:per side|a side|each side|per dumbbell|each hand|per hand|each))?\s*(?:for|x|by|times)\s+(\d+)\b`));
  const rw = b.match(new RegExp(String.raw`(\d+)\s*reps?\s*(?:at|with|@)\s*${NUM}${UNIT}`));
  const bwr = b.match(/\b(?:bodyweight|body weight|bw)\s*(?:for|x|by|times)?\s*(\d+)\b/);
  const repsOnly = b.match(/^(\d+)\s*reps?\b/);
  const dur = durationOf(b);
  let set: Extract<LogAction, { type: 'log_set' }> | null = null;
  const base = { setType: setTypeOf(b), rir: effort.rir, rpe: effort.rpe, side: sideOf(b), loadHint, durationSec: null as number | null };
  if (wr) set = { type: 'log_set', ...base, weight: Number(wr[1]), unit: unitOf(wr[2]), reps: Number(wr[3]), bodyweight: false };
  else if (rw) set = { type: 'log_set', ...base, weight: Number(rw[2]), unit: unitOf(rw[3]), reps: Number(rw[1]), bodyweight: false };
  else if (bwr || (bw && repsOnly)) set = { type: 'log_set', ...base, weight: null, unit: null, reps: Number((bwr ?? repsOnly)![1]), bodyweight: true };
  else if (repsOnly) set = { type: 'log_set', ...base, weight: null, unit: null, reps: Number(repsOnly[1]), bodyweight: false };
  else if (dur && /\b(hold|held|plank|for)\b/.test(b)) set = { type: 'log_set', ...base, weight: null, unit: null, reps: null, durationSec: dur, bodyweight: false };

  if (set) {
    if (!ctx.hasFocus && !exercise) return [...actions, { type: 'clarify', question: 'Which exercise is this set for? Say the exercise name first, e.g. “Bench press, 100 for 8”.' }];
    if (set.reps != null && (set.reps <= 0 || set.reps > 200)) return [...actions, { type: 'clarify', question: `Did you really mean ${set.reps} reps?` }];
    if (set.weight != null && set.weight > 1500) return [...actions, { type: 'clarify', question: `${set.weight} seems too heavy — can you repeat the weight?` }];
    actions.push(set);
    return actions;
  }

  if (!actions.length) return [{ type: 'clarify', question: 'I didn’t catch a set in that. Try “60 for 10”, “Going to 70, aiming for 6–8” or “Got 7”.' }];
  return actions;
}
