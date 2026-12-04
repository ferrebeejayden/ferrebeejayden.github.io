/// <reference types="node" />
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FOOD_CATEGORIES, type ReferenceFood } from '@/core/types';
import { queryTokens, searchFoods, stemToken, tokenizeFoodText } from '@/core/nutrition/foodSearch';
import { decodeReferenceFoods, POPULAR_FOOD_IDS, REFERENCE_FOODS_VERSION } from '@/data/foods';

const raw = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../assets/data/foods.json', import.meta.url)), 'utf8')) as Record<string, unknown>;
const foods = decodeReferenceFoods(raw);
const byName = new Map(foods.map((f) => [f.name, f]));
const byId = new Map(foods.map((f) => [f.id, f]));
const popular = new Set(POPULAR_FOOD_IDS);
const names = (xs: ReferenceFood[]) => xs.map((f) => f.name);

function food(name: string): ReferenceFood {
  const f = byName.get(name);
  if (!f) throw new Error(`missing food: ${name}`);
  return f;
}

describe('reference foods: decoding', () => {
  it('decodes the bundled database', () => {
    // The source has 7,233 USDA SR Legacy rows but only 5,937 distinct (shortened) names;
    // after de-duplication ~5.8k foods remain (see FOODS_LICENSE.md).
    expect(foods.length).toBeGreaterThan(5500);
    expect(raw.version).toBe(REFERENCE_FOODS_VERSION);
  });

  it('has unique, stable-format ids and unique names', () => {
    expect(byId.size).toBe(foods.length);
    expect(byName.size).toBe(foods.length);
    for (const f of foods) expect(f.id).toMatch(/^usda-[0-9a-z]{8}$/);
  });

  it('uses the FoodCategory union', () => {
    expect(raw.categories).toEqual([...FOOD_CATEGORIES]);
    const cats = new Set<string>(FOOD_CATEGORIES);
    for (const f of foods) expect(cats.has(f.category)).toBe(true);
  });

  it('rejects payloads that are not a reference-food payload', () => {
    expect(() => decodeReferenceFoods(null)).toThrow();
    expect(() => decodeReferenceFoods([])).toThrow();
    expect(() => decodeReferenceFoods({ v: 99, rows: [], categories: [] })).toThrow();
    expect(() => decodeReferenceFoods({ v: 1 })).toThrow();
  });

  it('skips malformed rows and clamps bad numbers', () => {
    const decoded = decodeReferenceFoods({
      v: 1,
      idPrefix: 'usda-',
      categories: ['fruits'],
      servings: [
        [
          ['1 medium', 118],
          ['bad', -1],
        ],
      ],
      rows: [
        ['aaaaaaaa', 'Test, raw', 0, 89, 1.1, 22.8, 0.3, 2.6, 12.2, 1, 0.1, 1, 0],
        ['bbbbbbbb', 'Bad nutrients', 5, -3, 'x', null, Infinity, 0, 0, 0, 0, 9, 7],
        ['short row'],
        'not a row',
        [42, 'id not a string', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1],
      ],
    });
    expect(decoded).toHaveLength(2);
    expect(decoded[0]).toEqual({
      id: 'usda-aaaaaaaa',
      name: 'Test, raw',
      category: 'fruits',
      per100g: { kcal: 89, protein: 1.1, carbs: 22.8, fat: 0.3, fiber: 2.6, sugar: 12.2, sodium: 1, satFat: 0.1 },
      servings: [{ label: '1 medium', grams: 118 }],
      state: 'raw',
    });
    expect(decoded[1].category).toBe('other');
    expect(decoded[1].per100g.kcal).toBe(0);
    expect(decoded[1].per100g.protein).toBe(0);
    expect(decoded[1].servings).toEqual([]);
    expect(decoded[1].state).toBeUndefined();
  });
});

