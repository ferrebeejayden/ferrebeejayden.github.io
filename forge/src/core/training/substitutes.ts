/**
 * Exercise substitution (pure; no database, no React).
 *
 * Given the exercise to replace and a list of candidates, `rankSubstitutes` sorts the candidates
 * into two tiers and says why each one fits:
 *
 *  - `close`: the same movement. Same joint actions (a press for a press, a row for a row) or the
 *    same exercise family, at least one main muscle in common, the same kind of training
 *    (strength work for strength work) and the same way of counting it (reps for reps, a hold
 *    for a hold). An incline Smith, machine or barbell press is a close match for an incline
 *    dumbbell press; a flat press is too, ranked lower and labelled as a different angle.
 *  - `same_muscle`: trains a main muscle of the target with a different movement, e.g. an incline
 *    or low-to-high cable fly for an incline press. Labelled as not a like-for-like replacement.
 *
 * Everything else is left out. Ranking uses the movement first (family, pattern, angle,
 * muscles), then the person: favourites and recently done exercises rank a little higher,
 * exercises above their level rank lower and are flagged (two levels above, e.g. advanced for a
 * beginner, they are left out unless `includeHarder`), and equipment that isn't available
 * is left out (or flagged when `includeUnavailable` is set). Hidden exercises and the person's
 * avoid list are left out (or flagged with `includeHidden` / `includeAvoided`). The order is
 * deterministic: tier, score, name, id.
 *
 * Substituting never moves history: each exercise keeps its own logs, records and ranks.
 * Nothing here reads or writes them.
 */
import { MUSCLE_LABELS, type Difficulty, type EquipmentType, type ExerciseCategory, type Mechanic, type MovementPattern, type MuscleId, type TrackingMetric } from '../types';

export type SubstituteTier = 'close' | 'same_muscle';
/** `too_hard` (with `harder`): two levels above the person; only kept with `includeHarder`. */
export type SubstituteFlag = 'unavailable' | 'hidden' | 'avoided' | 'harder' | 'too_hard' | 'unilateral' | 'bilateral';

/** Flags that mean "don't offer this as a swap": lists built elsewhere (a movement's picks) drop these. */
export const BLOCKING_FLAGS: readonly SubstituteFlag[] = ['unavailable', 'hidden', 'avoided', 'too_hard'];

export interface Substitute {
  id: string;
  tier: SubstituteTier;
  /** Higher is a better fit within its tier (only comparable within one call). */
  score: number;
  /** Short plain reasons, most important first ("Same incline press on a Smith machine"). */
  reasons: string[];
  flags?: SubstituteFlag[];
}

/** What the engine needs to know about an exercise (a library entry or a custom exercise). */
export interface SubstituteExercise {
  id: string;
  name: string;
  primary: readonly MuscleId[];
  secondary: readonly MuscleId[];
  equipment: EquipmentType;
  category: ExerciseCategory;
  pattern: MovementPattern;
  mechanic: Mechanic;
  level: Difficulty;
  metric?: TrackingMetric;
  unilateral: boolean;
  /** Library family slug (custom exercises: the built-in they are based on, if any). */
  family: string | null;
  /** Families the library lists as related to this one. */
  related?: readonly string[];
  /** The library's own alternatives for this exercise (target only; a small boost). */
  alternatives?: readonly string[];
  /** 0–1, how commonly the exercise is done (a small tie-breaker). */
  popularity?: number;
}

export interface SubstituteContext {
  /** Equipment that can be used. Anything else is unavailable. Null or missing: no limit. Bodyweight is always available. */
  available?: ReadonlySet<EquipmentType> | null;
  /** Equipment known to be at the gym (a small boost; never excludes anything). */
  atGym?: ReadonlySet<EquipmentType> | null;
  /** Gym name for the "Not available at …" reason. */
  gymName?: string | null;
  /** The whole "not available" reason, when it isn't about a gym ("Needs more than home dumbbells"). */
  unavailableNote?: string | null;
  /**
   * Exercises that can't be done for another reason than their equipment kind, e.g. they need a
   * specific machine the gym doesn't have (a leg press). Treated exactly like unavailable equipment.
   */
  unavailableIds?: ReadonlySet<string> | null;
  /** Keep unavailable candidates, flagged, instead of leaving them out. */
  includeUnavailable?: boolean;
  /** Exercises the person hid: left out unless `includeHidden`. */
  hidden?: ReadonlySet<string>;
  includeHidden?: boolean;
  /** Exercises on the person's avoid list (training preferences): left out unless `includeAvoided`. */
  avoid?: ReadonlySet<string> | null;
  includeAvoided?: boolean;
  favorites?: ReadonlySet<string>;
  /** Exercises done recently (a small boost). */
  recent?: ReadonlySet<string>;
  /**
   * The person's training level. Candidates above both it and the target's level are flagged
   * harder; two levels above the person (advanced for a beginner) are left out unless
   * `includeHarder`, or the target itself is that hard.
   */
  level?: Difficulty | null;
  includeHarder?: boolean;
  /** Most results to return (all when missing). */
  limit?: number;
  /** Most results in each tier, applied before `limit`. */
  limitPerTier?: number;
}

