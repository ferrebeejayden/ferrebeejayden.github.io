/**
 * 1.5.1 usability finding (U7): "Home dumbbells" is described as "Adjustable dumbbells and a bench
 * at home", but plans for it used band-assisted pull-ups and band pulldowns, which need bands and a
 * bar the user never said they had. Home dumbbells now means dumbbells, a bench and bodyweight; a
 * pull-up bar is a specific item the home places ask about.
 */
import { describe, expect, it } from 'vitest';
import { blocks } from '@/core/training/equipmentItems';
import { generatePlan, type GeneratorInput } from '@/core/training/planGenerator';
import type { ExerciseInfo, PlanLevel } from '@/core/training/planTypes';
import { exerciseLibrary } from '@/data/exercises';
import { itemExclusions } from '@/features/plans/equipment';

const lib = exerciseLibrary();
const byId = new Map(lib.map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const facts = (id: string) => {
  const e = byId.get(id)!;
  return { id, equipment: e.equipment, pattern: e.pattern, primary: e.primary, family: e.family };
};
const ids = (d: ReturnType<typeof generatePlan>) => d.sessions.flatMap((s) => s.exercises.map((x) => x.exerciseId));
const base = (level: PlanLevel, extra: Partial<GeneratorInput> = {}): GeneratorInput => ({
  daysPerWeek: 4,
  sessionMinutes: 45,
  goal: 'hypertrophy',
  level,
  equipment: 'home_dumbbell',
  scheduleMode: 'calendar',
  ...extra,
});

describe('a pull-up bar is a specific item', () => {
  it('blocks movements done hanging from a bar, and nothing else', () => {
    for (const id of ['pull-up', 'chin-up', 'pull-up-band-assisted', 'chin-up-eccentric', 'leg-raise-hanging-knee', 'leg-raise-toes-to-bar', 'dead-hang', 'muscle-up-bar'])
      expect(blocks('pullup_bar', facts(id)), id).toBe(true);
    // The gym's assisted machine has its own bar; rows, push-ups and dumbbell work need none.
    for (const id of ['pull-up-assisted-machine', 'single-arm-row-dumbbell', 'push-up', 'inverted-row', 'goblet-squat-dumbbell'])
      expect(blocks('pullup_bar', facts(id)), id).toBe(false);
  });
});

describe('home dumbbells means dumbbells, a bench and bodyweight', () => {
  for (const level of ['beginner', 'intermediate', 'advanced'] as const)
    it(`${level}: no bands, kettlebells or gym equipment`, () => {
      const used = ids(generatePlan(base(level), lookup));
      expect(used.length).toBeGreaterThan(8);
      for (const id of used) expect(['dumbbell', 'bodyweight'], id).toContain(byId.get(id)!.equipment);
    });

  it('without a pull-up bar, nothing hangs from one', () => {
    const exclude = itemExclusions(['pullup_bar']);
    for (const level of ['beginner', 'intermediate', 'advanced'] as const) {
      const used = ids(generatePlan(base(level, { unavailableExercises: exclude, daysPerWeek: 5, sessionMinutes: 60 }), lookup));
      for (const id of used) expect(blocks('pullup_bar', facts(id)), `${level} ${id}`).toBe(false);
    }
  });
});
