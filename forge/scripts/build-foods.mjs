#!/usr/bin/env node
/**
 * Builds the bundled offline reference food database (assets/data/foods.json).
 *
 *   node scripts/build-foods.mjs <path-to-tempolife-foods.json>
 *
 * Source: tempo-food-db@1.0.0 (TempoLife, CC-BY-4.0). Only rows with
 * `source === 'usda_sr_legacy'` are used — those are USDA FoodData Central SR Legacy
 * values (public domain). The input file is treated purely as data (JSON.parse only).
 *
 * Output is deterministic for a given input: rows are sorted by name and ids are a hash
 * of the (final) food name, so re-running on the same input never shifts ids.
 *
 * Data-quality handling (see FOODS_LICENSE.md / the summary printed at the end):
 *  - tempo-food-db shortened the USDA descriptions (at most 5 comma-separated segments,
 *    some segments such as "broilers or fryers" / "enriched" / "all commercial varieties"
 *    removed). Distinct USDA foods therefore collapse onto the same name.
 *  - Exact duplicate names are deduplicated:
 *      * variants that agree nutritionally (salted/unsalted pairs, near-identical
 *        preparations) → one representative is kept (the medoid; ties → lowest sodium);
 *      * meat/fish cut variants whose name states raw/cooked and that differ mainly in fat
 *        (USDA grade/trim variants) → the medoid is kept as a typical value;
 *      * anything else is ambiguous (e.g. raw and cooked collapsed under one name) and is
 *        dropped rather than guessed — except for a few staples whose full USDA
 *        description is restored below (CURATED_SPLITS), matched on exact USDA values.
 *
 * Besides the JSON, the script rewrites the generated block in src/data/foods.ts
 * (REFERENCE_FOODS_VERSION and POPULAR_FOOD_IDS) so the app can read the popular ids
 * without loading the whole database.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Bump whenever the emitted data changes (the app uses it to re-seed). */
const DATA_VERSION = 1;
/** Bump whenever the JSON layout changes (decodeReferenceFoods checks it). */
const FORMAT_VERSION = 1;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_JSON = path.join(ROOT, 'assets/data/foods.json');
const FOODS_TS = path.join(ROOT, 'src/data/foods.ts');

/** Mirror of FOOD_CATEGORIES in src/core/types.ts (tests check they stay in sync). */
const FOOD_CATEGORIES = [
  'meat_poultry',
  'fish_seafood',
  'eggs',
  'dairy',
  'grains_pasta',
  'bread_bakery',
  'breakfast',
  'vegetables',
  'potatoes',
  'fruits',
  'legumes',
  'nuts_seeds',
  'fats_oils',
  'beverages',
  'snacks',
  'sweets_desserts',
  'sauces_condiments',
  'spices',
  'soups',
  'prepared_meals',
  'salads',
  'other',
];

/** tempo-food-db (Estonian) category → FoodCategory. */
const CATEGORY_MAP = {
  'Liha ja linnuliha': 'meat_poultry',
  'Kala ja mereannid': 'fish_seafood',
  Munad: 'eggs',
  Piimatooted: 'dairy',
  'Teravili ja pasta': 'grains_pasta',
  'Leivad ja pagarittooted': 'bread_bakery',
  Hommikusöögid: 'breakfast',
  Köögivili: 'vegetables',
  'Kartulid ja mugulad': 'potatoes',
  'Puuviljad ja marjad': 'fruits',
  Kaunviljad: 'legumes',
  'Pähklid ja seemned': 'nuts_seeds',
  'Rasvad ja õlid': 'fats_oils',
  Joogid: 'beverages',
  'Snäkid ja suupisted': 'snacks',
  'Magustoidud ja küpsetised': 'sweets_desserts',
  'Kastmed ja maitsed': 'sauces_condiments',
  'Vürtsid ja maitseained': 'spices',
  Supid: 'soups',
  Valmistoidud: 'prepared_meals',
  'Eesti toidud': 'prepared_meals',
  Salatid: 'salads',
};

/**
 * Small name-based corrections where the USDA food group (which the source follows)
 * differs from how people look for a food. [fromCategory | '*', RegExp, toCategory]
 */
const CATEGORY_OVERRIDES = [
  [
    'bread_bakery',
    /^(Cookies?|Cake|Pie|Pie [cC]rust|Archway Home Style Cookies|Doughnuts|Danish pastry|Sweet rolls|Toaster [pP]astries|Cinnamon buns|Cream puffs?( shell)?|Strudel|Tart|Pastry|Pan Dulce|Ice cream cones)\b/,
    'sweets_desserts',
  ],
  ['legumes', /^(Peanuts|Peanut [bB]utter|Peanut spread|Peanut flour)\b/, 'nuts_seeds'],
  ['legumes', /^Soy sauce\b/, 'sauces_condiments'],
  ['legumes', /^Soymilk\b/, 'beverages'],
  [
    'fats_oils',
    /^(Salad [dD]ressing|Creamy dressing|Dressing|Mayonnaise|Sandwich spread)\b/,
    'sauces_condiments',
  ],
  ['sauces_condiments', /\b(soups?|broth)\b/i, 'soups'],
  [
    'dairy',
    /^(Ice cream|Light ice cream|Fat free ice cream|Milk dessert bar|Dulce de Leche|Whipped topping|Dessert topping)\b/,
    'sweets_desserts',
  ],
];

// ---------------------------------------------------------------------------------------
// Raw / cooked state
// ---------------------------------------------------------------------------------------

/** Categories where a raw-vs-cooked distinction is meaningful when weighing food. */
const STATE_CATEGORIES = new Set([
  'meat_poultry',
  'fish_seafood',
  'eggs',
  'vegetables',
  'potatoes',
  'fruits',
  'legumes',
  'grains_pasta',
  'breakfast',
]);
const COOKED_RE =
  /\b(cooked|boiled|hard-boiled|roasted|dry-roasted|oil-roasted|baked|grilled|broiled|pan-broiled|fried|pan-fried|deep-fried|stir-fried|braised|steamed|microwaved|stewed|simmered|poached|scrambled|sauteed|heated|rotisserie)\b/i;
