/**
 * Exercise library builder.
 *
 * The library is written as hand-authored movement *families* (shared muscles, movement
 * steps, cues and mistakes) with one *variant* per equipment/technique option. This module
 * expands those definitions into flat `ExerciseDef` entries and links substitutes.
 *
 * Everything here is plain data mapping so it stays cheap to run at app start.
 */
import type { Difficulty, EquipmentType, ExerciseCategory, ExerciseDef, LoadType, Mechanic, MovementPattern, MuscleId, TrackingMetric } from '@/core/types';
import { LEGACY_NAMES } from './legacyNames';
import { gradeMuscles } from './muscleRoles';
import { POPULAR_EXERCISE_IDS } from './popular';

const POPULAR_RANK = new Map(POPULAR_EXERCISE_IDS.map((id, i) => [id, i]));

export type RepRange = [number, number];

export interface VariantOptions {
  aliases?: string[];
  level?: Difficulty;
  metric?: TrackingMetric;
  loadType?: LoadType;
  unilateral?: boolean;
  primary?: MuscleId[];
  secondary?: MuscleId[];
  category?: ExerciseCategory;
  pattern?: MovementPattern;
  mechanic?: Mechanic;
  /** Replaces the family's movement steps for this variant (setup still comes first). */
  steps?: string[];
  /** Variant-specific cues, listed before the family cues. */
  cues?: string[];
  /** Variant-specific mistakes, listed before the family mistakes. */
  mistakes?: string[];
  repRange?: RepRange;
  restSec?: number;
  /** Explicit substitutes, listed before the generated ones. */
  alternatives?: string[];
  /**
   * Marks this entry as a duplicate of another built-in (by id). It keeps its id so history
   * still resolves, but it is hidden from search, pickers and alternatives.
   */
  canonical?: string;
}

export interface VariantSpec extends VariantOptions {
  /** Id suffix. The entry id is `<family>-<key>`, or just `<family>` when the key is empty. */
  key: string;
  name: string;
  equipment: EquipmentType;
  /** Equipment-specific setup step(s); always the first instruction(s). */
  setup: string[];
}

export interface FamilySpec {
  family: string;
  primary: MuscleId[];
  secondary: MuscleId[];
  pattern: MovementPattern;
  mechanic: Mechanic;
  category?: ExerciseCategory;
  level?: Difficulty;
  metric?: TrackingMetric;
  unilateral?: boolean;
  repRange: RepRange;
  restSec: number;
  /**
   * Other names for the family's main movement. They are attached to the first declared
   * variant only (declare the most common variant first), so a generic term such as "Squat"
   * or "Pulldown" points at one entry instead of tying every variant in search and voice logging.
   */
  aliases?: string[];
  /** Equipment-neutral movement steps, appended after each variant's setup. */
  steps: string[];
  cues: string[];
  mistakes: string[];
  /** Families that make reasonable substitutes, most similar first. */
  related?: string[];
  variants: VariantSpec[];
}

/** Identity helper so family literals get contextual typing. */
export function family(spec: FamilySpec): FamilySpec {
  return spec;
}

/** Declare a variant: id suffix, display name, equipment, setup step(s) and overrides. */
export function v(key: string, name: string, equipment: EquipmentType, setupSteps: string | string[], options: VariantOptions = {}): VariantSpec {
  return {
    ...options,
    key,
    name,
    equipment,
    setup: typeof setupSteps === 'string' ? [setupSteps] : setupSteps,
  };
}

// ---------------------------------------------------------------------------
// Presets for common rep/rest prescriptions
// ---------------------------------------------------------------------------

type Prescription = { repRange: RepRange; restSec: number };

/** Heavy barbell compounds. */
export const HEAVY: Prescription = { repRange: [5, 8], restSec: 180 };
/** Free-weight compounds trained in a moderate range. */
export const COMPOUND: Prescription = { repRange: [6, 10], restSec: 150 };
/** Machine and cable compounds. */
export const MACHINE: Prescription = { repRange: [8, 12], restSec: 120 };
/** Isolation work. */
export const ISOLATION: Prescription = { repRange: [10, 15], restSec: 75 };
/** Small-muscle, higher-rep isolation work. */
export const HIGH_REP: Prescription = { repRange: [12, 20], restSec: 60 };
/** Timed holds. */
export const HOLD: Prescription = { repRange: [1, 1], restSec: 60 };

