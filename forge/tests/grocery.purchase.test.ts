/**
 * Shopping list (NU-12), pantry, prices and meal distribution (NU-15). Hand-worked numbers in
 * the comments; reference foods are small fixtures except where the real USDA file is checked.
 */
import fs from 'node:fs';
import path from 'node:path';

import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { BASIC_MEALS } from '@/core/nutrition/basicMeals';
import { costTotals, groceryQuantityLabel, groceryText, lineCost, pantryCover, shoppingName } from '@/core/nutrition/grocery';
import { mealDistribution, proteinSkew } from '@/core/nutrition/mealDistribution';
import { formatMoney } from '@/core/nutrition/plannerPrefs';
import { packsNeeded, perPackLabel, RAW_PAIRS, rawIndex, toGrams } from '@/core/nutrition/purchase';
import { EMPTY_NUTRIENTS, type Nutrients, type ReferenceFood } from '@/core/types';
import { setDb } from '@/db/driver';
import { migrate } from '@/db/migrations';
import { addPlanFood, createPlan, generateGroceryList, getPlan, groceryCost, listGrocery, setReferenceFoodSource, updatePlan } from '@/db/repos/nutrition';
import { addPantryItem, applyPantryUse, listPantry, planPantryUse, undoPantryUse } from '@/db/repos/nutrition/pantry';
import { planPeople, saveGeneratedPlan } from '@/db/repos/nutrition/planner';
import { clearGroceryPrice, clearOtherGeneratedGrocery, otherGroceryPlans, planDayIngredients, setGroceryPrice } from '@/db/repos/nutrition/plans';
import { addPrice, lastPrice } from '@/db/repos/nutrition/prices';
import { ensureSingletons } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';

const n = (p: Partial<Nutrients>): Nutrients => ({ ...EMPTY_NUTRIENTS, ...p });

// ───────────────────────── Real food data ─────────────────────────

describe('built-in food data', () => {
  const file = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/data/foods.json'), 'utf8')) as { idPrefix: string; fields: string[]; rows: unknown[][] };
  const F = (k: string) => file.fields.indexOf(k);
  const foods = file.rows.map((r) => ({
    id: `${file.idPrefix}${r[F('id')]}`,
    name: r[F('name')] as string,
    category: (file as unknown as { categories: string[] }).categories[r[F('category')] as number] ?? null,
    state: (['', 'raw', 'cooked'] as const)[r[F('state')] as number] || null,
    per100g: { kcal: r[F('kcal')] as number, protein: r[F('protein')] as number },
  }));
  const ids = new Set(foods.map((f) => f.id));

  it('basic meals only use foods that exist in Forge’s food data', () => {
    for (const m of BASIC_MEALS) for (const it of m.items) expect(ids.has(it.foodId), `${m.key}: ${it.foodId}`).toBe(true);
  });

  it('every hand-paired cooked → raw food exists', () => {
    for (const [cooked, raw] of Object.entries(RAW_PAIRS)) {
      expect(ids.has(cooked), cooked).toBe(true);
      expect(ids.has(raw), raw).toBe(true);
    }
  });

  it('works out raw weights from paired USDA rows', () => {
    const idx = rawIndex(foods);
    // Rice, white, long-grain, cooked 130 kcal ÷ raw 365 kcal = 0.356 → 0.36
    expect(idx.get('usda-cnzxjqno')).toMatchObject({ factor: 0.36, basis: 'energy' });
    // Chicken breast, roasted 31 g protein ÷ raw breast 22.5 g = 1.378 → 1.38 (hand pair)
    expect(idx.get('usda-2e8ud4jq')).toEqual({ rawId: 'usda-d7jmr4ns', factor: 1.38, basis: 'protein' });
  });
});

// ───────────────────────── Units, packs, costs ─────────────────────────