const RAW_RE = /\b(raw|uncooked|unprepared)\b/i;
/** "prepared with water", "frozen, prepared" — but not tofu "prepared with calcium sulfate". */
const PREPARED_RE = /\bprepared\b/i;
const PREPARED_NOT_COOKING_RE = /home[- ]prepared|prepared (with (calcium|nigari|magnesium)|from)\b/i;
const DRY_RE = /\bdry\b/i;
const DRY_MEANS_RAW = new Set(['grains_pasta', 'breakfast', 'legumes']);

function inferState(name, category) {
  if (!STATE_CATEGORIES.has(category)) return undefined;
  if (COOKED_RE.test(name)) return 'cooked';
  if (RAW_RE.test(name)) return 'raw';
  if (PREPARED_RE.test(name) && !PREPARED_NOT_COOKING_RE.test(name)) return 'cooked';
  if (DRY_MEANS_RAW.has(category) && DRY_RE.test(name)) return 'raw';
  return undefined;
}
const STATE_CODE = { raw: 1, cooked: 2 };

// ---------------------------------------------------------------------------------------
// Curated restorations of collapsed staples
// ---------------------------------------------------------------------------------------

/**
 * Collapsed names whose variants are well-known USDA SR Legacy foods. Each entry picks a
 * row by its exact (kcal, protein) values and gives it back its full USDA description.
 * Rows of the group that are not picked are dropped. The build fails if a pick is missing.
 */
const CURATED_SPLITS = {
  'Chicken, broiler or fryers, breast, skinless, boneless': [
    { kcal: 120, protein: 22.5, name: 'Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw' },
    { kcal: 151, protein: 30.5, name: 'Chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, grilled' },
    { kcal: 157, protein: 32.1, name: 'Chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, braised' },
  ],
  'Pork, fresh, loin, tenderloin, raw': [
    { kcal: 109, protein: 21, name: 'Pork, fresh, loin, tenderloin, separable lean only, raw' },
  ],
  'Pork, fresh, loin, tenderloin, cooked': [
    { kcal: 143, protein: 26.2, name: 'Pork, fresh, loin, tenderloin, separable lean only, cooked, roasted' },
  ],
  'Bread, whole-wheat': [
    { kcal: 252, protein: 12.5, name: 'Bread, whole-wheat, commercially prepared' },
    { kcal: 278, protein: 8.4, name: 'Bread, whole-wheat, prepared from recipe' },
  ],
  'Bread, whole-wheat, toasted': [
    { kcal: 306, protein: 16.3, name: 'Bread, whole-wheat, commercially prepared, toasted' },
    { kcal: 305, protein: 9.2, name: 'Bread, whole-wheat, prepared from recipe, toasted' },
  ],
  'Fish, salmon, coho, wild, cooked': [
    { kcal: 139, protein: 23.5, name: 'Fish, salmon, coho, wild, cooked, dry heat' },
    { kcal: 184, protein: 27.4, name: 'Fish, salmon, coho, wild, cooked, moist heat' },
  ],
};

// ---------------------------------------------------------------------------------------
// Household servings (grams per unit, USDA SR Legacy household measures)
// ---------------------------------------------------------------------------------------

const S = (label, grams) => [label, grams];
const EGG_LARGE = [S('1 large', 50), S('1 medium', 44), S('1 extra large', 56), S('1 jumbo', 63), S('1 small', 38)];
const MILK_CUP = [S('1 cup', 244)];
const OIL = [S('1 tbsp', 13.6), S('1 tsp', 4.5)];
const BUTTER = [S('1 tbsp', 14.2), S('1 tsp', 4.7), S('1 pat (1" sq, 1/3" high)', 5), S('1 stick', 113)];
const CHEESE_SLICE_SHRED = [S('1 slice (1 oz)', 28), S('1 cup, shredded', 113), S('1 cubic inch', 17)];
const COTTAGE = [S('1/2 cup', 113)];
const GREEK_CUPS = [S('1 container (5.3 oz)', 150), S('1 container (6 oz)', 170)];
const PEANUT_BUTTER = [S('2 tbsp', 32), S('1 tbsp', 16)];
const ALMONDS = [S('1 oz (23 whole kernels)', 28), S('1 cup, whole', 143), S('1 almond', 1.2)];
const BEER = [S('1 can or bottle (12 fl oz)', 356)];
const LIGHT_BEER = [S('1 can or bottle (12 fl oz)', 354)];
const WINE = [S('1 glass (5 fl oz)', 147)];
const BREWED_CUP = [S('1 cup (8 fl oz)', 237)];
const JUICE_CUP = [S('1 cup', 248)];

