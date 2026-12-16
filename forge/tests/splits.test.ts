import { describe, expect, it } from 'vitest';

import { chooseSplit, SPLITS_BY_DAYS, splitOptions, type GeneratedSplit, type GeneratorInput } from '@/core/training/planGenerator';
import type { ExerciseInfo, SplitRecommendation } from '@/core/training/planTypes';
import { recommendSplits, SPLIT_INFO, splitDetails, splitName } from '@/core/training/splits';
import { exerciseLibrary } from '@/data/exercises';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const base: GeneratorInput = { daysPerWeek: 4, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar' };
const recs = (patch: Partial<GeneratorInput> = {}) => recommendSplits({ ...base, ...patch }, lookup);
const texts = (r: SplitRecommendation) => [r.name, ...r.why, r.recovery, ...r.advantages, ...r.tradeoffs];

describe('split catalogue', () => {
  it('offers the splits for each number of days', () => {
    expect(SPLITS_BY_DAYS[1]).toEqual(['full_body']);
    expect(SPLITS_BY_DAYS[2]).toEqual(['full_body', 'upper_lower']);
    expect(SPLITS_BY_DAYS[3]).toEqual(['full_body', 'ppl', 'ulf']);
    expect(SPLITS_BY_DAYS[4]).toEqual(['upper_lower', 'ppl_upper', 'bro']);
    expect(SPLITS_BY_DAYS[5]).toEqual(['ul_ppl', 'pairs_ul', 'bro', 'priority']);
    expect(SPLITS_BY_DAYS[6]).toEqual(['ppl', 'arnold', 'upper_lower']);
    expect([...SPLITS_BY_DAYS[7]!].sort()).toEqual(['arnold', 'full_body', 'ppl', 'ul_ppl', 'upper_lower']);
    // A five-day rotation can also run push/pull/legs A and B.
    expect(splitOptions(5, 'rotation')).toContain('ppl');
    expect(splitOptions(5, 'calendar')).not.toContain('ppl');
  });

  it('describes every split it builds', () => {
    for (const [split, info] of Object.entries(SPLIT_INFO) as [GeneratedSplit, (typeof SPLIT_INFO)[GeneratedSplit]][]) {
      expect(info.label.length, split).toBeGreaterThan(2);
      expect(info.days.length, split).toBeGreaterThan(0);
      for (const d of info.days) {
        expect(SPLITS_BY_DAYS[d], `${split} ${d}`).toContain(split);
        const det = splitDetails(split, d);
        expect(det.name, `${split} ${d}`).toBe(splitName(split, d));
        expect(det.suits.length, `${split} ${d}`).toBeGreaterThan(10);
        expect(det.advantages.length, `${split} ${d}`).toBeGreaterThan(0);
        expect(det.tradeoffs.length, `${split} ${d}`).toBeGreaterThan(0);
        expect(det.recovery.length, `${split} ${d}`).toBeGreaterThan(10);
      }
    }
    for (const [d, list] of Object.entries(SPLITS_BY_DAYS)) for (const s of list) expect(SPLIT_INFO[s].days, `${s} ${d}`).toContain(Number(d));
    expect(splitName('ppl', 6)).toBe('Push / Pull / Legs ×2');
    expect(splitName('upper_lower', 6)).toBe('Upper / Lower ×3');
    // Seven days always mention active recovery and the limit on hard sessions.
    for (const s of SPLITS_BY_DAYS[7]!) {
      const det = splitDetails(s, 7);
      expect(det.name, s).toMatch(/active recovery/);
      expect(det.tradeoffs.join(' '), s).toMatch(/seven hard days/i);
    }
  });
});

describe('recommending a split', () => {
  it('lists every split that fits the days, with exactly one recommended', () => {
    for (let days = 1; days <= 7; days++)
      for (const scheduleMode of ['calendar', 'rotation'] as const) {
        const list = recs({ daysPerWeek: days, scheduleMode });
        const label = `${days}d ${scheduleMode}`;
        expect(list.map((r) => r.split), label).toEqual(splitOptions(days, scheduleMode));
        expect(list.filter((r) => r.recommended), label).toHaveLength(1);
        // The recommended split is the one the generator picks for the same answers.
        expect(list.find((r) => r.recommended)!.split, label).toBe(chooseSplit({ ...base, daysPerWeek: days, scheduleMode }).split);
        for (const r of list) {
          const l = `${label} ${r.split}`;
          expect(r.daysPerWeek, l).toBe(days);
          expect(r.name.length, l).toBeGreaterThan(3);
          expect(r.sessions.length, l).toBeGreaterThan(0);
          if (scheduleMode === 'calendar') expect(r.sessions, l).toHaveLength(days);
          expect(r.why.length, l).toBeGreaterThanOrEqual(2);
          for (const w of r.why) expect(w.length, l).toBeGreaterThan(10);
          for (const g of ['Chest', 'Back', 'Legs'] as const) {
            expect(r.frequency[g], `${l} ${g}`).toBeGreaterThan(0);
            expect(r.weeklySets[g], `${l} ${g}`).toBeGreaterThan(0);
          }
          expect(r.sessionMinutes, l).toBeGreaterThan(0);
          expect(r.sessionMinutes, l).toBeLessThanOrEqual(base.sessionMinutes + 5);
          expect(r.recovery.length, l).toBeGreaterThan(10);
          expect(r.advantages.length, l).toBeGreaterThan(0);
          expect(r.tradeoffs.length, l).toBeGreaterThan(0);
        }
      }
  });

  it('explains the fit in plain words and never calls a split the best', () => {
    for (let days = 1; days <= 7; days++)
      for (const r of recs({ daysPerWeek: days })) {
        expect(r.why[0], r.split).toMatch(r.recommended ? /^Suggested for you because / : /^Suits you if /);
        for (const t of texts(r)) {
          expect(t, r.split).not.toMatch(/best split|the best\b|superior|optimal/i);
          expect(t).not.toMatch(/\{\{|\{%/);
        }
      }
    const four = recs({ daysPerWeek: 4 }).find((r) => r.recommended)!;
    expect(four.why.join(' ')).toMatch(/4|four/i);
    expect(four.why.join(' ')).toMatch(/60 minutes/);
  });

  it('compares real numbers between options', () => {
    const four = recs({ daysPerWeek: 4 });
    const ul = four.find((r) => r.split === 'upper_lower')!;
    for (const g of ['Chest', 'Back', 'Shoulders', 'Legs'] as const) expect(ul.frequency[g], g).toBe(2);
    // Revised in 1.6: the 60-minute upper days now also give rear delts a direct exercise (they
    // joined the minimums with the shared contribution model), so one upper day has the direct
    // arm work and the other trains the arms through rows, pulldowns and presses.
    expect(ul.frequency.Arms, 'Arms').toBeGreaterThanOrEqual(1);
    expect(ul.sessions).toEqual(['Upper A', 'Lower A', 'Upper B', 'Lower B']);
    // Legs once a week on push/pull/legs + upper, and said so.
    const pplu = four.find((r) => r.split === 'ppl_upper')!;
    expect(pplu.frequency.Legs).toBe(1);
    expect(pplu.tradeoffs.join(' ')).toMatch(/legs/i);
    // Upper/lower three times trains everything three times a week.
    const six = recs({ daysPerWeek: 6 }).find((r) => r.split === 'upper_lower')!;
    for (const g of ['Chest', 'Back', 'Legs'] as const) expect(six.frequency[g], g).toBe(3);
    // A classic body-part split trains chest once a week.
    const bro = recs({ daysPerWeek: 5 }).find((r) => r.split === 'bro')!;
    expect(bro.frequency.Chest).toBe(1);
    expect(bro.sessions).toEqual(['Chest', 'Back', 'Shoulders', 'Legs', 'Arms']);
    // Seven days: active-recovery days in the list and in the recovery note.
    for (const r of recs({ daysPerWeek: 7 })) {
      expect(r.sessions, r.split).toContain('Active Recovery');
      expect(r.recovery, r.split).toMatch(/active-recovery/i);
    }
  });

  it('follows focus areas', () => {
    const list = recs({ daysPerWeek: 5, focus: { side_delts: 'emphasis', upper_chest: 'priority' } });
    const best = list.find((r) => r.recommended)!;
    expect(best.split).toBe('priority');
    for (const r of list) expect(r.why.join(' '), r.split).toMatch(/focus areas get side delts about \d+ and upper chest about \d+ sets/);
    // Without a focus there is no focus line.
    for (const r of recs({ daysPerWeek: 5 })) expect(r.why.join(' ')).not.toMatch(/focus areas/);
  });

  it('is deterministic', () => {
    expect(JSON.stringify(recs({ daysPerWeek: 5, lagging: ['biceps'] }))).toBe(JSON.stringify(recs({ daysPerWeek: 5, lagging: ['biceps'] })));
  });
});

describe('weekly set counts on the split cards', () => {
  it('count each working set once, well below the per-group total, within the per-session cap', () => {
    for (const days of [2, 4, 6]) {
      for (const r of recommendSplits({ ...base, daysPerWeek: days }, lookup)) {
        const perGroup = Object.values(r.weeklySets).reduce((n, v) => n + (v ?? 0), 0);
        expect(r.workingSets, `${days} ${r.split}`).toBeGreaterThan(0);
        // One press set counts for chest, shoulders and arms in the per-group numbers.
        expect(r.workingSets, `${days} ${r.split}`).toBeLessThan(perGroup);
        expect(r.workingSets / days, `${days} ${r.split}`).toBeLessThanOrEqual(25);
      }
    }
  });
});