describe('reference foods: nutrient sanity', () => {
  it('every nutrient is finite and non-negative, with plausible totals', () => {
    for (const f of foods) {
      for (const v of Object.values(f.per100g)) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
      }
      const n = f.per100g;
      expect(n.kcal).toBeLessThanOrEqual(902);
      expect(n.protein + n.carbs + n.fat).toBeLessThanOrEqual(101);
      expect(n.satFat).toBeLessThanOrEqual(n.fat + 0.15);
      expect(n.fiber).toBeLessThanOrEqual(n.carbs + 0.5);
      expect(n.sodium).toBeLessThan(40000);
    }
  });

  it('kcal is mostly consistent with 4/4/9 Atwater factors', () => {
    const outliers = foods.filter((f) => {
      const { kcal, protein, carbs, fat } = f.per100g;
      const est = 4 * protein + 4 * carbs + 9 * fat;
      return Math.abs(kcal - est) > Math.max(30, 0.25 * kcal);
    });
    // Mostly alcoholic drinks (alcohol is 7 kcal/g and not a macro here) and high-fibre
    // foods, where USDA uses food-specific factors.
    console.info(`Atwater outliers: ${outliers.length} / ${foods.length}`);
    expect(outliers.length / foods.length).toBeLessThan(0.05);
  });

  it('matches well-known USDA SR Legacy values', () => {
    expect(food('Egg, whole, raw, fresh').per100g).toMatchObject({ kcal: 143, protein: 12.6, fat: 9.5 });
    expect(food('Bananas, raw').per100g).toMatchObject({ kcal: 89, protein: 1.1, carbs: 22.8 });
    expect(food('Chicken, breast, meat only, cooked, roasted').per100g).toMatchObject({
      kcal: 165,
      protein: 31,
      fat: 3.6,
      sodium: 74,
    });
    expect(food('Rice, white, long-grain, cooked').per100g.kcal).toBe(130);
    expect(food('Oil, olive, salad or cooking').per100g).toMatchObject({ kcal: 884, fat: 100 });
    expect(food('Butter, salted').per100g.sodium).toBe(643);
    expect(food('Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw').per100g).toMatchObject({
      kcal: 120,
      protein: 22.5,
    });
  });

  it('infers raw / cooked state from the name', () => {
    expect(food('Egg, whole, raw, fresh').state).toBe('raw');
    expect(food('Egg, whole, cooked, hard-boiled').state).toBe('cooked');
    expect(food('Chicken, breast, meat only, cooked, roasted').state).toBe('cooked');
    expect(food('Beef, ground, 85% lean meat / 15% fat, raw').state).toBe('raw');
    expect(food('Cereals, oats, regular and quick, not fortified, dry').state).toBe('raw');
    expect(food('Rice, white, long-grain, cooked').state).toBe('cooked');
    expect(food('Tofu, raw, firm, prepared with calcium sulfate').state).toBe('raw');
    expect(food('Cheese, cheddar').state).toBeUndefined();
    for (const f of foods) expect([undefined, 'raw', 'cooked']).toContain(f.state);
  });
});

describe('reference foods: servings', () => {
  it('servings are well-formed', () => {
    let withServings = 0;
    for (const f of foods) {
      if (f.servings.length) withServings++;
      for (const s of f.servings) {
        expect(s.label.trim().length).toBeGreaterThan(0);
        expect(s.grams).toBeGreaterThan(0);
        expect(s.grams).toBeLessThan(1000);
        expect(s.label).not.toMatch(/^\d+(\.\d+)?\s*(g|oz|lb)$/); // the app handles mass units
      }
    }
    expect(withServings).toBeGreaterThan(250);
  });

  it('uses USDA household measures for staples', () => {
    const grams = (name: string, label: string) => food(name).servings.find((s) => s.label === label)?.grams;
    expect(grams('Egg, whole, raw, fresh', '1 large')).toBe(50);
    expect(grams('Bananas, raw', '1 medium (7" to 7-7/8" long)')).toBe(118);
    expect(grams('Apples, raw, with skin', '1 medium (3" dia)')).toBe(182);
    expect(grams('Milk, whole, 3.25% milkfat, with added vitamin D', '1 cup')).toBe(244);
    expect(grams('Rice, white, long-grain, cooked', '1 cup')).toBe(158);
    expect(grams('Pasta, cooked, without added salt', '1 cup, spaghetti')).toBe(140);
    expect(grams('Cereals, oats, regular and quick, not fortified, dry', '1/2 cup')).toBe(40);
    expect(grams('Oil, olive, salad or cooking', '1 tbsp')).toBe(13.5);
    expect(grams('Butter, salted', '1 tbsp')).toBe(14.2);
    expect(grams('Peanut butter, smooth style, with salt', '2 tbsp')).toBe(32);
    expect(grams('Nuts, almonds', '1 oz (23 whole kernels)')).toBe(28);
    expect(grams('Chicken, breast, meat only, cooked, roasted', '1 breast, bone and skin removed')).toBe(172);
  });
});