describe('units and packages', () => {
  const banana = [{ label: '1 medium', grams: 118 }];
  const milk = [{ label: '1 cup', grams: 244 }];

  it('converts volume only with the food’s own volume serving', () => {
    expect(toGrams(2, 'kg')).toEqual({ grams: 2000, via: 'mass' });
    expect(toGrams(500, 'ml')).toBeNull();
    // 1 cup = 236.6 ml → 244 / 236.6 = 1.031 g/ml; 500 ml ≈ 515.6 g
    expect(toGrams(500, 'ml', milk)!.grams).toBeCloseTo(515.6, 0);
    expect(toGrams(3, 'pcs', banana)).toMatchObject({ grams: 354, via: 'piece' });
    expect(toGrams(3, 'pcs')).toBeNull();
  });

  it('buys whole packages', () => {
    expect(packsNeeded(820, { qty: 500, unit: 'g' })).toMatchObject({ packs: 2, packGrams: 500 });
    expect(packsNeeded(1000, { qty: 500, unit: 'g' })!.packs).toBe(2);
    expect(packsNeeded(0, { qty: 500, unit: 'g' })!.packs).toBe(0);
    expect(packsNeeded(400, { qty: 1, unit: 'l' })).toBeNull();
  });

  it('costs lines from entered prices only', () => {
    expect(lineCost(820, { price: 3.99, pack: { qty: 500, unit: 'g' }, currency: 'EUR' })).toEqual({ cost: 7.98, packs: 2, packGrams: 500, status: 'priced' });
    expect(lineCost(820, { price: 3.99, pack: null, currency: 'EUR' })).toMatchObject({ cost: 3.99, status: 'priced' });
    expect(lineCost(820, null)).toMatchObject({ cost: null, status: 'no_price' });
    expect(lineCost(820, { price: 2, pack: { qty: 1, unit: 'l' }, currency: null })).toMatchObject({ cost: null, status: 'no_conversion' });
    expect(lineCost(0, { price: 2, pack: null, currency: null }).status).toBe('nothing_to_buy');
  });

  it('takes the pantry off and adds up totals without guessing', () => {
    expect(pantryCover(820, 200)).toEqual({ buy: 620, fromPantry: 200 });
    expect(pantryCover(100, 300)).toEqual({ buy: 0, fromPantry: 100 });
    expect(pantryCover(100, null)).toEqual({ buy: 100, fromPantry: 0 });
    const t = costTotals(
      [
        { cost: 7.98, currency: 'EUR', toBuy: true },
        { cost: null, currency: null, toBuy: true },
        { cost: 2, currency: 'USD', toBuy: true },
        { cost: 5, currency: 'EUR', toBuy: false },
      ],
      'EUR',
    );
    expect(t).toEqual({ total: 7.98, priced: 1, unpriced: 1, otherCurrency: 1 });
  });

  it('shares as a plain-text list by section', () => {
    const text = groceryText(
      [
        { name: 'Chicken', section: 'Meat & seafood', amount: 'Buy 2 × 500 g', checked: false, cost: 7.98, currency: 'EUR' },
        { name: 'Bananas', section: 'Produce', amount: '≈ 4 medium · 472 g', checked: false, cost: null },
        { name: 'Rice', section: 'Pantry', amount: '288 g', checked: true, cost: null },
      ],
      { title: 'Shopping list', currency: 'EUR', totals: { total: 7.98, priced: 1, unpriced: 1, otherCurrency: 0 } },
    );
    expect(text).toBe(
      ['Shopping list', '', 'Produce', '[ ] Bananas — ≈ 4 medium · 472 g', '', 'Meat & seafood', `[ ] Chicken — Buy 2 × 500 g · ${formatMoney(7.98, 'EUR')}`, '', 'Done', '[x] Rice — 288 g', '', `Estimated cost: ${formatMoney(7.98, 'EUR')} (1 priced, 1 without a price)`].join(
        '\n',
      ),
    );
  });

  it('turns USDA names into shopping names', () => {
    expect(shoppingName('Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw')).toEqual({ title: 'Chicken', detail: 'breast, skinless, boneless' });
    expect(shoppingName('Fish, salmon, Atlantic, farmed, raw').title).toBe('Salmon');
    expect(shoppingName('Oil, olive, salad or cooking')).toEqual({ title: 'Olive oil', detail: '' });
    expect(shoppingName('Bananas, raw')).toEqual({ title: 'Bananas', detail: '' });
    expect(shoppingName('Paper towels')).toEqual({ title: 'Paper towels', detail: '' });
  });

  it('reads prices per pack the way a shelf label does', () => {
    expect(perPackLabel({ qty: 1, unit: 'pcs' })).toBe('each');
    expect(perPackLabel({ qty: 6, unit: 'pcs' })).toBe('per pack of 6');
    expect(perPackLabel({ qty: 1, unit: 'kg' })).toBe('per kg');
    expect(perPackLabel({ qty: 500, unit: 'g' })).toBe('per 500 g');
  });

  it('counts whole sized pieces on the list, never cups, slices or leaves', () => {
    // 400 / 118 = 3.39 -> 4 medium (whole pieces, rounded up).
    expect(groceryQuantityLabel(400, [{ label: '1 medium', grams: 118 }])).toBe('≈ 4 medium · 400 g');
    expect(groceryQuantityLabel(400, [{ label: '1 cup', grams: 148 }])).toBe('400 g');
    // 400 / 136 = 2.94 -> 3 large.
    expect(groceryQuantityLabel(400, [{ label: '1 cup', grams: 148 }, { label: '1 large', grams: 136 }])).toBe('≈ 3 large · 400 g');
    expect(groceryQuantityLabel(448, [{ label: '1 slice', grams: 32 }])).toBe('448 g');
    expect(groceryQuantityLabel(70, [{ label: '1 almond', grams: 1.2 }])).toBe('70 g');
    // 1300 / 123 = 10.57 -> 11 medium.
    expect(groceryQuantityLabel(1300, [{ label: '1 medium whole (2-3/5" dia)', grams: 123 }])).toBe('≈ 11 medium · 1.3 kg');
  });
});