// ---------------------------------------------------------------------------
// Shared machine setup sentences (kept generic on purpose: no brand-specific mechanics)
// ---------------------------------------------------------------------------

export const machineSetup = {
  plate: (target: string) => `Adjust the seat so the handles line up with ${target}, then load the same plates on each side.`,
  mts: (target: string) => `Adjust the seat so the handles line up with ${target}, then set your working load.`,
  stack: (target: string) => `Adjust the seat so the handles line up with ${target}, then set the pin to your working weight.`,
};

export const REHAB_NOTE = 'This is a general exercise, not a treatment; stop if it causes sharp pain and follow any guidance from your clinician.';

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

function defaultMetric(equipment: EquipmentType, category: ExerciseCategory): TrackingMetric {
  if (category === 'cardio') return 'distance_duration';
  if (category === 'stretching') return 'duration';
  switch (equipment) {
    case 'bodyweight':
    case 'band':
    case 'suspension':
      return 'reps_only';
    case 'cardio_machine':
      return 'distance_duration';
    default:
      return 'weight_reps';
  }
}

function defaultLoadType(equipment: EquipmentType, metric: TrackingMetric): LoadType {
  if (metric === 'reps_only' || metric === 'duration' || metric === 'distance_duration') return 'none';
  switch (equipment) {
    case 'dumbbell':
    case 'kettlebell':
      return 'per_dumbbell';
    case 'machine_plate':
    case 'hammer_strength':
    case 'mts':
      return 'per_side';
    case 'machine_selectorized':
    case 'cable':
      return 'stack';
    case 'bodyweight':
    case 'suspension':
      return metric === 'weight_reps' ? 'bodyweight_added' : 'total';
    case 'assisted_machine':
      return 'assisted';
    default:
      return 'total';
  }
}

// ---------------------------------------------------------------------------
// Aliases
// ---------------------------------------------------------------------------

const ABBREVIATIONS: [RegExp, string][] = [
  [/\bDumbbell\b/, 'DB'],
  [/\bBarbell\b/, 'BB'],
  [/\bKettlebell\b/, 'KB'],
  [/\bSelectorized Machine\b/, 'Machine'],
  [/\bSmith Machine\b/, 'Smith'],
  [/\bHammer Strength\b/, 'Hammer'],
  [/\bSingle-Arm\b/, 'One-Arm'],
  [/\bSingle-Leg\b/, 'One-Leg'],
];

/** Words that keep their capital letter when an alias is sentence-cased. */
const PROPER_WORDS = new Set([
  'Smith',
  'Hammer',
  'Strength',
  'Romanian',
  'Bulgarian',
  'Arnold',
  'Zercher',
  'Pendlay',
  'Nordic',
  'Copenhagen',
  'Pallof',
  'Russian',
  'Larsen',
  'Spoto',
  'Kroc',
  'Meadows',
  'Yates',
  'Zottman',
  'Bayesian',
  'Tate',
  'Svend',
  'Cossack',
  'Turkish',
  'Viking',
  'Atlas',
  'Anderson',
  'Spanish',
  'McGill',
  'Tabata',
  'Swiss',
  'Cuban',
  'German',
  'American',
  'Pilates',
  'StairMaster',
  'Jefferson',
]);

function sentenceCasePart(part: string): string {
  if (PROPER_WORDS.has(part)) return part;
  if (/^[A-Z0-9]{2,}$/.test(part)) return part; // DB, KB, MTS, EZ, RKC...
  if (/^[A-Z]$/.test(part)) return part; // T-bar, V-bar, Y-raise, Z press
  return part.toLowerCase();
}

/** "Incline DB Press" → "Incline DB press" (keeps acronyms and proper nouns). */
export function sentenceCase(text: string): string {
  return text
    .split(' ')
    .map((word, i) =>
      word
        .split('-')
        .map((part, j) => (i === 0 && j === 0 ? part : sentenceCasePart(part)))
        .join('-'),
    )
    .join(' ');
}

/** Matches a whole word or phrase bounded by spaces (so "Band" does not match "Band-Assisted"). */
const word = (phrase: string) => new RegExp(`(^|\\s)${phrase}(?=\\s|$)`);

