/**
 * Phase 12 W4 (audit NU-7, NU-8): the Nutrition tab and Home's widget share one model of the day,
 * so the ring means the same thing in both and there is one suggestion line.
 */
import { describe, expect, it } from 'vitest';
import { daySummaryModel, suggestionLine } from '@/features/nutrition/daySummary';

const T = { kcal: 2300, protein: 170, carbs: 240, fat: 70, fiber: 32 };
const eaten = (p: Partial<typeof T>) => ({ kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, ...p });

describe('day summary model', () => {
  it('the ring is what is left of the target', () => {
    const m = daySummaryModel(eaten({ kcal: 882, protein: 65, carbs: 100, fat: 20, fiber: 12 }), T);
    expect(m).toMatchObject({ eaten: 882, target: 2300, left: 1418, over: false, ringValue: '1,418', ringLabel: 'kcal left', proteinToGo: 105 });
    expect(m.ring).toBeCloseTo(882 / 2300);
    expect(m.macros.map((x) => x.text)).toEqual(['65 / 170 g', '100 / 240 g', '20 / 70 g', '12 / 32 g']);
    expect(m.accessibilityLabel).toMatch(/^882 of 2,300 kcal eaten, 1,418 left\./);
  });

  it('over the target says so and fills the ring', () => {
    const m = daySummaryModel(eaten({ kcal: 2450, fat: 90 }), T);
    expect(m).toMatchObject({ left: -150, over: true, ring: 1, ringValue: '150', ringLabel: 'kcal over' });
    expect(m.macros.find((x) => x.key === 'fat')!.over).toBe(true);
  });

  it('without a target the ring shows what was eaten', () => {
    const m = daySummaryModel(eaten({ kcal: 640, protein: 30 }), null);
    expect(m).toMatchObject({ target: null, left: null, ring: 0, ringValue: '640', ringLabel: 'kcal eaten', proteinToGo: null });
    expect(m.macros[0].text).toBe('30 g');
  });

  it('hides fiber when the person turned it off, and never counts fiber as over', () => {
    expect(daySummaryModel(eaten({}), T, { showFiber: false }).macros.map((x) => x.key)).toEqual(['protein', 'carbs', 'fat']);
    expect(daySummaryModel(eaten({ fiber: 60 }), T).macros.find((x) => x.key === 'fiber')!.over).toBe(false);
  });

  it('no protein left to go before anything is eaten', () => {
    expect(daySummaryModel(eaten({}), T).proteinToGo).toBeNull();
  });
});

describe('one suggestion line', () => {
  it('maps each suggestion to one place to go', () => {
    expect(suggestionLine(null)).toBeNull();
    expect(suggestionLine({ kind: 'checkin_due' })).toMatchObject({ title: 'Weekly check-in due', to: 'checkin' });
    expect(suggestionLine({ kind: 'ask_current_activity' })).toMatchObject({ to: 'targets' });
    const auto = suggestionLine({ kind: 'auto_adjusted', checkin: {} as never, change: -100, kcal: 2200 });
    expect(auto).toMatchObject({ title: 'Target now 2,200 kcal', icon: 'trending-down-outline', to: 'checkin' });
    expect(auto!.detail).toMatch(/undo/);
  });
});
