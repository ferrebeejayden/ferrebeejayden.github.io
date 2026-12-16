/**
 * Meal generator (1.6). Expectations are worked out by hand in the comments: slot weights
 * breakfast 3 / lunch 4 / dinner 4 / snack 1.5, quarter servings, ±5 % aim, ±10 % "on target".
 */
import { describe, expect, it } from 'vitest';

import { alternatives, chooseMeal, generateMealPlan, replaceMeal, setMealServings, slotShares, portionFor, type PlannerInput, type PlannerOption } from '@/core/nutrition/mealPlanner';
import { DEFAULT_PLANNER_PREFS, dailyBudget, parsePlannerPrefs, plannerSlots, splitWords } from '@/core/nutrition/plannerPrefs';

function opt(key: string, slots: PlannerOption['slots'], kcal: number, protein: number, extra: Partial<PlannerOption> = {}): PlannerOption {
  return {
    key,
    source: 'recipe',
    name: key,
    slots,
    perServing: { kcal, protein, carbs: 0, fat: 0 },
    servingGrams: null,
    minutes: null,
    costPerServing: null,
    parts: [],
    uses: 0,
    batchable: true,
    ...extra,
  };
}

const base = (o: Partial<PlannerInput>): PlannerInput => ({ seed: 1, days: 1, startWeekday: 0, slots: ['breakfast', 'lunch', 'dinner'], targets: [], options: [], ...o });

describe('portions and targets', () => {
  it('splits the day by slot weight', () => {
    // 3 + 4 + 4 = 11 → 3/11, 4/11, 4/11
    expect(slotShares(['breakfast', 'lunch', 'dinner']).map((x) => Math.round(x * 1000))).toEqual([273, 364, 364]);
  });

  it('sizes each meal to its slot in quarter servings and lands on the target', () => {
    // T = 2000: breakfast 545 kcal / 400 = 1.36 → 1.25; lunch 727 / 500 = 1.45 → 1.5; dinner 727 / 600 = 1.21 → 1.25.
    // 500 + 750 + 750 = 2000 kcal; protein 25 + 37.5 + 37.5 = 100 g.
    const input = base({
      targets: [{ kcal: 2000, protein: 100 }],
      options: [opt('B', ['breakfast'], 400, 20), opt('L', ['lunch'], 500, 25), opt('D', ['dinner'], 600, 30)],
    });
    const plan = generateMealPlan(input);
    expect(plan.status).toBe('ok');
    expect(plan.meals.map((m) => [m.key, m.servings])).toEqual([
      ['B', 1.25],
      ['L', 1.5],
      ['D', 1.25],
    ]);
    expect(plan.days[0].totals.kcal).toBe(2000);
    expect(plan.days[0].totals.protein).toBe(100);
    expect(plan.days[0].kcalOk).toBe(true);
    expect(plan.days[0].proteinOk).toBe(true);
  });

  it('nudges portions a quarter at a time until the day is within 5 %', () => {
    // Breakfast is capped at 0.75 (300 kcal): 300 + 750 + 750 = 1800, 200 short (> 100).
    // +0.25 lunch → 1925 (75 off), +0.25 dinner → 1950 (50 off): dinner wins → 1950, within 100.
    const input = base({
      targets: [{ kcal: 2000, protein: 100 }],
      options: [opt('B', ['breakfast'], 400, 20, { maxServings: 0.75 }), opt('L', ['lunch'], 500, 25), opt('D', ['dinner'], 600, 30)],
    });
    const plan = generateMealPlan(input);
    expect(plan.meals.map((m) => m.servings)).toEqual([0.75, 1.5, 1.5]);
    expect(plan.days[0].totals.kcal).toBe(1950);
    expect(Math.abs(plan.days[0].totals.kcal - 2000)).toBeLessThanOrEqual(0.05 * 2000);
  });

  it('uses one serving each when there is no target, and says so', () => {
    const plan = generateMealPlan(base({ options: [opt('B', ['breakfast'], 400, 20), opt('L', ['lunch'], 500, 25), opt('D', ['dinner'], 600, 30)] }));
    expect(plan.meals.map((m) => m.servings)).toEqual([1, 1, 1]);
    expect(plan.days[0].kcalOk).toBeNull();
    expect(plan.unchecked.some((u) => u.startsWith('No calorie target'))).toBe(true);
  });

  it('keeps portions within the option limits', () => {
    // 2000 × 4/11 = 727 kcal / 100 kcal = 7.3 servings → capped at 2.5
    expect(portionFor(opt('x', ['lunch'], 100, 5), 727)).toBe(2.5);
    expect(portionFor(opt('x', ['lunch'], 2000, 5), 727)).toBe(0.5);
    expect(portionFor(opt('x', ['lunch'], 500, 5), null)).toBe(1);
  });
});

