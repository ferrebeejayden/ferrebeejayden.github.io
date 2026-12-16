/// <reference types="node" />
/**
 * Phase 12 W4 (audit NU-1, NU-2, NU-3, NU-22): typo-tolerant search, synonyms, typed amounts,
 * the amount a row logs in one tap, and store-printed barcodes that must not be looked up.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { restrictedBarcode } from '@/core/nutrition/foodApis';
import { lastAmount, portionFor, resolveAmount } from '@/core/nutrition/portion';
import { applyAliases, correctTokens, editDistance, FOOD_ALIASES, maxTypos, parseAmountQuery, smartSearchFoods } from '@/core/nutrition/searchQuery';
import { foodVocabulary, queryTokens, searchFoods } from '@/core/nutrition/foodSearch';
import { EMPTY_NUTRIENTS, type ReferenceFood } from '@/core/types';
import { decodeReferenceFoods, POPULAR_FOOD_IDS } from '@/data/foods';

const raw = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../assets/data/foods.json', import.meta.url)), 'utf8')) as Record<string, unknown>;
const foods = decodeReferenceFoods(raw);
const popular = new Set(POPULAR_FOOD_IDS);
const byName = new Map(foods.map((f) => [f.name, f]));
const food = (name: string): ReferenceFood => {
  const f = byName.get(name);
  if (!f) throw new Error(`missing food: ${name}`);
  return f;
};
const search = (q: string, limit = 5) => smartSearchFoods(foods, q, { limit, boostIds: popular });
const top = (q: string) => search(q).items[0]?.name ?? null;
const asPortionFood = (f: ReferenceFood) => ({ name: f.name, category: f.category, servings: f.servings, per100: f.per100g });

describe('typed amounts', () => {
  it.each([
    ['2 eggs', 2, null, 'eggs'],
    ['150g chicken', 150, 'g', 'chicken'],
    ['150 g chicken breast', 150, 'g', 'chicken breast'],
    ['chicken breast 200 g', 200, 'g', 'chicken breast'],
    ['1 cup rice', 1, 'cup', 'rice'],
    ['2 slices bread', 2, 'slice', 'bread'],
    ['½ cup oats', 0.5, 'cup', 'oats'],
    ['1.5 kg potatoes', 1500, 'g', 'potatoes'],
    ['2 tbsp peanut butter', 2, 'tbsp', 'peanut butter'],
    ['330ml coke', 330, 'ml', 'coke'],
  ])('%s', (q, quantity, unit, text) => {
    const r = parseAmountQuery(q)!;
    expect(r).not.toBeNull();
    expect(r.amount.quantity).toBeCloseTo(quantity);
    expect(r.amount.unit).toBe(unit);
    expect(r.text).toBe(text);
  });

  it('leaves names that contain numbers alone', () => {
    expect(parseAmountQuery('2% milk')).toBeNull();
    expect(parseAmountQuery('7 up')).toBeNull();
    expect(parseAmountQuery('chicken')).toBeNull();
  });

  it('keeps the number when it is part of a matching food name', () => {
    const r = search('2% milk');
    expect(r.amount).toBeNull();
    expect(r.items.some((f) => /2%/.test(f.name))).toBe(true);
  });
});

describe('aliases and typos', () => {
  it('every alias target exists in the bundled database', () => {
    for (const [from, to] of Object.entries(FOOD_ALIASES)) {
      const hits = searchFoods(foods, to, { limit: 1 });
      expect(hits.length, `${from} → ${to}`).toBeGreaterThan(0);
    }
  });

  it('maps everyday and British names onto database wording', () => {
    expect(applyAliases('pb sandwich')).toBe('peanut butter sandwich');
    expect(top('yoghurt')).toMatch(/yogurt/i);
    expect(top('porridge')).toMatch(/oat/i);
    expect(top('beef mince')).toMatch(/beef, ground/i);
    expect(top('prawns')).toMatch(/shrimp/i);
    expect(top('aubergine')).toMatch(/eggplant/i);
    expect(top('crisps')).toMatch(/potato chips|snacks, potato/i);
  });

  it('edit distance counts a swap as one edit and stops early past the limit', () => {
    expect(editDistance('chiken', 'chicken')).toBe(1);
    expect(editDistance('brocolli', 'broccoli')).toBe(2);
    expect(editDistance('ab', 'ba')).toBe(1);
    expect(editDistance('banana', 'zzzzzzzz', 2)).toBeGreaterThan(2);
    expect(maxTypos(3)).toBe(0);
    expect(maxTypos(5)).toBe(1);
    expect(maxTypos(8)).toBe(2);
  });

  it('corrects misspelled words to ones the database uses', () => {
    const vocab = foodVocabulary(foods);
    expect(correctTokens(queryTokens('chiken brest'), vocab)).toEqual(['chicken', 'breast']);
    expect(correctTokens(queryTokens('chicken'), vocab)).toBeNull();
  });

  it.each([
    ['chiken breast', /chicken.*breast/i],
    ['bananna', /banana/i],
    ['brocoli', /broccoli/i],
    ['mozarella', /mozzarella/i],
    ['avacado', /avocado/i],
    ['strawbery', /strawberr/i],
  ])('%s finds %s and says what it searched', (q, re) => {
    const r = search(q);
    expect(r.items[0]?.name).toMatch(re);
    expect(r.corrected).toBeTruthy();
  });

  it('does not invent results for nonsense', () => {
    expect(search('zzzqqq').items).toEqual([]);
    expect(search('chicken zzzqqq').items).toEqual([]);
  });

  it('spelled correctly, nothing is reported as corrected', () => {
    const r = search('banana');
    expect(r.corrected).toBeNull();
    expect(r.items[0]?.name).toMatch(/banana/i);
  });

  it('splits the amount from the food and still finds it', () => {
    const r = search('2 eggs');
    expect(r.amount).toMatchObject({ quantity: 2, unit: null });
    expect(r.items[0]?.name).toMatch(/^Egg, whole/);
  });
});

describe('one-tap portions', () => {
  const egg = asPortionFood(food('Egg, whole, raw, fresh'));

  it('a typed count uses the food’s piece serving, never a guessed weight', () => {
    const p = portionFor(egg, { amount: { quantity: 2, unit: null, label: '2' } });
    expect(p.kind).toBe('typed');
    expect(p.quantity).toBe(2);
    expect(p.grams).toBe(2 * egg.servings.find((s) => s.label === p.unit)!.grams);
  });

  it('typed grams win over the last amount and the default serving', () => {
    const p = portionFor(egg, { amount: { quantity: 150, unit: 'g', label: '150 g' }, last: { quantity: 3, unit: '1 large', grams: 150 } });
    expect(p).toMatchObject({ kind: 'typed', quantity: 150, unit: 'g', grams: 150 });
  });

  it('the last logged amount wins over the default serving', () => {
    const p = portionFor(egg, { last: { quantity: 3, unit: '1 large', grams: 150 } });
    expect(p).toMatchObject({ kind: 'last', quantity: 3, unit: '1 large', grams: 150 });
    expect(p.n.kcal).toBeCloseTo(egg.per100.kcal * 1.5);
  });

  it('a last amount in a unit the food no longer has falls back to its grams', () => {
    expect(lastAmount(egg, { quantity: 1, unit: '1 tray', grams: 63 })).toEqual({ quantity: 63, unit: 'g' });
    expect(lastAmount(egg, { quantity: 1, unit: '1 tray', grams: null })).toBeNull();
  });

  it('without history the default serving is used', () => {
    const p = portionFor(egg);
    expect(p.kind).toBe('default');
    expect(p.grams).toBeGreaterThan(0);
  });

  it('a unit the food does not have is ignored rather than guessed', () => {
    const plain = { name: 'Test powder', servings: [], per100: { ...EMPTY_NUTRIENTS, kcal: 400 } };
    expect(resolveAmount(plain, { quantity: 2, unit: 'slice', label: '2 slices' })).toBeNull();
    expect(resolveAmount(plain, { quantity: 1, unit: 'cup', label: '1 cup' })).toBeNull();
    expect(portionFor(plain, { amount: { quantity: 2, unit: 'slice', label: '2 slices' } })).toMatchObject({ kind: 'default', grams: 100 });
  });

  it('cups on a drink become millilitres', () => {
    const juice = { name: 'Orange juice', category: 'beverages', servings: [{ label: '1 cup (248 g)', grams: 248 }], per100: { ...EMPTY_NUTRIENTS, kcal: 45 } };
    const r = resolveAmount(juice, { quantity: 1, unit: 'cup', label: '1 cup' });
    expect(r).toEqual({ quantity: 1, unit: '1 cup (248 g)' });
  });
});

describe('store-printed barcodes (audit NU-22)', () => {
  it.each([
    ['2012345678905', 'in_store'],
    ['0212345678905', 'in_store'],
    ['212345678905', 'in_store'],
    ['20123458', 'internal'],
    ['9812345678901', 'coupon'],
  ])('%s is %s', (code, kind) => {
    expect(restrictedBarcode(code)).toBe(kind);
  });

  it('ordinary product codes are looked up as usual', () => {
    expect(restrictedBarcode('3017620422003')).toBeNull();
    expect(restrictedBarcode('5000159484695')).toBeNull();
    expect(restrictedBarcode('012345678905')).toBeNull();
    expect(restrictedBarcode('96385074')).toBeNull();
  });
});