// ───────────── Vocabulary ─────────────

/** What one rep of each movement pattern is called in plain gym language. */
export const MOVEMENT_NOUN: Record<MovementPattern, string> = {
  horizontal_push: 'flat press',
  incline_push: 'incline press',
  decline_push: 'decline press',
  vertical_push: 'overhead press',
  chest_fly: 'fly',
  horizontal_pull: 'row',
  vertical_pull: 'pulldown',
  pullover: 'pullover',
  rear_delt_fly: 'rear-delt fly',
  lateral_raise: 'lateral raise',
  front_raise: 'front raise',
  shrug: 'shrug',
  elbow_flexion: 'curl',
  elbow_extension: 'triceps extension',
  wrist: 'wrist exercise',
  squat: 'squat',
  lunge: 'lunge',
  hinge: 'hip hinge',
  hip_extension: 'hip extension',
  knee_extension: 'leg extension',
  knee_flexion: 'leg curl',
  hip_abduction: 'hip abduction',
  hip_adduction: 'hip adduction',
  calf_raise: 'calf raise',
  core_flexion: 'crunch',
  core_anti_extension: 'core brace',
  core_rotation: 'rotation',
  core_anti_rotation: 'anti-rotation exercise',
  core_lateral: 'side bend',
  carry: 'carry',
  olympic: 'Olympic lift',
  plyometric: 'jump',
  cardio: 'cardio exercise',
  mobility: 'mobility drill',
  stretch: 'stretch',
  neck: 'neck exercise',
  other: 'exercise',
};

/**
 * Patterns that share their joint actions. Presses at different bench angles are one movement
 * done at a different angle; everything else is its own group.
 */
const ACTION_GROUP: Partial<Record<MovementPattern, string>> = {
  horizontal_push: 'press',
  incline_push: 'press',
  decline_push: 'press',
};
const actionGroup = (p: MovementPattern): string => ACTION_GROUP[p] ?? p;

/** What one exercise is called: the pattern's noun, refined by its name where the pattern is broad. */
export function nounFor(e: { pattern: MovementPattern; name: string; equipment?: EquipmentType }): string {
  const n = e.name.toLowerCase();
  switch (e.pattern) {
    case 'vertical_pull':
      return /pull-?up|chin-?up|muscle-?up/.test(n) ? 'pull-up' : 'pulldown';
    case 'lunge':
      return /split squat/.test(n) ? 'split squat' : /step-?(up|down)/.test(n) ? 'step-up' : 'lunge';
    case 'core_flexion':
      return /raise|l-sit|tuck/.test(n) ? 'leg raise' : /sit-?up/.test(n) ? 'sit-up' : 'crunch';
    case 'core_anti_extension':
      return /plank/.test(n) ? 'plank' : /rollout|wheel/.test(n) ? 'rollout' : /hollow/.test(n) ? 'hollow hold' : 'core brace';
    case 'core_lateral':
      return /plank/.test(n) ? 'side plank' : 'side bend';
    case 'squat':
      return /leg press/.test(n) ? 'leg press' : 'squat';
    case 'hinge':
      return /swing/.test(n) ? 'swing' : /good morning/.test(n) ? 'good morning' : 'hip hinge';
    default:
      return MOVEMENT_NOUN[e.pattern];
  }
}

/** The movement named in "not a like-for-like …": "press" for any press, else the exercise's own noun. */
export function movementNoun(e: { pattern: MovementPattern; name: string }): string {
  return actionGroup(e.pattern) === 'press' ? 'press' : nounFor(e);
}

