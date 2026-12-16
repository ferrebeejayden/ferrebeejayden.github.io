/**
 * Meal planner glue (1.6): planner preferences (`preferences.meal_planner_json`), the options
 * the generator may use (the person's recipes, saved meals and usual logged meals, plus
 * Forge's basic foods when turned on), saving a generated plan as a normal meal plan, and the
 * logged amounts behind the meal-distribution view.
 *
 * Nothing here logs food. Targets are not read here: the screen passes the resolver's
 * targets (features/nutrition/plan `targetsForDay`) to the generator.
 */
import { addDays, today, type DayKey } from '@/core/dates';
import { BASIC_MEALS } from '@/core/nutrition/basicMeals';
import { groupsFromTags } from '@/core/nutrition/diet';
import type { MealAmount } from '@/core/nutrition/mealDistribution';
import type { MealKind, PlannerOption } from '@/core/nutrition/mealPlanner';
import { parsePlannerPrefs, type MealPlannerPrefs } from '@/core/nutrition/plannerPrefs';
import { toGrams } from '@/core/nutrition/purchase';
import { scaleNutrients, sumNutrients } from '@/core/nutrition/servings';
import type { Nutrients } from '@/core/types';

import { batch, emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, json, parseJson, placeholders, update } from '../../helpers';
import { ensureFood, getFood, type Food } from './common';
import { parsePlanPrefs, rawLookup } from './plans';
import { lastPrices } from './prices';
import { getRecipe } from './recipes';
import { listSavedMeals } from './savedMeals';

const PREFS_ID = 'me';

// ───────────────────────── Preferences ─────────────────────────

