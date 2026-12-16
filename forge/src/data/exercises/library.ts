/**
 * The bundled exercise library, built on first use.
 *
 * Building it (names, aliases, alternatives for every variant) takes tens of milliseconds on a
 * phone, and a normal start-up never needs it: the database already holds the seeded rows.
 * Code that runs at start-up imports from here, not from `./index`, which builds eagerly.
 */
import type { ExerciseDef, MovementPattern } from '@/core/types';
import { buildLibrary, type BuildResult } from './builder';
import { ARMS } from './arms';
import { BACK } from './back';
import { CALISTHENICS } from './calisthenics';
import { CARDIO } from './cardio';
import { CHEST } from './chest';
import { CORE } from './core';
import { LEGS } from './legs';
import { MOBILITY } from './mobility';
import { OLYMPIC } from './olympic';
import { PLYOMETRIC } from './plyometric';
import { REHAB } from './rehab';
import { SHOULDERS } from './shoulders';
import { STRETCHING } from './stretching';
import { STRONGMAN } from './strongman';

/** Bump whenever entries are added or changed so the app can re-seed its exercise table. */
// 3 (1.6): three family steps corrected (lateral raise, skull crusher, hip adduction), and
// muscles graded into main movers, assisting muscles and stabilisers (muscleRoles.ts).
export const EXERCISE_LIBRARY_VERSION = 3;

const FAMILIES = [...CHEST, ...BACK, ...SHOULDERS, ...ARMS, ...LEGS, ...CORE, ...OLYMPIC, ...STRONGMAN, ...PLYOMETRIC, ...CALISTHENICS, ...CARDIO, ...MOBILITY, ...STRETCHING, ...REHAB];

let built: (BuildResult & { byId: Map<string, ExerciseDef> }) | null = null;

function library() {
  if (!built) {
    const r = buildLibrary(FAMILIES);
    built = { ...r, byId: new Map(r.exercises.map((exercise) => [exercise.id, exercise])) };
  }
  return built;
}

/** What start-up paths need to know about a built-in without building the whole library. */
export interface BuiltinMeta {
  pattern: MovementPattern;
  /** Set for a hidden duplicate: the entry its history belongs to. */
  canonicalId?: string;
}

let meta: Map<string, BuiltinMeta> | null = null;

/**
 * Id, movement pattern and canonical entry of every built-in, in library order, read straight
 * from the family specs exactly as buildLibrary derives them (tests compare the two).
 */
function metaIndex(): Map<string, BuiltinMeta> {
  if (!meta) {
    meta = new Map();
    for (const spec of FAMILIES)
      for (const variant of spec.variants) {
        const id = variant.key ? `${spec.family}-${variant.key}` : spec.family;
        meta.set(id, { pattern: variant.pattern ?? spec.pattern, ...(variant.canonical ? { canonicalId: variant.canonical } : {}) });
      }
  }
  return meta;
}

/** Pattern and canonical entry of a built-in id (undefined when it is not a built-in). */
export function builtinMeta(id: string): BuiltinMeta | undefined {
  return metaIndex().get(id);
}

/** Built-ins that are hidden duplicates of `canonicalId`, in library order. */
export function hiddenDuplicatesOf(canonicalId: string): string[] {
  const out: string[] = [];
  for (const [id, m] of metaIndex()) if (m.canonicalId === canonicalId) out.push(id);
  return out;
}

let setupCounts: Map<string, number> | null = null;

/**
 * How many of a built-in's instructions are its equipment setup (they always come first; the
 * movement steps follow). Undefined for ids that are not built-ins. Read from the family specs,
 * so the detail screen can split "Setup" from "Steps" without building the library.
 */
export function builtinSetupSteps(id: string): number | undefined {
  if (!setupCounts) {
    setupCounts = new Map();
    for (const spec of FAMILIES) for (const variant of spec.variants) setupCounts.set(variant.key ? `${spec.family}-${variant.key}` : spec.family, variant.setup.length);
  }
  return setupCounts.get(id);
}

let relatedIndex: Map<string, readonly string[]> | null = null;

/**
 * Families the library lists as related to `family` (most similar first), read from the family
 * specs without building the library. Empty for unknown families.
 */
export function relatedFamilies(family: string | null | undefined): readonly string[] {
  return (family && relatedMap().get(family)) || [];
}

/** True when `family` is a built-in family slug. */
export function isBuiltinFamily(family: string | null | undefined): boolean {
  return !!family && relatedMap().has(family);
}

/** The id of a family's main (first declared) variant, or null for unknown families. */
export function familyMainId(family: string | null | undefined): string | null {
  if (!family) return null;
  const spec = FAMILIES.find((f) => f.family === family);
  const first = spec?.variants[0];
  return spec && first ? (first.key ? `${spec.family}-${first.key}` : spec.family) : null;
}

function relatedMap(): Map<string, readonly string[]> {
  if (!relatedIndex) {
    relatedIndex = new Map();
    for (const spec of FAMILIES) relatedIndex.set(spec.family, spec.related ?? []);
  }
  return relatedIndex;
}

/** True once the full library has been built (start-up should not need it). */
export function isLibraryBuilt(): boolean {
  return built != null;
}

/** Every built-in exercise (the same array on every call). */
export function exerciseLibrary(): ExerciseDef[] {
  return library().exercises;
}

/** Authoring problems found while building (should always be empty; checked by tests). */
export function exerciseLibraryProblems(): readonly string[] {
  return library().problems;
}

export function getExerciseDef(id: string): ExerciseDef | undefined {
  return library().byId.get(id);
}
