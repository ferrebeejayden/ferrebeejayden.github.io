import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEGACY_NAMES } from '@/data/exercises/legacyNames';
import { EQUIPMENT, EXERCISE_CATEGORIES, LOAD_TYPES, MOVEMENT_PATTERNS, MUSCLES, TRACKING_METRICS, type EquipmentType, type ExerciseCategory, type ExerciseDef } from '@/core/types';
import { REHAB_NOTE } from '@/data/exercises/builder';
import { EXERCISES, EXERCISE_LIBRARY_PROBLEMS, EXERCISE_LIBRARY_VERSION, getExerciseDef } from '@/data/exercises';

const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Collects every entry that fails a predicate so a failure names the offenders. */
function offenders(predicate: (e: ExerciseDef) => boolean): string[] {
  return EXERCISES.filter(predicate).map((e) => e.id);
}

function countBy<K extends string>(key: (e: ExerciseDef) => K): Map<K, number> {
  const counts = new Map<K, number>();
  for (const e of EXERCISES) counts.set(key(e), (counts.get(key(e)) ?? 0) + 1);
  return counts;
}

const isNonEmptyStringArray = (value: unknown): boolean => Array.isArray(value) && value.every((s) => typeof s === 'string' && s.trim().length > 0);

describe('exercise library: shape', () => {
  it('builds without authoring problems', () => {
    expect(EXERCISE_LIBRARY_PROBLEMS).toEqual([]);
  });

  // 1.6.0 bumped the version to 3: built-in muscle roles were regraded
  // (stabilisers split out), and a higher version makes existing installs
  // re-seed the built-in rows on upgrade.
  it('has a library version', () => {
    // 3 (Phase 12): three family steps were corrected (lateral raise, skull crusher, hip
    // adduction) as well, so existing databases re-seed the built-in instructions.
    expect(EXERCISE_LIBRARY_VERSION).toBe(3);
  });

  it('has between 800 and 1200 entries', () => {
    expect(EXERCISES.length).toBeGreaterThanOrEqual(800);
    expect(EXERCISES.length).toBeLessThanOrEqual(1200);
  });

  it('has unique kebab-case ids', () => {
    expect(offenders((e) => !ID_PATTERN.test(e.id))).toEqual([]);
    const seen = new Set<string>();
    const dupes: string[] = [];
    for (const e of EXERCISES) {
      if (seen.has(e.id)) dupes.push(e.id);
      seen.add(e.id);
    }
    expect(dupes).toEqual([]);
  });

  it('has unique names (case-insensitive)', () => {
    const seen = new Map<string, string>();
    const dupes: string[] = [];
    for (const e of EXERCISES) {
      const key = e.name.trim().toLowerCase();
      if (seen.has(key)) dupes.push(`${e.id} duplicates ${seen.get(key)}`);
      seen.set(key, e.id);
    }
    expect(dupes).toEqual([]);
  });

  it('uses title-cased names', () => {
    const SMALL_WORDS = new Set(['a', 'an', 'and', 'at', 'for', 'in', 'of', 'on', 'or', 'over', 'the', 'to', 'with']);
    const bad = EXERCISES.filter((e) =>
      e.name.split(' ').some((word, i) => {
        if (i > 0 && SMALL_WORDS.has(word)) return false;
        // Inside hyphenated compounds, small words stay lower case ("High-to-Low").
        return word.split('-').some((part, j) => !(j > 0 && SMALL_WORDS.has(part)) && !/^[A-Z0-9(]/.test(part));
      }),
    ).map((e) => e.name);
    expect(bad).toEqual([]);
  });

  it('gives every entry a family slug and at least one alias', () => {
    expect(offenders((e) => !ID_PATTERN.test(e.family))).toEqual([]);
    expect(offenders((e) => !isNonEmptyStringArray(e.aliases) || e.aliases.length === 0)).toEqual([]);
  });

  it('does not share an alias between exercises', () => {
    const owners = new Map<string, string>();
    const shared: string[] = [];
    for (const e of EXERCISES) {
      for (const alias of new Set(e.aliases.map(normalize))) {
        const owner = owners.get(alias);
        if (owner) shared.push(`"${alias}" is used by ${owner} and ${e.id}`);
        else owners.set(alias, e.id);
      }
    }
    expect(shared).toEqual([]);
  });

  it('does not use another exercise name as an alias', () => {
    const names = new Map(EXERCISES.map((e) => [normalize(e.name), e.id]));
    const clashes: string[] = [];
    for (const e of EXERCISES) {
      for (const alias of e.aliases) {
        const owner = names.get(normalize(alias));
        if (owner) clashes.push(`${e.id}: "${alias}" is the name of ${owner}`);
      }
    }
    expect(clashes).toEqual([]);
  });
});

describe('exercise library: enums and muscles', () => {
  const muscles = new Set<string>(MUSCLES);

  it('uses only known enum values', () => {
    const equipment = new Set<string>(EQUIPMENT);
    const categories = new Set<string>(EXERCISE_CATEGORIES);
    const patterns = new Set<string>(MOVEMENT_PATTERNS);
    const metrics = new Set<string>(TRACKING_METRICS);
    const loadTypes = new Set<string>(LOAD_TYPES);
    expect(offenders((e) => !equipment.has(e.equipment))).toEqual([]);
    expect(offenders((e) => !categories.has(e.category))).toEqual([]);
    expect(offenders((e) => !patterns.has(e.pattern))).toEqual([]);
    expect(offenders((e) => !metrics.has(e.metric))).toEqual([]);
    expect(offenders((e) => !loadTypes.has(e.loadType))).toEqual([]);
    expect(offenders((e) => e.mechanic !== 'compound' && e.mechanic !== 'isolation')).toEqual([]);
    expect(offenders((e) => !['beginner', 'intermediate', 'advanced'].includes(e.level))).toEqual([]);
    expect(offenders((e) => typeof e.unilateral !== 'boolean')).toEqual([]);
  });

  it('lists valid, non-overlapping, non-duplicated muscles', () => {
    expect(offenders((e) => e.primary.length === 0)).toEqual([]);
    expect(offenders((e) => [...e.primary, ...e.secondary].some((m) => !muscles.has(m)))).toEqual([]);
    expect(offenders((e) => new Set(e.primary).size !== e.primary.length)).toEqual([]);
    expect(offenders((e) => new Set(e.secondary).size !== e.secondary.length)).toEqual([]);
    expect(offenders((e) => e.primary.some((m) => e.secondary.includes(m)))).toEqual([]);
  });
});

describe('exercise library: coaching text', () => {
  it('has 3-6 instructions, 2-5 cues and 2-4 mistakes, all non-empty', () => {
    expect(offenders((e) => !isNonEmptyStringArray(e.instructions))).toEqual([]);
    expect(offenders((e) => !isNonEmptyStringArray(e.cues))).toEqual([]);
    expect(offenders((e) => !isNonEmptyStringArray(e.mistakes))).toEqual([]);
    expect(offenders((e) => e.instructions.length < 3 || e.instructions.length > 6)).toEqual([]);
    expect(offenders((e) => e.cues.length < 2 || e.cues.length > 5)).toEqual([]);
    expect(offenders((e) => e.mistakes.length < 2 || e.mistakes.length > 4)).toEqual([]);
  });

  it('marks rehab entries as general exercise, not treatment', () => {
    expect(offenders((e) => e.category === 'rehab' && !e.instructions.includes(REHAB_NOTE))).toEqual([]);
  });

  it('avoids medical claims', () => {
    const CLAIM = /\b(cures?|heals?|healing|prevents? injur\w*|injury[- ]proof|guarantee[sd]?|fix(es)? (your )?(pain|posture))\b/i;
    const bad = EXERCISES.filter((e) => [e.name, ...e.aliases, ...e.instructions, ...e.cues, ...e.mistakes].some((text) => CLAIM.test(text))).map((e) => e.id);
    expect(bad).toEqual([]);
  });
});

describe('exercise library: prescriptions', () => {
  it('has a sensible rep range', () => {
    expect(offenders((e) => e.repRange.length !== 2 || !Number.isInteger(e.repRange[0]) || !Number.isInteger(e.repRange[1]) || e.repRange[0] < 1 || e.repRange[0] > e.repRange[1] || e.repRange[1] > 50)).toEqual([]);
  });

  it('has rest between 0 and 600 seconds', () => {
    expect(offenders((e) => !Number.isFinite(e.restSec) || e.restSec < 0 || e.restSec > 600)).toEqual([]);
  });
});

describe('exercise library: tracking', () => {
  it('keeps metric and load type consistent', () => {
    const unloaded = new Set(['reps_only', 'duration', 'distance_duration']);
    expect(offenders((e) => unloaded.has(e.metric) && e.loadType !== 'none')).toEqual([]);
    expect(offenders((e) => !unloaded.has(e.metric) && e.loadType === 'none')).toEqual([]);
    expect(offenders((e) => (e.loadType === 'bodyweight_added' || e.loadType === 'assisted') && e.metric !== 'weight_reps')).toEqual([]);
    expect(offenders((e) => e.loadType === 'per_dumbbell' && e.equipment !== 'dumbbell' && e.equipment !== 'kettlebell')).toEqual([]);
  });

  it('applies the load-type defaults for each kind of equipment', () => {
    const expected: Partial<Record<EquipmentType, string[]>> = {
      barbell: ['total'],
      ez_bar: ['total'],
      trap_bar: ['total'],
      landmine: ['total'],
      smith_machine: ['total'],
      sled: ['total'],
      medicine_ball: ['total'],
      dumbbell: ['per_dumbbell', 'total'],
      kettlebell: ['per_dumbbell', 'total'],
      machine_plate: ['per_side'],
      hammer_strength: ['per_side'],
      mts: ['per_side'],
      machine_selectorized: ['stack'],
      cable: ['stack'],
      assisted_machine: ['assisted'],
      bodyweight: ['bodyweight_added', 'total'],
      band: ['assisted'],
    };
    const bad = EXERCISES.filter((e) => {
      if (e.loadType === 'none') return false;
      const allowed = expected[e.equipment];
      return allowed !== undefined && !allowed.includes(e.loadType);
    }).map((e) => `${e.id} (${e.equipment}: ${e.loadType})`);
    expect(bad).toEqual([]);
  });

  it('logs plain bodyweight and band work as reps without load', () => {
    const bad = EXERCISES.filter((e) => (e.equipment === 'bodyweight' || e.equipment === 'band') && e.metric === 'weight_reps' && e.loadType !== 'bodyweight_added' && e.loadType !== 'assisted').map((e) => e.id);
    expect(bad).toEqual([]);
  });

  it('uses unloaded duration/distance metrics for cardio, stretching and mobility', () => {
    expect(offenders((e) => e.category === 'cardio' && !['distance_duration', 'duration', 'weight_distance', 'reps_only'].includes(e.metric))).toEqual([]);
    expect(offenders((e) => e.category === 'stretching' && e.metric !== 'duration')).toEqual([]);
    expect(offenders((e) => e.category === 'mobility' && !['duration', 'reps_only', 'distance_duration', 'weight_duration'].includes(e.metric))).toEqual([]);
    expect(offenders((e) => e.equipment === 'sled' && e.metric !== 'weight_distance')).toEqual([]);
  });

  it('flags per-limb dumbbell work as unilateral', () => {
    expect(offenders((e) => /\b(Single|One)-(Arm|Leg)\b/.test(e.name) && !e.unilateral)).toEqual([]);
  });
});

describe('exercise library: alternatives', () => {
  it('points only at real, distinct exercises', () => {
    const bad: string[] = [];
    for (const e of EXERCISES) {
      if (new Set(e.alternatives).size !== e.alternatives.length) bad.push(`${e.id}: duplicate alternative`);
      for (const alt of e.alternatives) {
        if (alt === e.id) bad.push(`${e.id}: lists itself`);
        if (!getExerciseDef(alt)) bad.push(`${e.id}: unknown alternative ${alt}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('gives every strength exercise at least one alternative and every entry 3-6', () => {
    expect(offenders((e) => e.category === 'strength' && e.alternatives.length < 1)).toEqual([]);
    expect(offenders((e) => e.alternatives.length < 3 || e.alternatives.length > 6)).toEqual([]);
  });

  it('lists same-family variants first', () => {
    const familySize = countBy((e) => e.family);
    const bad = EXERCISES.filter((e) => {
      if ((familySize.get(e.family) ?? 0) < 2) return false;
      return getExerciseDef(e.alternatives[0] ?? '')?.family !== e.family;
    }).map((e) => e.id);
    expect(bad).toEqual([]);
  });

  it('offers common swaps before technique variants', () => {
    const alts = (id: string) => getExerciseDef(id)!.alternatives;
    expect(alts('bench-press-dumbbell').slice(0, 2)).toEqual(['bench-press-barbell', 'bench-press-selectorized']);
    expect(alts('bench-press-barbell')[0]).toBe('bench-press-dumbbell');
    expect(alts('bench-press-barbell-paused')[0]).toBe('bench-press-barbell');
    expect(alts('hip-thrust-selectorized')[0]).toBe('hip-thrust-barbell');
  });
});

describe('exercise library: required content', () => {
  it('includes every incline press variant with the exact id and name (and its v1 name as an alias)', () => {
    const required: [string, string, string, EquipmentType][] = [
      ['incline-press-dumbbell', 'Incline Bench Press (Dumbbell)', 'Incline Dumbbell Press', 'dumbbell'],
      ['incline-press-barbell', 'Incline Bench Press (Barbell)', 'Incline Barbell Press', 'barbell'],
      ['incline-press-smith', 'Incline Bench Press (Smith Machine)', 'Incline Smith Machine Press', 'smith_machine'],
      ['incline-press-plate-loaded', 'Incline Chest Press (Plate-Loaded)', 'Incline Plate-Loaded Press', 'machine_plate'],
      ['incline-press-mts', 'Incline Chest Press (MTS)', 'Incline MTS Press', 'mts'],
      ['incline-press-selectorized', 'Incline Chest Press (Machine)', 'Incline Selectorized Machine Press', 'machine_selectorized'],
      ['incline-press-hammer-strength', 'Incline Chest Press (Hammer Strength)', 'Hammer Strength Incline Press', 'hammer_strength'],
    ];
    for (const [id, name, v1Name, equipment] of required) {
      const def = getExerciseDef(id);
      expect(def, id).toBeDefined();
      expect(def?.name).toBe(name);
      expect(def?.aliases).toContain(v1Name);
      expect(def?.equipment).toBe(equipment);
      expect(def?.family).toBe('incline-press');
      expect(def?.pattern).toBe('incline_push');
    }
    expect(getExerciseDef('incline-press-dumbbell')?.loadType).toBe('per_dumbbell');
    expect(getExerciseDef('incline-press-barbell')?.loadType).toBe('total');
    expect(getExerciseDef('incline-press-smith')?.loadType).toBe('total');
    expect(getExerciseDef('incline-press-plate-loaded')?.loadType).toBe('per_side');
    expect(getExerciseDef('incline-press-hammer-strength')?.loadType).toBe('per_side');
    expect(getExerciseDef('incline-press-mts')?.loadType).toBe('per_side');
    expect(getExerciseDef('incline-press-selectorized')?.loadType).toBe('stack');
  });

  it('covers every major equipment type', () => {
    const counts = countBy((e) => e.equipment);
    const minimums: [EquipmentType, number][] = [
      ['barbell', 15],
      ['dumbbell', 15],
      ['cable', 15],
      ['smith_machine', 15],
      ['machine_plate', 15],
      ['machine_selectorized', 15],
      ['bodyweight', 15],
      ['hammer_strength', 8],
      ['mts', 8],
      ['kettlebell', 8],
      ['band', 8],
    ];
    for (const [equipment, min] of minimums) {
      expect(counts.get(equipment) ?? 0, equipment).toBeGreaterThanOrEqual(min);
    }
    expect(counts.get('assisted_machine') ?? 0).toBeGreaterThanOrEqual(3);
    expect(EXERCISES.filter((e) => e.equipment === 'band' && e.loadType === 'assisted').length).toBeGreaterThanOrEqual(3);
  });

  it('covers every major category', () => {
    const counts = countBy((e) => e.category);
    const minimums: [ExerciseCategory, number][] = [
      ['olympic', 10],
      ['calisthenics', 10],
      ['cardio', 10],
      ['mobility', 10],
      ['stretching', 10],
      ['rehab', 10],
      ['strongman', 10],
      ['plyometric', 10],
    ];
    for (const [category, min] of minimums) {
      expect(counts.get(category) ?? 0, category).toBeGreaterThanOrEqual(min);
    }
  });
});

describe('getExerciseDef', () => {
  it('finds entries by id', () => {
    for (const e of EXERCISES) expect(getExerciseDef(e.id)).toBe(e);
  });

  it('returns undefined for unknown ids', () => {
    expect(getExerciseDef('not-a-real-exercise')).toBeUndefined();
    expect(getExerciseDef('')).toBeUndefined();
  });
});

describe('exercise library: upgrades keep old references working', () => {
  const v1Ids: string[] = JSON.parse(readFileSync(path.join(__dirname, 'fixtures/exercise-ids-v1.json'), 'utf8'));

  it('still contains every id shipped in library version 1', () => {
    expect(v1Ids.length).toBe(962);
    expect(v1Ids.filter((id) => !getExerciseDef(id))).toEqual([]);
  });

  it('keeps every renamed v1 name as an alias of the same id', () => {
    // An alias, or the new name itself once punctuation is ignored ("Hip Adduction Machine" → "Hip Adduction (Machine)").
    const bad = Object.entries(LEGACY_NAMES).filter(([id, old]) => {
      const def = getExerciseDef(id);
      return !def || ![def.name, ...def.aliases].map(normalize).includes(normalize(old));
    });
    expect(bad).toEqual([]);
    expect(Object.keys(LEGACY_NAMES).length).toBeGreaterThan(500);
  });

  it('names loaded variants "Movement (Equipment)"', () => {
    const malformed = EXERCISES.filter((e) => /[()]/.test(e.name) && !/^[^()]+ \([^()]+\)$/.test(e.name)).map((e) => e.name);
    expect(malformed).toEqual([]);
    // The old "Equipment Movement" order is gone for the common implements.
    const oldStyle = EXERCISES.filter((e) => /^(Barbell|Dumbbell|Cable|Smith Machine|Selectorized Machine|Plate-Loaded|EZ-Bar) /.test(e.name) && e.name !== 'Dumbbell Swing').map((e) => e.name);
    expect(oldStyle).toEqual([]);
    expect(getExerciseDef('bench-press-barbell')?.name).toBe('Bench Press (Barbell)');
    expect(getExerciseDef('chest-fly-pec-deck')?.name).toBe('Pec Deck (Machine)');
  });

  it('gives "Movement (Equipment)" names an equipment-first alias for speech and imports', () => {
    expect(getExerciseDef('bench-press-dumbbell')?.aliases).toContain('Dumbbell Bench Press');
    expect(getExerciseDef('lateral-raise-dumbbell')?.aliases.map((a) => a.toLowerCase())).toContain('dumbbell lateral raise');
    expect(getExerciseDef('hip-thrust-selectorized')?.aliases.map((a) => a.toLowerCase())).toContain('machine hip thrust');
  });

  it('resolves hidden duplicates to a visible canonical entry that tracks the same way', () => {
    for (const e of EXERCISES.filter((x) => x.canonicalId)) {
      const canonical = getExerciseDef(e.canonicalId!);
      expect(canonical, e.id).toBeDefined();
      expect(canonical?.canonicalId).toBeUndefined();
      expect([canonical?.metric, canonical?.loadType]).toEqual([e.metric, e.loadType]);
    }
    const hidden = new Set(EXERCISES.filter((x) => x.canonicalId).map((x) => x.id));
    expect(EXERCISES.filter((e) => e.alternatives.some((a) => hidden.has(a))).map((e) => e.id)).toEqual([]);
  });

  it('passes the library audit script', () => {
    const run = spawnSync(process.execPath, [path.join(__dirname, '../scripts/audit-exercises.cjs'), '--json'], { encoding: 'utf8' });
    const summary = JSON.parse(run.stdout);
    expect(summary.hard).toEqual({});
    expect(summary.info.mustHave).toMatch(/^(\d+)\/\1$/);
    expect(run.status).toBe(0);
  });
});