// ───────────────────────── Meal distribution ─────────────────────────

describe('meal distribution', () => {
  const order = [
    { id: 'breakfast', name: 'Breakfast' },
    { id: 'lunch', name: 'Lunch' },
    { id: 'dinner', name: 'Dinner' },
    { id: 'snack', name: 'Snacks' },
  ];

  it('averages per day and shares by slot, keeping empty slots', () => {
    // 2 days: breakfast 800 kcal / 60 g, lunch 600 / 40, dinner 800 / 60 → 2200 kcal, 160 g
    const d = mealDistribution(
      [
        { meal: 'breakfast', kcal: 400, protein: 30 },
        { meal: 'lunch', kcal: 600, protein: 40 },
        { meal: 'dinner', kcal: 800, protein: 60 },
        { meal: 'breakfast', kcal: 400, protein: 30 },
      ],
      order,
      2,
    );
    expect(d.kcal).toBe(1100);
    expect(d.protein).toBe(80);
    expect(d.slots.map((s) => [s.id, s.kcal, s.protein])).toEqual([
      ['breakfast', 400, 30],
      ['lunch', 300, 20],
      ['dinner', 400, 30],
      ['snack', 0, 0],
    ]);
    expect(d.slots[0].kcalShare).toBeCloseTo(800 / 2200, 6);
    expect(d.slots[0].proteinShare).toBeCloseTo(60 / 160, 6);
    expect(proteinSkew(d)).toBeNull();
  });

  it('flags when one meal carries most of the protein, and keeps unknown slots', () => {
    const d = mealDistribution(
      [
        { meal: 'dinner', kcal: 900, protein: 100 },
        { meal: 'lunch', kcal: 500, protein: 25 },
        { meal: 'brunch', kcal: 300, protein: 15 },
      ],
      order,
      1,
    );
    // 100 / 140 = 0.714
    expect(proteinSkew(d)).toEqual({ id: 'dinner', share: 100 / 140 });
    expect(d.slots.at(-1)).toMatchObject({ id: 'brunch', name: 'Brunch', kcal: 300 });
  });
});

// ───────────────────────── Repos ─────────────────────────

