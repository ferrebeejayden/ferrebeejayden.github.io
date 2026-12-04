/**
 * Dietary-preference and allergy checks for foods, recipes and meals.
 *
 * Two kinds of evidence, always kept apart in the UI:
 *  - verified: the product's own data (Open Food Facts allergen tags, ingredient list,
 *    ingredient analysis) or tags the user set on their own food / recipe;
 *  - guess: words in the name, or the food's category. Uncertain both ways — a food can
 *    be flagged by mistake, and a packaged food can contain things its name doesn't say.
 *
 * Nothing here ever says a food is safe or fits a diet: no finding only means nothing was
 * found. Allergies only ever produce warnings.
 */
import type { FoodCategory } from '../types';

export const INGREDIENT_GROUPS = ['meat', 'pork', 'fish', 'shellfish', 'milk', 'eggs', 'honey', 'gluten', 'wheat', 'peanuts', 'tree_nuts', 'soy', 'sesame', 'alcohol'] as const;
export type IngredientGroup = (typeof INGREDIENT_GROUPS)[number];

export const GROUP_LABELS: Record<IngredientGroup, string> = {
  meat: 'meat',
  pork: 'pork',
  fish: 'fish',
  shellfish: 'shellfish',
  milk: 'milk',
  eggs: 'eggs',
  honey: 'honey',
  gluten: 'gluten',
  wheat: 'wheat',
  peanuts: 'peanuts',
  tree_nuts: 'tree nuts',
  soy: 'soy',
  sesame: 'sesame',
  alcohol: 'alcohol',
};

/** Groups a user can tag on their own foods and recipes (pork/wheat are covered by meat/gluten words too). */
export const TAGGABLE_GROUPS: IngredientGroup[] = ['meat', 'pork', 'fish', 'shellfish', 'milk', 'eggs', 'honey', 'gluten', 'peanuts', 'tree_nuts', 'soy', 'sesame', 'alcohol'];

/** Verified facts stored on a food (foods.diet_json). */
export interface FoodFacts {
  /** 'off' = the product's data on Open Food Facts; 'fdc' = its USDA FoodData Central label data; 'user' = tags the user set on their own food. */
  source: 'off' | 'fdc' | 'user';
  /** Declared allergens (OFF allergens_tags) or the user's "contains" tags. */
  contains: IngredientGroup[];
  /** "May contain" / traces (OFF traces_tags). */
  traces?: IngredientGroup[];
  /** The product's ingredient list, as published. */
  ingredients?: string | null;
  /** Open Food Facts ingredient analysis. */
  analysis?: ('non_vegan' | 'non_vegetarian')[];
}

export interface DietFood {
  name: string;
  category?: FoodCategory | string | null;
  /** Carbohydrate grams per 100 g (used by low-carb). */
  carbs?: number | null;
  facts?: FoodFacts | null;
}

/** Diet → ingredient groups it excludes. Keys match the options offered in onboarding and Profile. */
export const DIET_GROUPS: Record<string, IngredientGroup[]> = {
  Vegetarian: ['meat', 'pork', 'fish', 'shellfish'],
  Vegan: ['meat', 'pork', 'fish', 'shellfish', 'milk', 'eggs', 'honey'],
  Pescatarian: ['meat', 'pork'],
  'Keto / low carb': [],
  Halal: ['pork', 'alcohol'],
  Kosher: ['pork', 'shellfish'],
  'Dairy-free': ['milk'],
  'Gluten-free': ['gluten'],
};
const LOW_CARB = 'Keto / low carb';
const LOW_CARB_MAX_PER_100 = 15;

/** Allergy (Profile option) → ingredient groups. */
export const ALLERGY_GROUPS: Record<string, IngredientGroup[]> = {
  Peanuts: ['peanuts'],
  'Tree nuts': ['tree_nuts'],
  Milk: ['milk'],
  Eggs: ['eggs'],
  Wheat: ['wheat', 'gluten'],
  Soy: ['soy'],
  Fish: ['fish'],
  Shellfish: ['shellfish'],
  Sesame: ['sesame'],
};

