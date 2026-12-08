/** Several goals: selection rules, conflict detection and what each goal decides. */
import { describe, expect, it } from 'vitest';

import {
  detectGoalConflicts,
  goalInfluences,
  normalizeGoals,
  nutritionStrategyFor,
  setPrimaryGoal,
  suggestedTrainingPrefs,
  toggleSecondaryGoal,
  type GoalSelection,
} from '@/core/nutrition/goals';
import { FITNESS_GOALS, MAX_GOALS } from '@/core/types';

const sel = (primary: GoalSelection['primary'], ...secondary: GoalSelection['secondary']): GoalSelection => normalizeGoals(primary, secondary);
const ids = (s: GoalSelection) => detectGoalConflicts(s).map((c) => c.id);

describe('selection rules', () => {
  it('keeps at most three goals, no duplicates, primary never repeated', () => {
    const s = normalizeGoals('fat_loss', ['fat_loss', 'strength', 'strength', 'mobility', 'habits']);
    expect(s).toEqual({ primary: 'fat_loss', secondary: ['strength', 'mobility'] });
    expect(1 + s.secondary.length).toBeLessThanOrEqual(MAX_GOALS);
  });
  it('refuses a fourth goal and toggles off a selected one', () => {
    let s = sel('muscle_building');
    s = toggleSecondaryGoal(s, 'strength').selection;
    s = toggleSecondaryGoal(s, 'mobility').selection;
    const r = toggleSecondaryGoal(s, 'habits');
    expect(r.limited).toBe(true);
    expect(r.selection).toEqual(s);
    expect(toggleSecondaryGoal(s, 'strength').selection.secondary).toEqual(['mobility']);
    expect(toggleSecondaryGoal(s, 'muscle_building').selection).toEqual(s); // the primary isn't a secondary
  });
  it('promoting a secondary swaps it with the primary; picking a new primary replaces it', () => {
    const s = sel('fat_loss', 'strength', 'mobility');
    expect(setPrimaryGoal(s, 'strength')).toEqual({ primary: 'strength', secondary: ['fat_loss', 'mobility'] });
    expect(setPrimaryGoal(s, 'muscle_building')).toEqual({ primary: 'muscle_building', secondary: ['strength', 'mobility'] });
  });
});

describe('conflicts', () => {
  it('fat loss + muscle building → recomposition at a small deficit with high protein, slower progress', () => {
    const [c] = detectGoalConflicts(sel('fat_loss', 'muscle_building', 'mobility'));
    expect(c.id).toBe('fat_loss+muscle_building');
    expect(c.kind).toBe('tradeoff');
    expect(c.message).toMatch(/recomposition/i);
    expect(c.message).toMatch(/more slowly/);
    expect(c.advice.join(' ')).toMatch(/protein/);
    expect(c.suggestion?.strategy).toBe('recomp');
    // Applying it makes recomposition the primary goal and keeps unrelated goals.
    expect(c.suggestion?.selection).toEqual({ primary: 'recomposition', secondary: ['mobility'] });
  });
  it('fat loss + maximal strength: moderate deficit, suggestion only when fat loss is primary', () => {
    const a = detectGoalConflicts(sel('fat_loss', 'strength')).find((c) => c.id === 'fat_loss+strength')!;
    expect(a.message).toMatch(/stall/);
    expect(a.suggestion?.strategy).toBe('mild_deficit');
    const b = detectGoalConflicts(sel('strength', 'fat_loss')).find((c) => c.id === 'fat_loss+strength')!;
    expect(b.suggestion).toBeUndefined();
  });
  it('endurance + muscle building: interference, no calorie change', () => {
    const c = detectGoalConflicts(sel('muscle_building', 'endurance')).find((x) => x.id === 'endurance+muscle_building')!;
    expect(c.message).toMatch(/interference/i);
    expect(c.suggestion).toBeUndefined();
    expect(ids(sel('muscle_building', 'cardio_fitness'))).toContain('cardio_fitness+muscle_building');
    expect(ids(sel('strength', 'endurance'))).toContain('endurance+strength');
  });
  it('two weight goals: the higher-ranked one sets calories (overlap when one is recomposition)', () => {
    const t = detectGoalConflicts(sel('maintenance', 'fat_loss'))[0];
    expect(t.kind).toBe('tradeoff');
    expect(t.message).toMatch(/higher-ranked body-composition goal \(weight maintenance\)/);
    const o = detectGoalConflicts(sel('recomposition', 'fat_loss'))[0];
    expect(o.kind).toBe('overlap');
  });
  it('fat loss with endurance or athletic performance: protect training with a small deficit', () => {
    expect(ids(sel('fat_loss', 'endurance'))).toContain('fat_loss+endurance');
    expect(ids(sel('athletic', 'fat_loss'))).toContain('fat_loss+athletic');
  });
  it('complementary goals have no conflicts', () => {
    expect(detectGoalConflicts(sel('muscle_building', 'strength', 'mobility'))).toEqual([]);
    expect(detectGoalConflicts(sel('general_health', 'habits', 'recovery'))).toEqual([]);
    for (const g of FITNESS_GOALS) expect(detectGoalConflicts(sel(g))).toEqual([]);
  });
});