/** Exact (final) name → servings. Every name here must exist in the output. */
const SERVINGS_BY_NAME = {
  // Eggs
  'Egg, whole, raw, fresh': EGG_LARGE,
  'Egg, whole, cooked, hard-boiled': [S('1 large', 50), S('1 cup, chopped', 136)],
  'Egg, whole, cooked, poached': [S('1 large', 50)],
  'Egg, whole, cooked, fried': [S('1 large', 46)],
  'Egg, whole, cooked, scrambled': [S('1 large egg', 61), S('1 cup', 220)],
  'Egg, white, raw, fresh': [S('1 large', 33), S('1 cup', 243)],
  'Egg, yolk, raw, fresh': [S('1 large', 17)],
  // Poultry
  'Chicken, breast, meat only, cooked, roasted': [
    S('1 breast, bone and skin removed', 172),
    S('1/2 breast, bone and skin removed', 86),
    S('1 cup, chopped or diced', 140),
  ],
  'Chicken, thigh, meat only, cooked, roasted': [S('1 thigh, bone and skin removed', 52)],
  'Chicken, wing, meat only, cooked, roasted': [S('1 wing, bone and skin removed', 21)],
  // Dairy
  'Milk, whole, 3.25% milkfat, with added vitamin D': MILK_CUP,
  'Milk, reduced fat, fluid, 2% milkfat, with added vitamin A and vitamin D': MILK_CUP,
  'Milk, lowfat, fluid, 1% milkfat, with added vitamin A and vitamin D': MILK_CUP,
  'Milk, nonfat, fluid, with added vitamin A and vitamin D (fat free or skim)': [S('1 cup', 245)],
  'Yogurt, Greek, plain, nonfat': GREEK_CUPS,
  'Yogurt, Greek, plain, lowfat': GREEK_CUPS,
  'Yogurt, Greek, plain, whole milk': GREEK_CUPS,
  'Yogurt, plain, low fat': [S('1 container (8 oz)', 227), S('1 cup', 245)],
  'Yogurt, plain, whole milk': [S('1 container (8 oz)', 227), S('1 cup', 245)],
  'Cheese, cottage, lowfat, 1% milkfat': COTTAGE,
  'Cheese, cottage, lowfat, 2% milkfat': COTTAGE,
  'Cheese, cottage, creamed, large or small curd': COTTAGE,
  'Cheese, cheddar': CHEESE_SLICE_SHRED,
  'Cheese, swiss': [S('1 slice (1 oz)', 28)],
  'Cheese, provolone': [S('1 slice (1 oz)', 28)],
  'Cheese, parmesan, grated': [S('1 tbsp', 5), S('1 cup', 100)],
  'Cheese, feta': [S('1 cup, crumbled', 150)],
  'Cheese, cream': [S('1 tbsp', 14.5)],
  'Cream, sour, cultured': [S('1 tbsp', 12), S('1 cup', 230)],
  'Cream, fluid, heavy whipping': [S('1 tbsp', 15), S('1 cup, fluid', 238)],
  'Butter, salted': BUTTER,
  'Butter, without salt': BUTTER,
  'Butter, Clarified butter (ghee)': [S('1 tbsp', 12.8)],
  'Ice creams, vanilla': [S('1/2 cup', 66), S('1 cup', 132)],
  // Grains & bread
  'Cereals, oats, regular and quick, not fortified, dry': [S('1/2 cup', 40), S('1 cup', 81)],
  'Cereals, oats, regular and quick, cooked with water, without salt': [S('1 cup', 234)],
  'Cereals, oats, instant, plain, dry': [S('1 packet', 28)],
  'Rice, white, long-grain, cooked': [S('1 cup', 158)],
  'Rice, white, long-grain, raw': [S('1 cup', 185)],
  'Rice, white, medium-grain, cooked': [S('1 cup', 186)],
  'Rice, white, short-grain, cooked': [S('1 cup', 205)],
  'Rice, brown, long-grain, cooked': [S('1 cup', 202)],
  'Pasta, cooked, without added salt': [S('1 cup, spaghetti', 140)],
  'Pasta, cooked, with added salt': [S('1 cup, spaghetti', 140)],
  'Quinoa, cooked': [S('1 cup', 185)],
  'Quinoa, uncooked': [S('1 cup', 170)],
  'Couscous, cooked': [S('1 cup', 157)],
  'Noodles, egg, cooked': [S('1 cup', 160)],
  'Bread, white': [S('1 slice', 25)],
  'Bread, whole-wheat, commercially prepared': [S('1 slice', 32)],
  'Bread, rye': [S('1 slice', 32)],
  'Bread, pita, white': [S('1 pita, large (6-1/2" dia)', 60), S('1 pita, small (4" dia)', 28)],
  'Bagels, plain, with calcium propionate': [S('1 medium (3-1/2" to 4" dia)', 105)],
  'English muffins, plain, without calcium propionate': [S('1 muffin', 57)],
  'Tortillas, ready-to-bake or -fry, corn': [S('1 tortilla, medium (approx 6" dia)', 26)],
  'Tortillas, ready-to-bake or -fry, flour, shelf stable': [
    S('1 tortilla (approx 7-8" dia)', 49),
    S('1 tortilla (approx 10" dia)', 72),
  ],
  // Potatoes
  'Potatoes, baked, flesh and skin, without salt': [
    S('1 medium (2-1/4" to 3-1/4" dia)', 173),
    S('1 large (3" to 4-1/4" dia)', 299),
    S('1 small (1-3/4" to 2-1/2" dia)', 138),
  ],
  'Potatoes, boiled, cooked without skin, flesh, without salt': [S('1 cup', 156)],
  'Potatoes, flesh and skin, raw': [
    S('1 medium (2-1/4" to 3-1/4" dia)', 213),
    S('1 large (3" to 4-1/4" dia)', 369),
    S('1 small (1-3/4" to 2-1/2" dia)', 170),
    S('1 cup, diced', 150),
  ],
  'Potatoes, mashed, home-prepared, whole milk and butter added': [S('1 cup', 210)],
  'Sweet potato, cooked, baked in skin, flesh, without salt': [
    S('1 medium (2" dia, 5" long, raw)', 114),
    S('1 large', 180),
    S('1 cup', 200),
  ],
  'Sweet potato, raw, unprepared': [S('1 medium (5" long)', 130), S('1 cup, cubes', 133)],
  // Fruit
  'Bananas, raw': [
    S('1 medium (7" to 7-7/8" long)', 118),
    S('1 large (8" to 8-7/8" long)', 136),
    S('1 small (6" to 6-7/8" long)', 101),
    S('1 extra small (less than 6" long)', 81),
    S('1 cup, sliced', 150),
  ],
  'Apples, raw, with skin': [
    S('1 medium (3" dia)', 182),
    S('1 large (3-1/4" dia)', 223),
    S('1 small (2-3/4" dia)', 149),
    S('1 cup, sliced', 109),
  ],
  'Oranges, raw': [S('1 medium (2-5/8" dia)', 131), S('1 large (3-1/16" dia)', 184), S('1 small (2-3/8" dia)', 96), S('1 cup, sections', 180)],
  'Strawberries, raw': [S('1 cup, whole', 144), S('1 cup, halves', 152), S('1 cup, sliced', 166), S('1 medium (1-1/4" dia)', 12), S('1 large (1-3/8" dia)', 18)],
  'Blueberries, raw': [S('1 cup', 148)],
  'Raspberries, raw': [S('1 cup', 123)],
  'Blackberries, raw': [S('1 cup', 144)],
  'Grapes, red or green (European type, such as Thompson seedless), raw': [S('1 cup', 151), S('10 grapes', 49)],
  'Avocados, raw': [S('1 avocado (without skin and seed)', 201), S('1 cup, cubes', 150)],
  'Avocados, raw, California': [S('1 avocado (without skin and seed)', 136)],
  'Pears, raw': [S('1 medium', 178), S('1 cup, slices', 140)],
  'Watermelon, raw': [S('1 cup, diced', 152), S('1 wedge (1/16 of melon)', 286)],
  'Pineapple, raw': [S('1 cup, chunks', 165), S('1 slice (3-1/2" dia, 3/4" thick)', 84)],
  'Mangos, raw': [S('1 cup, pieces', 165)],
  'Peaches, yellow, raw': [S('1 medium (2-2/3" dia)', 150), S('1 cup, slices', 154)],
  'Kiwifruit, green, raw': [S('1 fruit (2" dia)', 69), S('1 cup, sliced', 180)],
  'Tangerines, (mandarin oranges), raw': [S('1 medium (2-1/2" dia)', 88), S('1 cup, sections', 195)],
  'Melons, cantaloupe, raw': [S('1 cup, cubes', 160), S('1 wedge (1/8 of medium melon)', 69)],
  'Cherries, sweet, raw': [S('1 cup, with pits', 138), S('1 cherry', 8.2)],
  'Raisins, dark, seedless': [S('1 small box (1.5 oz)', 43), S('1 cup (not packed)', 145)],
  'Dates, medjool': [S('1 date, pitted', 24)],
  'Lemons, raw, without peel': [S('1 fruit (2-1/8" dia)', 58)],
  // Vegetables
  'Broccoli, raw': [S('1 cup, chopped', 91), S('1 spear (about 5" long)', 31)],
  'Broccoli, cooked, boiled, drained, without salt': [S('1 cup, chopped', 156), S('1/2 cup, chopped', 78)],
  'Spinach, raw': [S('1 cup', 30), S('1 leaf', 10)],
  'Spinach, cooked, boiled, drained, without salt': [S('1 cup', 180)],
  'Carrots, raw': [S('1 medium', 61), S('1 large', 72), S('1 small', 50), S('1 cup, chopped', 128)],
  'Carrots, baby, raw': [S('1 medium', 10)],
  'Tomatoes, red, ripe, raw': [
    S('1 medium whole (2-3/5" dia)', 123),
    S('1 large whole (3" dia)', 182),
    S('1 small whole (2-2/5" dia)', 91),
    S('1 slice, medium (1/4" thick)', 20),
    S('1 cherry tomato', 17),
    S('1 cup, chopped or sliced', 180),
  ],
  'Cucumber, with peel, raw': [S('1 cup, slices', 104), S('1 cucumber (8-1/4")', 301)],
  'Onions, raw': [S('1 medium (2-1/2" dia)', 110), S('1 cup, chopped', 160), S('1 tbsp, chopped', 10), S('1 slice, medium (1/8" thick)', 14)],
  'Lettuce, cos or romaine, raw': [S('1 cup, shredded', 47)],
  'Lettuce, iceberg, raw': [S('1 cup, shredded', 72), S('1 leaf, medium', 8)],
  'Peppers, sweet, red, raw': [S('1 medium (approx 2-3/4" long, 2-1/2" dia)', 119), S('1 cup, chopped', 149)],
  'Peppers, sweet, green, raw': [S('1 medium (approx 2-3/4" long, 2-1/2" dia)', 119), S('1 cup, chopped', 149)],
  'Mushrooms, white, raw': [S('1 cup, whole', 96), S('1 cup, sliced', 70)],
  'Cauliflower, raw': [S('1 cup, chopped (1/2" pieces)', 107), S('1 floweret', 13)],
  'Beans, snap, green, cooked, boiled': [S('1 cup', 125)],
  'Asparagus, raw': [S('1 cup', 134), S('1 spear, medium (5-1/4" to 7" long)', 16)],
  'Asparagus, cooked, boiled, drained': [S('1 cup', 180), S('1/2 cup', 90)],
  'Squash, summer, zucchini, raw': [S('1 medium', 196), S('1 cup, chopped', 124), S('1 cup, sliced', 113)],
  'Brussels sprouts, cooked, boiled, drained, without salt': [S('1 cup', 156), S('1 sprout', 21)],
  'Celery, raw': [S('1 stalk, medium (7-1/2" to 8" long)', 40), S('1 cup, chopped', 101)],
  'Garlic, raw': [S('1 clove', 3), S('1 tsp', 2.8)],
  'Peas, green, frozen, cooked, boiled': [S('1 cup', 160)],
  'Cabbage, raw': [S('1 cup, chopped', 89), S('1 cup, shredded', 70)],
  'Edamame, frozen, prepared': [S('1 cup', 155)],
  // Legumes, nuts & seeds
  'Beans, black, mature seeds, cooked, boiled': [S('1 cup', 172)],
  'Beans, pinto, mature seeds, cooked, boiled': [S('1 cup', 171)],
  'Beans, kidney, red, mature seeds, cooked': [S('1 cup', 177)],
  'Chickpeas (garbanzo beans, bengal gram), mature seeds, cooked, boiled': [S('1 cup', 164)],
  'Lentils, mature seeds, cooked, boiled, without salt': [S('1 cup', 198)],
  'Lentils, raw': [S('1 cup', 192)],
  'Tofu, raw, firm, prepared with calcium sulfate': [S('1/2 cup', 126)],
  'Hummus, commercial': [S('1 tbsp', 15)],
  'Peanuts, all types, dry-roasted, with salt': [S('1 oz (about 28 peanuts)', 28), S('1 cup', 146)],
  'Peanuts, all types, dry-roasted, without salt': [S('1 oz (about 28 peanuts)', 28), S('1 cup', 146)],
  'Nuts, walnuts, english': [S('1 oz (14 halves)', 28), S('1 cup, chopped', 117)],
  'Nuts, pecans': [S('1 oz (19 halves)', 28), S('1 cup, chopped', 109)],
  'Nuts, pistachio nuts, dry roasted, with salt added': [S('1 oz (49 kernels)', 28), S('1 cup', 123)],
  'Nuts, pistachio nuts, dry roasted, without salt added': [S('1 oz (49 kernels)', 28), S('1 cup', 123)],
  'Nuts, cashew nuts, dry roasted, with salt added': [S('1 cup, halves and whole', 137)],
  'Nuts, cashew nuts, dry roasted, without salt added': [S('1 cup, halves and whole', 137)],
  'Seeds, flaxseed': [S('1 tbsp, whole', 10.3), S('1 tbsp, ground', 7)],
  // Fats
  'Oil, olive, salad or cooking': [S('1 tbsp', 13.5), S('1 tsp', 4.5), S('1 cup', 216)],
  'Oil, canola': [S('1 tbsp', 14), S('1 tsp', 4.7)],
  'Oil, avocado': [S('1 tbsp', 14)],
  // Sweeteners & condiments
  Honey: [S('1 tbsp', 21), S('1 tsp', 7)],
  'Sugars, granulated': [S('1 tsp', 4.2), S('1 tbsp', 12.5), S('1 packet', 2.8), S('1 cup', 200)],
  'Syrups, maple': [S('1 tbsp', 20), S('1 cup', 315)],
  'Jams and preserves': [S('1 tbsp', 20), S('1 packet', 14)],
  Catsup: [S('1 tbsp', 17), S('1 packet', 6)],
  'Mustard, prepared, yellow': [S('1 tsp', 5)],
  'Salad dressing, mayonnaise': [S('1 tbsp', 13.8)],
  'Soy sauce made from soy and wheat (shoyu)': [S('1 tbsp', 16)],
  'Sauce, barbecue': [S('1 tbsp', 17)],
  'Salad dressing, ranch dressing': [S('1 tbsp', 15)],
  // Snacks & drinks
  'Snacks, popcorn, air-popped': [S('1 cup', 8)],
  'Beverages, coffee, brewed, prepared with tap water': BREWED_CUP,
  'Beverages, tea, black, brewed, prepared with tap water': BREWED_CUP,
  'Orange juice, raw': [S('1 cup', 248)],
  'Apple juice, canned or bottled, unsweetened, with added ascorbic acid': JUICE_CUP,
  'Beverages, carbonated, cola': [S('1 can (12 fl oz)', 368)],
  'Alcoholic beverage, beer, all': BEER,
  'Alcoholic beverage, beer, light': LIGHT_BEER,
};