describe('determinism', () => {
  const options = ['A', 'B', 'C', 'D', 'E'].map((k, i) => opt(k, ['lunch', 'dinner'], 450 + i * 40, 25 + i * 3));
  const input = base({ days: 7, slots: ['lunch', 'dinner'], targets: Array(7).fill({ kcal: 1800, protein: 120 }), options });

  it('gives the same week for the same seed and input', () => {
    expect(generateMealPlan(input)).toEqual(generateMealPlan(input));
    expect(generateMealPlan({ ...input, options: [...options].reverse() })).toEqual(generateMealPlan(input));
  });

  it('never repeats a meal within a day', () => {
    const plan = generateMealPlan(input);
    for (let d = 0; d < 7; d++) {
      const keys = plan.meals.filter((m) => m.day === d).map((m) => m.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});

describe('exclusions', () => {
  const options = [
    opt('pb-toast', ['breakfast'], 400, 15, { name: 'Peanut butter toast', parts: [{ name: 'Peanut butter, smooth style' }, { name: 'Bread, whole-wheat' }] }),
    opt('eggs', ['breakfast'], 350, 22, { name: 'Scrambled eggs', parts: [{ name: 'Egg, whole, raw, fresh' }] }),
    opt('risotto', ['lunch', 'dinner'], 600, 15, { name: 'Mushroom risotto', parts: [{ name: 'Rice, arborio' }] }),
    opt('salad', ['lunch', 'dinner'], 450, 30, { name: 'Greek salad', parts: [{ name: 'Olives, ripe, canned' }] }),
    opt('stew', ['lunch', 'dinner'], 550, 40, { name: 'Beef stew', minutes: 120 }),
    opt('bowl', ['lunch', 'dinner'], 500, 40, { name: 'Chicken bowl', minutes: 25 }),
    opt('wrap', ['lunch', 'dinner'], 480, 35, { name: 'Turkey wrap', minutes: 10 }),
  ];
  const input = base({
    options,
    diet: { allergies: ['Peanuts'] },
    prefs: { excludeWords: ['mushroom'], dislikes: ['olives'], maxMinutes: 30 },
  });

  it('leaves out tagged allergens, excluded words, dislikes and meals over the time limit', () => {
    const plan = generateMealPlan(input);
    const out = new Map(plan.excluded.map((e) => [e.key, e.reasons.join(' | ')]));
    expect([...out.keys()].sort()).toEqual(['pb-toast', 'risotto', 'salad', 'stew']);
    expect(out.get('risotto')).toContain('“mushroom” (you excluded it)');
    expect(out.get('salad')).toContain('“olives” (you don’t like it)');
    expect(out.get('stew')).toBe('Takes 120 min (your limit is 30)');
    const used = new Set(plan.meals.map((m) => m.key));
    for (const k of out.keys()) expect(used.has(k)).toBe(false);
    expect(plan.meals.map((m) => m.key)).toEqual(['eggs', plan.meals[1].key, plan.meals[2].key]);
    expect(new Set([plan.meals[1].key, plan.meals[2].key])).toEqual(new Set(['bowl', 'wrap']));
  });

  it('lists what it could not check instead of claiming safety', () => {
    const plan = generateMealPlan({ ...input, prefs: { ...input.prefs, skill: 'beginner' } });
    expect(plan.unchecked).toContain('“May contain” warnings and cross-contact can’t be checked. Always read the label.');
    expect(plan.unchecked).toContain('Cooking skill isn’t checked: recipes don’t record how hard they are.');
    // eggs has no label data (no facts) → only its name was checked
    expect(plan.unchecked.some((u) => /no label data/.test(u))).toBe(true);
    expect(JSON.stringify(plan).toLowerCase()).not.toContain('allergen-safe');
  });
});

describe('leftovers', () => {
  it('turns dinner into the next day’s lunch', () => {
    const input = base({
      days: 3,
      slots: ['lunch', 'dinner'],
      options: [opt('sandwich', ['lunch'], 450, 25, { batchable: false }), opt('curry', ['dinner'], 650, 40), opt('chili', ['dinner'], 600, 38)],
      prefs: { leftovers: true },
    });
    const plan = generateMealPlan(input);
    const at = (d: number, s: number) => plan.meals.find((m) => m.day === d && m.slot === s)!;
    expect(at(0, 0)).toMatchObject({ key: 'sandwich', leftoverOf: null });
    for (const d of [1, 2]) {
      expect(at(d, 0)).toMatchObject({ key: at(d - 1, 1).key, leftoverOf: d - 1, servings: at(d - 1, 1).servings });
      expect(at(d, 1).key).not.toBe(at(d, 0).key);
    }
  });

  it('batch-cooks lunch on batch days and eats it for up to three days', () => {
    // Monday start, batch on Monday: Mon cooks, Tue–Thu are leftovers of Monday.
    const input = base({
      days: 4,
      startWeekday: 0,
      slots: ['lunch', 'dinner'],
      options: [opt('bowl', ['lunch'], 550, 40), opt('soup', ['lunch'], 400, 20, { batchable: false }), opt('fish', ['dinner'], 600, 45), opt('pasta', ['dinner'], 650, 30)],
      prefs: { leftovers: true, batchPrepDays: [0] },
    });
    const plan = generateMealPlan(input);
    const lunches = plan.meals.filter((m) => m.slot === 0);
    expect(lunches.map((m) => [m.key, m.leftoverOf])).toEqual([
      ['bowl', null],
      ['bowl', 0],
      ['bowl', 0],
      ['bowl', 0],
    ]);
  });

  it('moves leftovers with their meal when it is replaced or resized', () => {
    const input = base({
      days: 2,
      slots: ['lunch', 'dinner'],
      options: [opt('sandwich', ['lunch'], 450, 25, { batchable: false }), opt('curry', ['dinner'], 650, 40), opt('chili', ['dinner'], 600, 38), opt('stew', ['dinner'], 550, 36)],
      prefs: { leftovers: true },
    });
    const plan = generateMealPlan(input);
    const dinner0 = plan.meals.find((m) => m.day === 0 && m.slot === 1)!;
    const swapped = replaceMeal(plan, input, 0, 1);
    const next = swapped.meals.find((m) => m.day === 0 && m.slot === 1)!;
    expect(next.key).not.toBe(dinner0.key);
    expect(swapped.meals.find((m) => m.day === 1 && m.slot === 0)).toMatchObject({ key: next.key, leftoverOf: 0 });
    // Never the same meal twice in a day: Tuesday's dinner isn't offered for Monday (it would repeat on Tuesday).
    expect(swapped.meals.find((m) => m.day === 1 && m.slot === 1)!.key).not.toBe(next.key);
    const resized = setMealServings(swapped, input, 0, 1, 1.75);
    expect(resized.meals.filter((m) => m.key === next.key).map((m) => m.servings)).toEqual([1.75, 1.75]);
  });
});

describe('replace a meal', () => {
  const input = base({ slots: ['dinner'], options: [opt('a', ['dinner'], 500, 30), opt('b', ['dinner'], 550, 35), opt('c', ['dinner'], 600, 40)] });

  it('cycles through the alternatives in a fixed order and comes back round', () => {
    const plan = generateMealPlan(input);
    const order = alternatives(plan, input, 0, 0).map((o) => o.key);
    expect([...order].sort()).toEqual(['a', 'b', 'c']);
    const first = plan.meals[0].key;
    const i = order.indexOf(first);
    let p = plan;
    const seen: string[] = [];
    for (let n = 0; n < 3; n++) {
      p = replaceMeal(p, input, 0, 0);
      seen.push(p.meals[0].key);
    }
    expect(seen).toEqual([order[(i + 1) % 3], order[(i + 2) % 3], first]);
    expect(replaceMeal(plan, input, 0, 0)).toEqual(replaceMeal(plan, input, 0, 0));
  });

  it('puts a chosen meal in place, and ignores ones it may not use', () => {
    const plan = generateMealPlan(input);
    const other = ['a', 'b', 'c'].find((k) => k !== plan.meals[0].key)!;
    expect(chooseMeal(plan, input, 0, 0, other).meals[0].key).toBe(other);
    expect(chooseMeal(plan, input, 0, 0, 'nope')).toBe(plan);
  });
});

describe('too little to plan with', () => {
  it('says so for an empty library', () => {
    const plan = generateMealPlan(base({ days: 7 }));
    expect(plan.status).toBe('too_little');
    expect(plan.meals).toEqual([]);
  });

  it('says so when only snacks are available for a day of meals', () => {
    expect(generateMealPlan(base({ slots: ['breakfast', 'lunch', 'dinner', 'snack'], options: [opt('apple', ['snack'], 95, 0)] })).status).toBe('too_little');
  });

  it('does not inflate the other meals to cover an empty slot', () => {
    // Lunch has no option. Dinner's share is half of 2200 = 1100 kcal: 1100 / 600 = 1.83 → 1.75 (1050 kcal),
    // within 5 % of 1100, so it stays at 1.75 instead of growing towards the whole day.
    const plan = generateMealPlan(base({ slots: ['lunch', 'dinner'], targets: [{ kcal: 2200, protein: 120 }], options: [opt('d', ['dinner'], 600, 40)] }));
    expect(plan.meals.map((m) => [m.key, m.servings])).toEqual([['d', 1.75]]);
    expect(plan.days[0].kcalOk).toBe(false);
  });

  it('plans what it can and marks the gaps', () => {
    const plan = generateMealPlan(base({ slots: ['lunch', 'dinner'], options: [opt('d', ['dinner'], 600, 40)] }));
    expect(plan.status).toBe('partial');
    expect(plan.gaps).toEqual([{ day: 0, slot: 0, kind: 'lunch' }]);
    expect(plan.meals.map((m) => m.key)).toEqual(['d']);
  });
});

describe('planner preferences', () => {
  it('parses anything safely, with every field optional', () => {
    expect(parsePlannerPrefs(null)).toEqual(DEFAULT_PLANNER_PREFS);
    expect(parsePlannerPrefs('nonsense')).toEqual(DEFAULT_PLANNER_PREFS);
    const p = parsePlannerPrefs({ mealsPerDay: 9, snacks: -1, people: 40, budget: { amount: -5, per: 'week' }, currency: 'XX', proteins: ['chicken', 'unicorn'], batchPrepDays: [0, 6, 9], excludeWords: [' Celery ', '', 'celery'] });
    expect(p).toMatchObject({ mealsPerDay: 3, snacks: 0, people: 12, budget: null, currency: null, proteins: ['chicken'], batchPrepDays: [0, 6], excludeWords: ['celery'] });
  });

  it('maps meals a day to slots and a weekly budget to a day', () => {
    expect(plannerSlots({ mealsPerDay: 2, snacks: 1 })).toEqual(['lunch', 'dinner', 'snack']);
    expect(plannerSlots({ mealsPerDay: 1, snacks: 0 })).toEqual(['dinner']);
    expect(dailyBudget({ amount: 70, per: 'week' })).toBe(10);
    expect(dailyBudget({ amount: 12, per: 'day' })).toBe(12);
    expect(dailyBudget(null)).toBeNull();
    expect(splitWords('mushrooms, coriander;  olives\n')).toEqual(['mushrooms', 'coriander', 'olives']);
  });
});
