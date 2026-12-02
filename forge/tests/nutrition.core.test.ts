import { describe, expect, it } from 'vitest';
import { addDays } from '@/core/dates';
import { adherenceSummary, averageIntake, dayAdherence, weeklyAverages, type DayIntake } from '@/core/nutrition/adherence';
import { barcodeVariants, isValidGtin, parseFdcSearch, parseOffResponse, parseServing } from '@/core/nutrition/foodApis';
import { aggregateGrocery, groceryQuantityLabel, planGroceryLines } from '@/core/nutrition/grocery';
import { recipeNutrition } from '@/core/nutrition/recipe';
import { checkFoodValues, defaultPortion, describeGrams, gramsFor, macroEnergySplit, perServingToPer100, quantityLabel, scaleNutrients, unitOptions } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS, type Nutrients } from '@/core/types';

const n = (p: Partial<Nutrients>): Nutrients => ({ ...EMPTY_NUTRIENTS, ...p });

describe('servings', () => {
  const servings = [{ label: '1 medium', grams: 118 }, { label: '1 cup, sliced', grams: 150, default: true }];
  it('converts units to grams', () => {
    expect(gramsFor(150, 'g', servings)).toBe(150);
    expect(gramsFor(2, 'oz', servings)).toBeCloseTo(56.699, 3);
    expect(gramsFor(2, '1 medium', servings)).toBe(236);
    expect(gramsFor(1, 'unknown', servings)).toBeNull();
  });
  it('lists units and the default portion', () => {
    expect(unitOptions(servings).map((u) => u.unit)).toEqual(['g', 'oz', '1 medium', '1 cup, sliced']);
    expect(unitOptions([], { liquid: true }).map((u) => u.unit)).toContain('ml');
    expect(defaultPortion(servings)).toEqual({ quantity: 1, unit: '1 cup, sliced' });
    expect(defaultPortion([])).toEqual({ quantity: 100, unit: 'g' });
  });
  it('labels quantities', () => {
    expect(quantityLabel(150, 'g')).toBe('150 g');
    expect(quantityLabel(2, '1 medium')).toBe('2 medium');
    expect(quantityLabel(1, 'Whole recipe')).toBe('Whole recipe');
    expect(quantityLabel(1.5, 'Whole recipe')).toBe('1.5 × Whole recipe');
    expect(quantityLabel(1, 'serving')).toBe('1 serving');
  });
  it('describes grams with clean household multiples', () => {
    expect(describeGrams(236, servings).label).toBe('2 medium (236 g)');
    expect(describeGrams(100, servings).label).toBe('100 g');
    expect(describeGrams(59, servings)).toMatchObject({ quantity: 0.5, unit: '1 medium' });
  });
  it('scales nutrients and converts per-serving values', () => {
    expect(scaleNutrients(n({ kcal: 89, protein: 1.1 }), 236)).toMatchObject({ kcal: 210.04, protein: 2.6 });
    expect(perServingToPer100(n({ kcal: 200, protein: 20 }), 40)).toMatchObject({ kcal: 500, protein: 50 });
    const split = macroEnergySplit({ protein: 25, carbs: 50, fat: 10 });
    expect(split.protein + split.carbs + split.fat).toBeCloseTo(1, 6);
  });
  it('flags impossible food values', () => {
    expect(checkFoodValues(n({ kcal: 1200 })).errors.length).toBe(1);
    expect(checkFoodValues(n({ kcal: 400, protein: 60, carbs: 50, fat: 10 })).errors.length).toBe(1);
    expect(checkFoodValues(n({ kcal: 100, protein: 25, carbs: 0, fat: 0 })).errors).toEqual([]);
    expect(checkFoodValues(n({ kcal: 500, protein: 1, carbs: 1, fat: 1 })).warnings.length).toBe(1);
  });
});

