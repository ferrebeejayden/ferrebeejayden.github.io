/**
 * Diet and allergy checks: verified facts (product data, the user's own tags) are kept
 * apart from guesses (name, category), and nothing ever claims a food is safe.
 */
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { dishFindings, factsFromOffProduct, findingsSummary, foodFindings, groupsFromTags, groupsInText, parseFacts, tagsWithGroups, type DietFinding, type FoodFacts } from '@/core/nutrition/diet';
import { parseOffResponse } from '@/core/nutrition/foodApis';
import { EMPTY_NUTRIENTS, type ReferenceFood } from '@/core/types';
import { setDb } from '@/db/driver';
import { currentVersion, LATEST_VERSION, migrate, MIGRATIONS } from '@/db/migrations';
import { foodFindings as storedFoodFindings, getFood, logFood, recipeFindings, saveFood, saveRecipe, setReferenceFoodSource, entriesFor } from '@/db/repos/nutrition';
import { ensureSingletons } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';
import { valuesFromFood, evaluateFoodForm, valuesFromProduct } from '@/features/nutrition/foodFormValues';

const texts = (f: DietFinding[]) => f.map((x) => x.text);

describe('verified vs guessed findings', () => {
  it('a guess from the name says so and asks to check the label', () => {
    const f = foodFindings({ name: 'Pepperoni pizza' }, { diets: ['Vegetarian'] });
    expect(texts(f)).toEqual(['Might contain pork (guess from the name — check the label)']);
    expect(f[0]).toMatchObject({ evidence: 'guess', concerns: ['Vegetarian'] });
  });

  it('product data is quoted as verified, with where it came from', () => {
    const facts: FoodFacts = { source: 'off', contains: ['milk', 'gluten'], traces: ['peanuts'], ingredients: 'Wheat flour, sugar, whole milk powder, cocoa butter, soy lecithin' };
    const f = foodFindings({ name: 'Chocolate biscuits', facts }, { diets: ['Vegan', 'Gluten-free'], allergies: ['Peanuts', 'Soy', 'Milk'] });
    expect(texts(f)).toEqual([
      'Contains milk (from the product’s allergen info)',
      'Contains gluten (from the product’s allergen info)',
      'Contains soy (from the product’s ingredients)',
      'May contain traces of peanuts (from the product’s label info)',
    ]);
    expect(f[0].concerns).toEqual(['Vegan', 'Milk allergy']);
    // Wheat (from "wheat flour") only matters to a wheat allergy; gluten-free is covered by gluten.
    expect(f.find((x) => x.group === 'wheat')).toBeUndefined();
  });

  it('a verified finding replaces the guess for the same ingredient', () => {
    const facts: FoodFacts = { source: 'off', contains: ['milk'] };
    const f = foodFindings({ name: 'Milk chocolate', category: 'sweets_desserts', facts }, { diets: ['Vegan'] });
    expect(texts(f)).toEqual(['Contains milk (from the product’s allergen info)']);
  });

  it('Open Food Facts analysis can say "not vegan" without naming the ingredient', () => {
    const f = foodFindings({ name: 'Mystery bar', facts: { source: 'off', contains: [], analysis: ['non_vegan'] } }, { diets: ['Vegan'] });
    expect(texts(f)).toEqual(['Not vegan, according to Open Food Facts’ ingredient analysis']);
  });

  it('the user’s own tags are verified and stop name guesses for that food', () => {
    const tagged = foodFindings({ name: 'Beyond-style burger', facts: { source: 'user', contains: ['soy'] } }, { diets: ['Vegetarian'], allergies: ['Soy'] });
    expect(texts(tagged)).toEqual(['Contains soy (you tagged this food)']);
    const untagged = foodFindings({ name: 'Beyond-style burger' }, { diets: ['Vegetarian'] });
    expect(texts(untagged)).toEqual(['Might contain meat (guess from the name — check the label)']);
  });

  it('category guesses are labelled as such', () => {
    expect(texts(foodFindings({ name: 'Bresaola', category: 'meat_poultry' }, { diets: ['Pescatarian'] }))).toEqual(['Might contain meat (guess from its food category — check the label)']);
    expect(texts(foodFindings({ name: 'Scampi', category: 'fish_seafood' }, { allergies: ['Fish'] }))).toEqual(['Might contain fish (guess from its food category — check the label)']);
  });

  it('allergies: name guesses, plant alternatives and look-alikes', () => {
    const a = { allergies: ['Peanuts', 'Tree nuts', 'Milk', 'Eggs', 'Wheat', 'Soy', 'Fish', 'Shellfish', 'Sesame'] };
    expect(foodFindings({ name: 'Almond milk, unsweetened', category: 'beverages' }, a).map((x) => x.group)).toEqual(['tree_nuts']);
    expect(foodFindings({ name: 'Peanut butter, smooth' }, a).map((x) => x.group)).toEqual(['peanuts']);
    expect(foodFindings({ name: 'Coconut water' }, a)).toEqual([]);
    expect(foodFindings({ name: 'Nutmeg, ground' }, a)).toEqual([]);
    expect(foodFindings({ name: 'Water chestnuts, canned' }, a)).toEqual([]);
    expect(foodFindings({ name: 'Eggplant, roasted' }, a)).toEqual([]);
    expect(foodFindings({ name: 'Hummus' }, a).map((x) => x.group)).toEqual(['sesame']);
    expect(foodFindings({ name: 'Shrimp, cooked', category: 'fish_seafood' }, a).map((x) => x.group)).toEqual(['shellfish']);
    // "Gluten-free" doesn't remove a wheat guess for a wheat allergy (it can still contain wheat starch).
    expect(foodFindings({ name: 'Gluten-free bread' }, a).map((x) => x.group)).toEqual(['wheat']);
    expect(foodFindings({ name: 'Gluten-free bread' }, { diets: ['Gluten-free'] })).toEqual([]);
  });

  it('mixed names: excluding "almond milk" doesn’t hide a real dairy word', () => {
    expect(groupsInText('Almond milk latte with whipped cream')).toEqual(['milk', 'tree_nuts']);
    expect(groupsInText('Peanut butter and jelly sandwich')).toEqual(['peanuts']);
  });

  it('low carb uses the nutrition values, not a guess', () => {
    expect(texts(foodFindings({ name: 'White rice, cooked', carbs: 28.2 }, { diets: ['Keto / low carb'] }))).toEqual(['High in carbs: 28 g per 100 g (from its nutrition values)']);
  });

  it('nothing found is just an empty list — never a "safe" or "fits" claim', () => {
    expect(foodFindings({ name: 'Broccoli, raw', category: 'vegetables', carbs: 6.6 }, { diets: ['Vegan', 'Keto / low carb'], allergies: ['Milk'] })).toEqual([]);
    const many = [
      foodFindings({ name: 'Bacon cheeseburger with egg' }, { diets: ['Vegan', 'Halal'], allergies: ['Milk', 'Eggs', 'Wheat'] }),
      foodFindings({ name: 'x', facts: { source: 'off', contains: ['milk'], traces: ['sesame'], analysis: ['non_vegetarian'] } }, { diets: ['Vegetarian', 'Vegan'], allergies: ['Sesame'] }),
    ].flat();
    for (const t of texts(many)) expect(t).not.toMatch(/\bsafe\b|\bfits?\b|free of|suitable/i);
    expect(findingsSummary(many)).not.toMatch(/safe|fits/i);
  });

  it('no preferences → no findings', () => {
    expect(foodFindings({ name: 'Bacon' }, {})).toEqual([]);
    expect(foodFindings({ name: 'Bacon' }, { diets: ['No preference'] })).toEqual([]);
  });

  it('summary line for lists', () => {
    const f = foodFindings({ name: 'Chicken caesar wrap', facts: { source: 'off', contains: ['milk', 'eggs'] } }, { diets: ['Vegetarian'], allergies: ['Milk', 'Eggs'] });
    expect(findingsSummary(f)).toBe('Contains milk, eggs · might contain meat (guess)');
  });
});