/** The caption for the second tier, e.g. "Not a like-for-like press" (null when the movement is unknown). */
export function likeForLikeNote(e: { pattern: MovementPattern; name: string }): string | null {
  return e.pattern === 'other' ? null : `Not a like-for-like ${movementNoun(e)}`;
}

/** Kinds of training: candidates must be of the same kind (strength work is not swapped for a stretch). */
const CATEGORY_CLASS: Record<ExerciseCategory, string> = {
  strength: 'resistance',
  calisthenics: 'resistance',
  strongman: 'resistance',
  olympic: 'olympic',
  plyometric: 'plyometric',
  cardio: 'cardio',
  mobility: 'flexibility',
  stretching: 'flexibility',
  rehab: 'rehab',
};

/** How a set is counted: reps, a timed hold or a distance. A hold is not a like-for-like swap for reps. */
function trackingKind(m: TrackingMetric | undefined): string {
  if (m === 'duration' || m === 'weight_duration') return 'time';
  if (m === 'distance_duration' || m === 'weight_distance') return 'distance';
  return 'reps';
}

type EquipmentClass = 'machine' | 'smith' | 'free' | 'cable' | 'bodyweight' | 'band' | 'other';
const EQUIPMENT_CLASS: Record<EquipmentType, EquipmentClass> = {
  barbell: 'free',
  dumbbell: 'free',
  ez_bar: 'free',
  trap_bar: 'free',
  kettlebell: 'free',
  landmine: 'free',
  cable: 'cable',
  smith_machine: 'smith',
  machine_plate: 'machine',
  machine_selectorized: 'machine',
  hammer_strength: 'machine',
  mts: 'machine',
  assisted_machine: 'machine',
  bodyweight: 'bodyweight',
  suspension: 'bodyweight',
  band: 'band',
  sled: 'other',
  medicine_ball: 'other',
  cardio_machine: 'other',
  other: 'other',
};

const CLASS_NOTE: Partial<Record<EquipmentClass, string>> = {
  machine: 'Machine: fixed path',
  smith: 'Smith: fixed bar path, safety stops',
  free: 'Free weight: you steady the load',
  cable: 'Cable: even tension',
  bodyweight: 'Bodyweight: no kit needed',
  band: 'Band: harder as it stretches',
};

/** When an earlier reason already names the kind of equipment, the note drops its prefix. */
const CLASS_WORD: Partial<Record<EquipmentClass, RegExp>> = {
  machine: /machine/i,
  smith: /smith/i,
  free: /barbell|dumbbell|kettlebell|ez bar|trap bar/i,
  cable: /cable/i,
  bodyweight: /bodyweight/i,
  band: /band/i,
};