describe('recipe nutrition', () => {
  const chicken = n({ kcal: 120, protein: 22.5, fat: 2.6 });
  const rice = n({ kcal: 365, protein: 7.1, carbs: 80 });
  it('uses cooked weight for per-100 g and serving size', () => {
    const r = recipeNutrition([{ grams: 500, per100: chicken }, { grams: 200, per100: rice }], 4, 1000);
    expect(r.total.kcal).toBeCloseTo(600 + 730, 6);
    expect(r.perServing.kcal).toBeCloseTo(1330 / 4, 2);
    expect(r.perServing.protein).toBeCloseTo((112.5 + 14.2) / 4, 2);
    expect(r.per100g.kcal).toBeCloseTo(133, 2);
    expect(r.servingGrams).toBe(250);
    expect(r.rawGrams).toBe(700);
  });
  it('falls back to the raw weight without a cooked weight', () => {
    const r = recipeNutrition([{ grams: 500, per100: chicken }, { grams: 200, per100: rice }], 2, null);
    expect(r.yieldGrams).toBe(700);
    expect(r.per100g.kcal).toBeCloseTo(1330 / 7, 2);
    expect(r.servingGrams).toBe(350);
  });
  it('handles an empty recipe', () => {
    const r = recipeNutrition([], 0);
    expect(r.servings).toBe(1);
    expect(r.per100g.kcal).toBe(0);
  });
});

describe('grocery aggregation', () => {
  it('expands recipes by servings and sums by food', () => {
    const recipes = new Map([['r1', { servings: 4, ingredients: [{ foodId: 'chicken', name: 'Chicken', grams: 500 }, { foodId: 'oil', name: 'Oil', grams: 13.5 }] }]]);
    const foods = new Map([
      ['chicken', { name: 'Chicken breast', category: 'meat_poultry' }],
      ['oil', { name: 'Olive oil', category: 'fats_oils' }],
      ['banana', { name: 'Banana', category: 'fruits' }],
    ]);
    const lines = planGroceryLines(
      [
        { foodId: 'chicken', recipeId: null, name: 'Chicken', servings: 1, grams: 200 },
        { foodId: null, recipeId: 'r1', name: 'Stir fry', servings: 2, grams: null },
        { foodId: 'banana', recipeId: null, name: 'Banana', servings: 1, grams: 118 },
        { foodId: 'chicken', recipeId: null, name: 'Chicken', servings: 1, grams: 150 },
      ],
      recipes,
      foods,
    );
    const agg = aggregateGrocery(lines);
    expect(agg.map((a) => [a.name, a.grams, a.section])).toEqual([
      ['Banana', 118, 'Produce'],
      ['Chicken breast', 600, 'Meat & seafood'],
      ['Olive oil', 7, 'Pantry'],
    ]);
  });
  it('labels quantities with household servings', () => {
    expect(groceryQuantityLabel(354, [{ label: '1 medium', grams: 118 }])).toBe('≈ 3 medium · 354 g');
    expect(groceryQuantityLabel(1250)).toBe('1.25 kg');
  });
});

describe('adherence', () => {
  const day = (date: string, kcal: number, protein: number, entries = 3): DayIntake => ({ date, kcal, protein, carbs: 0, fat: 0, fiber: 0, entries });
  const target = { kcal: 2000, protein: 150 };
  it('requires kcal within ±10 % and protein ≥ 90 %', () => {
    expect(dayAdherence(day('2026-01-01', 2200, 135), target).onTarget).toBe(true);
    expect(dayAdherence(day('2026-01-01', 1800, 150), target).onTarget).toBe(true);
    expect(dayAdherence(day('2026-01-01', 2201, 150), target).kcalOk).toBe(false);
    expect(dayAdherence(day('2026-01-01', 2000, 134), target)).toMatchObject({ kcalOk: true, proteinOk: false, onTarget: false });
  });
  it('ignores days with nothing logged', () => {
    const days = [day('2026-01-01', 2000, 150), day('2026-01-02', 0, 0, 0), day('2026-01-03', 2600, 150), day('2026-01-04', 1950, 140)];
    const s = adherenceSummary(days, () => target);
    expect(s).toMatchObject({ logged: 3, onTarget: 2, kcalOk: 2, proteinOk: 3 });
    expect(s.rate).toBeCloseTo(2 / 3, 6);
    expect(averageIntake(days).kcal).toBeCloseTo((2000 + 2600 + 1950) / 3, 6);
    expect(adherenceSummary(days, () => null).rate).toBeNull();
  });
  it('groups weekly averages newest first', () => {
    const days = Array.from({ length: 14 }, (_, i) => day(addDays('2026-11-02', i), 2000 + i * 10, 150));
    const w = weeklyAverages(days, 0);
    expect(w.map((x) => x.weekStart)).toEqual(['2026-11-09', '2026-11-02']);
    expect(w[1].kcal).toBeCloseTo(2030, 6);
  });
});

