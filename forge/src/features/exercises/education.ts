/**
 * Exercise education helpers (pure): splitting a built-in's instructions into setup and steps,
 * and counting how much of the library has each kind of teaching content (used by tests and
 * docs/14-EXERCISE-EDUCATION.md).
 */
import type { EquipmentType, ExerciseCategory, MovementPattern } from '@/core/types';
import { REHAB_NOTE } from '@/data/exercises/builder';
import { guidanceFor } from '@/data/exercises/guidance';
import { demoImageFor } from '@/data/exercises/demoImages';
import { builtinSetupSteps } from '@/data/exercises/library';
import { verifiedVideoFor } from '@/data/exercises/videos';

import { movementFor } from './movements';
import { PATTERN_FAMILY } from './pictograms';

/**
 * A built-in's instructions in three parts: equipment setup (always first), the movement steps,
 * and the general rehab note (rehab entries only). Custom exercises have no known split, so all
 * their instructions are steps.
 */
export function splitInstructions(ex: { id: string; isBuiltin: boolean; instructions: readonly string[] }): { setup: string[]; steps: string[]; note: string | null } {
  const all = [...ex.instructions];
  const note = ex.isBuiltin && all[all.length - 1] === REHAB_NOTE ? (all.pop() ?? null) : null;
  const n = Math.min(ex.isBuiltin ? (builtinSetupSteps(ex.id) ?? 0) : 0, all.length);
  return { setup: all.slice(0, n), steps: all.slice(n), note };
}

export interface EducationCoverage {
  exercises: number;
  withSetup: number;
  withSteps: number;
  withCues: number;
  withMistakes: number;
  withAlternatives: number;
  withPrimary: number;
  withSecondary: number;
  /** Exercises with an animated demonstration, and with only a static pictogram. */
  animated: number;
  pictogramOnly: number;
  /** Distinct pictogram families and animation keys in use. */
  pictogramFamilies: number;
  animations: number;
  /** Breathing and safety guidance (data/exercises/guidance.ts), and how much is family-specific. */
  withBreathing: number;
  withSafety: number;
  familyGuidance: number;
  /** Checked line illustrations from an openly licensed source (web app; data/exercises/demoImages.ts). */
  illustration: number;
  /** Demonstrations beyond the drawings: checked videos, and the labelled YouTube search fallback. */
  verifiedVideo: number;
  searchFallback: number;
  /** Exercises with a video link the person added themselves (only known on a device; 0 in the library audit). */
  userLinks: number;
}

interface Def {
  id: string;
  family?: string | null;
  category?: ExerciseCategory | null;
  equipment?: EquipmentType;
  pattern: MovementPattern;
  instructions: readonly string[];
  cues?: readonly string[];
  mistakes?: readonly string[];
  alternatives?: readonly string[];
  primary: readonly string[];
  secondary?: readonly string[];
}

/**
 * How much teaching content the given built-ins have. `userLinks` is the set of exercise ids the
 * person has added their own video links to (from the device; leave it out for the library).
 */
export function educationCoverage(defs: readonly Def[], opts: { userLinks?: ReadonlySet<string> } = {}): EducationCoverage {
  const fams = new Set<string>();
  const anims = new Set<string>();
  const out: EducationCoverage = {
    exercises: defs.length,
    withSetup: 0,
    withSteps: 0,
    withCues: 0,
    withMistakes: 0,
    withAlternatives: 0,
    withPrimary: 0,
    withSecondary: 0,
    animated: 0,
    pictogramOnly: 0,
    pictogramFamilies: 0,
    animations: 0,
    withBreathing: 0,
    withSafety: 0,
    familyGuidance: 0,
    illustration: 0,
    verifiedVideo: 0,
    searchFallback: 0,
    userLinks: 0,
  };
  for (const d of defs) {
    const parts = splitInstructions({ id: d.id, isBuiltin: true, instructions: d.instructions });
    if (parts.setup.length) out.withSetup++;
    if (parts.steps.length) out.withSteps++;
    if (d.cues?.length) out.withCues++;
    if (d.mistakes?.length) out.withMistakes++;
    if (d.alternatives?.length) out.withAlternatives++;
    if (d.primary.length) out.withPrimary++;
    if (d.secondary?.length) out.withSecondary++;
    fams.add(PATTERN_FAMILY[d.pattern]);
    const move = movementFor({ family: d.family, category: d.category, pattern: d.pattern });
    if (move) {
      out.animated++;
      anims.add(move);
    } else out.pictogramOnly++;
    const g = guidanceFor({ pattern: d.pattern, category: d.category ?? 'strength', equipment: d.equipment ?? 'other', family: d.family, isBuiltin: true });
    if (g.breathing) out.withBreathing++;
    if (g.safety.length) out.withSafety++;
    if (g.source === 'family') out.familyGuidance++;
    if (demoImageFor(d.id)) out.illustration++;
    if (verifiedVideoFor(d.id)) out.verifiedVideo++;
    else out.searchFallback++;
    if (opts.userLinks?.has(d.id)) out.userLinks++;
  }
  out.pictogramFamilies = fams.size;
  out.animations = anims.size;
  return out;
}