/** Pattern rules for foods without an explicit entry. First match wins. */
const SERVING_RULES = [
  // Fluid cow's milk (not dry/canned/evaporated/condensed).
  {
    test: (n) =>
      /^Milk, (whole|reduced fat|lowfat|nonfat)\b/.test(n) &&
      /\b(fluid|milkfat)\b/.test(n) &&
      !/\b(dry|dried|canned|evaporated|condensed|powder)\b/.test(n),
    servings: (n) => (/^Milk, nonfat\b/.test(n) ? [S('1 cup', 245)] : MILK_CUP),
  },
  // Single vegetable/seed/nut oils.
  { test: (n) => /^Oil, /.test(n), servings: () => OIL },
  { test: (n) => /^Peanut [bB]utter\b/.test(n), servings: () => PEANUT_BUTTER },
  // Whole almonds (raw or roasted).
  { test: (n) => /^Nuts, almonds(, (dry roasted|oil roasted).*)?$/.test(n), servings: () => ALMONDS },
  // Hard cheeses sold as slices / shredded.
  { test: (n) => /^Cheese, (cheddar|colby|monterey)(, (sharp, sliced|reduced fat|low fat))?$/.test(n), servings: () => CHEESE_SLICE_SHRED },
  { test: (n) => /^Cheese, cottage\b/.test(n) && !/\bdry\b/.test(n), servings: () => COTTAGE },
  { test: (n) => /^Yogurt, Greek, (plain|nonfat|lowfat|whole milk|vanilla|strawberry|fruit)/.test(n), servings: () => GREEK_CUPS },
  { test: (n) => /^Alcoholic [bB]everages?, wine, (table|light|rose)\b/.test(n), servings: () => WINE },
  { test: (n) => /^Beverages, (coffee|tea), .*\bbrewed\b/.test(n) && !/espresso/.test(n), servings: () => BREWED_CUP },
];