/** The user's diets that we can check (drops "No preference" and unknown values). */
export const checkableDiets = (prefs: readonly string[]): string[] => prefs.filter((d) => d in DIET_GROUPS);
export const checkableAllergies = (list: readonly string[]): string[] => list.filter((a) => a in ALLERGY_GROUPS);

// ───────────────────────── Word lists ─────────────────────────

interface Matcher {
  words: RegExp;
  /** Phrases removed before matching (e.g. "almond milk" for milk, "peanut butter" for butter). */
  except?: RegExp;
  /** A qualifier that describes the whole food ("dairy-free", "vegan"): no guess at all. */
  none?: RegExp;
}

const MEAT =
  /\b(beef|pork|ham|bacon|chicken|turkey|lamb|mutton|veal|venison|duck|goose|sausages?|salami|pepperoni|chorizo|prosciutto|pastrami|pancetta|meat(ball|loaf)?s?|steaks?|burgers?|hot ?dogs?|gelatine?|lard|tallow|bone broth|liver|bison|rabbit|anchovy paste)\b/i;
const NOT_MEAT =
  /\b(plant[- ]based|meat[- ]free|meatless|vegan|vegetarian|veggie|soy|tofu|bean|impossible|beyond)\s+(burgers?|sausages?|meat(balls?)?|mince|nuggets?|hot ?dogs?)\b|\b(meat[- ]free|meatless|vegan|vegetarian)\b|\bmushroom (burger|steak)s?\b|\bcauliflower steaks?\b|\bnutmeat\b/i;
const PORK = /\b(pork|ham|bacon|lard|prosciutto|pepperoni|salami|chorizo|pancetta|gelatine?)\b/i;
const NOT_PORK = /\b(turkey|beef|chicken|vegan|vegetarian|plant[- ]based|veggie) (ham|bacon|pepperoni|salami|chorizo)\b|\b(agar|vegan|plant[- ]based) gelatine?\b|\bhamburgers?\b|\bgraham\b/i;
const FISH = /\b(fish|tuna|salmon|cod|tilapia|trout|sardines?|anchov(y|ies)|mackerel|halibut|herring|pollock|haddock|bass|catfish|snapper|swordfish|caviar|roe|surimi|bonito|dashi|worcestershire)\b/i;
const NOT_FISH = /\b(vegan|plant[- ]based|fish[- ]free) (fish|tuna|salmon)\b|\bfish[- ]free\b/i;
const SHELLFISH = /\b(shrimps?|prawns?|crabs?|lobsters?|clams?|oysters?|mussels?|scallops?|squid|calamari|octopus|crayfish|crawfish|langoustines?|krill)\b/i;
const NOT_SHELLFISH = /\b(vegan|plant[- ]based) (shrimp|prawns?|crab)\b|\bcrab ?apples?\b|\boyster mushrooms?\b/i;
const ALCOHOL = /\b(beer|wine|vodka|whiske?y|rum|gin|tequila|liqueur|liquor|brandy|sake|mirin|cider|alcoholic|alcohol|ale|lager|stout|bourbon|cognac|sherry|port wine|champagne|prosecco)\b/i;
const NOT_ALCOHOL =
  /\b(non[- ]?alcoholic|alcohol[- ]free|0(\.0)?\s?% (alcohol|abv))\b|\b(wine|cider|rice wine|sherry) vinegar\b|\bapple cider\b|\bginger ale\b|\bginger\b|\broot beer\b|\bsugar alcohols?\b|\brum extract\b/i;
const DAIRY = /\b(milk|cheeses?|butter|yog(h)?urts?|cream|whey|casein(ate)?|ghee|kefir|custard|ice cream|paneer|ricotta|mozzarella|parmesan|cheddar|feta|brie|lactose|buttermilk|skyr|quark)\b/i;
const NOT_DAIRY =
  /\b(almond|soy|soya|oat|coconut|rice|cashew|hemp|pea|macadamia|plant[- ]based|vegan)\s+(milk|yog(h)?urts?|cream|cheeses?|butter|drink)\b|\b(peanut|almond|cashew|nut|seed|cocoa|apple|shea|sunflower|coconut) butter\b|\bcream of tartar\b|\b(dairy|milk|lactose)[- ]free\b|\bvegan\b|\bbutternut\b|\bbutter beans?\b|\bcream crackers?\b|\bmilk thistle\b/i;