const REFS: ReferenceFood[] = [
  { id: 'usda-chickraw', name: 'Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw', category: 'meat_poultry', per100g: n({ kcal: 120, protein: 22.5 }), servings: [{ label: '1 breast', grams: 200 }], state: 'raw' },
  { id: 'usda-chickckd', name: 'Chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, roasted', category: 'meat_poultry', per100g: n({ kcal: 165, protein: 31 }), servings: [], state: 'cooked' },
  { id: 'usda-riceraw0', name: 'Rice, white, long-grain, raw', category: 'grains_pasta', per100g: n({ kcal: 365, protein: 7.1, carbs: 80 }), servings: [], state: 'raw' },
  { id: 'usda-riceckd0', name: 'Rice, white, long-grain, cooked', category: 'grains_pasta', per100g: n({ kcal: 130, protein: 2.7, carbs: 28 }), servings: [], state: 'cooked' },
  { id: 'usda-banana01', name: 'Bananas, raw', category: 'fruits', per100g: n({ kcal: 89, protein: 1.1, carbs: 22.8 }), servings: [{ label: '1 medium', grams: 118 }], state: 'raw' },
];
const [CHICK_RAW, CHICK, RICE_RAW, RICE, BANANA] = REFS.map((r) => r.id);

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
  setReferenceFoodSource(() => REFS);
});
beforeEach(() => {
  const d = createSqlJsDb(SQL);
  migrate(d);
  setDb(d);
  ensureSingletons();
});

describe('shopping list from a plan', () => {
  const build = () => {
    const plan = createPlan({ name: 'Week', days: 2 });
    addPlanFood({ planId: plan, dayIndex: 0, meal: 'dinner', foodId: CHICK, grams: 300 });
    addPlanFood({ planId: plan, dayIndex: 1, meal: 'lunch', foodId: CHICK, grams: 300 });
    addPlanFood({ planId: plan, dayIndex: 0, meal: 'dinner', foodId: RICE, grams: 400 });
    addPlanFood({ planId: plan, dayIndex: 0, meal: 'snack', foodId: BANANA, grams: 236 });
    updatePlan(plan, { people: 2 });
    return plan;
  };

  it('buys raw amounts for everyone, minus the pantry, in whole packs at entered prices', () => {
    const plan = build();
    addPantryItem({ foodId: RICE_RAW, name: 'Rice, white, long-grain, raw', quantity: 1, unit: 'kg' });
    addPantryItem({ foodId: CHICK_RAW, name: 'Chicken breast', quantity: 500, unit: 'g' });
    addPrice({ foodId: CHICK_RAW, name: 'Chicken breast', price: 4.99, packQty: 500, packUnit: 'g', currency: 'EUR' });
    addPrice({ foodId: BANANA, name: 'Bananas', price: 0.25, packQty: 1, packUnit: 'pcs', currency: 'EUR' });
    expect(generateGroceryList(plan)).toBe(3);
    const items = listGrocery();
    const line = (id: string) => items.find((i) => i.foodId === id)!;

    // Chicken: 600 g cooked × 2 people = 1200 g × 1.38 (31 ÷ 22.5) = 1656 g raw; pantry 500 → buy 1156
    // = 3 × 500 g packs × 4.99 = 14.97
    expect(line(CHICK_RAW)).toMatchObject({ needGrams: 1656, pantryQty: 500, quantity: 1156, packs: 3, estCost: 14.97, currency: 'EUR', covered: false });
    expect(line(CHICK_RAW).cooked).toEqual([{ foodId: CHICK, name: REFS[1].name, grams: 1200, factor: 1.38, basis: 'protein' }]);
    // Rice: 400 × 2 = 800 g cooked × 0.36 (130 ÷ 365) = 288 g raw; the pantry's 1 kg covers it
    expect(line(RICE_RAW)).toMatchObject({ needGrams: 288, pantryQty: 288, quantity: 0, covered: true, estCost: null });
    // Bananas: 236 × 2 = 472 g = 4 × 118 g pieces × 0.25 = 1.00
    expect(line(BANANA)).toMatchObject({ quantity: 472, packs: 4, estCost: 1 });
    const cost = groceryCost(items, 'EUR');
    expect(cost).toMatchObject({ total: 15.97, priced: 2, unpriced: 0, covered: 1, planId: plan });
  });

  it('remembers a price typed on a line, and forgets it on request', () => {
    const plan = build();
    generateGroceryList(plan);
    const banana = listGrocery().find((i) => i.foodId === BANANA)!;
    expect(banana).toMatchObject({ estCost: null, costStatus: 'no_price' });
    setGroceryPrice(banana.id, { price: 1.2, packQty: 6, packUnit: 'pcs', currency: 'GBP' });
    // 472 g ÷ (6 × 118 g) → 1 pack
    expect(listGrocery().find((i) => i.foodId === BANANA)).toMatchObject({ estCost: 1.2, packs: 1, currency: 'GBP' });
    expect(lastPrice(BANANA)).toMatchObject({ price: 1.2, pack: { qty: 6, unit: 'pcs' }, currency: 'GBP' });
    generateGroceryList(plan);
    expect(listGrocery().find((i) => i.foodId === BANANA)!.estCost).toBe(1.2);
    clearGroceryPrice(listGrocery().find((i) => i.foodId === BANANA)!.id);
    expect(lastPrice(BANANA)).toBeNull();
    expect(listGrocery().find((i) => i.foodId === BANANA)).toMatchObject({ estCost: null, costStatus: 'no_price' });
  });

  it('can replace another plan’s lines, keeping items added by hand', () => {
    const a = build();
    const b = createPlan({ name: 'Other', days: 1 });
    addPlanFood({ planId: b, dayIndex: 0, meal: 'lunch', foodId: BANANA, grams: 118 });
    generateGroceryList(a);
    generateGroceryList(b);
    expect(otherGroceryPlans(b)).toEqual([{ id: a, name: 'Week' }]);
    clearOtherGeneratedGrocery(b);
    expect(listGrocery().map((i) => i.planId)).toEqual([b]);
  });
});