// ---------------------------------------------------------------------------------------
// Popular staples (resolved by exact final name; the build fails if any is missing)
// ---------------------------------------------------------------------------------------

const POPULAR_NAMES = [
  // Poultry & meat
  'Chicken, breast, meat only, cooked, roasted',
  'Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw',
  'Chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, grilled',
  'Chicken, thigh, meat only, cooked, roasted',
  'Chicken, wing, meat only, cooked, roasted',
  'Turkey, ground, 93% lean, 7% fat, raw',
  'Turkey, ground, 93% lean, 7% fat, pan-broiled crumbles',
  'Beef, ground, 80% lean meat / 20% fat, raw',
  'Beef, ground, 80% lean meat / 20% fat, patty, cooked',
  'Beef, ground, 85% lean meat / 15% fat, raw',
  'Beef, ground, 85% lean meat / 15% fat, patty, cooked',
  'Beef, ground, 90% lean meat / 10% fat, raw',
  'Beef, ground, 90% lean meat / 10% fat, patty, cooked',
  'Beef, ground, 93% lean meat / 7% fat, raw',
  'Beef, ground, 93% lean meat / 7% fat, crumbles, cooked',
  'Beef, ground, 95% lean meat / 5% fat, raw',
  'Beef, top sirloin, steak, cooked, broiled',
  'Pork, fresh, loin, tenderloin, separable lean only, cooked, roasted',
  'Pork, cured, bacon, cooked, baked',
  'Ham, sliced, regular (approximately 11% fat)',
  // Fish & seafood
  'Fish, salmon, Atlantic, farmed, cooked',
  'Fish, salmon, Atlantic, farmed, raw',
  'Fish, salmon, sockeye, cooked, dry heat',
  'Fish, tuna, light, canned in water, drained solids',
  'Fish, tuna, white, canned in water, drained solids',
  'Fish, cod, Atlantic, cooked, dry heat',
  'Fish, tilapia, cooked, dry heat',
  'Crustaceans, shrimp, cooked',
  'Crustaceans, shrimp, raw',
  // Eggs
  'Egg, whole, raw, fresh',
  'Egg, whole, cooked, hard-boiled',
  'Egg, whole, cooked, fried',
  'Egg, whole, cooked, scrambled',
  'Egg, white, raw, fresh',
  // Dairy
  'Milk, whole, 3.25% milkfat, with added vitamin D',
  'Milk, reduced fat, fluid, 2% milkfat, with added vitamin A and vitamin D',
  'Milk, lowfat, fluid, 1% milkfat, with added vitamin A and vitamin D',
  'Milk, nonfat, fluid, with added vitamin A and vitamin D (fat free or skim)',
  'Yogurt, Greek, plain, nonfat',
  'Yogurt, Greek, plain, lowfat',
  'Yogurt, Greek, plain, whole milk',
  'Yogurt, plain, low fat',
  'Cheese, cottage, lowfat, 1% milkfat',
  'Cheese, cottage, lowfat, 2% milkfat',
  'Cheese, cottage, creamed, large or small curd',
  'Cheese, cheddar',
  'Cheese, mozzarella, part skim milk',
  'Cheese, parmesan, grated',
  'Cheese, feta',
  'Cheese, cream',
  'Cream, sour, cultured',
  'Butter, salted',
  'Beverages, Protein powder whey based',
  // Grains & bread
  'Cereals, oats, regular and quick, not fortified, dry',
  'Cereals, oats, regular and quick, cooked with water, without salt',
  'Rice, white, long-grain, cooked',
  'Rice, white, long-grain, raw',
  'Rice, brown, long-grain, cooked',
  'Pasta, cooked, without added salt',
  'Pasta, dry',
  'Pasta, whole-wheat, cooked',
  'Quinoa, cooked',
  'Couscous, cooked',
  'Bread, white',
  'Bread, whole-wheat, commercially prepared',
  'Bread, multi-grain',
  'Bread, rye',
  'Bagels, plain, with calcium propionate',
  'English muffins, plain, without calcium propionate',
  'Tortillas, ready-to-bake or -fry, flour, shelf stable',
  'Tortillas, ready-to-bake or -fry, corn',
  // Potatoes
  'Potatoes, baked, flesh and skin, without salt',
  'Potatoes, boiled, cooked without skin, flesh, without salt',
  'Potatoes, flesh and skin, raw',
  'Sweet potato, cooked, baked in skin, flesh, without salt',
  'Sweet potato, raw, unprepared',
  // Fruit
  'Bananas, raw',
  'Apples, raw, with skin',
  'Oranges, raw',
  'Strawberries, raw',
  'Blueberries, raw',
  'Raspberries, raw',
  'Blackberries, raw',
  'Grapes, red or green (European type, such as Thompson seedless), raw',
  'Avocados, raw',
  'Pears, raw',
  'Watermelon, raw',
  'Pineapple, raw',
  'Mangos, raw',
  'Peaches, yellow, raw',
  'Kiwifruit, green, raw',
  'Tangerines, (mandarin oranges), raw',
  'Raisins, dark, seedless',
  'Dates, medjool',
  // Vegetables
  'Broccoli, raw',
  'Broccoli, cooked, boiled, drained, without salt',
  'Spinach, raw',
  'Carrots, raw',
  'Carrots, baby, raw',
  'Tomatoes, red, ripe, raw',
  'Cucumber, with peel, raw',
  'Onions, raw',
  'Lettuce, cos or romaine, raw',
  'Peppers, sweet, red, raw',
  'Mushrooms, white, raw',
  'Cauliflower, raw',
  'Beans, snap, green, cooked, boiled',
  'Asparagus, cooked, boiled, drained',
  'Squash, summer, zucchini, raw',
  'Kale, raw',
  'Brussels sprouts, cooked, boiled, drained, without salt',
  'Corn, sweet, yellow, cooked, boiled',
  'Peas, green, frozen, cooked, boiled',
  'Edamame, frozen, prepared',
  // Legumes
  'Beans, black, mature seeds, cooked, boiled',
  'Beans, pinto, mature seeds, cooked, boiled',
  'Beans, kidney, red, mature seeds, cooked',
  'Chickpeas (garbanzo beans, bengal gram), mature seeds, cooked, boiled',
  'Lentils, mature seeds, cooked, boiled, without salt',
  'Tofu, raw, firm, prepared with calcium sulfate',
  'Hummus, commercial',
  // Nuts, seeds, spreads
  'Peanut butter, smooth style, with salt',
  'Peanuts, all types, dry-roasted, with salt',
  'Nuts, almonds',
  'Nuts, walnuts, english',
  'Nuts, cashew nuts, dry roasted, with salt added',
  'Nuts, pistachio nuts, dry roasted, with salt added',
  'Seeds, chia seeds, dried',
  'Seeds, flaxseed',
  // Fats & oils
  'Oil, olive, salad or cooking',
  'Oil, canola',
  'Oil, coconut',
  // Sweet & condiments
  'Honey',
  'Sugars, granulated',
  'Syrups, maple',
  'Chocolate, dark, 70-85% cacao solids',
  'Catsup',
  'Salad dressing, mayonnaise',
  'Sauce, salsa, ready-to-serve',
  // Drinks & snacks
  'Beverages, coffee, brewed, prepared with tap water',
  'Orange juice, raw',
  'Beverages, almond milk, unsweetened, shelf stable',
  'Alcoholic beverage, beer, all',
  'Alcoholic beverage, wine, table, red',
  'Snacks, popcorn, air-popped',
];