const EGG = /\b(eggs?|egg whites?|egg yolks?|mayonnaise|mayo|meringue|omelet(te)?|albumen|frittata|quiche)\b/i;
const NOT_EGG = /\begg ?plants?\b|\begg[- ]free\b|\bvegan (mayo|mayonnaise|egg)\b|\begg noodles? \(egg[- ]free\)/i;
const HONEY = /\bhoney(comb)?\b/i;
const NOT_HONEY = /\bhoney ?dew\b|\bhoney[- ]free\b/i;
const GLUTEN =
  /\b(wheat|bread|pasta|spaghetti|macaroni|penne|lasagn[ae]|noodles?|barley|malt|rye|couscous|bulgu?r|semolina|farro|spelt|seitan|flour|crackers?|bagels?|croissants?|muffins?|pizza|pretzels?|biscuits?|cakes?|cookies?|pastr(y|ies)|tortillas?|pita|beer|breadcrumbs?|soy sauce|durum|kamut|triticale)\b/i;
const NOT_GLUTEN =
  /\bgluten[- ]free\b|\b(rice|corn|almond|coconut|chickpea|buckwheat|tapioca|potato|oat|cassava|soy|soya|pea|lentil|bean|glass) (flour|noodles?|pasta|tortillas?|crackers?|bread|cakes?)\b|\bcorn tortillas?\b|\brice cakes?\b|\bshirataki\b|\bbuckwheat\b|\bcrab ?cakes?\b|\bfish ?cakes?\b|\bpotato cakes?\b/i;
const WHEAT =
  /\b(wheat|bread|pasta|spaghetti|macaroni|penne|lasagn[ae]|noodles?|couscous|bulgu?r|semolina|farro|spelt|seitan|flour|crackers?|bagels?|croissants?|muffins?|pizza|pretzels?|biscuits?|cakes?|cookies?|pastr(y|ies)|tortillas?|pita|breadcrumbs?|soy sauce|durum|kamut)\b/i;
const PEANUT = /\b(peanuts?|groundnuts?|arachis)\b/i;
const NOT_PEANUT = /\bpeanut[- ]free\b/i;
const TREE_NUT = /\b(almonds?|cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|filberts?|macadamias?|brazil ?nuts?|pine ?nuts?|chestnuts?|praline|marzipan|nutella|frangipane|nuts?)\b/i;
const NOT_TREE_NUT = /\bwater chestnuts?\b|\b(tree[- ]?)?nut[- ]free\b|\bdough ?nuts?\b|\bnut ?meg\b/i;
const SOY = /\b(soy|soya|soybeans?|tofu|tempeh|edamame|miso|tamari|natto|soy lecithin)\b/i;
const NOT_SOY = /\bsoy[- ]free\b/i;
const SESAME = /\b(sesame|tahini|halva|halwa|hummus|houmous|gomasio)\b/i;
const NOT_SESAME = /\bsesame[- ]free\b/i;

const PLANT = '|\\bvegan\\b|\\bplant[- ]based\\b';
const MATCHERS: Record<IngredientGroup, Matcher> = {
  meat: { words: MEAT, except: NOT_MEAT, none: new RegExp(`\\b(meat[- ]free|meatless|vegetarian)\\b${PLANT}`, 'i') },
  pork: { words: PORK, except: NOT_PORK, none: new RegExp(`\\b(pork[- ]free|meat[- ]free|meatless|vegetarian)\\b${PLANT}`, 'i') },
  fish: { words: FISH, except: NOT_FISH, none: new RegExp(`\\bfish[- ]free\\b${PLANT}`, 'i') },
  shellfish: { words: SHELLFISH, except: NOT_SHELLFISH, none: new RegExp(`\\bshellfish[- ]free\\b${PLANT}`, 'i') },
  milk: { words: DAIRY, except: NOT_DAIRY, none: new RegExp(`\\b(dairy|milk|lactose)[- ]free\\b${PLANT}`, 'i') },
  eggs: { words: EGG, except: NOT_EGG, none: new RegExp(`\\begg[- ]free\\b${PLANT}`, 'i') },
  honey: { words: HONEY, except: NOT_HONEY },
  gluten: { words: GLUTEN, except: NOT_GLUTEN, none: /\bgluten[- ]free\b/i },
  wheat: { words: WHEAT, except: NOT_GLUTEN, none: /\bwheat[- ]free\b/i },
  peanuts: { words: PEANUT, except: NOT_PEANUT },
  tree_nuts: { words: TREE_NUT, except: NOT_TREE_NUT },
  soy: { words: SOY, except: NOT_SOY },
  sesame: { words: SESAME, except: NOT_SESAME },
  alcohol: { words: ALCOHOL, except: NOT_ALCOHOL },
};

