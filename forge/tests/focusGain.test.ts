/**
 * Focus areas against the plan made from the same answers without them (1.6, TR-1 to TR-4).
 * Counted independently in tests/helpers/priority.ts from the plans' exercises and the exercise
 * data. A focus area must beat the plan without focus areas in at least two of: two more sets a
 * week (counting half sets where it helps, or direct sets alone), one more training day, an
 * earlier place in a session, one more exercise a week. It is never placed later. What pays for it is named, and so is a
 * change of split.
 */
import { describe, expect, it } from 'vitest';

import { generatePlan, type GeneratorInput } from '@/core/training/planGenerator';
import { FOCUS_AREA_INFO, type ExerciseInfo, type PlanDraft } from '@/core/training/planTypes';
import type { FocusArea, FocusLevel } from '@/core/types';
import { exerciseLibrary } from '@/data/exercises';

import { combined, focusGain, losers } from './helpers/priority';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const base: GeneratorInput = { daysPerWeek: 4, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar' };
type Focus = Partial<Record<FocusArea, FocusLevel>>;
const MAJOR: readonly FocusArea[] = ['chest', 'lats', 'upper_back', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves'];
const label = (a: FocusArea) => FOCUS_AREA_INFO[a].label.toLowerCase();
const why = (d: PlanDraft) => (d.reasons ?? []).join(' ');

function run(focus: Focus, patch: Partial<GeneratorInput> = {}) {
  const plan = generatePlan({ ...base, ...patch, focus }, lookup);
  const without = generatePlan({ ...base, ...patch, focus: null }, lookup);
  // Upper chest with the chest counts as one area (its presses are chest work).
  const areas = (Object.keys(focus) as FocusArea[]).filter((a) => !(a === 'upper_chest' && focus.chest));
  return { plan, without, areas, gains: areas.map((a) => focusGain(plan, without, a, lookup)) };
}

const FIXTURES: { name: string; focus: Focus; patch?: Partial<GeneratorInput>; split?: string }[] = [
  { name: 'side delts priority, upper/lower', focus: { side_delts: 'priority' }, patch: { split: 'upper_lower' }, split: 'upper_lower' },
  { name: 'side delts priority, suggested split', focus: { side_delts: 'priority' }, split: 'upper_lower' },
  { name: 'side delts extra emphasis', focus: { side_delts: 'emphasis' } },
  { name: 'five priorities', focus: { chest: 'priority', side_delts: 'priority', biceps: 'priority', glutes: 'priority', calves: 'priority' }, split: 'upper_lower' },
  { name: 'overlapping chest, upper chest and front delts', focus: { chest: 'priority', upper_chest: 'priority', front_delts: 'priority' } },
  { name: 'J8: delts priority, arms extra emphasis, suggested split', focus: { side_delts: 'priority', rear_delts: 'priority', front_delts: 'priority', biceps: 'emphasis', triceps: 'emphasis' }, split: 'ppl_upper' },
  { name: 'J8 on upper/lower', focus: { side_delts: 'priority', rear_delts: 'priority', front_delts: 'priority', biceps: 'emphasis', triceps: 'emphasis' }, patch: { split: 'upper_lower' }, split: 'upper_lower' },
  { name: 'quads, hamstrings and lats priority', focus: { quads: 'priority', hamstrings: 'priority', lats: 'priority' } },
  { name: 'glutes priority, push/pull/legs 6 days', focus: { glutes: 'priority' }, patch: { daysPerWeek: 6, split: 'ppl' } },
  { name: 'side delts priority, 5 days', focus: { side_delts: 'priority' }, patch: { daysPerWeek: 5 } },
];

describe('focus areas beat the plan without them', () => {
  for (const f of FIXTURES)
    it(f.name, () => {
      const { plan, without, gains } = run(f.focus, f.patch);
      if (f.split) expect(plan.split).toBe(f.split);
      for (const g of gains) {
        expect({ area: g.area, twoGains: g.met.length >= 2, met: g.met }).toMatchObject({ area: g.area, twoGains: true });
        expect({ area: g.area, laterIn: g.laterIn }).toEqual({ area: g.area, laterIn: [] });
      }
      // Every other major area that loses two or more sets a week is named.
      const lost = losers(plan, without, MAJOR.filter((a) => !f.focus[a]), lookup);
      if (lost.length) expect(why(plan)).toMatch(/To make room, (these areas get|one area gets) fewer sets a week than without focus areas/);
      for (const l of lost) expect({ area: l.area, named: why(plan).includes(label(l.area)) }).toEqual({ area: l.area, named: true });
      // A different split from the one without focus areas is stated.
      if (plan.split !== without.split) expect(why(plan)).toMatch(/Your focus areas change the split from/);
    });

  it('extra emphasis gets more than priority', () => {
    for (const a of ['side_delts', 'glutes', 'biceps'] as const) {
      const p = generatePlan({ ...base, focus: { [a]: 'priority' } }, lookup);
      const e = generatePlan({ ...base, focus: { [a]: 'emphasis' } }, lookup);
      expect({ a, more: combined(e, a, lookup) > combined(p, a, lookup) }).toEqual({ a, more: true });
    }
  });

  it('the reasons say what each focus area gets against the plan without focus areas', () => {
    const { plan } = run({ side_delts: 'priority', biceps: 'emphasis' });
    expect(why(plan)).toMatch(/Priority \(a few extra sets, trained before other accessories\): side delts \d+ direct sets a week/);
    expect(why(plan)).toMatch(/Extra emphasis \(the most extra sets\): biceps \d+ direct sets a week/);
    expect(why(plan)).toMatch(/than without a focus/);
  });
});
