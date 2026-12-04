/**
 * Exercise definitions travelling inside shared templates/programs.
 *
 * Single-exercise sharing lives in `src/features/exercises/share.ts`; this adapter handles the
 * exercises inside a shared template or program. Names are compared with the exercise search's
 * canonical words (case, punctuation, plurals and abbreviations ignored), and built-ins match on
 * their aliases too, so names from before the library's "Movement (Equipment)" renaming still map.
 *
 * Import never edits an existing exercise: it reuses a matching one or creates a new custom one.
 */
import {
  EQUIPMENT,
  EXERCISE_CATEGORIES,
  LOAD_TYPES,
  MOVEMENT_PATTERNS,
  MUSCLES,
  TRACKING_METRICS,
  type Difficulty,
  type EquipmentType,
  type ExerciseCategory,
  type LoadType,
  type Mechanic,
  type MovementPattern,
  type MuscleId,
  type TrackingMetric,
} from '@/core/types';
import { db } from '@/db/driver';
import { canonicalWords } from '@/db/repos/exerciseSearch';
import { getExercises, invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';

export interface SharedExerciseDef {
  id: string;
  builtin: boolean;
  name: string;
  aliases: string[];
  primary: MuscleId[];
  secondary: MuscleId[];
  equipment: EquipmentType;
  category: ExerciseCategory;
  pattern: MovementPattern;
  mechanic: Mechanic;
  level: Difficulty;
  metric: TrackingMetric;
  loadType: LoadType;
  unilateral: boolean;
  instructions: string[];
  cues: string[];
  repMin: number;
  repMax: number;
  restSec: number;
}

export interface ExerciseShareAdapter {
  /** Definitions for the given exercise ids (built-ins carry no instructions; the recipient has them). */
  exportDefs(ids: string[]): SharedExerciseDef[];
  /** Maps each shared exercise id to a local id, reusing matches and creating custom exercises otherwise. */
  resolveOnImport(defs: SharedExerciseDef[]): { ids: Map<string, string>; created: number };
}

const norm = (s: string) => canonicalWords(s).join(' ');

const parseAliases = (json: string | null): string[] => {
  try {
    const v = JSON.parse(json ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

const pick = <T extends string>(v: string, allowed: readonly T[], fallback: T): T => ((allowed as readonly string[]).includes(v) ? (v as T) : fallback);

export const localExerciseShare: ExerciseShareAdapter = {
  exportDefs(ids) {
    const found = getExercises(ids);
    return [...new Set(ids)]
      .map((id) => found.get(id))
      .filter((e): e is NonNullable<typeof e> => !!e)
      .map((e) => ({
        id: e.id,
        builtin: e.isBuiltin,
        name: e.name.slice(0, 80),
        aliases: e.isBuiltin ? [] : e.aliases.slice(0, 10),
        primary: e.primary,
        secondary: e.secondary,
        equipment: e.equipment,
        category: e.category,
        pattern: e.pattern,
        mechanic: e.mechanic,
        level: e.level,
        metric: e.metric,
        loadType: e.loadType,
        unilateral: e.unilateral,
        instructions: e.isBuiltin ? [] : e.instructions.slice(0, 20),
        cues: e.isBuiltin ? [] : e.cues.slice(0, 20),
        repMin: e.repMin,
        repMax: e.repMax,
        restSec: e.restSec,
      }));
  },

  resolveOnImport(defs) {
    const ids = new Map<string, string>();
    let created = 0;
    const local = db().all<{ id: string; name: string; equipment: string; is_builtin: number; aliases_json: string | null }>(
      'SELECT id, name, equipment, is_builtin, aliases_json FROM exercises WHERE deleted_at IS NULL',
    );
    const byId = new Map(local.map((e) => [e.id, e]));
    const customByKey = new Map<string, string>();
    const builtinByName = new Map<string, string>();
    const builtinByAlias = new Map<string, string>();
    for (const e of local) {
      if (e.is_builtin) {
        builtinByName.set(norm(e.name), e.id);
        for (const a of parseAliases(e.aliases_json)) if (!builtinByAlias.has(norm(a))) builtinByAlias.set(norm(a), e.id);
      } else customByKey.set(`${norm(e.name)}|${e.equipment}`, e.id);
    }
    for (const d of defs) {
      // 1. Same built-in exercise (same library).
      const same = byId.get(d.id);
      if (d.builtin && same?.is_builtin) {
        ids.set(d.id, d.id);
        continue;
      }
      // 2. A custom exercise of mine with the same name and equipment (e.g. imported before).
      const mine = customByKey.get(`${norm(d.name)}|${d.equipment}`);
      if (mine) {
        ids.set(d.id, mine);
        continue;
      }
      // 3. A built-in with the same name (their custom "Hack Squat" is my library's Hack Squat).
      const builtin = builtinByName.get(norm(d.name)) ?? builtinByAlias.get(norm(d.name));
      if (builtin) {
        ids.set(d.id, builtin);
        continue;
      }
      // 4. New custom exercise with a fresh id (never reuse the sender's id: it could collide).
      const primary = d.primary.filter((m) => (MUSCLES as readonly string[]).includes(m));
      const id = saveCustomExercise({
        name: d.name.slice(0, 80) || 'Shared exercise',
        aliases: d.aliases,
        primary: primary.length ? primary : ['abs'],
        secondary: d.secondary.filter((m) => (MUSCLES as readonly string[]).includes(m)),
        equipment: pick(d.equipment, EQUIPMENT, 'other' as EquipmentType),
        category: pick(d.category, EXERCISE_CATEGORIES, 'strength' as ExerciseCategory),
        pattern: pick(d.pattern, MOVEMENT_PATTERNS, 'other' as MovementPattern),
        mechanic: d.mechanic === 'isolation' ? 'isolation' : 'compound',
        level: d.level === 'beginner' || d.level === 'advanced' ? d.level : 'intermediate',
        metric: pick(d.metric, TRACKING_METRICS, 'weight_reps' as TrackingMetric),
        loadType: pick(d.loadType, LOAD_TYPES, 'total' as LoadType),
        unilateral: d.unilateral,
        instructions: d.instructions,
        cues: d.cues,
        repMin: Math.max(1, Math.min(100, Math.round(d.repMin) || 8)),
        repMax: Math.max(Math.max(1, Math.min(100, Math.round(d.repMin) || 8)), Math.min(100, Math.round(d.repMax) || 12)),
        restSec: Math.max(0, Math.min(900, Math.round(d.restSec) || 120)),
      });
      customByKey.set(`${norm(d.name)}|${d.equipment}`, id);
      ids.set(d.id, id);
      created++;
    }
    if (created) invalidateExerciseIndex();
    return { ids, created };
  },
};

export let exerciseShare: ExerciseShareAdapter = localExerciseShare;

/** For tests or when the exercises workstream's helpers are merged in. */
export function setExerciseShare(a: ExerciseShareAdapter): void {
  exerciseShare = a;
}