const globalOf = (r: RegExp) => new RegExp(r.source, r.flags.includes('g') ? r.flags : r.flags + 'g');

function mentions(text: string, g: IngredientGroup, opts: { qualifiers?: boolean } = {}): boolean {
  const m = MATCHERS[g];
  if (opts.qualifiers !== false && m.none?.test(text)) return false;
  const t = m.except ? text.replace(globalOf(m.except), ' ') : text;
  return m.words.test(t);
}

/** Ingredient groups named in a text (a food name or an ingredient list). */
export function groupsInText(text: string | null | undefined, opts: { qualifiers?: boolean } = {}): IngredientGroup[] {
  if (!text) return [];
  const out = INGREDIENT_GROUPS.filter((g) => mentions(text, g, opts));
  // Pork is meat; shellfish isn't fish for allergy purposes but both break vegetarian.
  if (out.includes('pork') && !out.includes('meat')) out.unshift('meat');
  return out;
}

function categoryGroups(food: DietFood): IngredientGroup[] {
  switch (food.category) {
    case 'meat_poultry':
      return NOT_MEAT.test(food.name) ? [] : ['meat'];
    case 'fish_seafood':
      return mentions(food.name, 'shellfish') ? ['shellfish'] : ['fish'];
    case 'dairy':
      return NOT_DAIRY.test(food.name) ? [] : ['milk'];
    case 'eggs':
      return NOT_EGG.test(food.name) ? [] : ['eggs'];
    default:
      return [];
  }
}

// ───────────────────────── Findings ─────────────────────────

export type Evidence = 'verified' | 'traces' | 'guess' | 'nutrients';

export interface DietFinding {
  group: IngredientGroup | 'animal' | 'carbs';
  evidence: Evidence;
  /** e.g. "Contains milk (from the product's ingredients)". */
  text: string;
  /** The user's diets and allergies it concerns, e.g. ["Vegan", "Dairy-free", "Milk allergy"]. */
  concerns: string[];
}

export interface DietPrefs {
  diets?: readonly string[];
  allergies?: readonly string[];
}

const label = (g: IngredientGroup) => GROUP_LABELS[g];

function concernsFor(g: IngredientGroup, diets: string[], allergies: string[]): string[] {
  const out = diets.filter((d) => DIET_GROUPS[d].includes(g));
  for (const a of allergies) if (ALLERGY_GROUPS[a].includes(g)) out.push(`${a} allergy`);
  return out;
}

/** Where a verified group came from, for the copy in brackets. */
type VerifiedSource = 'allergens' | 'ingredients' | 'user' | 'recipe_tags';
const SOURCE_TEXT: Record<VerifiedSource, string> = {
  allergens: 'from the product’s allergen info',
  ingredients: 'from the product’s ingredients',
  user: 'you tagged this food',
  recipe_tags: 'you tagged this recipe',
};

interface Collected {
  verified: Map<IngredientGroup, string>;
  traces: Set<IngredientGroup>;
  guesses: Map<IngredientGroup, string>;
  analysis: Set<'non_vegan' | 'non_vegetarian'>;
}

const newCollected = (): Collected => ({ verified: new Map(), traces: new Set(), guesses: new Map(), analysis: new Set() });