describe('dishes', () => {
  it('unions ingredient data and names, naming the ingredient', () => {
    const f = dishFindings(
      [
        { name: 'Pasta, dry', label: 'Pasta' },
        { name: 'Pesto sauce', label: 'Pesto', facts: { source: 'off', contains: ['milk', 'tree_nuts'] } },
      ],
      { diets: ['Vegan', 'Gluten-free'], allergies: ['Tree nuts'] },
      { name: 'Pesto pasta', tags: null },
    );
    expect(texts(f)).toEqual([
      'Contains milk (from the product’s allergen info — in “Pesto”)',
      'Contains tree nuts (from the product’s allergen info — in “Pesto”)',
      'Might contain gluten (guess from the ingredient “Pasta” — check the label)',
    ]);
  });

  it('recipe tags add verified findings but never hide ingredient guesses', () => {
    const f = dishFindings([{ name: 'Fish sauce', label: 'Fish sauce' }], { diets: ['Vegetarian'], allergies: ['Peanuts'] }, { name: 'Pad thai', tags: ['peanuts'] });
    expect(texts(f)).toEqual(['Contains peanuts (you tagged this recipe)', 'Might contain fish (guess from the ingredient “Fish sauce” — check the label)']);
  });

  it('recipe tag round trip', () => {
    expect(groupsFromTags(['quick'])).toBeNull();
    expect(groupsFromTags(tagsWithGroups(['quick'], []))).toEqual([]);
    expect(groupsFromTags(tagsWithGroups(['quick', 'contains:milk'], ['eggs', 'soy']))).toEqual(['eggs', 'soy']);
    expect(tagsWithGroups(['quick', 'contains:milk'], null)).toEqual(['quick']);
  });
});

