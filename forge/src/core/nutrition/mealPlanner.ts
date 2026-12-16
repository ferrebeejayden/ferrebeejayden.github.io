/**
 * Deterministic meal-plan generator (NU-13). Pure: the same input and seed always give the
 * same plan, and nothing here reads the database, the clock or Math.random.
 *
 * What it plans with: the options it is given — the person's recipes, saved meals and meals
 * they log often, and (only when they turn it on) simple meals built from Forge's built-in
 * foods. It never invents a food or a nutrient value; when there is too little to plan with
 * it says so instead of filling the gap.
 *
 * How it chooses, slot by slot and day by day:
 *  1. Leave out options that match a diet, restriction, allergy, excluded word or dislike
 *     (diet.ts findings from food data, recipe tags and ingredient names — any evidence
 *     excludes), and recipes longer than the time limit when they have a time.
 *  2. Rank what's left: protein share close to the day's target, foods logged often,
 *     preferred proteins, cost against the budget when prices are known, fewer repeats, and a
 *     small seeded tie-break.
 *  3. Portion each meal to its share of the day's calories in quarter servings, then nudge
 *     portions until the day is within 5% of the calorie target where portions allow.
 * Leftovers: dinner cooked once and eaten again at the next day's lunch, or lunches
 * batch-cooked on batch days and eaten for up to 3 days after.
 *
 * Exclusions only remove options that something matched. No match is not a safety check:
 * the UI says "excludes ingredients you tagged", never "allergen-safe".
 */
import { checkableAllergies, checkableDiets, dishFindings, type DietFinding, type DishPart, type FoodFacts, type IngredientGroup } from './diet';
import { PROTEIN_WORDS, type MealPlannerPrefs } from './plannerPrefs';

export type MealKind = 'breakfast' | 'lunch' | 'dinner' | 'snack';

/** Share of the day's calories by slot (normalised over the slots in the plan). */
export const SLOT_WEIGHTS: Record<MealKind, number> = { breakfast: 3, lunch: 4, dinner: 4, snack: 1.5 };

/** Portions move in quarter servings, between these limits unless the option sets its own. */
export const SERVING_STEP = 0.25;
export const MIN_SERVINGS = 0.5;
export const MAX_SERVINGS = 2.5;
/** The fit step aims for this; a day within KCAL_TOLERANCE counts as on target. */
export const FIT_AIM = 0.05;
export const KCAL_TOLERANCE = 0.1;
export const PROTEIN_MIN_SHARE = 0.9;
/** Leftovers are planned at most this many days after cooking. */
export const LEFTOVER_MAX_DAYS = 3;