describe('saving a generated plan', () => {
  it('saves leftovers with their cook day, and people, as a normal plan', () => {
    const option = { name: 'Chicken', servingGrams: 150, items: [{ foodId: CHICK, grams: 150 }] };
    const id = saveGeneratedPlan({
      name: 'Week of Dec 21',
      days: 2,
      startDate: '2026-12-21',
      people: 2,
      seed: 20261221,
      budget: 140,
      meals: [
        { day: 0, meal: 'dinner', option, servings: 2, leftoverOf: null },
        { day: 1, meal: 'lunch', option, servings: 2, leftoverOf: 0 },
      ],
    });
    const plan = getPlan(id)!;
    expect(plan).toMatchObject({ name: 'Week of Dec 21', days: 2, startDate: '2026-12-21', people: 2, budget: 140 });
    expect(plan.generated).toMatchObject({ seed: 20261221 });
    expect(plan.items.map((i) => [i.dayIndex, i.meal, i.grams, i.prepDayIndex])).toEqual([
      [0, 'dinner', 300, null],
      [1, 'lunch', 300, 0],
    ]);
    expect(planPeople(id)).toBe(2);
    // Cooked on day 0: both portions × 2 people = 1200 g cooked × 1.38 = 1656 g raw
    expect(planDayIngredients(id, 0)).toEqual([{ foodId: CHICK_RAW, name: REFS[0].name, grams: 1656 }]);
    expect(planDayIngredients(id, 1)).toEqual([]);
  });
});

describe('pantry', () => {
  it('plans, applies and undoes using items up', () => {
    const rice = addPantryItem({ foodId: RICE_RAW, name: 'Rice', quantity: 1, unit: 'kg' });
    addPantryItem({ foodId: CHICK_RAW, name: 'Chicken', quantity: 500, unit: 'g' });
    addPantryItem({ foodId: null, name: 'Salt', quantity: null });
    const uses = planPantryUse([
      { foodId: CHICK_RAW, grams: 600 },
      { foodId: RICE_RAW, grams: 250 },
    ]);
    // Chicken 500 g used up (600 wanted); rice 1 kg − 250 g = 0.75 kg
    expect(uses.map((u) => [u.name, u.grams, u.before, u.after, u.unit])).toEqual([
      ['Chicken', 500, 500, 0, 'g'],
      ['Rice', 250, 1, 0.75, 'kg'],
    ]);
    expect(listPantry()).toHaveLength(3);
    applyPantryUse(uses);
    expect(listPantry().map((p) => [p.name, p.quantity])).toEqual([
      ['Rice', 0.75],
      ['Salt', null],
    ]);
    undoPantryUse(uses);
    expect(listPantry().map((p) => [p.name, p.quantity])).toEqual([
      ['Chicken', 500],
      ['Rice', 1],
      ['Salt', null],
    ]);
    expect(listPantry().find((p) => p.id === rice)!.grams).toBe(1000);
  });
});