// ---------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const round1 = (v) => Math.round(v * 10) / 10;

function nutrientsOf(row) {
  const salt = num(row.salt_g);
  return {
    kcal: Math.round(num(row.kcal_per_100g)),
    protein: round1(num(row.protein_g)),
    carbs: round1(num(row.carbs_g)),
    fat: round1(num(row.fat_g)),
    fiber: round1(num(row.fiber_g)),
    sugar: round1(num(row.sugar_g)),
    sodium: Math.round((salt / 2.5) * 1000),
    satFat: round1(num(row.saturated_fat_g)),
  };
}

const range = (rows, key) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of rows) {
    const v = num(r[key]);
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
};

/** Variants agree closely enough that any one of them describes the name. */
function variantsAgree(rows) {
  const [kLo, kHi] = range(rows, 'kcal_per_100g');
  if (kHi - kLo > Math.max(20, 0.2 * kHi)) return false;
  for (const key of ['protein_g', 'fat_g', 'carbs_g']) {
    const [lo, hi] = range(rows, key);
    if (hi - lo > Math.max(3, 0.25 * hi)) return false;
  }
  return true;
}

/** Meat/fish cut whose name states raw/cooked and whose variants differ mainly in fat. */
function isTrimVariantGroup(name, category, rows) {
  if (category !== 'meat_poultry' && category !== 'fish_seafood') return false;
  if (!COOKED_RE.test(name) && !RAW_RE.test(name)) return false;
  const [pLo, pHi] = range(rows, 'protein_g');
  const [cLo, cHi] = range(rows, 'carbs_g');
  return pHi - pLo <= Math.max(4, 0.2 * pHi) && cHi - cLo <= 3;
}

