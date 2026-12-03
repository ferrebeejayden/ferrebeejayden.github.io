/// <reference types="node" />
/**
 * Serving conversions checked against USDA SR Legacy portion weights (the bundled
 * reference data): volume units are derived from a food's own volume serving, so liquids
 * and solids each get their own density instead of a blanket 1 g per ml.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { cookStateHint, densityFromServings, gramsFor, isLiquidFood, quantityLabel, servingVolumeMl, unitOptions } from '@/core/nutrition/servings';
import type { ReferenceFood } from '@/core/types';
import { decodeReferenceFoods } from '@/data/foods';

const raw = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../assets/data/foods.json', import.meta.url)), 'utf8')) as Record<string, unknown>;
const foods = decodeReferenceFoods(raw);
const byName = new Map(foods.map((f) => [f.name, f]));
function food(name: string): ReferenceFood {
  const f = byName.get(name);
  if (!f) throw new Error(`missing food: ${name}`);
  return f;
}
const unit = (f: ReferenceFood, u: string) => unitOptions(f.servings, { liquid: isLiquidFood(f) }).find((o) => o.unit === u);

describe('servingVolumeMl', () => {
  it.each([
    ['1 cup', 236.588],
    ['2 tbsp', 29.574],
    ['1 tsp', 4.929],
    ['1/2 cup', 118.294],
    ['½ cup', 118.294],
    ['1 1/2 cups', 354.882],
    ['1 cup, fluid', 236.588],
    ['1 cup (8 fl oz)', 236.588],
    ['1 can or bottle (12 fl oz)', 354.882],
    ['1 bottle (500 ml)', 500],
    ['250 ml', 250],
    ['1 l', 1000],
    ['1 fl oz', 29.5735],
  ])('%s → %f ml', (label, ml) => {
    expect(servingVolumeMl(label)).toBeCloseTo(ml, 2);
  });

  it.each(['1 cup, chopped', '1 medium', '1 oz', '1 container (6 oz)', '1 large (8" dia)', '1 slice (1 oz)', 'serving'])('%s is not a plain volume', (label) => {
    expect(servingVolumeMl(label)).toBeNull();
  });
});

describe('liquid detection', () => {
  it.each([
    ['Milk, whole, 3.25% milkfat, with added vitamin D', true],
    ['Orange juice, chilled', true], // a fruit in USDA's categories
    ['Beverages, coffee, brewed, prepared with tap water', true],
    ['Oil, olive, salad or cooking', true],
    ["CAMPBELL'S, Tomato Soup, condensed", true],
    ['Beverages, Protein powder whey based', false], // was offered ml at 1 g/ml before
    ['Beverages, Whey protein powder isolate', false],
    ['Potato soup, instant, dry mix', false],
    ['Cheese, cheddar', false],
    ['Peanut Butter, smooth', false],
    ['Honey', false],
  ])('%s → %s', (name, liquid) => {
    expect(isLiquidFood(food(name))).toBe(liquid);
  });

  it('ignores packing liquids on solid foods', () => {
    expect(isLiquidFood({ name: 'Fish, tuna, light, canned in water, drained solids', category: 'fish_seafood' })).toBe(false);
    expect(isLiquidFood({ name: 'Peaches, canned, juice pack, solids and liquids', category: 'fruits' })).toBe(false);
    expect(isLiquidFood({ name: 'Almond milk, unsweetened', category: null })).toBe(true);
    expect(isLiquidFood({ name: 'Sparkling drink', category: 'other', servings: [{ label: '1 can (330 ml)', grams: 330 }] })).toBe(true);
  });
});

describe('conversions vs USDA portion weights', () => {
  it('milk: ml, fl oz and tbsp from "1 cup = 244 g"', () => {
    const milk = food('Milk, whole, 3.25% milkfat, with added vitamin D');
    expect(densityFromServings(milk.servings)).toBeCloseTo(1.0313, 4);
    // USDA lists 1 fl oz of whole milk as 30.5 g and 1 quart as 976 g.
    expect(gramsFor(1, 'fl oz', milk.servings)).toBeCloseTo(30.5, 1);
    expect(gramsFor(4, '1 cup', milk.servings)).toBe(976);
    expect(gramsFor(250, 'ml', milk.servings)).toBeCloseTo(257.8, 1);
    expect(unit(milk, 'ml')?.approx).toBeUndefined();
    expect(unit(milk, '1 tbsp')).toMatchObject({ derived: true });
    expect(unit(milk, '1 tbsp')!.grams).toBeCloseTo(15.25, 1); // USDA: 15.3 g
  });

  it('olive oil is lighter than water: 1 tbsp = 13.5 g, so 100 ml ≈ 91 g', () => {
    const oil = food('Oil, olive, salad or cooking');
    expect(gramsFor(100, 'ml', oil.servings)).toBeCloseTo(91.3, 1);
    expect(gramsFor(1, '1 tsp', oil.servings)).toBe(4.5); // listed by USDA, used as is
    expect(gramsFor(1, '1 cup', oil.servings)).toBe(216);
    // Nothing is derived when USDA already lists cup, tbsp and tsp.
    expect(unitOptions(oil.servings, { liquid: true }).filter((o) => o.derived)).toEqual([]);
  });

  it('solids get volume units derived from their own serving (no ml)', () => {
    const butter = food('Butter, salted');
    expect(unit(butter, 'ml')).toBeUndefined();
    expect(unit(butter, '1 cup')!.grams).toBeCloseTo(227.2, 1); // USDA: 1 cup = 227 g
    const pb = food('Peanut Butter, smooth');
    expect(unit(pb, '1 cup')!.grams).toBeCloseTo(256, 0); // USDA: 1 cup = 258 g (within 1%)
    expect(gramsFor(1, '1 tsp', pb.servings)).toBeCloseTo(5.33, 2);
    const sugar = food('Sugars, granulated');
    expect(gramsFor(1, '1 tbsp', sugar.servings)).toBe(12.5);
    const honey = food('Honey');
    expect(gramsFor(1, '1 cup', honey.servings)).toBeCloseTo(336, 0); // USDA: 339 g
  });

  it('coffee: "1 cup (8 fl oz)" counts as the cup, so no duplicate cup is added', () => {
    const coffee = food('Beverages, coffee, brewed, prepared with tap water');
    const units = unitOptions(coffee.servings, { liquid: true }).map((o) => o.unit);
    expect(units).toEqual(['g', 'oz', 'ml', 'fl oz', '1 cup (8 fl oz)', '1 tbsp', '1 tsp']);
    expect(gramsFor(355, 'ml', coffee.servings)).toBeCloseTo(355.6, 1);
  });

  it('a liquid without a volume serving assumes 1 g per ml and says so', () => {
    const oj = food('Orange juice, chilled');
    expect(unit(oj, 'ml')).toMatchObject({ grams: 1, approx: true });
    expect(gramsFor(250, 'ml', oj.servings)).toBe(250);
  });

  it('descriptive cups are kept as listed and never used to derive other units', () => {
    const servings = [{ label: '1 cup, chopped', grams: 160 }];
    expect(unitOptions(servings).map((o) => o.unit)).toEqual(['g', 'oz', '1 cup, chopped']);
    expect(gramsFor(1, '1 tbsp', servings)).toBeNull();
  });

  it('labels', () => {
    expect(quantityLabel(8, 'fl oz')).toBe('8 fl oz');
    expect(quantityLabel(2, '1 tbsp')).toBe('2 tbsp');
  });
});

describe('raw vs cooked', () => {
  it('reminds which weight the values are for', () => {
    expect(cookStateHint({ name: 'Rice, white, long-grain, regular, raw, enriched', category: 'grains_pasta', state: 'raw' })).toMatch(/raw weight — weigh it before cooking/);
    expect(cookStateHint({ name: 'Oats, dry', category: 'grains_pasta', state: null })).toMatch(/dry weight/);
    expect(cookStateHint({ name: 'Chicken, breast, roasted', category: 'meat_poultry', state: 'cooked' })).toMatch(/cooked weight/);
    expect(cookStateHint({ name: 'Bananas, raw', category: 'fruits', state: 'raw' })).toBeNull();
  });
});