/**
 * Equipment words that can be moved to a trailing "(equipment)" qualifier, the naming style
 * many logbooks and spreadsheets use ("Chest press (Hammer Strength)"). First match wins.
 */
const EQUIPMENT_QUALIFIERS: [RegExp, string][] = [
  [word('Selectorized Machine'), 'machine'],
  [word('Smith Machine'), 'Smith machine'],
  [word('Hammer Strength'), 'Hammer Strength'],
  [word('Plate-Loaded'), 'plate-loaded'],
  [word('MTS'), 'MTS'],
  [word('EZ-Bar'), 'EZ bar'],
  [word('Trap Bar'), 'trap bar'],
  [word('Medicine Ball'), 'medicine ball'],
  [word('Barbell'), 'barbell'],
  [word('Dumbbell'), 'dumbbell'],
  [word('Kettlebell'), 'kettlebell'],
  [word('Cable'), 'cable'],
  [word('Band(ed)?'), 'band'],
  [word('Landmine'), 'landmine'],
  [word('Suspension'), 'suspension'],
  [word('Ring'), 'rings'],
  [word('Machine'), 'machine'],
  [word('Machine-Assisted'), 'assisted'],
  [word('Band-Assisted'), 'band assisted'],
  [word('Weighted'), 'weighted'],
  [word('Bodyweight'), 'bodyweight'],
];