/** Medoid on (kcal/10, protein, fat, carbs); ties → lowest sodium → earliest row. */
function pickRepresentative(rows) {
  const vec = (r) => [num(r.kcal_per_100g) / 10, num(r.protein_g), num(r.fat_g), num(r.carbs_g)];
  const vs = rows.map(vec);
  let best = 0;
  let bestCost = Infinity;
  for (let i = 0; i < rows.length; i++) {
    let cost = 0;
    for (let j = 0; j < rows.length; j++) {
      for (let k = 0; k < 4; k++) cost += Math.abs(vs[i][k] - vs[j][k]);
    }
    const better =
      cost < bestCost - 1e-9 ||
      (Math.abs(cost - bestCost) <= 1e-9 && num(rows[i].salt_g) < num(rows[best].salt_g));
    if (better) {
      best = i;
      bestCost = cost;
    }
  }
  return rows[best];
}

/** Stable id: 40 bits of sha256(name) in base36. */
function idFor(name) {
  const hex = createHash('sha256').update(name, 'utf8').digest('hex').slice(0, 10);
  return BigInt('0x' + hex).toString(36).padStart(8, '0');
}

function categoryFor(name, sourceCategory) {
  let cat = CATEGORY_MAP[sourceCategory] ?? 'other';
  for (const [from, re, to] of CATEGORY_OVERRIDES) {
    if ((from === '*' || from === cat) && re.test(name)) {
      cat = to;
      break;
    }
  }
  return cat;
}