function collectFood(food: DietFood, into: Collected, opts: { ingredientName?: string; skipNameGuess?: boolean } = {}): void {
  const f = food.facts;
  const via = opts.ingredientName ? ` — in “${opts.ingredientName}”` : '';
  if (f) {
    const src: VerifiedSource = f.source === 'user' ? 'user' : 'allergens';
    for (const g of f.contains) if (!into.verified.has(g)) into.verified.set(g, `${SOURCE_TEXT[src]}${via}`);
    if (f.contains.includes('pork') && !into.verified.has('meat')) into.verified.set('meat', `${SOURCE_TEXT[src]}${via}`);
    for (const g of groupsInText(f.ingredients, { qualifiers: false })) if (!into.verified.has(g)) into.verified.set(g, `${SOURCE_TEXT.ingredients}${via}`);
    for (const g of f.traces ?? []) into.traces.add(g);
    for (const a of f.analysis ?? []) into.analysis.add(a);
  }
  // The user described their own food, so its name isn't second-guessed.
  if (f?.source === 'user' || opts.skipNameGuess) return;
  for (const g of groupsInText(food.name))
    if (!into.guesses.has(g)) into.guesses.set(g, opts.ingredientName ? `guess from the ingredient “${opts.ingredientName}” — check the label` : 'guess from the name — check the label');
  for (const g of categoryGroups(food))
    if (!into.guesses.has(g)) into.guesses.set(g, opts.ingredientName ? `guess from the category of “${opts.ingredientName}” — check the label` : 'guess from its food category — check the label');
}

function toFindings(c: Collected, prefs: DietPrefs, carbsPer100: number | null | undefined, category?: string | null): DietFinding[] {
  const diets = checkableDiets(prefs.diets ?? []);
  const allergies = checkableAllergies(prefs.allergies ?? []);
  const out: DietFinding[] = [];
  const seen = new Set<IngredientGroup>();
  // Every diet that excludes meat also excludes pork, so "pork" makes a "meat" line redundant.
  for (const [g, why] of c.verified) {
    seen.add(g);
    if (g === 'meat' && c.verified.has('pork')) continue;
    const concerns = concernsFor(g, diets, allergies);
    if (concerns.length) out.push({ group: g, evidence: 'verified', text: `Contains ${label(g)} (${why})`, concerns });
  }
  const notVegan = c.analysis.has('non_vegan') || c.analysis.has('non_vegetarian');
  if (diets.includes('Vegan') && notVegan && !out.some((f) => f.evidence === 'verified' && f.concerns.includes('Vegan'))) {
    out.push({ group: 'animal', evidence: 'verified', text: 'Not vegan, according to Open Food Facts’ ingredient analysis', concerns: ['Vegan'] });
  }
  if (diets.includes('Vegetarian') && c.analysis.has('non_vegetarian') && !out.some((f) => f.evidence === 'verified' && f.concerns.includes('Vegetarian'))) {
    out.push({ group: 'animal', evidence: 'verified', text: 'Not vegetarian, according to Open Food Facts’ ingredient analysis', concerns: ['Vegetarian'] });
  }
  for (const g of c.traces) {
    if (seen.has(g)) continue;
    const concerns = concernsFor(g, diets, allergies);
    if (concerns.length) out.push({ group: g, evidence: 'traces', text: `May contain traces of ${label(g)} (from the product’s label info)`, concerns });
    seen.add(g);
  }
  for (const [g, why] of c.guesses) {
    if (seen.has(g)) continue;
    if (g === 'meat' && (seen.has('pork') || c.guesses.has('pork'))) continue;
    const concerns = concernsFor(g, diets, allergies);
    if (concerns.length) out.push({ group: g, evidence: 'guess', text: `Might contain ${label(g)} (${why})`, concerns });
  }
  if (diets.includes(LOW_CARB) && carbsPer100 != null && carbsPer100 > LOW_CARB_MAX_PER_100 && category !== 'vegetables') {
    out.push({ group: 'carbs', evidence: 'nutrients', text: `High in carbs: ${Math.round(carbsPer100)} g per 100 g (from its nutrition values)`, concerns: [LOW_CARB] });
  }
  const rank: Record<Evidence, number> = { verified: 0, traces: 1, nutrients: 2, guess: 3 };
  return out.sort((a, b) => rank[a.evidence] - rank[b.evidence]);
}

