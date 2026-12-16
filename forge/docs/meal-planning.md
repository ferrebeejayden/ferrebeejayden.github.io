# Meal planning and shopping (1.6)

Meal planning is optional and separate from food logging. Nothing in it logs food: a planned
day reaches the diary only when the person taps **Log day** on a saved plan.

Screens: **Meal plans** (`/nutrition/plans`) → **Plan my week** (`/nutrition/plan/generate`)
→ **Shopping list** (`/nutrition/grocery`). Also **Planner preferences**
(`/nutrition/plan/preferences`), **Pantry** (`/nutrition/pantry`) and **Prices**
(`/nutrition/prices`). The manual plan editor (`/nutrition/plan/[id]`), copy day and log day
work as before.

## Preferences

Stored in `preferences.meal_planner_json` and read with `parsePlannerPrefs`
(`src/core/nutrition/plannerPrefs.ts`). Every field is optional, and anything unreadable falls
back to its default.

| Field | Default | Meaning |
| --- | --- | --- |
| `mealsPerDay` | 3 | 1 = dinner; 2 = lunch and dinner; 3 = breakfast, lunch and dinner |
| `snacks` | 1 | 0–3 snacks a day |
| `people` | 1 | Multiplies shopping amounts only. Portions stay per person. |
| `budget` | none | `{ amount, per: 'day' \| 'week' }` in `currency` |
| `currency` | none | ISO 4217 code. It is never guessed silently. |
| `maxMinutes` | none | Longest prep + cook time |
| `skill` | none | Stored but not checked, because recipes don't record difficulty. The planner says so. |
| `leftovers`, `batchPrepDays` | off, [] | Cook once and eat twice; ISO weekdays (0 = Monday) |
| `excludeWords`, `dislikes` | [] | Ingredient words to leave out |
| `proteins` | [] | Preferred proteins (a small bonus in scoring) |
| `useBasicFoods` | off | Also suggest basic meals made from Forge's food data |

Diet and allergies are not copied into these preferences. They stay in `profile.diet_prefs_json`
and `profile.allergies_json` and are edited from the same chips.

## How the generator works

`generateMealPlan(input)` in `src/core/nutrition/mealPlanner.ts` is a pure function. The same
input and seed always give the same plan. The default seed is the start date, so a week plans
the same way until the person shuffles it.

1. **Options.** The planner draws on four sources (`plannerLibrary` in
   `src/db/repos/nutrition/planner.ts`):
   - the person's recipes;
   - their saved meals;
   - "usual meals": the same set of foods logged in one meal on at least 2 days in the last 90
     days;
   - basic meals, when turned on: fixed lists of existing USDA food ids
     (`src/core/nutrition/basicMeals.ts`).

   Nutrients always come from the food data. A basic meal with a missing id is dropped. Nothing
   is made up.
2. **Exclusions.** A meal is left out when any of these apply:
   - `dishFindings` (diet and allergy groups, from food tags, categories and names) find
     anything;
   - an excluded word or dislike matches its name or an ingredient name (singular and plural);
   - its recipe time is over the limit.

   Excluded meals are listed with their reasons.
3. **Targets.** Each day's kcal and protein come from `targetsForDay` (the targets resolver).
   They are never re-derived. Each slot gets a share of the day's calories (breakfast 3, lunch
   4, dinner 4, snack 1.5).
4. **Choice.** For each slot, the planner ranks options by:
   - how close the meal's protein share is to the target's;
   - how often the person eats it;
   - a preferred-protein bonus;
   - cost against the budget (when prices exist);
   - a small seeded tie-break.

   During generation, a meal used earlier in the week or on the previous day scores lower, and
   a meal never repeats within a day.
5. **Portions.** Each meal is sized in quarter servings (0.5–2.5) to its slot. The day is then
   nudged a quarter serving at a time until it is within 5% of the calories covered by the
   filled slots. An empty slot is shown as a gap, and the other meals are not enlarged to cover
   it. A day counts as "on target" within ±10% kcal and at ≥ 90% protein.
6. **Leftovers.**
   - Without batch days, dinner becomes the next day's lunch.
   - With batch days, lunch is cooked on the batch day and eaten for up to 3 days.

   Leftovers are saved with `meal_plan_items.prep_day_index` set to the cook day.
7. **Editing.**
   - `replaceMeal` moves to the next option in a fixed ranked order (`alternatives`), wrapping
     round. It skips meals already on that day, or on the days the meal's leftovers are eaten.
   - `chooseMeal` picks a specific option.
   - `setMealServings` changes a portion.

   Leftovers follow their meal in all three cases.
8. **Too little.** If no main meal slot has any option, the plan is `too_little`. The screen
   then suggests adding a recipe or turning on basic meals.

**Saving.** `saveGeneratedPlan` writes a normal `meal_plans` row with
`prefs_json = { people, generated: { seed, at } }`. Recipes become recipe items, and other
meals become their foods in grams.

## What it can and can't check

