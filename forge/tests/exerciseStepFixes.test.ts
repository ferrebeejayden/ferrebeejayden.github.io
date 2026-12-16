/**
 * Phase 12 (demonstrations audit, docs/qa/phase12-audit/demos.md §7): three shared family steps
 * contradicted some variants' set-up lines. Each variant now reads set-up, then a step that fits
 * every variant of the family.
 */
import { describe, expect, it } from 'vitest';

import { getExerciseDef } from '@/data/exercises';

const steps = (id: string) => {
  const d = getExerciseDef(id);
  expect(d, id).toBeDefined();
  return d!.instructions;
};

describe('exercise step text fixes', () => {
  it('lateral raise: no "stand" step after a seated, lying or cable set-up', () => {
    for (const id of ['lateral-raise-dumbbell', 'lateral-raise-dumbbell-seated', 'lateral-raise-dumbbell-lying', 'lateral-raise-cable-single-arm']) {
      const s = steps(id);
      expect(s[1], id).toBe('Brace your midsection and keep your torso still.');
      expect(s.join(' '), id).not.toContain('Stand tall with a slight forward lean');
    }
    expect(steps('lateral-raise-dumbbell-seated')[0]).toBe('Sit on the end of a bench with your back tall, holding a dumbbell at each side.');
  });

  it('skull crusher: one set-up line, then the start position', () => {
    for (const id of ['skull-crusher-dumbbell', 'skull-crusher-ez-bar', 'skull-crusher-barbell', 'skull-crusher-cable']) {
      const s = steps(id);
      expect(
        s.filter((x) => x.startsWith('Lie ') || x.startsWith('Place a flat bench')),
        id,
      ).toHaveLength(1);
      expect(s[1], id).toBe('Start with your arms straight and the weight over your shoulders.');
    }
  });

  it('hip adduction: no "sit or stand" step for the standing and seated versions', () => {
    for (const id of ['hip-adduction-cable', 'hip-adduction-selectorized', 'hip-adduction-band']) {
      const s = steps(id);
      expect(s[1], id).toBe('Keep your torso tall and your midsection braced.');
      expect(s.join(' '), id).not.toContain('Sit or stand');
    }
    // The side-lying version keeps its own steps.
    expect(steps('hip-adduction-side-lying')[1]).toBe('Keep your hips stacked and your bottom leg straight.');
  });
});