describe('online food parsers', () => {
  it('parses an Open Food Facts product', () => {
    const r = parseOffResponse(
      {
        status: 1,
        code: '3017620422003',
        product: {
          product_name: 'Nutella',
          brands: 'Ferrero, Nutella',
          serving_size: '15 g',
          serving_quantity: '15',
          nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, carbohydrates_100g: '57.5', fat_100g: 30.9, sugars_100g: 56.3, 'saturated-fat_100g': 10.6, sodium_100g: 0.0428, fiber_100g: 0 },
        },
      },
      '3017620422003',
    );
    expect(r.status).toBe('found');
    if (r.status !== 'found') return;
    expect(r.product).toMatchObject({ name: 'Nutella', brand: 'Ferrero', hasEnergy: true, serving: { label: '1 serving (15 g)', grams: 15, default: true } });
    expect(r.product.per100).toMatchObject({ kcal: 539, carbs: 57.5, sodium: 43, satFat: 10.6 });
    expect(r.product.missing).toEqual([]);
  });
  it('falls back to kJ and salt, and reports missing values', () => {
    const r = parseOffResponse({ status: 1, product: { product_name: 'Crackers', nutriments: { energy_100g: 1674, salt_100g: 1.25, proteins_100g: 9 } } }, '123');
    if (r.status !== 'found') throw new Error('expected product');
    expect(r.product.per100.kcal).toBe(400);
    expect(r.product.per100.sodium).toBe(500);
    expect(r.product.missing).toContain('fat');
    expect(r.product.serving).toBeNull();
  });
  it('recognises not-found and junk responses', () => {
    expect(parseOffResponse({ status: 0, status_verbose: 'product not found' }, '1').status).toBe('not_found');
    expect(parseOffResponse('nope', '1').status).toBe('invalid');
  });
  it('parses serving labels', () => {
    expect(parseServing('1 bar (40 g)', 40)).toEqual({ label: '1 bar', grams: 40, default: true });
    expect(parseServing('250 ml', null)).toEqual({ label: '1 serving (250 ml)', grams: 250, default: true });
    expect(parseServing('2 biscuits', null)).toBeNull();
  });
  it('validates and normalises barcodes', () => {
    expect(isValidGtin('3017620422003')).toBe(true);
    expect(isValidGtin('3017620422004')).toBe(false);
    expect(isValidGtin('036000291452')).toBe(true);
    expect(barcodeVariants('036000291452')).toEqual(['036000291452', '0036000291452']);
    expect(barcodeVariants('0036000291452')).toContain('036000291452');
  });
  it('parses FoodData Central search results', () => {
    const foods = parseFdcSearch({
      foods: [
        {
          fdcId: 2345,
          description: 'GREEK YOGURT, PLAIN',
          brandOwner: 'Acme Dairy',
          dataType: 'Branded',
          gtinUpc: '012345678905',
          servingSize: 170,
          servingSizeUnit: 'g',
          householdServingFullText: '1 container',
          foodNutrients: [
            { nutrientId: 1008, nutrientNumber: '208', unitName: 'KCAL', value: 59 },
            { nutrientId: 1003, nutrientNumber: '203', unitName: 'G', value: 10.3 },
            { nutrientId: 1093, nutrientNumber: '307', unitName: 'MG', value: 36 },
          ],
        },
        { fdcId: 'x', description: 'bad' },
        { fdcId: 99, description: 'Apple, raw', foodNutrients: [{ nutrientId: 1062, unitName: 'kJ', value: 218 }] },
      ],
    });
    expect(foods).toHaveLength(2);
    expect(foods[0]).toMatchObject({ fdcId: 2345, name: 'Greek Yogurt, Plain', brand: 'Acme Dairy', barcode: '012345678905', serving: { label: '1 container', grams: 170 } });
    expect(foods[0].per100).toMatchObject({ kcal: 59, protein: 10.3, sodium: 36 });
    expect(foods[1].per100.kcal).toBe(52);
    expect(parseFdcSearch({})).toEqual([]);
  });
});