The generator can check:
- ingredient names;
- the USDA food categories and ingredient tags on the person's recipes;
- the diet and allergy groups Forge knows (`checkableDiets`, `checkableAllergies`);
- recipe prep and cook times.

It can't check, and the plan says so in plain words:
- "may contain" warnings and cross-contact;
- ingredients with no label data (only their names are checked);
- diets Forge has no rules for;
- cooking skill;
- meals without times (for the time limit);
- meals without prices (for the budget).

The screen says "Excludes ingredients you tagged" and never claims a meal is allergen-safe.

## Shopping list (NU-12)

`generateGroceryList(planId)` in `src/db/repos/nutrition/plans.ts` builds the list in steps:

1. Expands recipes and multiplies by the plan's people.
2. Converts cooked foods to raw purchase weights.
3. Adds the amounts up per food.
4. Takes off what the pantry holds.
5. Prices each line only from prices the person entered (`food_prices`, the newest per food).

Check marks survive a rebuild.

**Cooked to raw.** These conversions are approximate, and the list says "(approx.)".
- For each cooked USDA row, Forge finds the raw row of the same food (`rawIndex` in
  `src/core/nutrition/purchase.ts`). It matches by name with the cooking words removed. A short
  hand list (`RAW_PAIRS`) covers names that don't line up.
- The raw ÷ cooked weight factor is the ratio of the two rows' values per 100 g. Meat, fish and
  eggs use protein. Grains, legumes, potatoes, vegetables and fruit use energy. The nutrient is
  assumed to stay in the food while water is gained or lost.
- Example: rice cooked 130 kcal ÷ raw 365 kcal = 0.36, so 400 g cooked ≈ 144 g raw.
- Example: chicken breast roasted 31 g ÷ raw 22.5 g protein = 1.38, so 300 g cooked ≈ 414 g raw.
- Factors outside a plausible range per group are dropped:
  - starches 0.1–0.9;
  - meat and fish 1.0–3.5;
  - eggs 0.7–1.3;
  - produce 0.7–1.4.
- **Source:** these are Forge's own approximations from paired USDA SR Legacy rows, not a
  published yield table. A cooked food with no raw match stays a cooked weight, and the list
  says "cooked weight, no raw food to match".

**Units.**
- Mass converts exactly.
- Volume converts to grams only with the food's own volume serving (its density). There is no
  1 g/ml guess.
- Pieces convert only with the food's own piece serving ("1 medium"). A line without a package size
  shows a count only for sized pieces, in whole pieces rounded up ("≈ 4 medium · 400 g"). Cups,
  spoons, slices, leaves and single nuts show grams.
- A package size Forge can't convert gives "Check pack size" instead of a cost.

**Line details** are stored in `grocery_items.package_json`:

```json
{ "v": 1, "pack": { "qty": 500, "unit": "g" }, "packs": 2, "price": 3.99, "currency": "EUR",
  "status": "priced", "need": 820, "cooked": [{ "foodId": "…", "name": "…", "grams": 600, "factor": 1.38, "basis": "protein" }],
  "cookedOnly": false, "pantryUnconverted": [], "manual": false }
```

**Other columns.**
- `grocery_items.quantity` is the grams to buy after the pantry.
- `grocery_items.pantry_qty` is the grams the pantry covers.
- `est_cost` is whole packs × the package price, or the price as the line's price when no
  package size was given.

**Prices.**
- Lines without a price are counted and shown as unpriced, never estimated.
- A price typed on a line is remembered for that food.
- **Forget price** removes that food's prices.

**Text export.** **Share** exports the list as plain text, grouped by store section.

## Pantry

`pantry_items` rows hold a name, an optional food link, an amount and a unit. Only linked items
with an amount Forge can convert to grams are taken off lists. After **Log day** on a plan, Forge
offers to take that day's cooked ingredients out of the pantry. It asks first, and the change can
be undone (`planPantryUse`, `applyPantryUse`, `undoPantryUse`).

## Meal distribution (NU-15)

`mealDistribution(items, slots, days)` (`src/core/nutrition/mealDistribution.ts`) gives per-day
kcal and protein by meal slot, with shares. `proteinSkew` flags one slot carrying more than half
of the day's protein.

`MealDistributionView` (`src/features/nutrition/MealDistribution.tsx`) draws it as a stacked
bar with a legend. It is on the plan editor, for this plan and for the last 14 logged days
(`loggedMealAmounts`). It is exported for Insights.

## Tests

`tests/mealPlanner.test.ts` covers:
- determinism;
- target fit;
- empty slots;
- exclusions and what can't be checked;
- leftovers;
- replace and choose;
- an empty library;
- preference parsing.

`tests/grocery.purchase.test.ts` covers:
- that basic-meal ids and raw pairs exist in the bundled food data;
- raw factors;
- units and packages;
- costs and the text export;
- shopping names;
- meal distribution;
- the repos (list with people, pantry, prices and cooked-to-raw; remembered prices; saving
  leftovers; pantry use and undo).
