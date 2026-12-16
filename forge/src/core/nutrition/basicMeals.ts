/**
 * Simple meals the planner can build from Forge's built-in foods when the person turns on
 * "Suggest basic meals". Each one is only a list of existing food ids (USDA SR Legacy rows in
 * assets/data/foods.json) and gram amounts; names, nutrients and categories always come from
 * the food data. A component whose id is missing from the data drops the whole meal, so
 * nothing is ever made up. tests/grocery.purchase.test.ts checks every id against the bundled data.
 *
 * Amounts are one plain portion per person; the planner scales them in quarter steps.
 */
import type { DefaultMealSlot } from '../types';

export interface BasicMeal {
  key: string;
  /** Short title shown in the planner ("Chicken, rice and broccoli"). */
  title: string;
  slots: DefaultMealSlot[];
  items: { foodId: string; grams: number }[];
}

export const BASIC_MEALS: readonly BasicMeal[] = [
  // Breakfast
  { key: 'oats-milk-banana', title: 'Oats with milk and banana', slots: ['breakfast'], items: [{ foodId: 'usda-3azbw40q', grams: 60 }, { foodId: 'usda-4a6ytjab', grams: 200 }, { foodId: 'usda-2x4d07j5', grams: 100 }] },
  { key: 'yogurt-berries-oats', title: 'Greek yogurt, blueberries and oats', slots: ['breakfast'], items: [{ foodId: 'usda-93noikip', grams: 200 }, { foodId: 'usda-08pvyff2', grams: 100 }, { foodId: 'usda-3azbw40q', grams: 30 }] },
  { key: 'eggs-toast', title: 'Boiled eggs on wholemeal toast', slots: ['breakfast'], items: [{ foodId: 'usda-5tch7t93', grams: 100 }, { foodId: 'usda-7wk3y4oo', grams: 64 }, { foodId: 'usda-20vm9om3', grams: 100 }] },
  { key: 'oats-almond-pb', title: 'Oats with almond drink, banana and peanut butter', slots: ['breakfast'], items: [{ foodId: 'usda-3azbw40q', grams: 60 }, { foodId: 'usda-2po4f71n', grams: 200 }, { foodId: 'usda-2x4d07j5', grams: 100 }, { foodId: 'usda-9zfsgsb8', grams: 16 }] },
  // Lunch and dinner
  { key: 'chicken-rice-broccoli', title: 'Chicken, rice and broccoli', slots: ['lunch', 'dinner'], items: [{ foodId: 'usda-3mxzg41d', grams: 150 }, { foodId: 'usda-cnzxjqno', grams: 180 }, { foodId: 'usda-1pii3vjp', grams: 100 }, { foodId: 'usda-4ow1xgn5', grams: 5 }] },
  { key: 'salmon-potatoes-beans', title: 'Salmon, potatoes and green beans', slots: ['lunch', 'dinner'], items: [{ foodId: 'usda-2m86pr5s', grams: 140 }, { foodId: 'usda-2ditn0h8', grams: 250 }, { foodId: 'usda-a7l1he31', grams: 100 }] },
  { key: 'beef-tomato-pasta', title: 'Lean beef and tomato pasta', slots: ['lunch', 'dinner'], items: [{ foodId: 'usda-0ww7v07l', grams: 120 }, { foodId: 'usda-a3cnuljo', grams: 200 }, { foodId: 'usda-20vm9om3', grams: 120 }, { foodId: 'usda-4ow1xgn5', grams: 5 }] },
  { key: 'lentils-rice-spinach', title: 'Lentils, brown rice and spinach', slots: ['lunch', 'dinner'], items: [{ foodId: 'usda-8x333ndv', grams: 200 }, { foodId: 'usda-bvew316r', grams: 150 }, { foodId: 'usda-b83s4bt7', grams: 60 }, { foodId: 'usda-4ow1xgn5', grams: 5 }] },
  { key: 'tofu-rice-peppers', title: 'Tofu, rice and peppers', slots: ['lunch', 'dinner'], items: [{ foodId: 'usda-0cafkokn', grams: 150 }, { foodId: 'usda-cnzxjqno', grams: 180 }, { foodId: 'usda-2q0z1m9u', grams: 100 }, { foodId: 'usda-3aplqjxs', grams: 5 }] },
  { key: 'turkey-sweet-potato-peas', title: 'Turkey, sweet potato and peas', slots: ['lunch', 'dinner'], items: [{ foodId: 'usda-99fh9vx9', grams: 130 }, { foodId: 'usda-6tzk0nc0', grams: 200 }, { foodId: 'usda-cc4bxtdi', grams: 80 }] },
  { key: 'tuna-pasta-corn', title: 'Tuna, wholewheat pasta and sweetcorn', slots: ['lunch', 'dinner'], items: [{ foodId: 'usda-dgw1mqri', grams: 120 }, { foodId: 'usda-7ehjvld5', grams: 180 }, { foodId: 'usda-co68t9rw', grams: 80 }] },
  { key: 'chickpeas-couscous', title: 'Chickpeas, couscous and cucumber', slots: ['lunch', 'dinner'], items: [{ foodId: 'usda-0y2wgh2c', grams: 180 }, { foodId: 'usda-731qpziq', grams: 150 }, { foodId: 'usda-bg19z7uj', grams: 100 }, { foodId: 'usda-4ow1xgn5', grams: 10 }] },
  { key: 'cod-quinoa-asparagus', title: 'Cod, quinoa and asparagus', slots: ['lunch', 'dinner'], items: [{ foodId: 'usda-cs86midm', grams: 160 }, { foodId: 'usda-bcartbcc', grams: 180 }, { foodId: 'usda-9venzg1f', grams: 100 }] },
  { key: 'pork-potatoes-carrots', title: 'Pork tenderloin, potatoes and carrots', slots: ['lunch', 'dinner'], items: [{ foodId: 'usda-bp6vilg6', grams: 140 }, { foodId: 'usda-dw14gtb0', grams: 250 }, { foodId: 'usda-dz75fgsj', grams: 100 }] },
  // Snacks
  { key: 'greek-yogurt', title: 'Greek yogurt', slots: ['snack'], items: [{ foodId: 'usda-5kva6to7', grams: 170 }] },
  { key: 'apple-peanut-butter', title: 'Apple and peanut butter', slots: ['snack'], items: [{ foodId: 'usda-581ys2mp', grams: 180 }, { foodId: 'usda-9zfsgsb8', grams: 16 }] },
  { key: 'cottage-pineapple', title: 'Cottage cheese and pineapple', slots: ['snack'], items: [{ foodId: 'usda-dvqtcu3f', grams: 150 }, { foodId: 'usda-dkd2bnao', grams: 80 }] },
  { key: 'almonds-orange', title: 'Almonds and an orange', slots: ['snack'], items: [{ foodId: 'usda-c3r61xf0', grams: 28 }, { foodId: 'usda-0xak0iwd', grams: 130 }] },
  { key: 'hummus-carrots', title: 'Hummus and carrots', slots: ['snack'], items: [{ foodId: 'usda-ds4lue8g', grams: 60 }, { foodId: 'usda-dz75fgsj', grams: 100 }] },
  { key: 'banana', title: 'Banana', slots: ['snack'], items: [{ foodId: 'usda-2x4d07j5', grams: 120 }] },
  { key: 'edamame', title: 'Edamame', slots: ['snack'], items: [{ foodId: 'usda-dq3k9na1', grams: 120 }] },
];
