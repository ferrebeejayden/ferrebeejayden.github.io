/**
 * Builds the meal generator's input from what the person has saved: planner preferences,
 * the diet and allergies on their profile, their library, and each day's targets from the
 * targets resolver (`targetsForDay`; never re-derived here). Planning never logs food.
 */
import { addDays, weekday, type DayKey } from '@/core/dates';
import type { DayTarget, PlannerInput, PlannerOption } from '@/core/nutrition/mealPlanner';
import { dailyBudget, plannerSlots, type MealPlannerPrefs } from '@/core/nutrition/plannerPrefs';
import { getPlannerPrefs, plannerLibrary } from '@/db/repos/nutrition/planner';
import { getProfile } from '@/db/repos/settings';

import { targetsForDay } from './plan';

/** A stable default seed for a start date (the same week plans the same until shuffled). */
export const seedFor = (start: DayKey) => Number(start.replace(/-/g, '')) || 1;

export function targetsFrom(start: DayKey, days: number): (DayTarget | null)[] {
  return Array.from({ length: days }, (_, i) => {
    const t = targetsForDay(addDays(start, i));
    return t && t.kcal > 0 ? { kcal: t.kcal, protein: t.protein } : null;
  });
}

export interface PlannerSession {
  input: PlannerInput;
  prefs: MealPlannerPrefs;
  options: PlannerOption[];
}

export function plannerSession(i: { start: DayKey; days: number; seed: number; prefs?: MealPlannerPrefs }): PlannerSession {
  const prefs = i.prefs ?? getPlannerPrefs();
  const profile = getProfile();
  const options = plannerLibrary({ useBasicFoods: prefs.useBasicFoods, currency: prefs.currency });
  const input: PlannerInput = {
    seed: i.seed,
    days: i.days,
    startWeekday: weekday(i.start),
    slots: plannerSlots(prefs),
    targets: targetsFrom(i.start, i.days),
    options,
    diet: { diets: profile.diet_prefs, allergies: profile.allergies },
    prefs: {
      maxMinutes: prefs.maxMinutes,
      excludeWords: prefs.excludeWords,
      dislikes: prefs.dislikes,
      proteins: prefs.proteins,
      leftovers: prefs.leftovers,
      batchPrepDays: prefs.batchPrepDays,
      skill: prefs.skill,
    },
    dailyBudget: dailyBudget(prefs.budget),
    people: prefs.people,
  };
  return { input, prefs, options };
}