/** What the food's data or name says about the user's diets and allergies. Empty = nothing found (not "safe"). */
export function foodFindings(food: DietFood, prefs: DietPrefs): DietFinding[] {
  if (!checkableDiets(prefs.diets ?? []).length && !checkableAllergies(prefs.allergies ?? []).length) return [];
  const c = newCollected();
  collectFood(food, c);
  return toFindings(c, prefs, food.carbs, food.category);
}

export interface DishPart extends DietFood {
  /** Shown in "— in “…”"; defaults to the name. */
  label?: string;
}

/**
 * Findings for a dish made of several foods (a recipe or a meal): everything its parts'
 * data and names say, plus tags the user set on the dish. Tags add verified findings and
 * replace guesses from the dish's own name, never the ingredients'.
 */
export function dishFindings(parts: readonly DishPart[], prefs: DietPrefs, dish?: { name: string; tags?: IngredientGroup[] | null; carbsPer100?: number | null }): DietFinding[] {
  if (!checkableDiets(prefs.diets ?? []).length && !checkableAllergies(prefs.allergies ?? []).length) return [];
  const c = newCollected();
  if (dish?.tags) for (const g of dish.tags) if (!c.verified.has(g)) c.verified.set(g, SOURCE_TEXT.recipe_tags);
  for (const p of parts) collectFood(p, c, { ingredientName: p.label ?? p.name });
  if (dish && !dish.tags) collectFood({ name: dish.name }, c);
  return toFindings(c, prefs, dish?.carbsPer100 ?? null);
}

/** Diets (from `diets`) this food likely doesn't fit, from any evidence. */
export function dietConflicts(food: DietFood, diets: string[]): string[] {
  const f = foodFindings(food, { diets });
  return checkableDiets(diets).filter((d) => f.some((x) => x.concerns.includes(d)));
}

/** Conflicts for a dish made of several foods (a recipe or a meal): the union over its parts. */
export function dishConflicts(parts: DietFood[], diets: string[]): string[] {
  const out = new Set<string>();
  for (const p of parts) for (const d of dietConflicts(p, diets)) out.add(d);
  return checkableDiets(diets).filter((d) => out.has(d));
}