export interface MacroSet {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface DayTarget {
  kcal: number;
  protein: number;
}

export interface OptionPart {
  name: string;
  category?: string | null;
  facts?: FoodFacts | null;
}

export interface PlannerOption {
  /** Stable id: "recipe:<id>", "meal:<id>", "usual:<food ids>", "basic:<key>". */
  key: string;
  source: 'recipe' | 'saved_meal' | 'usual' | 'basic';
  name: string;
  /** Slots it suits. */
  slots: MealKind[];
  /** One serving (a recipe serving, a saved or usual meal as eaten, a basic meal's portion). */
  perServing: MacroSet;
  servingGrams: number | null;
  /** Prep + cook minutes, when the recipe has them. */
  minutes: number | null;
  /** Cost of one serving from prices the person entered; null when any part has no price. */
  costPerServing: number | null;
  /** The foods in it, for exclusion checks. */
  parts: OptionPart[];
  /** Ingredient groups the person tagged on the recipe (null = untagged). */
  tags?: IngredientGroup[] | null;
  /** Times logged recently (a "you eat this" signal). */
  uses: number;
  /** Can be cooked once and eaten later (recipes and composed meals). */
  batchable: boolean;
  minServings?: number;
  maxServings?: number;
  /** What one serving is made of, for saving: a recipe, or foods in grams. */
  recipeId?: string;
  items?: { foodId: string; grams: number }[];
}

export type PlannerPrefsInput = Partial<Pick<MealPlannerPrefs, 'maxMinutes' | 'excludeWords' | 'dislikes' | 'proteins' | 'leftovers' | 'batchPrepDays' | 'skill'>>;

export interface PlannerInput {
  seed: number;
  days: number;
  /** ISO weekday (0 = Monday) of day 0, for batch-prep days. Null = no weekdays. */
  startWeekday: number | null;
  slots: readonly MealKind[];
  /** Per day; missing or null = no target that day. */
  targets: readonly (DayTarget | null)[];
  options: readonly PlannerOption[];
  diet?: { diets?: readonly string[]; allergies?: readonly string[] };
  prefs?: PlannerPrefsInput;
  /** Budget for one day for the whole household, in the price currency. */
  dailyBudget?: number | null;
  people?: number;
}

export interface PlannedMeal {
  day: number;
  /** Index into `input.slots`. */
  slot: number;
  kind: MealKind;
  key: string;
  /** Servings per person. */
  servings: number;
  /** The day it was cooked, when this is leftovers (meal_plan_items.prep_day_index). */
  leftoverOf: number | null;
}

export interface PlannedDay {
  day: number;
  target: DayTarget | null;
  totals: MacroSet;
  /** Household cost of the meals that have a price. */
  cost: number;
  unpricedMeals: number;
  kcalOk: boolean | null;
  proteinOk: boolean | null;
}

export interface ExcludedOption {
  key: string;
  name: string;
  reasons: string[];
}

export interface GeneratedPlan {
  meals: PlannedMeal[];
  days: PlannedDay[];
  excluded: ExcludedOption[];
  /** Inputs the planner could not check, in plain words. */
  unchecked: string[];
  /** Slots it could not fill. */
  gaps: { day: number; slot: number; kind: MealKind }[];
  status: 'ok' | 'partial' | 'too_little';
}

// ───────────────────────── Helpers ─────────────────────────

/** FNV-1a hash of the parts → [0, 1). Stateless, so ranking never depends on call order. */
export function hash01(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  const s = parts.join('\u0001');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 0x100000000;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Singular and plural spellings of a typed word ("tomatoes" ↔ "tomato", "berries" ↔ "berry"). */
export function wordForms(word: string): string[] {
  const w = word.trim().toLowerCase();
  if (!w) return [];
  const out = new Set([w]);
  if (w.length > 3) {
    if (w.endsWith('ies')) out.add(`${w.slice(0, -3)}y`);
    else if (/(oes|ses|xes|ches|shes)$/.test(w)) out.add(w.slice(0, -2));
    else if (w.endsWith('s') && !w.endsWith('ss')) out.add(w.slice(0, -1));
  }
  for (const f of [...out]) {
    if (f.endsWith('y') && !/[aeiou]y$/.test(f)) out.add(`${f.slice(0, -1)}ies`);
    else if (/(o|s|x|ch|sh)$/.test(f)) out.add(`${f}es`);
    out.add(`${f}s`);
  }
  return [...out];
}

/** Whether `text` mentions `word` as a whole word (any of its singular/plural forms). */
export function mentionsWord(text: string, word: string): boolean {
  const forms = wordForms(word);
  if (!forms.length) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])(${forms.map(escapeRe).join('|')})($|[^\\p{L}\\p{N}])`, 'iu').test(text);
}

function findingReason(f: DietFinding): string {
  return `${f.text} · ${f.concerns.join(', ')}`;
}

/** Why an option is left out (empty = kept). */
export function exclusionReasons(o: PlannerOption, input: Pick<PlannerInput, 'diet' | 'prefs'>): string[] {
  const reasons: string[] = [];
  const diets = checkableDiets(input.diet?.diets ?? []);
  const allergies = checkableAllergies(input.diet?.allergies ?? []);
  if (diets.length || allergies.length) {
    const carbsPer100 = o.servingGrams && o.servingGrams > 0 ? (o.perServing.carbs / o.servingGrams) * 100 : null;
    const parts: DishPart[] = o.parts.map((p) => ({ name: p.name, category: p.category ?? null, facts: p.facts ?? null }));
    const findings = dishFindings(parts, { diets, allergies }, { name: o.name, tags: o.tags ?? null, carbsPer100 });
    for (const f of findings) reasons.push(findingReason(f));
  }
  const texts = [o.name, ...o.parts.map((p) => p.name)];
  for (const w of input.prefs?.excludeWords ?? []) if (texts.some((t) => mentionsWord(t, w))) reasons.push(`Contains “${w}” (you excluded it)`);
  for (const w of input.prefs?.dislikes ?? []) if (texts.some((t) => mentionsWord(t, w))) reasons.push(`Contains “${w}” (you don’t like it)`);
  const max = input.prefs?.maxMinutes;
  if (max != null && max > 0 && o.minutes != null && o.minutes > max) reasons.push(`Takes ${o.minutes} min (your limit is ${max})`);
  return reasons;
}

/** Options split into those the planner may use and those it leaves out (with reasons). */
export function usableOptions(input: Pick<PlannerInput, 'options' | 'diet' | 'prefs'>): { usable: PlannerOption[]; excluded: ExcludedOption[] } {
  const usable: PlannerOption[] = [];
  const excluded: ExcludedOption[] = [];
  const seen = new Set<string>();
  for (const o of input.options) {
    if (seen.has(o.key) || !(o.perServing.kcal >= 0)) continue;
    seen.add(o.key);
    const reasons = exclusionReasons(o, input);
    if (reasons.length) excluded.push({ key: o.key, name: o.name, reasons });
    else usable.push(o);
  }
  usable.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { usable, excluded };
}

/** Each slot's share of the day's calories. */
export function slotShares(slots: readonly MealKind[]): number[] {
  const sum = slots.reduce((s, k) => s + SLOT_WEIGHTS[k], 0);
  return slots.map((k) => (sum > 0 ? SLOT_WEIGHTS[k] / sum : 0));
}

const minOf = (o: PlannerOption) => o.minServings ?? MIN_SERVINGS;
const maxOf = (o: PlannerOption) => o.maxServings ?? MAX_SERVINGS;

/** Quarter servings closest to `slotKcal`, within the option's limits (1 without a target). */
export function portionFor(o: PlannerOption, slotKcal: number | null): number {
  if (slotKcal == null || !(o.perServing.kcal > 0)) return 1;
  const q = Math.round((slotKcal / o.perServing.kcal) / SERVING_STEP) * SERVING_STEP;
  return Math.min(maxOf(o), Math.max(minOf(o), q));
}

const matchesProtein = (o: PlannerOption, prefs: PlannerPrefsInput | undefined) =>
  !!prefs?.proteins?.length && prefs.proteins.some((p) => PROTEIN_WORDS[p] && (PROTEIN_WORDS[p].test(o.name) || o.parts.some((x) => PROTEIN_WORDS[p].test(x.name))));

/** How well an option suits a slot, ignoring what else is in the plan (stable for "Replace"). */
export function optionScore(o: PlannerOption, input: PlannerInput, day: number, slot: number): number {
  const target = input.targets[day] ?? null;
  let s = 0;
  if (target && target.kcal > 0) {
    const want = (4 * target.protein) / target.kcal;
    const has = o.perServing.kcal > 0 ? (4 * o.perServing.protein) / o.perServing.kcal : 0;
    s -= 4 * Math.abs(has - want);
  }
  s += Math.min(Math.max(0, o.uses), 10) * 0.1;
  if (matchesProtein(o, input.prefs)) s += 1;
  const budget = input.dailyBudget;
  if (budget != null && budget > 0) {
    const share = slotShares(input.slots)[slot] ?? 0;
    const slotKcal = target ? target.kcal * share : null;
    const est = o.costPerServing != null ? o.costPerServing * portionFor(o, slotKcal) * Math.max(1, input.people ?? 1) : null;
    s -= 0.5 * (est != null && share > 0 ? est / (budget * share) : 1);
  }
  s += 0.3 * hash01(input.seed, day, slot, o.key);
  return s;
}

const nutrientsOf = (o: PlannerOption | undefined, servings: number): MacroSet =>
  o ? { kcal: o.perServing.kcal * servings, protein: o.perServing.protein * servings, carbs: o.perServing.carbs * servings, fat: o.perServing.fat * servings } : { kcal: 0, protein: 0, carbs: 0, fat: 0 };

function summarize(meals: readonly PlannedMeal[], input: PlannerInput, byKey: ReadonlyMap<string, PlannerOption>): PlannedDay[] {
  const people = Math.max(1, input.people ?? 1);
  return Array.from({ length: input.days }, (_, day) => {
    const list = meals.filter((m) => m.day === day);
    const totals = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
    let cost = 0;
    let unpriced = 0;
    for (const m of list) {
      const o = byKey.get(m.key);
      const n = nutrientsOf(o, m.servings);
      totals.kcal += n.kcal;
      totals.protein += n.protein;
      totals.carbs += n.carbs;
      totals.fat += n.fat;
      if (o?.costPerServing != null) cost += o.costPerServing * m.servings * people;
      else unpriced++;
    }
    const target = input.targets[day] ?? null;
    const t = { kcal: round2(totals.kcal), protein: round2(totals.protein), carbs: round2(totals.carbs), fat: round2(totals.fat) };
    return {
      day,
      target,
      totals: t,
      cost: round2(cost),
      unpricedMeals: unpriced,
      kcalOk: target && target.kcal > 0 ? Math.abs(t.kcal - target.kcal) <= KCAL_TOLERANCE * target.kcal + 1e-9 : null,
      proteinOk: target && target.protein > 0 ? t.protein >= PROTEIN_MIN_SHARE * target.protein - 1e-9 : null,
    };
  });
}

/**
 * Moves portions a quarter serving at a time until the day is within FIT_AIM of its calories.
 * `share` is the part of the day the planned slots cover: when a slot has nothing to fill it,
 * the other meals are not inflated to make up for it (the day shows as short instead).
 */
function fitDay(meals: PlannedMeal[], target: DayTarget | null, byKey: ReadonlyMap<string, PlannerOption>, share = 1): void {
  if (!target || !(target.kcal > 0) || !(share > 0)) return;
  const T = target.kcal * Math.min(1, share);
  for (let iter = 0; iter < 60; iter++) {
    const total = meals.reduce((s, m) => s + (byKey.get(m.key)?.perServing.kcal ?? 0) * m.servings, 0);
    if (Math.abs(total - T) <= FIT_AIM * T) return;
    const dir = total < T ? 1 : -1;
    let best: PlannedMeal | null = null;
    let bestErr = Math.abs(total - T);
    for (const m of meals) {
      if (m.leftoverOf != null) continue;
      const o = byKey.get(m.key);
      if (!o) continue;
      const next = m.servings + dir * SERVING_STEP;
      if (next < minOf(o) - 1e-9 || next > maxOf(o) + 1e-9) continue;
      const err = Math.abs(total + dir * SERVING_STEP * o.perServing.kcal - T);
      if (err < bestErr - 1e-9) {
        best = m;
        bestErr = err;
      }
    }
    if (!best) return;
    best.servings = round2(best.servings + dir * SERVING_STEP);
  }
}

function uncheckedInputs(input: PlannerInput, meals: readonly PlannedMeal[], byKey: ReadonlyMap<string, PlannerOption>): string[] {
  const out: string[] = [];
  const used = [...new Set(meals.map((m) => m.key))].map((k) => byKey.get(k)).filter((o): o is PlannerOption => !!o);
  const diets = checkableDiets(input.diet?.diets ?? []);
  const allergies = checkableAllergies(input.diet?.allergies ?? []);
  const words = (input.prefs?.excludeWords?.length ?? 0) + (input.prefs?.dislikes?.length ?? 0);
  if (diets.length || allergies.length || words) {
    const partsNoData = used.reduce((n, o) => n + o.parts.filter((p) => !p.facts).length, 0);
    if (partsNoData) out.push(`${partsNoData} ingredient${partsNoData === 1 ? ' has' : 's have'} no label data, so only ${partsNoData === 1 ? 'its name was' : 'their names were'} checked.`);
  }
  if (allergies.length) out.push('“May contain” warnings and cross-contact can’t be checked. Always read the label.');
  const unknownDiets = (input.diet?.diets ?? []).filter((d) => d && d !== 'No preference' && !diets.includes(d));
  if (unknownDiets.length) out.push(`Not checked: ${unknownDiets.join(', ')}.`);
  if (input.prefs?.skill) out.push('Cooking skill isn’t checked: recipes don’t record how hard they are.');
  if (input.prefs?.maxMinutes) {
    const n = used.filter((o) => o.minutes == null).length;
    if (n) out.push(`${n} meal${n === 1 ? ' has' : 's have'} no prep or cook time, so the time limit couldn’t be checked for ${n === 1 ? 'it' : 'them'}.`);
  }
  if (input.dailyBudget != null && input.dailyBudget > 0) {
    const n = used.filter((o) => o.costPerServing == null).length;
    if (n) out.push(`${n} meal${n === 1 ? ' has' : 's have'} no price, so ${n === 1 ? 'it isn’t' : 'they aren’t'} counted against your budget.`);
  }
  const noTarget = Array.from({ length: input.days }, (_, d) => input.targets[d] ?? null).filter((t) => !t || !(t.kcal > 0)).length;
  if (noTarget) out.push(`No calorie target for ${noTarget === input.days ? 'this plan' : `${noTarget} day${noTarget === 1 ? '' : 's'}`}: portions are 1 serving each.`);
  return out;
}

type LeftoverMode = 'off' | 'next_day' | 'batch';

function leftoverMode(input: PlannerInput): { mode: LeftoverMode; slot: number } {
  if (!input.prefs?.leftovers) return { mode: 'off', slot: -1 };
  const lunch = input.slots.indexOf('lunch');
  const dinner = input.slots.indexOf('dinner');
  const batchDays = input.prefs.batchPrepDays ?? [];
  if (batchDays.length && input.startWeekday != null) {
    const slot = lunch >= 0 ? lunch : dinner;
    return slot >= 0 ? { mode: 'batch', slot } : { mode: 'off', slot: -1 };
  }
  return lunch >= 0 && dinner >= 0 ? { mode: 'next_day', slot: lunch } : { mode: 'off', slot: -1 };
}

function finish(input: PlannerInput, meals: PlannedMeal[], excluded: ExcludedOption[], gaps: GeneratedPlan['gaps'], byKey: ReadonlyMap<string, PlannerOption>, status?: GeneratedPlan['status']): GeneratedPlan {
  const sorted = [...meals].sort((a, b) => a.day - b.day || a.slot - b.slot);
  return {
    meals: sorted,
    days: summarize(sorted, input, byKey),
    excluded,
    unchecked: uncheckedInputs(input, sorted, byKey),
    gaps,
    status: status ?? (gaps.length ? 'partial' : 'ok'),
  };
}

// ───────────────────────── Generate ─────────────────────────

export function generateMealPlan(input: PlannerInput): GeneratedPlan {
  const { usable, excluded } = usableOptions(input);
  const byKey = new Map(usable.map((o) => [o.key, o]));
  const shares = slotShares(input.slots);
  const mainKinds = [...new Set(input.slots.filter((k) => k !== 'snack'))];
  const kindsWithOptions = new Set(input.slots.filter((k) => usable.some((o) => o.slots.includes(k))));
  if (!input.slots.length || input.days < 1 || (mainKinds.length ? mainKinds.every((k) => !kindsWithOptions.has(k)) : !kindsWithOptions.size)) {
    return finish(input, [], excluded, [], byKey, 'too_little');
  }

  const meals: PlannedMeal[] = [];
  const gaps: GeneratedPlan['gaps'] = [];
  const useCount = new Map<string, number>();
  const lo = leftoverMode(input);
  let batchSource: { day: number; key: string } | null = null;

  for (let day = 0; day < input.days; day++) {
    const target = input.targets[day] ?? null;
    const today: PlannedMeal[] = [];
    const prevKeys = new Set(meals.filter((m) => m.day === day - 1).map((m) => m.key));
    const weekday = input.startWeekday != null ? (input.startWeekday + day) % 7 : null;
    const isBatchDay = lo.mode === 'batch' && weekday != null && (input.prefs?.batchPrepDays ?? []).includes(weekday);
    if (isBatchDay) batchSource = null;

    for (let slot = 0; slot < input.slots.length; slot++) {
      const kind = input.slots[slot];
      // Leftovers first: they are already cooked.
      if (slot === lo.slot) {
        let src: PlannedMeal | undefined;
        if (lo.mode === 'next_day') src = meals.find((m) => m.day === day - 1 && m.kind === 'dinner' && m.leftoverOf == null && byKey.get(m.key)?.batchable);
        else if (lo.mode === 'batch' && batchSource && !isBatchDay && day - batchSource.day <= LEFTOVER_MAX_DAYS) {
          const b = batchSource;
          src = meals.find((m) => m.day === b.day && m.slot === slot && m.key === b.key);
        }
        if (src && !today.some((m) => m.key === src!.key)) {
          today.push({ day, slot, kind, key: src.key, servings: src.servings, leftoverOf: src.day });
          useCount.set(src.key, (useCount.get(src.key) ?? 0) + 1);
          continue;
        }
      }
      const batchPick = lo.mode === 'batch' && isBatchDay && slot === lo.slot;
      const cands = usable.filter((o) => o.slots.includes(kind) && !today.some((m) => m.key === o.key) && (!batchPick || o.batchable));
      if (!cands.length) {
        gaps.push({ day, slot, kind });
        continue;
      }
      let best = cands[0];
      let bestScore = -Infinity;
      for (const o of cands) {
        const s = optionScore(o, input, day, slot) - 1.5 * (useCount.get(o.key) ?? 0) - (prevKeys.has(o.key) ? 1 : 0);
        if (s > bestScore + 1e-12) {
          best = o;
          bestScore = s;
        }
      }
      const slotKcal = target && target.kcal > 0 ? target.kcal * shares[slot] : null;
      today.push({ day, slot, kind, key: best.key, servings: portionFor(best, slotKcal), leftoverOf: null });
      useCount.set(best.key, (useCount.get(best.key) ?? 0) + 1);
      if (batchPick) batchSource = { day, key: best.key };
    }
    const covered = today.reduce((sum, m) => sum + (shares[m.slot] ?? 0), 0);
    fitDay(today, target, byKey, covered);
    meals.push(...today);
  }
  return finish(input, meals, excluded, gaps, byKey);
}

// ───────────────────────── Edit a generated plan ─────────────────────────

/** Leftover meals cooked with the meal at (day, slot). */
function leftoversOf(plan: GeneratedPlan, day: number, slot: number): PlannedMeal[] {
  const src = plan.meals.find((m) => m.day === day && m.slot === slot);
  if (!src || src.leftoverOf != null) return [];
  return plan.meals.filter((m) => m.leftoverOf === day && m.key === src.key && !(m.day === day && m.slot === slot));
}

/**
 * Options that could fill (day, slot), best first, in a fixed order (the same every time for
 * the same input), so "Replace" cycles through them predictably. Meals already in that day
 * (or on the days its leftovers are eaten) are left out; a meal whose leftovers are planned
 * only gets options that can be batch-cooked.
 */
export function alternatives(plan: GeneratedPlan, input: PlannerInput, day: number, slot: number): PlannerOption[] {
  const kind = input.slots[slot];
  if (!kind) return [];
  const { usable } = usableOptions(input);
  // Leftovers follow the meal to later days, so meals already on those days are left out too.
  const followers = leftoversOf(plan, day, slot);
  const followerDays = new Set(followers.map((m) => m.day));
  const others = new Set(plan.meals.filter((m) => (m.day === day && m.slot !== slot) || (followerDays.has(m.day) && !followers.includes(m))).map((m) => m.key));
  const needsBatch = followers.length > 0;
  return usable
    .filter((o) => o.slots.includes(kind) && !others.has(o.key) && (!needsBatch || o.batchable))
    .map((o) => ({ o, s: optionScore(o, input, day, slot) }))
    .sort((a, b) => b.s - a.s || (a.o.key < b.o.key ? -1 : a.o.key > b.o.key ? 1 : 0))
    .map((x) => x.o);
}

/**
 * Replaces the meal at (day, slot) with the next alternative (wrapping round). Its leftovers
 * follow it; a replaced leftover becomes a freshly cooked meal. The new meal is portioned to
 * its slot; the rest of the day is left as it was.
 */
export function replaceMeal(plan: GeneratedPlan, input: PlannerInput, day: number, slot: number): GeneratedPlan {
  const alts = alternatives(plan, input, day, slot);
  if (!alts.length) return plan;
  const cur = plan.meals.find((m) => m.day === day && m.slot === slot);
  const i = cur ? alts.findIndex((o) => o.key === cur.key) : -1;
  return chooseMeal(plan, input, day, slot, alts[(i + 1) % alts.length].key);
}

/**
 * Puts a specific option at (day, slot), portioned to its slot. Its leftovers follow it; a
 * replaced leftover becomes a freshly cooked meal. The rest of the day is left as it was.
 * Unknown or excluded options leave the plan unchanged.
 */
export function chooseMeal(plan: GeneratedPlan, input: PlannerInput, day: number, slot: number, key: string): GeneratedPlan {
  const next = alternatives(plan, input, day, slot).find((o) => o.key === key);
  if (!next) return plan;
  const cur = plan.meals.find((m) => m.day === day && m.slot === slot);
  if (cur && cur.key === key && cur.leftoverOf == null) return plan;
  const target = input.targets[day] ?? null;
  const share = slotShares(input.slots)[slot] ?? 0;
  const servings = portionFor(next, target && target.kcal > 0 ? target.kcal * share : null);
  const followers = new Set(leftoversOf(plan, day, slot));
  const meals = plan.meals.map((m) => (followers.has(m) ? { ...m, key: next.key, servings } : { ...m }));
  const at = meals.findIndex((m) => m.day === day && m.slot === slot);
  const fresh: PlannedMeal = { day, slot, kind: input.slots[slot], key: next.key, servings, leftoverOf: null };
  if (at >= 0) meals[at] = fresh;
  else meals.push(fresh);
  const { usable, excluded } = usableOptions(input);
  const byKey = new Map(usable.map((o) => [o.key, o]));
  return finish(input, meals, excluded, plan.gaps.filter((g) => !(g.day === day && g.slot === slot)), byKey);
}

/** Sets a meal's servings per person; leftovers of that meal follow. */
export function setMealServings(plan: GeneratedPlan, input: PlannerInput, day: number, slot: number, servings: number): GeneratedPlan {
  const v = Math.round(Math.min(10, Math.max(SERVING_STEP, servings)) / SERVING_STEP) * SERVING_STEP;
  const followers = new Set(leftoversOf(plan, day, slot));
  const meals = plan.meals.map((m) => (followers.has(m) || (m.day === day && m.slot === slot) ? { ...m, servings: v } : { ...m }));
  const { usable, excluded } = usableOptions(input);
  const byKey = new Map(usable.map((o) => [o.key, o]));
  return finish(input, meals, excluded, plan.gaps, byKey, plan.status === 'too_little' ? 'too_little' : undefined);
}
