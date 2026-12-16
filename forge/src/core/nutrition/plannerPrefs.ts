/**
 * Meal-planner preferences (`preferences.meal_planner_json`, 1.6). Every field is optional:
 * a missing or malformed value falls back to its default, so an older or hand-edited row
 * never breaks planning.
 *
 * Diet pattern, restrictions and allergies are NOT stored here: they already live on the
 * profile (`profile.diet_prefs_json`, `profile.allergies_json`) and the planner reads them
 * from there. This file holds only what the profile doesn't.
 */
export const SKILLS = ['beginner', 'intermediate', 'advanced'] as const;
export type CookingSkill = (typeof SKILLS)[number];

/** Proteins someone can prefer. A preference ranks options higher; it never excludes others. */
export const PROTEIN_PREFS = ['chicken', 'turkey', 'beef', 'pork', 'fish', 'seafood', 'eggs', 'dairy', 'tofu', 'legumes'] as const;
export type ProteinPref = (typeof PROTEIN_PREFS)[number];

export const PROTEIN_LABELS: Record<ProteinPref, string> = {
  chicken: 'Chicken',
  turkey: 'Turkey',
  beef: 'Beef',
  pork: 'Pork',
  fish: 'Fish',
  seafood: 'Seafood',
  eggs: 'Eggs',
  dairy: 'Dairy',
  tofu: 'Tofu & soy',
  legumes: 'Beans & lentils',
};

/** Words that mark a food or ingredient as one of the preferred proteins (ranking only). */
export const PROTEIN_WORDS: Record<ProteinPref, RegExp> = {
  chicken: /\bchicken\b/i,
  turkey: /\bturkey\b/i,
  beef: /\b(beef|steak|sirloin)\b/i,
  pork: /\b(pork|ham|bacon)\b/i,
  fish: /\b(fish|salmon|tuna|cod|tilapia|trout|mackerel|sardines?|haddock|pollock)\b/i,
  seafood: /\b(shrimps?|prawns?|crabs?|lobsters?|mussels?|scallops?|squid|crustaceans)\b/i,
  eggs: /\beggs?\b/i,
  dairy: /\b(yog(h)?urt|cheese|milk|skyr|quark|kefir)\b/i,
  tofu: /\b(tofu|tempeh|edamame|soy)\b/i,
  legumes: /\b(beans?|lentils?|chickpeas?|hummus)\b/i,
};

export interface PlannerBudget {
  amount: number;
  per: 'day' | 'week';
}

export interface MealPlannerPrefs {
  /** Food budget, in `currency`. Null = no budget. */
  budget: PlannerBudget | null;
  /** ISO 4217 code (EUR, GBP, USD…) used for prices and the budget. Null = not chosen yet. */
  currency: string | null;
  /** Main meals a day: 1 = dinner, 2 = lunch and dinner, 3 = breakfast, lunch and dinner. */
  mealsPerDay: number;
  /** Snacks a day (0–3), all in the Snacks slot. */
  snacks: number;
  skill: CookingSkill | null;
  /** Longest prep + cook time per meal in minutes. Null = no limit. */
  maxMinutes: number | null;
  /** ISO weekdays (0 = Monday … 6 = Sunday) the person batch-cooks lunches on. */
  batchPrepDays: number[];
  /** Other ingredients to leave out (allergens beyond the profile list, restrictions). */
  excludeWords: string[];
  /** Foods the person doesn't like. Left out the same way as exclusions. */
  dislikes: string[];
  proteins: ProteinPref[];
  /** How many people the plan's grocery list feeds. */
  people: number;
  /** Also build meals from a short list of Forge's built-in foods (USDA values). */
  useBasicFoods: boolean;
  /** Cook dinner once and eat it again for lunch the next day (or batch-cook on batch days). */
  leftovers: boolean;
}

export const MAX_PEOPLE = 12;
export const MAX_SNACKS = 3;

export const DEFAULT_PLANNER_PREFS: MealPlannerPrefs = {
  budget: null,
  currency: null,
  mealsPerDay: 3,
  snacks: 1,
  skill: null,
  maxMinutes: null,
  batchPrepDays: [],
  excludeWords: [],
  dislikes: [],
  proteins: [],
  people: 1,
  useBasicFoods: false,
  leftovers: false,
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number.NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

/** Cleans a list of words the person typed: trimmed, lower case, no duplicates, at most 40. */
export function cleanWords(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const w of v) {
    if (typeof w !== 'string') continue;
    const t = w.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 40);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= 40) break;
  }
  return out;
}

/** "nuts, coriander; mushrooms" → ["nuts", "coriander", "mushrooms"]. */
export const splitWords = (text: string): string[] => cleanWords(text.split(/[,;\n]+/));

export function isCurrencyCode(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Z]{3}$/.test(v);
}