function rawPrefs(): Record<string, unknown> {
  const r = db().get<{ meal_planner_json: string | null }>('SELECT meal_planner_json FROM preferences WHERE id = ?', [PREFS_ID]);
  const v = parseJson<unknown>(r?.meal_planner_json ?? null, null);
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export function getPlannerPrefs(): MealPlannerPrefs {
  return parsePlannerPrefs(rawPrefs());
}

/** Whether the person has saved planner preferences at least once. */
export function hasPlannerPrefs(): boolean {
  return Object.keys(rawPrefs()).length > 0;
}

/** Saves planner preferences (other keys already in the JSON are kept). */
export function updatePlannerPrefs(patch: Partial<MealPlannerPrefs>): void {
  const next = parsePlannerPrefs({ ...rawPrefs(), ...patch });
  update('preferences', PREFS_ID, { meal_planner_json: json({ ...rawPrefs(), ...next }) });
}

// ───────────────────────── Library ─────────────────────────

const shortGeneric = /^(cereals|fish|beverages|nuts|seeds|crustaceans|mollusks|oil|spices|sauce|soup|candies|snacks|beans|egg|cheese|yogurt)$/i;

/** "Fish, salmon, Atlantic, farmed, cooked" → "Salmon"; "Bananas, raw" → "Bananas". */
export function shortFoodName(name: string): string {
  const parts = name.split(',').map((s) => s.trim()).filter(Boolean);
  const pick = parts.length > 1 && shortGeneric.test(parts[0]) ? parts[1] : parts[0] ?? name;
  const t = pick.replace(/\s*\(.*\)$/, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const listNames = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1].toLowerCase()}`);

const BREAKFAST_WORDS = /\b(oats?|oatmeal|porridge|pancakes?|omelet(te)?|eggs?|granola|muesli|cereal|toast|breakfast|yog(h)?urt|smoothie|bagel|waffles?)\b/i;
const SNACK_WORDS = /\b(bars?|bites|balls|snack|shake|smoothie|muffins?|cookies?|trail mix)\b/i;
const SLOT_WORDS: Record<MealKind, RegExp> = { breakfast: /\bbreakfast\b/i, lunch: /\blunch\b/i, dinner: /\b(dinner|supper)\b/i, snack: /\bsnacks?\b/i };

/** Slots from words in a name, tags or a category ("breakfast", "snack", "lunch"…). */
function slotsFromWords(texts: readonly (string | null | undefined)[]): MealKind[] {
  const out = new Set<MealKind>();
  for (const t of texts) {
    if (!t) continue;
    for (const k of Object.keys(SLOT_WORDS) as MealKind[]) if (SLOT_WORDS[k].test(t)) out.add(k);
    if (/\b(main|batch|meal prep)\b/i.test(t)) {
      out.add('lunch');
      out.add('dinner');
    }
  }
  if (out.has('lunch') || out.has('dinner')) {
    out.add('lunch');
    out.add('dinner');
  }
  return [...out];
}

/** Slots a recipe suits: its category or tags, else where it's usually logged, else its name. */
function recipeSlots(r: { name: string; category: string | null; tags: string[] }, logged: Map<string, number>): MealKind[] {
  const own = slotsFromWords([r.category, ...r.tags.filter((t) => !t.startsWith('contains:'))]);
  if (own.length) return own;
  const total = [...logged.values()].reduce((a, b) => a + b, 0);
  if (total >= 2) {
    const fromLogs = slotsFromWords([...logged.entries()].filter(([, n]) => n / total >= 0.25).map(([m]) => m));
    if (fromLogs.length) return fromLogs;
  }
  if (BREAKFAST_WORDS.test(r.name)) return ['breakfast'];
  if (SNACK_WORDS.test(r.name)) return ['snack'];
  return ['lunch', 'dinner'];
}

/** Grams-per-unit cost of a food from the last price entered (in `currency`), when it can be worked out. */
function pricer(foodIds: readonly string[], currency: string | null) {
  const cooked = new Map<string, ReturnType<typeof rawLookup>>();
  for (const id of foodIds) cooked.set(id, rawLookup(id));
  const all = [...new Set([...foodIds, ...[...cooked.values()].filter((m) => !!m).map((m) => m!.rawId)])];
  const prices = lastPrices(all);
  const perGramOf = (id: string): number | null => {
    const p = prices.get(id);
    if (!p || !p.pack || (currency && p.currency && p.currency !== currency)) return null;
    const c = toGrams(p.pack.qty, p.pack.unit, getFood(id, { includeDeleted: true })?.servings ?? []);
    return c && c.grams > 0 ? p.price / c.grams : null;
  };
  return (foodId: string): number | null => {
    const own = perGramOf(foodId);
    if (own != null) return own;
    const m = cooked.get(foodId);
    if (!m) return null;
    const raw = perGramOf(m.rawId);
    return raw != null ? raw * m.factor : null;
  };
}

function costOf(items: readonly { foodId: string; grams: number }[], perGram: (id: string) => number | null): number | null {
  let sum = 0;
  for (const it of items) {
    const p = perGram(it.foodId);
    if (p == null) return null;
    sum += p * it.grams;
  }
  return Math.round(sum * 100) / 100;
}

const macros = (n: Nutrients) => ({ kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat });
const part = (f: Food | null, fallback: string) => ({ name: f?.name ?? fallback, category: f?.category ?? null, facts: f?.facts ?? null });

interface EntryRow {
  date: string;
  meal: string;
  food_id: string;
  grams: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Meals logged with the same foods at least twice in the last 90 days (today left out). */
function usualMeals(since: DayKey, until: DayKey): { meal: MealKind; foods: { foodId: string; grams: number }[]; count: number }[] {
  const rows = db().all<EntryRow>(
    `SELECT date, meal, food_id, grams FROM food_entries WHERE ${ALIVE} AND food_id IS NOT NULL AND grams > 0 AND date >= ? AND date < ? AND meal IN ('breakfast','lunch','dinner','snack')`,
    [since, until],
  );
  const groups = new Map<string, EntryRow[]>();
  for (const r of rows) {
    const k = `${r.date}|${r.meal}`;
    const g = groups.get(k) ?? [];
    g.push(r);
    groups.set(k, g);
  }
  const sets = new Map<string, { meal: MealKind; grams: Map<string, number[]>; count: number }>();
  for (const g of groups.values()) {
    const ids = [...new Set(g.map((r) => r.food_id))].sort();
    if (ids.length > 6) continue;
    const key = `${g[0].meal}:${ids.join('+')}`;
    const cur = sets.get(key) ?? { meal: g[0].meal as MealKind, grams: new Map(), count: 0 };
    cur.count++;
    for (const id of ids) cur.grams.set(id, [...(cur.grams.get(id) ?? []), g.filter((r) => r.food_id === id).reduce((a, r) => a + r.grams, 0)]);
    sets.set(key, cur);
  }
  return [...sets.values()]
    .filter((s) => s.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 30)
    .map((s) => ({ meal: s.meal, count: s.count, foods: [...s.grams.entries()].map(([foodId, gs]) => ({ foodId, grams: Math.round(median(gs)) })) }));
}

export interface LibraryOptions {
  useBasicFoods: boolean;
  currency: string | null;
  /** Day the plan is made (usual meals are read from the 90 days before it). */
  asOf?: DayKey;
}

/** Everything the generator may plan with. Never adds a food that isn't in Forge's data. */
export function plannerLibrary(opts: LibraryOptions): PlannerOption[] {
  const asOf = opts.asOf ?? today();
  const since = addDays(asOf, -90);
  const out: PlannerOption[] = [];

  // Recipes
  const recipeRows = db().all<{ id: string; category: string | null }>(`SELECT id, category FROM recipes WHERE ${ALIVE} ORDER BY name COLLATE NOCASE`);
  const recipes = recipeRows.map((r) => ({ rec: getRecipe(r.id), category: r.category ?? null })).filter((x) => x.rec && x.rec.ingredients.length && x.rec.nutrition.perServing.kcal > 0);
  const recipeFoodIds = recipes.map((x) => x.rec!.foodId).filter((x): x is string => !!x);
  const logged = new Map<string, Map<string, number>>();
  if (recipeFoodIds.length) {
    for (const r of db().all<{ food_id: string; meal: string; n: number }>(
      `SELECT food_id, meal, COUNT(*) AS n FROM food_entries WHERE ${ALIVE} AND date >= ? AND date < ? AND food_id IN (${placeholders(recipeFoodIds.length)}) GROUP BY food_id, meal`,
      [since, asOf, ...recipeFoodIds],
    )) {
      const m = logged.get(r.food_id) ?? new Map<string, number>();
      m.set(r.meal, Number(r.n));
      logged.set(r.food_id, m);
    }
  }
  const saved = listSavedMeals().filter((m) => m.items.length && m.totals.kcal > 0);
  const usual = usualMeals(since, asOf).filter((u) => !(u.foods.length === 1 && recipeFoodIds.includes(u.foods[0].foodId)));
  const basics = opts.useBasicFoods ? BASIC_MEALS : [];

  const allFoodIds = new Set<string>();
  for (const x of recipes) for (const i of x.rec!.ingredients) allFoodIds.add(i.foodId);
  for (const m of saved) for (const i of m.items) allFoodIds.add(i.foodId);
  for (const u of usual) for (const f of u.foods) allFoodIds.add(f.foodId);
  for (const b of basics) for (const i of b.items) allFoodIds.add(i.foodId);
  const perGram = pricer([...allFoodIds], opts.currency);

  for (const { rec, category } of recipes) {
    const r = rec!;
    const per = r.servings > 0 ? r.servings : 1;
    const items = r.ingredients.map((i) => ({ foodId: i.foodId, grams: i.grams / per }));
    const minutes = r.prepMin == null && r.cookMin == null ? null : (r.prepMin ?? 0) + (r.cookMin ?? 0);
    const uses = [...(logged.get(r.foodId ?? '')?.values() ?? [])].reduce((a, b) => a + b, 0);
    out.push({
      key: `recipe:${r.id}`,
      source: 'recipe',
      name: r.name,
      slots: recipeSlots({ name: r.name, category, tags: r.tags }, logged.get(r.foodId ?? '') ?? new Map()),
      perServing: macros(r.nutrition.perServing),
      servingGrams: r.nutrition.servingGrams > 0 ? r.nutrition.servingGrams : null,
      minutes,
      costPerServing: costOf(items, perGram),
      parts: r.ingredients.map((i) => part(getFood(i.foodId, { includeDeleted: true }), i.name)),
      tags: groupsFromTags(r.tags),
      uses,
      batchable: true,
      recipeId: r.id,
    });
  }

  for (const m of saved) {
    const slots = slotsFromWords([m.name]);
    const s = slots.length ? slots : (['lunch', 'dinner'] as MealKind[]);
    out.push({
      key: `meal:${m.id}`,
      source: 'saved_meal',
      name: m.name,
      slots: s,
      perServing: macros(m.totals),
      servingGrams: m.items.reduce((a, i) => a + i.grams, 0),
      minutes: null,
      costPerServing: costOf(m.items, perGram),
      parts: m.items.map((i) => part(getFood(i.foodId, { includeDeleted: true }), i.name)),
      tags: null,
      uses: 0,
      batchable: s.includes('lunch') || s.includes('dinner'),
      items: m.items.map((i) => ({ foodId: i.foodId, grams: i.grams })),
    });
  }

  for (const u of usual) {
    const foods = u.foods.map((f) => ({ ...f, food: getFood(f.foodId, { includeDeleted: true }) }));
    if (foods.some((f) => !f.food)) continue;
    const totals = sumNutrients(foods.map((f) => scaleNutrients(f.food!.per100, f.grams)));
    if (!(totals.kcal > 0)) continue;
    const kinds: MealKind[] = u.meal === 'lunch' || u.meal === 'dinner' ? ['lunch', 'dinner'] : [u.meal];
    out.push({
      key: `usual:${u.meal}:${u.foods.map((f) => f.foodId).join('+')}`,
      source: 'usual',
      name: listNames(foods.map((f) => shortFoodName(f.food!.name))),
      slots: kinds,
      perServing: macros(totals),
      servingGrams: foods.reduce((a, f) => a + f.grams, 0),
      minutes: null,
      costPerServing: costOf(u.foods, perGram),
      parts: foods.map((f) => part(f.food, f.food!.name)),
      tags: null,
      uses: u.count,
      batchable: false,
      items: u.foods.map((f) => ({ foodId: f.foodId, grams: f.grams })),
    });
  }

  for (const b of basics) {
    const foods = b.items.map((i) => ({ ...i, food: getFood(i.foodId) }));
    if (foods.some((f) => !f.food)) continue;
    const totals = sumNutrients(foods.map((f) => scaleNutrients(f.food!.per100, f.grams)));
    out.push({
      key: `basic:${b.key}`,
      source: 'basic',
      name: b.title,
      slots: [...b.slots],
      perServing: macros(totals),
      servingGrams: foods.reduce((a, f) => a + f.grams, 0),
      minutes: null,
      costPerServing: costOf(b.items, perGram),
      parts: foods.map((f) => part(f.food, f.food!.name)),
      tags: null,
      uses: 0,
      batchable: b.slots.includes('lunch') || b.slots.includes('dinner'),
      items: b.items.map((i) => ({ ...i })),
    });
  }
  return out;
}

// ───────────────────────── Save ─────────────────────────

export interface SaveMeal {
  day: number;
  /** Meal slot id (breakfast, lunch, dinner, snack). */
  meal: string;
  option: Pick<PlannerOption, 'name' | 'recipeId' | 'items' | 'servingGrams'>;
  servings: number;
  leftoverOf: number | null;
}

/**
 * Saves a generated plan as a normal meal plan (the editor, copy day, log day and grocery
 * list all work on it). Recipes become recipe items; other meals become their foods in grams.
 */
export function saveGeneratedPlan(i: { name: string; days: number; startDate: DayKey | null; people: number; seed: number; budget: number | null; meals: readonly SaveMeal[] }): string {
  return batch(() =>
    db().tx(() => {
      const planId = insert(
        'meal_plans',
        {
          name: i.name.trim() || 'Meal plan',
          days: Math.min(28, Math.max(1, Math.round(i.days))),
          start_date: i.startDate,
          is_template: 0,
          budget: i.budget != null && i.budget > 0 ? Math.round(i.budget * 100) / 100 : null,
          notes: null,
          prefs_json: json({ people: Math.max(1, Math.round(i.people)), generated: { seed: i.seed, at: Date.now() } }),
        },
        { emit: false },
      );
      for (const m of i.meals) {
        const prep = m.leftoverOf != null && m.leftoverOf !== m.day ? m.leftoverOf : null;
        if (m.option.recipeId) {
          const rec = getRecipe(m.option.recipeId);
          if (!rec) continue;
          insert(
            'meal_plan_items',
            { plan_id: planId, day_index: m.day, meal: m.meal, recipe_id: rec.id, name: rec.name, servings: m.servings, grams: Math.round(rec.nutrition.servingGrams * m.servings * 10) / 10, prep_day_index: prep },
            { emit: false },
          );
        } else {
          for (const it of m.option.items ?? []) {
            const food = ensureFood(it.foodId, { emit: false });
            if (!food) continue;
            insert(
              'meal_plan_items',
              { plan_id: planId, day_index: m.day, meal: m.meal, food_id: food.id, name: food.name, servings: 1, grams: Math.round(it.grams * m.servings * 10) / 10, prep_day_index: prep },
              { emit: false },
            );
          }
        }
      }
      emit(['meal_plans', 'meal_plan_items', 'foods']);
      return planId;
    }),
  );
}

/** People a saved plan feeds (1 when not set). */
export function planPeople(planId: string): number {
  return parsePlanPrefs(db().get<{ prefs_json: string | null }>('SELECT prefs_json FROM meal_plans WHERE id = ?', [planId])?.prefs_json).people;
}

// ───────────────────────── Logged distribution ─────────────────────────

/** Per-meal kcal and protein logged between two days (inclusive), and how many days had food. */
export function loggedMealAmounts(from: DayKey, to: DayKey): { items: MealAmount[]; days: number } {
  const rows = db().all<{ meal: string; kcal: number; protein: number }>(
    `SELECT meal, SUM(kcal) AS kcal, SUM(protein) AS protein FROM food_entries WHERE ${ALIVE} AND date >= ? AND date <= ? GROUP BY meal`,
    [from, to],
  );
  const days = db().get<{ n: number }>(`SELECT COUNT(DISTINCT date) AS n FROM food_entries WHERE ${ALIVE} AND date >= ? AND date <= ?`, [from, to])?.n ?? 0;
  return { items: rows.map((r) => ({ meal: r.meal, kcal: Number(r.kcal) || 0, protein: Number(r.protein) || 0 })), days: Number(days) };
}