function classNote(cls: EquipmentClass, earlier: readonly string[]): string | null {
  const note = CLASS_NOTE[cls];
  if (!note) return null;
  const word = CLASS_WORD[cls];
  if (!word || !earlier.some((r) => word.test(r))) return note;
  const rest = note.slice(note.indexOf(': ') + 2);
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

const WITH: Record<EquipmentType, string> = {
  barbell: 'with a barbell',
  dumbbell: 'with dumbbells',
  ez_bar: 'with an EZ bar',
  trap_bar: 'with a trap bar',
  kettlebell: 'with kettlebells',
  landmine: 'on a landmine',
  cable: 'on a cable',
  smith_machine: 'on a Smith machine',
  machine_plate: 'on a plate-loaded machine',
  machine_selectorized: 'on a machine',
  hammer_strength: 'on a Hammer Strength machine',
  mts: 'on an MTS machine',
  assisted_machine: 'on an assisted machine',
  bodyweight: 'with bodyweight',
  suspension: 'on a suspension trainer',
  band: 'with a band',
  sled: 'with a sled',
  medicine_ball: 'with a medicine ball',
  cardio_machine: 'on a cardio machine',
  other: '',
};

/**
 * " with dumbbells" (leading space) → " with a dumbbell" for one-arm work; empty for "other"
 * and when it is the target's own equipment (nothing new to say).
 */
function withEquipment(e: SubstituteExercise, target?: SubstituteExercise): string {
  if (target && target.equipment === e.equipment && !!target.unilateral === !!e.unilateral) return '';
  if (e.unilateral && e.equipment === 'dumbbell') return ' with a dumbbell';
  if (e.unilateral && e.equipment === 'kettlebell') return ' with a kettlebell';
  return WITH[e.equipment] ? ` ${WITH[e.equipment]}` : '';
}

const LOWER = new Set<MuscleId>(['quads', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors', 'hip_flexors']);
const ARMS = new Set<MuscleId>(['chest', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'forearms', 'lats', 'upper_back', 'traps']);

function limbOf(e: SubstituteExercise): 'arm' | 'leg' | 'side' {
  if (/\barms?\b/i.test(e.name)) return 'arm';
  if (/\blegs?\b|pistol|split squat|lunge|step-?up/i.test(e.name)) return 'leg';
  const m = e.primary[0];
  if (m && LOWER.has(m)) return 'leg';
  if (m && ARMS.has(m)) return 'arm';
  return 'side';
}

const LEVEL_RANK: Record<Difficulty, number> = { beginner: 0, intermediate: 1, advanced: 2 };

/**
 * Two levels above the person (advanced for a beginner) and harder than the exercise it would
 * replace: not offered as a swap unless asked for. Unknown level: never.
 */
export function tooHardFor(person: Difficulty | null | undefined, candidate: Difficulty, replacing: Difficulty): boolean {
  return !!person && LEVEL_RANK[candidate] - LEVEL_RANK[person] >= 2 && LEVEL_RANK[candidate] > LEVEL_RANK[replacing];
}

/** Which part of the chest an exercise biases, where the library makes it clear. */
function chestEmphasis(e: SubstituteExercise): 'upper' | 'lower' | null {
  if (!e.primary.includes('chest')) return null;
  if (e.pattern === 'incline_push') return 'upper';
  if (e.pattern === 'decline_push') return 'lower';
  // Flies are one pattern; the bench angle or cable path says which part they bias.
  if (e.pattern !== 'chest_fly') return null;
  const text = `${e.family ?? ''} ${e.id} ${e.name}`.toLowerCase();
  if (/incline|low-to-high/.test(text)) return 'upper';
  if (/decline|high-to-low/.test(text)) return 'lower';
  return null;
}

const article = (noun: string) => (/^[aeiou]/i.test(noun) ? `an ${noun}` : `a ${noun}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "the chest" / "the lats and upper back". */
function musclePhrase(ms: readonly MuscleId[]): string {
  const names = ms.slice(0, 2).map((m) => MUSCLE_LABELS[m].toLowerCase());
  return `the ${names.join(' and ')}`;
}

function overlap(a: readonly MuscleId[], b: readonly MuscleId[]): MuscleId[] {
  return a.filter((m) => b.includes(m));
}

function jaccard(a: readonly MuscleId[], b: readonly MuscleId[]): number {
  const n = overlap(a, b).length;
  const union = new Set([...a, ...b]).size;
  return union ? n / union : 0;
}

function related(t: SubstituteExercise, c: SubstituteExercise): boolean {
  if (!t.family || !c.family) return false;
  return !!t.related?.includes(c.family) || !!c.related?.includes(t.family);
}

/** "Flat press: same pressing movement, less upper-chest focus" (presses at another angle). */
function angleReason(t: SubstituteExercise, c: SubstituteExercise): string {
  const noun = cap(nounFor(c));
  const te = chestEmphasis(t);
  const ce = chestEmphasis(c);
  if (actionGroup(c.pattern) === 'press') {
    if (te && !ce) return `${noun}: same pressing movement, less ${te}-chest focus`;
    if (ce && ce !== te) return `${noun}: same pressing movement, more ${ce}-chest focus`;
    return `${noun}: same pressing movement at a different angle`;
  }
  return `${noun}: same movement at a different angle`;
}

const KIND_PHRASE: Record<string, string> = { reps: 'for reps', time: 'as a timed hold', distance: 'for distance' };
const KIND_LEAD: Record<string, string> = { reps: 'Rep-based work', time: 'A timed hold', distance: 'Distance work' };
const KIND_WORD: Record<string, string> = { reps: 'reps', time: 'a timed hold', distance: 'distance' };

interface Scored {
  c: SubstituteExercise;
  tier: SubstituteTier;
  score: number;
  reasons: string[];
  flags: SubstituteFlag[];
}

const MAX_REASONS = 4;
/** In the second tier, each extra exercise from one family beyond this many loses points (variety over ten flies). */
const SAME_MUSCLE_PER_FAMILY = 2;
const SAME_FAMILY_PENALTY = 8;

/**
 * Ranks `candidates` as substitutes for `target`. Pure and deterministic: the same input
 * always gives the same output in the same order. See the module comment for the rules.
 */
export function rankSubstitutes(target: SubstituteExercise, candidates: readonly SubstituteExercise[], ctx: SubstituteContext = {}): Substitute[] {
  const tGroup = actionGroup(target.pattern);
  const tClass = CATEGORY_CLASS[target.category];
  const tKind = trackingKind(target.metric);
  const tEquip = EQUIPMENT_CLASS[target.equipment];
  const tEmph = chestEmphasis(target);
  const refLevel = Math.max(LEVEL_RANK[target.level], ctx.level ? LEVEL_RANK[ctx.level] : 0);
  const seen = new Set<string>([target.id]);
  const out: Scored[] = [];

  for (const c of candidates) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    const hidden = !!ctx.hidden?.has(c.id);
    if (hidden && !ctx.includeHidden) continue;
    const avoided = !!ctx.avoid?.has(c.id);
    if (avoided && !ctx.includeAvoided) continue;
    const unavailable = !!ctx.unavailableIds?.has(c.id) || (!!ctx.available && c.equipment !== 'bodyweight' && !ctx.available.has(c.equipment));
    if (unavailable && !ctx.includeUnavailable) continue;
    if (CATEGORY_CLASS[c.category] !== tClass) continue;
    const cRank = LEVEL_RANK[c.level];
    // Two levels above the person (advanced for a beginner) is not a swap to offer, unless the
    // exercise being replaced is already that hard.
    const tooHard = tooHardFor(ctx.level, c.level, target.level);
    if (tooHard && !ctx.includeHarder) continue;

    const shared = overlap(target.primary, c.primary);
    const sameFamily = !!target.family && target.family === c.family;
    const samePattern = target.pattern === c.pattern;
    const sameGroup = actionGroup(c.pattern) === tGroup && target.pattern !== 'other';
    const sameKind = trackingKind(c.metric) === tKind;
    const isRelated = related(target, c);
    // Same family counts even when the patterns differ (a custom exercise based on a built-in
    // keeps the pattern "other"; plank variants include anti-rotation holds), but only with a main
    // muscle in common: a quads foam roll is not a close match for a lats foam roll (1.5.1).
    const muscleMatch = shared.length > 0 || !target.primary.length || !c.primary.length;
    const close = sameKind && muscleMatch && (sameFamily || (sameGroup && shared.length > 0));
    if (!close && !shared.length) continue;

    const reasons: string[] = [];
    const flags: SubstituteFlag[] = [];
    let score = 0;

    if (close) {
      score = 100 + (sameFamily ? 40 : 0) + (samePattern ? 30 : 0) + (isRelated ? 10 : 0);
      const noun = nounFor(target);
      const cNoun = nounFor(c);
      const w = withEquipment(c, target);
      if (samePattern && sameFamily && c.equipment === target.equipment) reasons.push(`A variation of the same ${noun}${w}`);
      else if (samePattern && sameFamily) reasons.push(`Same ${noun}${w}`);
      else if (samePattern && cNoun === noun) reasons.push(`Also ${article(noun)}${w ? `,${w}` : ''}`);
      else if (samePattern) reasons.push(`${cap(cNoun)}: works like ${article(noun)}${w ? `,${w}` : ''}`);
      else if (sameFamily && target.pattern === 'other') reasons.push(`Same ${cNoun}${w}`);
      else if (sameGroup) reasons.push(angleReason(target, c));
      else reasons.push(`A variation of the same movement${w}`);
    } else {
      score = isRelated ? 10 : 0;
      const cKind = trackingKind(c.metric);
      const how = `done ${KIND_PHRASE[cKind]} instead of ${KIND_PHRASE[tKind]}`;
      if (sameGroup && !sameKind && samePattern && nounFor(c) === nounFor(target)) reasons.push(`Same ${nounFor(c)}, ${how}`);
      else if (sameGroup && !sameKind && samePattern) reasons.push(`${cap(nounFor(c))}: like ${article(nounFor(target))}, but ${how}`);
      else if (sameGroup && !sameKind) reasons.push(`${KIND_LEAD[cKind]} for ${musclePhrase(shared)}, instead of ${KIND_WORD[tKind]}`);
      else {
        // "Overhead press for the chest, not an incline press" rather than "…, not a press".
        const cNoun = nounFor(c);
        const tNoun = /press/.test(cNoun) ? nounFor(target) : movementNoun(target);
        const not = target.pattern === 'other' ? '' : `, not ${article(tNoun)}`;
        reasons.push(`${cap(cNoun)} for ${musclePhrase(shared)}${not}`);
      }
    }

    score += jaccard(target.primary, c.primary) * 20 + jaccard(target.secondary, c.secondary) * 5;
    if (c.mechanic !== target.mechanic) score -= 6;

    const cEmph = chestEmphasis(c);
    if (tEmph && cEmph === tEmph) {
      score += 12;
      if (!close || !samePattern) reasons.push(`Also biases the ${tEmph} chest`);
    }

    if (unavailable) {
      flags.push('unavailable');
      reasons.splice(1, 0, ctx.unavailableNote ?? (ctx.gymName ? `Not available at ${ctx.gymName}` : 'Not available at your gym'));
      score -= 40;
    }
    if (hidden) {
      flags.push('hidden');
      reasons.splice(1, 0, 'Hidden by you');
      score -= 40;
    }
    if (avoided) {
      flags.push('avoided');
      reasons.splice(1, 0, 'On your avoid list');
      score -= 40;
    }

    if (cRank > refLevel) {
      flags.push('harder');
      if (tooHard) flags.push('too_hard');
      reasons.push(c.level === 'advanced' ? 'Harder: an advanced exercise' : 'Harder than your usual level');
      // Enough to rank below an equal fit at the person's level (a trap-bar deadlift before a
      // deficit deadlift), not enough to bury a much better match.
      score -= 25;
    }

    if (c.unilateral && !target.unilateral) {
      flags.push('unilateral');
      reasons.push(`One ${limbOf(c)} at a time`);
      score -= 4;
    } else if (!c.unilateral && target.unilateral) {
      flags.push('bilateral');
      reasons.push(limbOf(c) === 'side' ? 'Both sides together' : `Both ${limbOf(c)}s together`);
      score -= 4;
    }

    const cEquip = EQUIPMENT_CLASS[c.equipment];
    const note = cEquip !== tEquip ? classNote(cEquip, reasons) : null;
    if (note) reasons.push(note);

    if (ctx.favorites?.has(c.id)) {
      score += 12;
      reasons.push('One of your favourites');
    }
    if (ctx.recent?.has(c.id)) {
      score += 6;
      reasons.push('You’ve done it recently');
    }
    if (target.alternatives?.includes(c.id)) score += 8;
    if (ctx.atGym?.has(c.equipment)) score += 4;
    score += (c.popularity ?? 0) * 15;

    out.push({ c, tier: close ? 'close' : 'same_muscle', score: Math.round(score * 100) / 100, reasons: reasons.slice(0, MAX_REASONS), flags });
  }

  const byScore = (a: Scored, b: Scored) => b.score - a.score || a.c.name.localeCompare(b.c.name) || (a.c.id < b.c.id ? -1 : a.c.id > b.c.id ? 1 : 0);
  const close = out.filter((x) => x.tier === 'close').sort(byScore);
  // Second tier: past a couple per family, each extra one loses points, so the list offers
  // different movements rather than ten versions of one fly.
  const same = out.filter((x) => x.tier === 'same_muscle').sort(byScore);
  const perFamily = new Map<string, number>();
  for (const x of same) {
    const key = x.c.family ?? x.c.id;
    const n = perFamily.get(key) ?? 0;
    perFamily.set(key, n + 1);
    if (n >= SAME_MUSCLE_PER_FAMILY) x.score = Math.round((x.score - SAME_FAMILY_PENALTY * (n - SAME_MUSCLE_PER_FAMILY + 1)) * 100) / 100;
  }
  same.sort(byScore);
  const perTier = ctx.limitPerTier != null ? Math.max(0, ctx.limitPerTier) : Infinity;
  const ranked = [...close.slice(0, perTier), ...same.slice(0, perTier)];
  const limited = ctx.limit != null ? ranked.slice(0, Math.max(0, ctx.limit)) : ranked;
  return limited.map((x) => ({ id: x.c.id, tier: x.tier, score: x.score, reasons: x.reasons, ...(x.flags.length ? { flags: x.flags } : {}) }));
}

/** Tier headings shown above each group. */
export const TIER_LABELS: Record<SubstituteTier, string> = {
  close: 'Close matches',
  same_muscle: 'Same muscle, different movement',
};