/** Parses `preferences.meal_planner_json` defensively. Unknown keys are ignored. */
export function parsePlannerPrefs(raw: unknown): MealPlannerPrefs {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      v = null;
    }
  }
  if (!isObj(v)) return { ...DEFAULT_PLANNER_PREFS };
  const d = DEFAULT_PLANNER_PREFS;
  const b = isObj(v.budget) ? v.budget : null;
  const budgetAmount = b && typeof b.amount === 'number' && Number.isFinite(b.amount) && b.amount > 0 && b.amount <= 1_000_000 ? Math.round(b.amount * 100) / 100 : null;
  const maxMinutes = typeof v.maxMinutes === 'number' && Number.isFinite(v.maxMinutes) && v.maxMinutes > 0 ? Math.min(600, Math.round(v.maxMinutes)) : null;
  return {
    budget: budgetAmount != null ? { amount: budgetAmount, per: b?.per === 'week' ? 'week' : 'day' } : null,
    currency: isCurrencyCode(v.currency) ? v.currency : null,
    mealsPerDay: int(v.mealsPerDay, 1, 3, d.mealsPerDay),
    snacks: int(v.snacks, 0, MAX_SNACKS, d.snacks),
    skill: (SKILLS as readonly unknown[]).includes(v.skill) ? (v.skill as CookingSkill) : null,
    maxMinutes,
    batchPrepDays: Array.isArray(v.batchPrepDays) ? [...new Set(v.batchPrepDays.filter((x): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 6))].sort((a, b2) => a - b2) : [],
    excludeWords: cleanWords(v.excludeWords),
    dislikes: cleanWords(v.dislikes),
    proteins: Array.isArray(v.proteins) ? [...new Set(v.proteins.filter((p): p is ProteinPref => (PROTEIN_PREFS as readonly unknown[]).includes(p)))] : [],
    people: int(v.people, 1, MAX_PEOPLE, d.people),
    useBasicFoods: v.useBasicFoods === true,
    leftovers: v.leftovers === true,
  };
}

/** Main-meal and snack slots for a day, in eating order. Snacks repeat the snack slot. */
export function plannerSlots(p: Pick<MealPlannerPrefs, 'mealsPerDay' | 'snacks'>): ('breakfast' | 'lunch' | 'dinner' | 'snack')[] {
  const mains: ('breakfast' | 'lunch' | 'dinner')[] = p.mealsPerDay <= 1 ? ['dinner'] : p.mealsPerDay === 2 ? ['lunch', 'dinner'] : ['breakfast', 'lunch', 'dinner'];
  return [...mains, ...Array.from({ length: Math.max(0, Math.min(MAX_SNACKS, p.snacks)) }, () => 'snack' as const)];
}

/** Budget for one day (a weekly budget is spread evenly over 7 days). */
export function dailyBudget(b: PlannerBudget | null): number | null {
  if (!b) return null;
  return b.per === 'week' ? b.amount / 7 : b.amount;
}

// ───────────────────────── Currency ─────────────────────────

/** Currencies offered first in the picker (any valid ISO code is accepted). */
export const COMMON_CURRENCIES = ['EUR', 'USD', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'JPY', 'INR', 'ZAR'] as const;

const EURO_REGIONS = new Set(['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK']);
const REGION_CURRENCY: Record<string, string> = {
  US: 'USD',
  GB: 'GBP',
  CA: 'CAD',
  AU: 'AUD',
  NZ: 'NZD',
  CH: 'CHF',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  PL: 'PLN',
  JP: 'JPY',
  IN: 'INR',
  ZA: 'ZAR',
};

/**
 * A suggested currency for a locale tag ("en-GB" → GBP, "de-DE" → EUR). Only a starting
 * point for the picker: the person confirms it, and nothing is priced until they enter prices.
 */
export function currencyForLocale(locale: string | null | undefined): string | null {
  const m = /[-_]([A-Za-z]{2})\b/.exec(locale ?? '');
  if (!m) return null;
  const region = m[1].toUpperCase();
  if (EURO_REGIONS.has(region)) return 'EUR';
  return REGION_CURRENCY[region] ?? null;
}

/** "€3.49", "£12.00", "3.49 SEK". Without a currency: the plain number with two decimals. */
export function formatMoney(amount: number, currency: string | null | undefined, locale?: string): string {
  const n = Number.isFinite(amount) ? amount : 0;
  if (currency && isCurrencyCode(currency)) {
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(n);
    } catch {
      return `${n.toFixed(2)} ${currency}`;
    }
  }
  return n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** The currency's symbol alone ("€"), or its code when the platform has no narrow symbol. */
export function currencySymbol(currency: string | null | undefined, locale?: string): string {
  if (!currency || !isCurrencyCode(currency)) return '';
  try {
    const part = new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency');
    return part?.value ?? currency;
  } catch {
    return currency;
  }
}