describe('reference foods: popular staples', () => {
  it('lists 80–150 unique ids that all exist', () => {
    expect(POPULAR_FOOD_IDS.length).toBeGreaterThanOrEqual(80);
    expect(POPULAR_FOOD_IDS.length).toBeLessThanOrEqual(150);
    expect(popular.size).toBe(POPULAR_FOOD_IDS.length);
    for (const id of POPULAR_FOOD_IDS) expect(byId.has(id), id).toBe(true);
  });

  it('matches the list embedded in foods.json', () => {
    const prefix = raw.idPrefix as string;
    expect((raw.popular as string[]).map((id) => prefix + id)).toEqual(POPULAR_FOOD_IDS);
  });

  it('covers the obvious staples', () => {
    for (const name of [
      'Chicken, breast, meat only, cooked, roasted',
      'Egg, whole, raw, fresh',
      'Egg, white, raw, fresh',
      'Yogurt, Greek, plain, nonfat',
      'Cereals, oats, regular and quick, not fortified, dry',
      'Rice, brown, long-grain, cooked',
      'Bananas, raw',
      'Oil, olive, salad or cooking',
      'Peanut butter, smooth style, with salt',
      'Fish, tuna, light, canned in water, drained solids',
    ]) {
      expect(popular.has(food(name).id), name).toBe(true);
    }
  });
});

