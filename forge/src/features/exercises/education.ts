/**
 * Exercise education helpers (pure): splitting a built-in's instructions into setup and steps,
 * and counting how much of the library has each kind of teaching content (used by tests and
 * docs/14-EXERCISE-EDUCATION.md).
 */
import type { MovementPattern } from '@/core/types';
import { REHAB_NOTE } from '@/data/exercises/builder';
import { builtinSetupSteps } from '@/data/exercises/library';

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
}

interface Def {
  id: string;
  family?: string | null;
  category?: string | null;
  pattern: MovementPattern;
  instructions: readonly string[];
  cues?: readonly string[];
  mistakes?: readonly string[];
  alternatives?: readonly string[];
  primary: readonly string[];
  secondary?: readonly string[];
}

export function educationCoverage(defs: readonly Def[]): EducationCoverage {
  const fams = new Set<string>();
  const anims = new Set<string>();
  const out: EducationCoverage = { exercises: defs.length, withSetup: 0, withSteps: 0, withCues: 0, withMistakes: 0, withAlternatives: 0, withPrimary: 0, withSecondary: 0, animated: 0, pictogramOnly: 0, pictogramFamilies: 0, animations: 0 };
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
  }
  out.pictogramFamilies = fams.size;
  out.animations = anims.size;
  return out;
}