/** One short line for list rows: "Contains milk · might contain meat (guess)". */
export function findingsSummary(findings: readonly DietFinding[]): string {
  if (!findings.length) return '';
  const verified = findings.filter((f) => f.evidence === 'verified' && f.group !== 'animal').map((f) => label(f.group as IngredientGroup));
  const notVegan = findings.find((f) => f.group === 'animal');
  const traces = findings.filter((f) => f.evidence === 'traces').map((f) => label(f.group as IngredientGroup));
  const guesses = findings.filter((f) => f.evidence === 'guess').map((f) => label(f.group as IngredientGroup));
  const carbs = findings.find((f) => f.group === 'carbs');
  const parts: string[] = [];
  if (verified.length) parts.push(`Contains ${verified.join(', ')}`);
  if (notVegan) parts.push(notVegan.concerns.includes('Vegetarian') ? 'Not vegetarian' : 'Not vegan');
  if (traces.length) parts.push(`may contain ${traces.join(', ')}`);
  if (carbs) parts.push('high carb');
  if (guesses.length) parts.push(`might contain ${guesses.join(', ')} (guess)`);
  const s = parts.join(' · ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Whether any finding is about one of the user's allergies. */
export const hasAllergyFinding = (findings: readonly DietFinding[]) => findings.some((f) => f.concerns.some((c) => c.endsWith(' allergy')));

/** Short label for a plan row (kept for callers that only know conflicting diets). */
export function conflictLabel(conflicts: string[]): string {
  return conflicts.length ? `May not fit: ${conflicts.join(', ')}` : '';
}

// ───────────────────────── Open Food Facts ─────────────────────────

const OFF_ALLERGENS: Record<string, IngredientGroup> = {
  milk: 'milk',
  gluten: 'gluten',
  wheat: 'wheat',
  nuts: 'tree_nuts',
  peanuts: 'peanuts',
  soybeans: 'soy',
  soy: 'soy',
  eggs: 'eggs',
  fish: 'fish',
  crustaceans: 'shellfish',
  molluscs: 'shellfish',
  'sesame-seeds': 'sesame',
  sesame: 'sesame',
};

function offTags(v: unknown): IngredientGroup[] | null {
  if (!Array.isArray(v)) return null;
  const out = new Set<IngredientGroup>();
  for (const t of v) {
    if (typeof t !== 'string') continue;
    const key = t.replace(/^[a-z]{2}:/, '').toLowerCase();
    const g = OFF_ALLERGENS[key];
    if (g) out.add(g);
  }
  return [...out];
}

/**
 * Verified facts from an Open Food Facts product (allergens_tags, traces_tags,
 * ingredients_text, ingredients_analysis_tags). Null when the product has none of them.
 */
export function factsFromOffProduct(p: Record<string, unknown>): FoodFacts | null {
  const allergens = offTags(p.allergens_tags);
  const traces = offTags(p.traces_tags);
  const ingredientsRaw = typeof p.ingredients_text_en === 'string' && p.ingredients_text_en.trim() ? p.ingredients_text_en : p.ingredients_text;
  const ingredients = typeof ingredientsRaw === 'string' && ingredientsRaw.trim() ? ingredientsRaw.trim().replace(/\s+/g, ' ').slice(0, 4000) : null;
  const analysisTags = Array.isArray(p.ingredients_analysis_tags) ? p.ingredients_analysis_tags.filter((t): t is string => typeof t === 'string') : [];
  const analysis: ('non_vegan' | 'non_vegetarian')[] = [];
  if (analysisTags.includes('en:non-vegan')) analysis.push('non_vegan');
  if (analysisTags.includes('en:non-vegetarian')) analysis.push('non_vegetarian');
  if (allergens == null && traces == null && !ingredients && !analysis.length) return null;
  const facts: FoodFacts = { source: 'off', contains: allergens ?? [] };
  if (traces?.length) facts.traces = traces;
  if (ingredients) facts.ingredients = ingredients;
  if (analysis.length) facts.analysis = analysis;
  return facts;
}

/** Parses foods.diet_json defensively (unknown groups dropped). */
export function parseFacts(raw: string | null | undefined): FoodFacts | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<FoodFacts> | null;
    if (!v || (v.source !== 'off' && v.source !== 'fdc' && v.source !== 'user')) return null;
    const groups = (x: unknown) => (Array.isArray(x) ? x.filter((g): g is IngredientGroup => (INGREDIENT_GROUPS as readonly string[]).includes(g)) : []);
    const facts: FoodFacts = { source: v.source, contains: groups(v.contains) };
    const traces = groups(v.traces);
    if (traces.length) facts.traces = traces;
    if (typeof v.ingredients === 'string' && v.ingredients) facts.ingredients = v.ingredients;
    const analysis = Array.isArray(v.analysis) ? v.analysis.filter((a) => a === 'non_vegan' || a === 'non_vegetarian') : [];
    if (analysis.length) facts.analysis = analysis;
    return facts;
  } catch {
    return null;
  }
}

/** Recipe tags ("contains:milk", "contains:none") → user-set groups, or null when untagged. */
export function groupsFromTags(tags: readonly string[]): IngredientGroup[] | null {
  const own = tags.filter((t) => t.startsWith('contains:'));
  if (!own.length) return null;
  return own.map((t) => t.slice('contains:'.length)).filter((g): g is IngredientGroup => (INGREDIENT_GROUPS as readonly string[]).includes(g));
}

/** User-set groups → recipe tags (keeps the recipe's other tags). `null` clears them. */
export function tagsWithGroups(tags: readonly string[], groups: readonly IngredientGroup[] | null): string[] {
  const rest = tags.filter((t) => !t.startsWith('contains:'));
  if (groups == null) return rest;
  return [...rest, ...(groups.length ? groups.map((g) => `contains:${g}`) : ['contains:none'])];
}
