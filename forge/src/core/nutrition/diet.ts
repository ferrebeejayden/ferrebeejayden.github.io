/**
 * Dietary-preference checks for foods and recipes. These are name- and category-based
 * heuristics, so the UI says "check the label": a food can be flagged by mistake, and a
 * packaged food can contain things its name doesn't mention.
 */
import type { FoodCategory } from '../types';

export interface DietFood {
  name: string;
  category?: FoodCategory | string | null;
  /** Carbohydrate grams per 100 g (used by low-carb). */
  carbs?: number | null;
}

interface Rule {
  categories?: FoodCategory[];
  words?: RegExp;
  /** Words that look like a match but aren't (e.g. "almond milk" for dairy-free). */
  except?: RegExp;
  maxCarbsPer100?: number;
}

const MEAT =
  /\b(beef|pork|ham|bacon|chicken|turkey|lamb|mutton|veal|venison|duck|goose|sausage|salami|pepperoni|chorizo|prosciutto|pastrami|meat(ball|loaf)?s?|steak|burger|hot ?dog|gelatin|lard|bone broth|liver|bison|rabbit)\b/i;
const FISH = /\b(fish|tuna|salmon|cod|tilapia|trout|sardines?|anchov(y|ies)|mackerel|halibut|herring|shrimp|prawns?|crab|lobster|clams?|oysters?|mussels?|scallops?|squid|calamari|octopus|caviar|roe|surimi)\b/i;
const SHELLFISH = /\b(shrimp|prawns?|crab|lobster|clams?|oysters?|mussels?|scallops?|squid|calamari|octopus|crayfish)\b/i;
const PORK = /\b(pork|ham|bacon|lard|prosciutto|pepperoni|salami|chorizo|pancetta|gelatin)\b/i;
const ALCOHOL = /\b(beer|wine|vodka|whiske?y|rum|gin|tequila|liqueur|liquor|brandy|sake|cider|alcoholic)\b/i;
const DAIRY = /\b(milk|cheese|butter|yog(h)?urt|cream|whey|casein|ghee|kefir|custard|ice cream|paneer|ricotta|mozzarella|parmesan|cheddar|feta|brie)\b/i;
const NOT_DAIRY = /\b(almond|soy|soya|oat|coconut|rice|cashew|hemp|pea) (milk|yog(h)?urt|cream)\b|\b(peanut|almond|cashew|nut|seed|cocoa|apple|shea) butter\b|\bcream of tartar\b|\bdairy[- ]free\b|\bvegan\b/i;
const EGG = /\b(eggs?|mayonnaise|mayo|meringue|omelet(te)?)\b/i;
const NOT_EGG = /\begg ?plant\b|\begg[- ]free\b|\bvegan mayo/i;
const GLUTEN =
  /\b(wheat|bread|pasta|spaghetti|macaroni|penne|lasagn[ae]|noodles?|barley|rye|couscous|bulgu?r|semolina|farro|spelt|seitan|flour|crackers?|bagels?|croissants?|muffins?|pizza|pretzels?|biscuits?|cakes?|cookies?|pastr(y|ies)|tortillas?|pita|beer|breadcrumbs?|soy sauce)\b/i;
const NOT_GLUTEN = /\bgluten[- ]free\b|\b(rice|corn|almond|coconut|chickpea|buckwheat|tapioca|potato|oat) (flour|noodles?|pasta|tortillas?|crackers?)\b|\bcorn tortillas?\b/i;

/** Keys match the options offered in onboarding and Profile. */
export const DIET_RULES: Record<string, Rule[]> = {
  Vegetarian: [{ categories: ['meat_poultry', 'fish_seafood'] }, { words: MEAT }, { words: FISH }],
  Vegan: [{ categories: ['meat_poultry', 'fish_seafood', 'eggs', 'dairy'] }, { words: MEAT }, { words: FISH }, { words: DAIRY, except: NOT_DAIRY }, { words: EGG, except: NOT_EGG }, { words: /\bhoney\b/i }],
  Pescatarian: [{ categories: ['meat_poultry'] }, { words: MEAT }],
  'Keto / low carb': [{ maxCarbsPer100: 15 }],
  Halal: [{ words: PORK }, { words: ALCOHOL }],
  Kosher: [{ words: PORK }, { words: SHELLFISH }],
  'Dairy-free': [{ categories: ['dairy'] }, { words: DAIRY, except: NOT_DAIRY }],
  'Gluten-free': [{ words: GLUTEN, except: NOT_GLUTEN }],
};

/** The user's diets that we can check (drops "No preference" and unknown values). */
export const checkableDiets = (prefs: string[]): string[] => prefs.filter((d) => d in DIET_RULES);

function breaks(food: DietFood, rule: Rule): boolean {
  if (rule.categories && food.category && rule.categories.includes(food.category as FoodCategory)) {
    // Category says dairy/eggs, but the name says it's a plant alternative.
    if (rule.categories.includes('dairy') && food.category === 'dairy' && NOT_DAIRY.test(food.name)) return false;
    return true;
  }
  if (rule.words && rule.words.test(food.name)) return !(rule.except && rule.except.test(food.name));
  if (rule.maxCarbsPer100 != null && food.carbs != null) return food.carbs > rule.maxCarbsPer100 && food.category !== 'vegetables';
  return false;
}

/** Diets (from `diets`) this food likely doesn't fit. Empty when it fits all of them. */
export function dietConflicts(food: DietFood, diets: string[]): string[] {
  return checkableDiets(diets).filter((d) => DIET_RULES[d].some((r) => breaks(food, r)));
}

/** Conflicts for a dish made of several foods (a recipe or a meal): the union over its parts. */
export function dishConflicts(parts: DietFood[], diets: string[]): string[] {
  const out = new Set<string>();
  for (const p of parts) for (const d of dietConflicts(p, diets)) out.add(d);
  return checkableDiets(diets).filter((d) => out.has(d));
}

export function conflictLabel(conflicts: string[]): string {
  return conflicts.length ? `May not fit: ${conflicts.join(', ')}` : '';
}