const cmpName = (a, b) => {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  if (la !== lb) return la < lb ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

function fail(msg) {
  console.error(`build-foods: ${msg}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------------------

function main() {
  const input = process.argv[2];
  if (!input) fail('usage: node scripts/build-foods.mjs <path-to-tempolife-foods.json>');
  const all = JSON.parse(fs.readFileSync(input, 'utf8'));
  if (!Array.isArray(all)) fail('input is not a JSON array');
  const usda = all.filter((r) => r && r.source === 'usda_sr_legacy' && typeof r.name === 'string');

  // Group by exact (whitespace-normalised) name, preserving first-seen order.
  const groups = new Map();
  for (const r of usda) {
    const name = r.name.trim().replace(/\s+/g, ' ');
    if (!name) continue;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(r);
  }

  const stats = { inputRows: usda.length, uniqueNames: groups.size, merged: 0, trimMedoid: 0, curated: 0, droppedNames: 0, droppedRows: 0 };
  const dropped = [];
  const chosen = new Map(); // final name → source row

  for (const [name, rows] of groups) {
    if (CURATED_SPLITS[name]) {
      for (const pick of CURATED_SPLITS[name]) {
        const row = rows.find((r) => num(r.kcal_per_100g) === pick.kcal && num(r.protein_g) === pick.protein);
        if (!row) fail(`curated pick ${pick.kcal} kcal / ${pick.protein} g protein not found under "${name}"`);
        if (groups.has(pick.name) || chosen.has(pick.name)) fail(`curated name collides: "${pick.name}"`);
        chosen.set(pick.name, row);
        stats.curated++;
      }
      continue;
    }
    if (rows.length === 1) {
      chosen.set(name, rows[0]);
      continue;
    }
    const category = categoryFor(name, rows[0].category);
    if (variantsAgree(rows)) {
      chosen.set(name, pickRepresentative(rows));
      stats.merged++;
    } else if (isTrimVariantGroup(name, category, rows)) {
      chosen.set(name, pickRepresentative(rows));
      stats.trimMedoid++;
    } else {
      stats.droppedNames++;
      stats.droppedRows += rows.length;
      dropped.push(`${name}  [${rows.map((r) => num(r.kcal_per_100g)).join('/')} kcal]`);
    }
  }

  // Assemble foods.
  const foods = [];
  const idSeen = new Map();
  for (const [name, row] of chosen) {
    const category = categoryFor(name, row.category);
    const id = idFor(name);
    if (idSeen.has(id)) fail(`id collision ${id}: "${name}" vs "${idSeen.get(id)}"`);
    idSeen.set(id, name);
    foods.push({ id, name, category, n: nutrientsOf(row), state: inferState(name, category) });
  }
  foods.sort((a, b) => cmpName(a.name, b.name));
  const byName = new Map(foods.map((f) => [f.name, f]));

  // Servings.
  const missingServings = Object.keys(SERVINGS_BY_NAME).filter((name) => !byName.has(name));
  if (missingServings.length) fail(`servings entries for unknown foods:\n  ${missingServings.join('\n  ')}`);
  let withServings = 0;
  for (const f of foods) {
    let servings = SERVINGS_BY_NAME[f.name];
    if (!servings) {
      const rule = SERVING_RULES.find((r) => r.test(f.name));
      servings = rule ? rule.servings(f.name) : undefined;
    }
    f.servings = servings ?? [];
    if (f.servings.length) withServings++;
  }

  // Popular ids.
  const missingPopular = POPULAR_NAMES.filter((name) => !byName.has(name));
  if (missingPopular.length) fail(`popular foods not found:\n  ${missingPopular.join('\n  ')}`);
  if (new Set(POPULAR_NAMES).size !== POPULAR_NAMES.length) fail('popular food listed twice');
  const popular = POPULAR_NAMES.map((name) => byName.get(name).id);

  // Encode.
  const servingSets = [];
  const servingIndex = new Map();
  const rows = foods.map((f) => {
    let sIdx = -1;
    if (f.servings.length) {
      const key = JSON.stringify(f.servings);
      if (!servingIndex.has(key)) {
        servingIndex.set(key, servingSets.length);
        servingSets.push(f.servings);
      }
      sIdx = servingIndex.get(key);
    }
    const n = f.n;
    return [
      f.id,
      f.name,
      FOOD_CATEGORIES.indexOf(f.category),
      n.kcal,
      n.protein,
      n.carbs,
      n.fat,
      n.fiber,
      n.sugar,
      n.sodium,
      n.satFat,
      f.state ? STATE_CODE[f.state] : 0,
      sIdx,
    ];
  });
  for (const r of rows) if (r[2] < 0) fail(`unknown category for "${r[1]}"`);

  const header = {
    v: FORMAT_VERSION,
    version: DATA_VERSION,
    source:
      'USDA FoodData Central SR Legacy (public domain) via tempo-food-db@1.0.0 by TempoLife (tempolife.app), CC-BY-4.0',
    idPrefix: 'usda-',
    fields: ['id', 'name', 'category', 'kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'satFat', 'state', 'servings'],
    states: ['', 'raw', 'cooked'],
    categories: FOOD_CATEGORIES,
    popular,
    servings: servingSets,
  };
  const head = JSON.stringify(header);
  const json = `${head.slice(0, -1)},"rows":[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`;
  JSON.parse(json); // sanity
  fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
  fs.writeFileSync(OUT_JSON, json);

  // Generated block in src/data/foods.ts.
  let tsUpdated = false;
  if (fs.existsSync(FOODS_TS)) {
    const src = fs.readFileSync(FOODS_TS, 'utf8');
    const start = '// <generated by scripts/build-foods.mjs>';
    const end = '// </generated>';
    const a = src.indexOf(start);
    const b = src.indexOf(end);
    if (a < 0 || b < a) fail(`generated-block markers not found in ${FOODS_TS}`);
    const block = [
      start,
      `/** Data version of assets/data/foods.json; bump in the build script when data changes. */`,
      `export const REFERENCE_FOODS_VERSION = ${DATA_VERSION};`,
      ``,
      `/** Very commonly logged staples (${popular.length} ids into the reference foods). */`,
      `export const POPULAR_FOOD_IDS: string[] = [`,
      ...popular.map((id, i) => `  '${header.idPrefix}${id}', // ${POPULAR_NAMES[i].replace(/\*\//g, '')}`),
      `];`,
      '',
    ].join('\n');
    const next = src.slice(0, a) + block + src.slice(b);
    if (next !== src) fs.writeFileSync(FOODS_TS, next);
    tsUpdated = true;
  }

  // Summary.
  const catCounts = {};
  for (const f of foods) catCounts[f.category] = (catCounts[f.category] ?? 0) + 1;
  const stateCounts = { raw: 0, cooked: 0, none: 0 };
  for (const f of foods) stateCounts[f.state ?? 'none']++;
  let atwaterOff = 0;
  for (const f of foods) {
    const est = 4 * f.n.protein + 4 * f.n.carbs + 9 * f.n.fat;
    if (Math.abs(f.n.kcal - est) > Math.max(25, 0.2 * f.n.kcal)) atwaterOff++;
  }
  const verbose = process.argv.includes('--verbose');
  console.log(
    JSON.stringify(
      {
        out: path.relative(ROOT, OUT_JSON),
        bytes: Buffer.byteLength(json),
        foods: foods.length,
        ...stats,
        withServings,
        servingSets: servingSets.length,
        popular: popular.length,
        states: stateCounts,
        atwaterOutliers: atwaterOff,
        categories: catCounts,
        foodsTsUpdated: tsUpdated,
      },
      null,
      2,
    ),
  );
  if (verbose) console.log(`\nDropped ambiguous names (${dropped.length}):\n  ${dropped.join('\n  ')}`);
}

main();