describe('food search', () => {
  const boostIds = popular;

  it('tokenises and stems', () => {
    expect(stemToken('eggs')).toBe('egg');
    expect(stemToken('berries')).toBe('berry');
    expect(stemToken('tomatoes')).toBe('tomato');
    expect(stemToken('peaches')).toBe('peach');
    expect(stemToken('swiss')).toBe('swiss');
    expect(stemToken('asparagus')).toBe('asparagus');
    expect(tokenizeFoodText("McDONALD'S, Crème brûlée (2%)")).toEqual(['mcdonald', 'creme', 'brulee', '2']);
    expect(queryTokens('chicken with rice')).toEqual(['chicken', 'rice']);
  });

  it('returns [] for an empty query', () => {
    expect(searchFoods(foods, '')).toEqual([]);
    expect(searchFoods(foods, '   ,. ')).toEqual([]);
  });

  it('requires every query token to match', () => {
    expect(searchFoods(foods, 'chicken zzzqqq')).toEqual([]);
    for (const f of searchFoods(foods, 'greek yogurt', { limit: 200 })) {
      expect(f.name.toLowerCase()).toContain('greek');
      expect(f.name.toLowerCase()).toContain('yogurt');
    }
  });

  it('"chicken breast" surfaces chicken breast first', () => {
    const top = names(searchFoods(foods, 'chicken breast', { boostIds, limit: 5 }));
    expect(top[0]).toBe('Chicken, breast, meat only, cooked, roasted');
    for (const n of top) expect(n.toLowerCase()).toMatch(/chicken.*breast/);
    // Even without popularity boosting a plain chicken-breast entry is near the top.
    const unboosted = names(searchFoods(foods, 'chicken breast', { limit: 8 }));
    expect(unboosted.some((n) => n.startsWith('Chicken, breast,'))).toBe(true);
  });

  it('"egg" finds whole raw egg at the top', () => {
    expect(names(searchFoods(foods, 'egg', { boostIds, limit: 3 }))).toContain('Egg, whole, raw, fresh');
    expect(names(searchFoods(foods, 'egg', { boostIds, limit: 1 }))).toEqual(['Egg, whole, raw, fresh']);
    expect(names(searchFoods(foods, 'eggs', { boostIds, limit: 1 }))).toEqual(['Egg, whole, raw, fresh']);
    expect(names(searchFoods(foods, 'egg', { limit: 10 }))).toContain('Egg, whole, raw, fresh');
    // "egg" must not rank eggplant / eggnog above eggs.
    const top10 = names(searchFoods(foods, 'egg', { limit: 10 }));
    expect(top10.slice(0, 5).every((n) => n.startsWith('Egg,'))).toBe(true);
  });

  it('handles common staple queries', () => {
    const first = (q: string) => searchFoods(foods, q, { boostIds, limit: 1 })[0]?.name;
    expect(first('greek yogurt')).toBe('Yogurt, Greek, plain, nonfat');
    expect(first('banana')).toBe('Bananas, raw');
    expect(first('bananas')).toBe('Bananas, raw');
    expect(first('brown rice cooked')).toBe('Rice, brown, long-grain, cooked');
    expect(first('almonds')).toBe('Nuts, almonds');
    expect(first('olive oil')).toBe('Oil, olive, salad or cooking');
    expect(first('peanut butter')).toBe('Peanut butter, smooth style, with salt');
    expect(first('avocado')).toBe('Avocados, raw');
    expect(first('2% milk')).toBe('Milk, reduced fat, fluid, 2% milkfat, with added vitamin A and vitamin D');
    expect(first('cottage cheese')).toBe('Cheese, cottage, lowfat, 1% milkfat');
    expect(names(searchFoods(foods, 'oats', { boostIds, limit: 3 }))).toContain('Cereals, oats, regular and quick, not fortified, dry');
    expect(first('salmon')).toMatch(/^Fish, salmon,/);
    expect(first('tuna')).toBe('Fish, tuna, light, canned in water, drained solids');
  });

  it('matches plurals and compound words', () => {
    const berries = names(searchFoods(foods, 'berries', { boostIds, limit: 6 }));
    expect(berries).toEqual(expect.arrayContaining(['Strawberries, raw', 'Blueberries, raw', 'Raspberries, raw']));
    expect(names(searchFoods(foods, 'tomatoes', { boostIds, limit: 1 }))).toEqual(['Tomatoes, red, ripe, raw']);
  });

  it('supports prefix typing', () => {
    const top = names(searchFoods(foods, 'chick bre', { boostIds, limit: 3 }));
    expect(top[0]).toBe('Chicken, breast, meat only, cooked, roasted');
  });

  it('ranks recent foods up, below exact matches', () => {
    const target = food('Fish, salmon, sockeye, raw');
    const without = searchFoods(foods, 'salmon', { limit: 50 }).indexOf(target);
    const withRecent = searchFoods(foods, 'salmon', { limit: 50, recentIds: [target.id] }).indexOf(target);
    expect(withRecent).toBeGreaterThanOrEqual(0);
    expect(withRecent).toBeLessThan(without < 0 ? 50 : without);
  });

  it('respects the limit and is deterministic', () => {
    expect(searchFoods(foods, 'beef', { limit: 7 })).toHaveLength(7);
    expect(searchFoods(foods, 'beef', { limit: 0 })).toEqual([]);
    expect(names(searchFoods(foods, 'cheese', { boostIds }))).toEqual(names(searchFoods(foods, 'cheese', { boostIds })));
  });

  it('works on any {id, name} items', () => {
    const items = [
      { id: 'a', name: 'Chicken soup', extra: 1 },
      { id: 'b', name: 'Chicken, breast, grilled', extra: 2 },
      { id: 'c', name: 'Beef stew', extra: 3 },
    ];
    const result = searchFoods(items, 'chicken');
    expect(result.map((r) => r.id)).toEqual(['b', 'a']);
    expect(result[0].extra).toBe(2);
  });

  it('searches all foods in well under 50 ms', () => {
    const fresh = decodeReferenceFoods(raw); // new objects → nothing cached yet
    let t = performance.now();
    searchFoods(fresh, 'chicken breast', { boostIds });
    const cold = performance.now() - t;

    const queries = ['chicken breast', 'egg', 'greek yogurt', 'brown rice cooked', 'b', 'milk 2', 'chick bre'];
    // Best of 3 per query: measures the search itself, not a busy shared CI machine's scheduler
    // (a single run once took 119–264 ms under load average ~8 and passed again alone).
    let worst = 0;
    for (const q of queries) {
      let best = Infinity;
      for (let i = 0; i < 3; i++) {
        t = performance.now();
        searchFoods(fresh, q, { boostIds, recentIds: POPULAR_FOOD_IDS.slice(0, 10) });
        best = Math.min(best, performance.now() - t);
      }
      worst = Math.max(worst, best);
    }
    console.info(`search over ${fresh.length} foods: cold ${cold.toFixed(1)} ms, warm worst ${worst.toFixed(1)} ms`);
    expect(cold).toBeLessThan(150);
    expect(worst).toBeLessThan(50);
  });
});