describe('what each goal decides', () => {
  it('calories come from the body-composition goals, protein from the highest need of all goals', () => {
    // Fat loss + muscle building → recomposition-style small deficit, whichever is ranked first.
    expect(nutritionStrategyFor(sel('fat_loss', 'muscle_building'))).toMatchObject({ strategy: 'recomp', proteinGPerKg: 2, calorieGoals: ['fat_loss', 'muscle_building'] });
    expect(nutritionStrategyFor(sel('strength', 'fat_loss'))).toMatchObject({ strategy: 'moderate_deficit', drivenBy: 'fat_loss', proteinGPerKg: 2, proteinGoal: 'fat_loss' });
    expect(nutritionStrategyFor(sel('muscle_building'))).toMatchObject({ strategy: 'lean_bulk', proteinGPerKg: 1.8 });
    // A habits goal ranked first never takes nutrition away from a lifter.
    expect(nutritionStrategyFor(sel('habits', 'fat_loss', 'muscle_building'))).toMatchObject({ strategy: 'recomp', proteinGPerKg: 2, proteinGoal: 'fat_loss' });
    // No body-composition goal: maintenance, lifting protein.
    expect(nutritionStrategyFor(sel('general_health'))).toMatchObject({ strategy: 'maintenance', proteinGPerKg: 1.6 });
    expect(nutritionStrategyFor(sel('general_health'), { resistanceTraining: false })).toMatchObject({ proteinGPerKg: 1.2 });
    expect(nutritionStrategyFor(sel('muscle_building', 'endurance')).carbs).toBe('endurance');
  });
  it('every goal that has a nutrition effect says so; training and health goals shape training', () => {
    const inf = goalInfluences(sel('fat_loss', 'cardio_fitness', 'mobility'));
    expect(inf.map((i) => i.role)).toEqual(['primary', 'secondary', 'secondary']);
    expect(inf[0].nutrition).toBeTruthy();
    expect(inf.slice(1).every((i) => i.nutrition === undefined && i.training.length > 0)).toBe(true);
    const two = goalInfluences(sel('habits', 'fat_loss', 'muscle_building'));
    expect(two[1].nutrition).toBeTruthy();
    expect(two[2].nutrition).toBeTruthy();
  });
  it('suggested training preferences follow the goals and experience', () => {
    expect(suggestedTrainingPrefs(sel('strength'), 'intermediate')).toEqual({ style: 'strength', workingSets: 3, repRange: [3, 6] });
    expect(suggestedTrainingPrefs(sel('muscle_building', 'strength'), 'advanced')).toEqual({ style: 'powerbuilding', workingSets: 4, repRange: [5, 10] });
    expect(suggestedTrainingPrefs(sel('general_health'), 'beginner')).toEqual({ style: 'general', workingSets: 2, repRange: [8, 12] });
  });
});