describe('Open Food Facts data', () => {
  it('parses allergens, traces, ingredients and analysis', () => {
    const facts = factsFromOffProduct({
      allergens_tags: ['en:milk', 'en:gluten', 'en:celery', 'en:nuts'],
      traces_tags: ['en:peanuts', 'fr:sesame-seeds'],
      ingredients_text: '  Sugar,  palm oil, hazelnuts 13%, skimmed milk powder 8.7% ',
      ingredients_analysis_tags: ['en:palm-oil', 'en:non-vegan', 'en:vegetarian-status-unknown'],
    });
    expect(facts).toEqual({ source: 'off', contains: ['milk', 'gluten', 'tree_nuts'], traces: ['peanuts', 'sesame'], ingredients: 'Sugar, palm oil, hazelnuts 13%, skimmed milk powder 8.7%', analysis: ['non_vegan'] });
    expect(factsFromOffProduct({ product_name: 'x' })).toBeNull();
    // An empty allergen list is still information ("none declared"), kept as such.
    expect(factsFromOffProduct({ allergens_tags: [] })).toEqual({ source: 'off', contains: [] });
  });

  it('parseOffResponse carries the facts', () => {
    const r = parseOffResponse({ status: 1, product: { product_name: 'Oat drink', nutriments: { 'energy-kcal_100g': 46 }, allergens_tags: ['en:gluten'], ingredients_text: 'Water, oats 10%' } }, '7394376616228');
    expect(r.status === 'found' && r.product.facts).toEqual({ source: 'off', contains: ['gluten'], ingredients: 'Water, oats 10%' });
  });

  it('stored JSON is parsed defensively', () => {
    expect(parseFacts(null)).toBeNull();
    expect(parseFacts('{bad')).toBeNull();
    expect(parseFacts('{"source":"x","contains":[]}')).toBeNull();
    expect(parseFacts('{"source":"user","contains":["milk","plutonium"],"traces":"no"}')).toEqual({ source: 'user', contains: ['milk'] });
  });
});

// ───────────────────────── Storage ─────────────────────────

const REF: ReferenceFood = { id: 'usda-salmon01', name: 'Fish, salmon, Atlantic, raw', category: 'fish_seafood', per100g: { ...EMPTY_NUTRIENTS, kcal: 208, protein: 20, fat: 13 }, servings: [], state: 'raw' };
let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
  setReferenceFoodSource(() => [REF]);
});

describe('migration 6 (food diet facts)', () => {
  it('adds diet_json to an existing v1 database without touching its data', () => {
    const d = createSqlJsDb(SQL);
    MIGRATIONS[0].up(d);
    d.exec('PRAGMA user_version = 1');
    d.run(
      `INSERT INTO foods (id, name, source, servings_json, kcal, protein, favorite, created_at, updated_at) VALUES ('f1', 'My protein bar', 'custom', '[{"label":"1 bar","grams":60,"default":true}]', 380, 33, 1, 1, 1)`,
    );
    d.run(
      `INSERT INTO food_entries (id, date, meal, food_id, name, quantity, unit, grams, kcal, protein, logged_at, created_at, updated_at) VALUES ('e1', '2026-11-30', 'snack', 'f1', 'My protein bar', 1, '1 bar', 60, 228, 19.8, 1, 1, 1)`,
    );
    const r = migrate(d);
    expect(r).toEqual({ from: 1, to: LATEST_VERSION });
    expect(currentVersion(d)).toBe(LATEST_VERSION);
    expect(d.get('SELECT name, kcal, protein, favorite, diet_json FROM foods WHERE id = ?', ['f1'])).toEqual({ name: 'My protein bar', kcal: 380, protein: 33, favorite: 1, diet_json: null });
    setDb(d);
    ensureSingletons();
    expect(getFood('f1')).toMatchObject({ name: 'My protein bar', facts: null, favorite: true, servings: [{ label: '1 bar', grams: 60, default: true }] });
    expect(entriesFor('2026-11-30')).toMatchObject([{ id: 'e1', kcal: 228 }].map(({ id }) => ({ id })));
    expect(migrate(d)).toEqual({ from: LATEST_VERSION, to: LATEST_VERSION });
  });
});

