/**
 * Focus areas and the four-day split: an upper-body focus may swap a leg day for an upper day,
 * but not when a leg area is a focus too (the leg focus areas would end up with less than a plan
 * without any focus). Found at integration: chest, side delts and biceps with glutes and calves
 * as priorities gave calves 3 direct sets a week against 6 with no focus at all.
 */
import { describe, expect, it } from 'vitest';

import { chooseSplit, generatePlan, type GeneratorInput } from '@/core/training/planGenerator';
import { weeklyAreaSets } from '@/core/training/planResolve';
import type { ExerciseInfo } from '@/core/training/planTypes';
import type { FocusArea, FocusLevel } from '@/core/types';
import { exerciseLibrary } from '@/data/exercises';

import { focusGain } from './helpers/priority';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const base: GeneratorInput = { daysPerWeek: 4, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar' };
const direct = (focus: Partial<Record<FocusArea, FocusLevel>>) => {
  const d = generatePlan({ ...base, focus }, lookup);
  return { split: d.split, sets: Object.fromEntries(weeklyAreaSets(d, lookup).map((a) => [a.area, a.direct])) as Record<string, number> };
};

describe('four days with focus areas', () => {
  it('an upper-body-only focus may use push/pull/legs + upper', () => {
    expect(chooseSplit({ ...base, focus: { chest: 'priority', side_delts: 'priority', biceps: 'priority' } }).split).toBe('ppl_upper');
  });

  it('with a leg area in the focus too, legs keep two days', () => {
    const focus = { chest: 'priority', side_delts: 'priority', biceps: 'priority', glutes: 'priority', calves: 'priority' } as const;
    expect(chooseSplit({ ...base, focus }).split).toBe('upper_lower');
    const none = direct({});
    const some = direct(focus);
    expect(some.split).toBe('upper_lower');
    for (const a of ['glutes', 'calves'] as const) expect(some.sets[a]).toBeGreaterThanOrEqual(none.sets[a]!);
  });

  // 1.6 (revised requirement): this test only asked that no focus area end *below* the plan
  // without a focus (direct sets >=), so a generator that ignored focus areas passed. A focus
  // area must now beat that plan in at least two ways (two more sets a week, one more day, an
  // earlier place, one more exercise; tests/helpers/priority.ts) and never come later.
  it('every focus area beats the same plan without a focus, and never comes later', () => {
    const cases: Partial<Record<FocusArea, FocusLevel>>[] = [
      { chest: 'priority', side_delts: 'priority', biceps: 'priority', glutes: 'priority', calves: 'priority' },
      { side_delts: 'priority', biceps: 'emphasis', triceps: 'emphasis' },
      { quads: 'priority', hamstrings: 'priority', lats: 'priority' },
      { calves: 'emphasis', side_delts: 'priority' },
    ];
    const none = generatePlan({ ...base, focus: null }, lookup);
    for (const focus of cases) {
      const some = generatePlan({ ...base, focus }, lookup);
      for (const a of Object.keys(focus) as FocusArea[]) {
        const g = focusGain(some, none, a, lookup);
        expect({ focus, area: a, twoGains: g.met.length >= 2, later: g.laterIn }).toEqual({ focus, area: a, twoGains: true, later: [] });
      }
    }
  });
});