/** Common alternative spellings and names, applied to every variant's full name. */
const SPELLINGS: [RegExp, string][] = [
  [/\bPull-Up\b/, 'Pullup'],
  [/\bChin-Up\b/, 'Chinup'],
  [/\bPush-Up\b/, 'Pushup'],
  [/\bPush-Up\b/, 'Press-Up'],
  [/\bSit-Up\b/, 'Situp'],
  [/\bPulldown\b/, 'Pull-Down'],
  [/\bPushdown\b/, 'Pressdown'],
  [/\bFly\b/, 'Flye'],
  [/\bTriceps\b/, 'Tricep'],
  [/\bBiceps\b/, 'Bicep'],
  [/\bSkull Crusher\b/, 'Skullcrusher'],
  [/\bRomanian Deadlift\b/, 'RDL'],
  [/\bStiff-Leg Deadlift\b/, 'Stiff-Legged Deadlift'],
  [/\bLeg Curl\b/, 'Hamstring Curl'],
  [/\bBack Extension\b/, 'Hyperextension'],
  [/\bLateral Raise\b/, 'Side Raise'],
  [/\bRear Delt Fly\b/, 'Reverse Fly'],
  [/\bHandstand Push-Up\b/, 'HSPU'],
  [/\bBulgarian Split Squat\b/, 'Rear-Foot-Elevated Split Squat'],
  [/\bTrap Bar\b/, 'Hex Bar'],
  [/\bFarmer's Carry\b/, "Farmer's Walk"],
  [/\bWoodchopper\b/, 'Wood Chop'],
  [/\bHip Adduction\b/, 'Adductor'],
  [/\bHip Abduction\b/, 'Abductor'],
];

/**
 * "Bench Press (Barbell)" → "Barbell bench press": the equipment-first order people say out
 * loud and most other apps use. Null for names without a trailing "(equipment)".
 */
export function equipmentFirstName(name: string): string | null {
  const match = name.match(/^(.+) \(([^()]+)\)$/);
  return match ? sentenceCase(`${match[2]} ${match[1]}`) : null;
}

function autoAliases(name: string): string[] {
  const out: string[] = [];
  for (const [pattern, replacement] of ABBREVIATIONS) {
    if (pattern.test(name)) out.push(sentenceCase(name.replace(pattern, replacement)));
  }
  for (const [pattern, replacement] of SPELLINGS) {
    if (pattern.test(name)) out.push(sentenceCase(name.replace(pattern, replacement)));
  }
  for (const [pattern, label] of EQUIPMENT_QUALIFIERS) {
    if (!pattern.test(name)) continue;
    const rest = name.replace(pattern, ' ').replace(/\s+/g, ' ').trim();
    if (rest.length >= 3) out.push(`${sentenceCase(rest)} (${label})`);
    break;
  }
  return out;
}

export function normalizeName(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const key = normalizeName(value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

const MAX_SAME_FAMILY_ALTERNATIVES = 4;
const MAX_ALTERNATIVES = 6;
const MIN_ALTERNATIVES = 3;

export interface BuildResult {
  exercises: ExerciseDef[];
  /** Authoring problems (unknown related families, unknown explicit alternatives...). */
  problems: string[];
}

export function buildLibrary(families: readonly FamilySpec[]): BuildResult {
  const problems: string[] = [];
  const exercises: ExerciseDef[] = [];
  const byFamily = new Map<string, ExerciseDef[]>();
  const familyRelated = new Map<string, string[]>();
  const explicitAlternatives = new Map<string, string[]>();
  const indexInFamily = new Map<string, number>();
  /** `${id}\0${normalized alias}` for aliases derived by rule (not written by hand). */
  const generatedAliases = new Set<string>();

  for (const spec of families) {
    if (byFamily.has(spec.family)) problems.push(`Duplicate family "${spec.family}"`);
    const members: ExerciseDef[] = [];
    spec.variants.forEach((variant, index) => {
      const id = variant.key ? `${spec.family}-${variant.key}` : spec.family;
      const category = variant.category ?? spec.category ?? 'strength';
      const metric = variant.metric ?? spec.metric ?? defaultMetric(variant.equipment, category);
      const loadType = variant.loadType ?? defaultLoadType(variant.equipment, metric);
      const instructions = [...variant.setup, ...(variant.steps ?? spec.steps)];
      if (category === 'rehab') instructions.push(REHAB_NOTE);
      const name = variant.name;
      const legacy = LEGACY_NAMES[id];
      const spoken = equipmentFirstName(name);
      const explicit = [...(variant.aliases ?? []), ...(index === 0 ? (spec.aliases ?? []) : []), ...(legacy ? [legacy] : [])];
      const generated = [...(spoken ? [spoken] : []), ...autoAliases(name), ...(legacy ? autoAliases(legacy) : []), ...(spoken ? autoAliases(spoken) : [])];
      const explicitKeys = new Set(explicit.map(normalizeName));
      for (const alias of generated) if (!explicitKeys.has(normalizeName(alias))) generatedAliases.add(`${id}\u0000${normalizeName(alias)}`);
      const aliases = uniqueStrings([...explicit, ...generated]).filter((alias) => normalizeName(alias) !== normalizeName(name));

      // 1.6: muscles graded into main movers, assisting muscles and stabilisers (muscleRoles.ts).
      const graded = gradeMuscles({ id, pattern: variant.pattern ?? spec.pattern, category, primary: variant.primary ?? spec.primary, secondary: variant.secondary ?? spec.secondary });
      const def: ExerciseDef = {
        id,
        name,
        aliases,
        primary: graded.primary,
        secondary: graded.secondary,
        ...(graded.stabilisers.length ? { stabilisers: graded.stabilisers } : null),
        equipment: variant.equipment,
        category,
        pattern: variant.pattern ?? spec.pattern,
        mechanic: variant.mechanic ?? spec.mechanic,
        level: variant.level ?? spec.level ?? 'intermediate',
        metric,
        loadType,
        unilateral: variant.unilateral ?? spec.unilateral ?? false,
        instructions,
        cues: uniqueStrings([...(variant.cues ?? []), ...spec.cues]).slice(0, 5),
        mistakes: uniqueStrings([...(variant.mistakes ?? []), ...spec.mistakes]).slice(0, 4),
        repRange: [...(variant.repRange ?? spec.repRange)] as RepRange,
        restSec: variant.restSec ?? spec.restSec,
        alternatives: [],
        family: spec.family,
        ...(variant.canonical ? { canonicalId: variant.canonical } : {}),
      };
      members.push(def);
      exercises.push(def);
      indexInFamily.set(id, index);
      if (variant.alternatives) explicitAlternatives.set(id, variant.alternatives);
    });
    byFamily.set(spec.family, members);
    familyRelated.set(spec.family, spec.related ?? []);
  }

  const ids = new Set(exercises.map((e) => e.id));
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const hidden = new Set(exercises.filter((e) => e.canonicalId).map((e) => e.id));

  for (const e of exercises) {
    if (!e.canonicalId) continue;
    const canonical = byId.get(e.canonicalId);
    if (!canonical) problems.push(`Exercise "${e.id}" names unknown canonical "${e.canonicalId}"`);
    else if (canonical.canonicalId) problems.push(`Exercise "${e.id}" names hidden canonical "${e.canonicalId}"`);
    else if (canonical.metric !== e.metric || canonical.loadType !== e.loadType) problems.push(`Exercise "${e.id}" tracks differently from its canonical "${e.canonicalId}"`);
  }

  // Rule-made aliases must not point at two exercises or at another exercise's name: drop
  // any that collide (hand-written aliases are left alone so tests report real clashes).
  const names = new Map(exercises.map((e) => [normalizeName(e.name), e.id]));
  const owners = new Map<string, string[]>();
  for (const e of exercises) for (const alias of e.aliases) owners.set(normalizeName(alias), [...(owners.get(normalizeName(alias)) ?? []), e.id]);
  for (const e of exercises) {
    e.aliases = e.aliases.filter((alias) => {
      const key = normalizeName(alias);
      if (!generatedAliases.has(`${e.id}\u0000${key}`)) return true;
      const nameOwner = names.get(key);
      return (nameOwner === undefined || nameOwner === e.id) && (owners.get(key)?.length ?? 0) <= 1;
    });
  }

  for (const [familySlug, related] of familyRelated) {
    for (const slug of related) {
      if (!byFamily.has(slug)) problems.push(`Family "${familySlug}" references unknown related family "${slug}"`);
      if (slug === familySlug) problems.push(`Family "${familySlug}" lists itself as related`);
    }
  }

  for (const exercise of exercises) {
    const alternatives: string[] = [];
    const add = (id: string) => {
      if (id !== exercise.id && !hidden.has(id) && !alternatives.includes(id)) alternatives.push(id);
    };

    if (exercise.canonicalId) add(exercise.canonicalId);
    for (const id of explicitAlternatives.get(exercise.id) ?? []) {
      if (ids.has(id)) add(id);
      else problems.push(`Exercise "${exercise.id}" lists unknown alternative "${id}"`);
    }

    // Same family. Alternatives are mostly used to swap an exercise when the equipment is busy,
    // so common staples come first (most popular first), then the family's main variant, then
    // the same equipment, then the nearest declared neighbours (variants are declared in a
    // sensible order).
    const own = indexInFamily.get(exercise.id) ?? 0;
    const siblings = (byFamily.get(exercise.family) ?? [])
      .filter((s) => s.id !== exercise.id)
      .map((s) => {
        const i = indexInFamily.get(s.id) ?? 0;
        return { s, i, d: Math.abs(i - own), p: POPULAR_RANK.get(s.id) ?? Number.MAX_SAFE_INTEGER, main: i === 0 ? 0 : 1, eq: s.equipment === exercise.equipment ? 0 : 1 };
      })
      .sort((a, b) => a.p - b.p || a.main - b.main || a.eq - b.eq || a.d - b.d || a.i - b.i)
      .map((x) => x.s);

    let siblingCursor = 0;
    while (siblingCursor < siblings.length && alternatives.length < MAX_SAME_FAMILY_ALTERNATIVES) {
      add(siblings[siblingCursor++].id);
    }

    // Related families: prefer the same equipment (and sidedness), else the family's main variant.
    const relatedLists = (familyRelated.get(exercise.family) ?? []).map((slug) => byFamily.get(slug)).filter((list): list is ExerciseDef[] => !!list && list.length > 0);
    const pickFrom = (list: ExerciseDef[]): ExerciseDef => list.find((c) => c.equipment === exercise.equipment && c.unilateral === exercise.unilateral) ?? list.find((c) => c.equipment === exercise.equipment) ?? list[0];
    for (const list of relatedLists) {
      if (alternatives.length >= MAX_ALTERNATIVES) break;
      add(pickFrom(list).id);
    }

    // Top up thin lists.
    while (alternatives.length < MIN_ALTERNATIVES && siblingCursor < siblings.length) {
      add(siblings[siblingCursor++].id);
    }
    for (const list of relatedLists) {
      if (alternatives.length >= MIN_ALTERNATIVES) break;
      for (const candidate of list) {
        if (alternatives.length >= MIN_ALTERNATIVES) break;
        add(candidate.id);
      }
    }

    exercise.alternatives = alternatives.slice(0, MAX_ALTERNATIVES);
  }

  return { exercises, problems };
}