describe('stored facts', () => {
  beforeEach(() => {
    const d = createSqlJsDb(SQL);
    migrate(d);
    setDb(d);
    ensureSingletons();
  });

  it('round-trips facts; editing without facts keeps them; null clears', () => {
    const id = saveFood({ name: 'Oat drink', servings: [], per100: { ...EMPTY_NUTRIENTS, kcal: 46 }, source: 'off', facts: { source: 'off', contains: ['gluten'], ingredients: 'Water, oats' } });
    expect(getFood(id)?.facts).toEqual({ source: 'off', contains: ['gluten'], ingredients: 'Water, oats' });
    saveFood({ id, name: 'Oat drink (barista)', servings: [], per100: { ...EMPTY_NUTRIENTS, kcal: 59 } });
    expect(getFood(id)?.facts?.contains).toEqual(['gluten']);
    saveFood({ id, name: 'Oat drink (barista)', servings: [], per100: { ...EMPTY_NUTRIENTS, kcal: 59 }, facts: null });
    expect(getFood(id)?.facts).toBeNull();
  });

  it('the food form keeps category, raw/cooked and facts when editing or copying', () => {
    const id = saveFood({
      name: 'Chicken thigh, raw',
      category: 'meat_poultry',
      state: 'raw',
      servings: [{ label: '1 thigh', grams: 120, default: true }],
      per100: { ...EMPTY_NUTRIENTS, kcal: 121, protein: 19.7, fat: 4.1 },
    });
    const v = valuesFromFood(getFood(id)!);
    const r = evaluateFoodForm({ ...v, name: 'Chicken thigh, skinless, raw' });
    expect(r.input).toMatchObject({ category: 'meat_poultry', state: 'raw', facts: null });
    saveFood({ ...r.input!, id });
    expect(getFood(id)).toMatchObject({ category: 'meat_poultry', state: 'raw' });
    // A USDA food copied as your own keeps its category too.
    const copy = evaluateFoodForm(valuesFromFood(getFood(REF.id)!));
    expect(copy.input).toMatchObject({ category: 'fish_seafood', state: 'raw' });
  });

  it('form tags become user facts and keep the product’s ingredient list', () => {
    const product = parseOffResponse(
      {
        status: 1,
        product: { product_name: 'Granola', nutriments: { 'energy-kcal_100g': 450, proteins_100g: 9, carbohydrates_100g: 60, fat_100g: 18 }, allergens_tags: ['en:nuts'], ingredients_text: 'Oats, honey, almonds' },
      },
      '1234567890128',
    );
    if (product.status !== 'found') throw new Error('parse');
    const v = valuesFromProduct(product.product);
    expect(evaluateFoodForm(v).input?.facts).toEqual({ source: 'off', contains: ['tree_nuts'], ingredients: 'Oats, honey, almonds' });
    expect(evaluateFoodForm({ ...v, tags: ['tree_nuts', 'honey'] }).input?.facts).toEqual({ source: 'user', contains: ['honey', 'tree_nuts'], ingredients: 'Oats, honey, almonds' });
  });

  it('food and recipe findings use what is stored', () => {
    const bar = saveFood({ name: 'Protein bar', servings: [], per100: { ...EMPTY_NUTRIENTS, kcal: 380 }, facts: { source: 'user', contains: ['milk', 'soy'] } });
    expect(texts(storedFoodFindings(getFood(bar)!, { allergies: ['Milk'] }))).toEqual(['Contains milk (you tagged this food)']);
    const rid = saveRecipe({
      name: 'Salmon bowl',
      servings: 2,
      tags: ['contains:sesame'],
      ingredients: [
        { foodId: REF.id, quantity: 200, unit: 'g' },
        { foodId: bar, quantity: 60, unit: 'g' },
      ],
    });
    expect(texts(recipeFindings(rid, { diets: ['Vegetarian'], allergies: ['Sesame', 'Soy'] }))).toEqual([
      'Contains sesame (you tagged this recipe)',
      'Contains soy (you tagged this food — in “Protein bar”)',
      'Might contain fish (guess from the ingredient “Fish, salmon, Atlantic, raw” — check the label)',
    ]);
    logFood({ foodId: bar, date: '2026-12-01', meal: 'snack', quantity: 60, unit: 'g' });
  });
});
