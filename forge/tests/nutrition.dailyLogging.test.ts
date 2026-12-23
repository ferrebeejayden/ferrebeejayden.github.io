/**
 * Phase 14 daily food logging: Open Food Facts keyword search (mocked network, rate limit,
 * device cache, stored like a scanned product), repeating an empty meal from the last day it
 * was eaten, moving entries to another day, quick-add edits, units and past dates.
 */
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays } from '@/core/dates';
import { offSearchUrl, parseOffSearch, type ParsedProduct } from '@/core/nutrition/foodApis';
import { EMPTY_NUTRIENTS, type Nutrients, type ReferenceFood } from '@/core/types';
import { setDb } from '@/db/driver';
import { kvSet } from '@/db/helpers';
import { migrate } from '@/db/migrations';
import {
  cachedOnlineResults,
  cacheOnlineResults,
  clearOnlineResults,
  copyMeal,
  dayTotals,
  deleteEntries,
  deleteEntry,
  entriesFor,
  findFoodBySourceRef,
  getEntry,
  getFood,
  lastMeals,
  logFood,
  normalizeOnlineQuery,
  ONLINE_CACHE_KEY,
  ONLINE_CACHE_MAX_AGE_MS,
  ONLINE_CACHE_SEARCHES,
  quickAdd,
  recentFoods,
  repeatLastMeal,
  saveFood,
  searchFoodResults,
  setReferenceFoodSource,
  updateEntry,
  updateQuickAdd,
} from '@/db/repos/nutrition';
import { ensureSingletons } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';
import { evaluateFoodForm, foodInputFromProduct, valuesFromProduct } from '@/features/nutrition/foodFormValues';
import { labelServingLine, missingMacrosLine, offProductAsFood, onlineQueryWords, saveOffProduct, savedAgo, usableOffProducts } from '@/features/nutrition/onlineFoods';
import { createRateLimiter, OFF_USER_AGENT, retryAfterMs, searchOff } from '@/features/nutrition/onlineSearch';
import { dayWords, repeatMealText } from '@/features/nutrition/repeatMeal';

const n = (p: Partial<Nutrients>): Nutrients => ({ ...EMPTY_NUTRIENTS, ...p });
const REFS: ReferenceFood[] = [
  { id: 'usda-egg00001', name: 'Egg, whole, raw, fresh', category: 'eggs', per100g: n({ kcal: 143, protein: 12.6, fat: 9.5 }), servings: [{ label: '1 large', grams: 50 }], state: 'raw' },
  {
    id: 'usda-oats0001',
    name: 'Cereals, oats, regular and quick, not fortified, dry',
    category: 'grains_pasta',
    per100g: n({ kcal: 379, protein: 13.2, carbs: 67.7, fat: 6.5, fiber: 10.1 }),
    servings: [{ label: '1 cup', grams: 81 }],
  },
  { id: 'usda-banana01', name: 'Bananas, raw', category: 'fruits', per100g: n({ kcal: 89, protein: 1.1, carbs: 22.8, fat: 0.3, fiber: 2.6 }), servings: [{ label: '1 medium', grams: 118 }], state: 'raw' },
];
const [EGG, OATS, BANANA] = REFS.map((r) => r.id);

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
  setReferenceFoodSource(() => REFS);
});
beforeEach(() => {
  const d = createSqlJsDb(SQL);
  migrate(d);
  setDb(d);
  ensureSingletons();
});

// ───────────────────────── Open Food Facts search ─────────────────────────

/** A trimmed search.pl response as Open Food Facts sends it (numbers sometimes as strings). */
const OFF_BODY = {
  count: 4,
  page: 1,
  page_size: 20,
  products: [
    {
      code: '5201054017999',
      product_name: 'Total 0% Greek yoghurt',
      brands: 'Fage, Fage International',
      serving_size: '170 g',
      serving_quantity: '170',
      nutriments: { 'energy-kcal_100g': 54, proteins_100g: 10.3, carbohydrates_100g: 3, sugars_100g: 3, fat_100g: 0, 'saturated-fat_100g': 0, salt_100g: 0.1 },
      allergens_tags: ['en:milk'],
      ingredients_text: 'Pasteurised skimmed milk, live yoghurt cultures',
    },
    // The same barcode twice: shown once.
    { code: '5201054017999', product_name: 'Total 0%', brands: 'Fage', nutriments: { 'energy-kcal_100g': 54 } },
    { code: '0016000275287', product_name: 'Protein bar, chocolate', brands: 'Bar Co', serving_size: '1 bar (40 g)', nutriments: { 'energy-kj_100g': 1674, proteins_100g: 30, carbohydrates_100g: 40, fat_100g: 12 } },
    // No energy at all: left out (it can't be logged without the label).
    { code: '4000000000001', product_name: 'Mystery snack', nutriments: { proteins_100g: 5 } },
    // No name: left out.
    { code: '4000000000002', brands: 'Nameless', nutriments: { 'energy-kcal_100g': 100 } },
    // No barcode: left out.
    { product_name: 'Loose biscuits', nutriments: { 'energy-kcal_100g': 480 } },
  ],
};

const response = (body: unknown, status = 200, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
const asFetch = (f: unknown) => f as typeof globalThis.fetch;

describe('Open Food Facts search request and parsing', () => {
  it('sends only the search words to the documented keyword search, with the product fields', () => {
    const url = offSearchUrl('  Fage   total 0% ');
    expect(url.startsWith('https://world.openfoodfacts.org/cgi/search.pl?search_terms=Fage%20total%200%25&')).toBe(true);
    const u = new URL(url);
    expect([...u.searchParams.keys()].sort()).toEqual(['action', 'fields', 'json', 'page_size', 'search_simple', 'search_terms']);
    expect(u.searchParams.get('page_size')).toBe('20');
    expect(u.searchParams.get('fields')).toContain('nutriments');
    expect(u.searchParams.get('fields')).toContain('serving_quantity');
    expect(u.searchParams.get('search_terms')!.length).toBeLessThanOrEqual(80);
    expect(new URL(offSearchUrl('x'.repeat(200))).searchParams.get('search_terms')).toHaveLength(80);
  });

  it('parses products like a barcode lookup: brand, name, per 100 g, label serving; drops unusable ones', () => {
    const ps = parseOffSearch(OFF_BODY);
    expect(ps.map((p) => p.barcode)).toEqual(['5201054017999', '0016000275287']);
    const [yog, bar] = ps;
    expect(yog).toMatchObject({ name: 'Total 0% Greek yoghurt', brand: 'Fage', per100: { kcal: 54, protein: 10.3, carbs: 3, fat: 0, sodium: 40 }, serving: { grams: 170 }, hasEnergy: true });
    expect(yog.facts?.contains).toEqual(['milk']);
    expect(bar.per100.kcal).toBe(400); // 1674 kJ
    expect(bar.serving).toEqual({ label: '1 bar', grams: 40, default: true });
    expect(parseOffSearch({ products: 'nope' })).toEqual([]);
    expect(parseOffSearch(null)).toEqual([]);
  });
});

describe('Open Food Facts search with a mocked network', () => {
  const free = () => createRateLimiter(100, 60_000);

  it('found: returns products; a browser sends no custom header, a native build names itself', async () => {
    const fetch = vi.fn(async () => response(OFF_BODY));
    const web = await searchOff('fage total', { fetch: asFetch(fetch), web: true, limiter: free() });
    expect(web.status === 'ok' && web.products.map((p) => p.brand)).toEqual(['Fage', 'Bar Co']);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('search_terms=fage%20total');
    expect(Object.keys(init.headers as Record<string, string>)).toEqual(['Accept']);
    await searchOff('fage total', { fetch: asFetch(fetch), limiter: free() });
    expect(((fetch.mock.calls[1] as unknown as [string, RequestInit])[1].headers as Record<string, string>)['User-Agent']).toBe(OFF_USER_AGENT);
  });

  it('never sends a request for an empty query or when the browser says it is offline', async () => {
    const fetch = vi.fn();
    expect(await searchOff(' a ', { fetch: asFetch(fetch), limiter: free() })).toEqual({ status: 'ok', products: [] });
    expect(await searchOff('oats', { fetch: asFetch(fetch), online: false, web: true, limiter: free() })).toMatchObject({ status: 'offline', message: expect.stringMatching(/offline/) });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('network failure and timeout read as offline, with a short message', async () => {
    const failing = asFetch(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await searchOff('oats', { fetch: failing, web: true, limiter: free() })).toMatchObject({ status: 'offline', message: expect.stringMatching(/Couldn’t reach Open Food Facts/) });
    const hanging = asFetch(
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) => {
          init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
    );
    expect(await searchOff('oats', { fetch: hanging, timeoutMs: 5, limiter: free() })).toMatchObject({ status: 'offline', message: expect.stringMatching(/timed out/) });
  });

  it('429 and 503 hold further searches (Retry-After honoured); the sign-in wall is explained', async () => {
    let t = 1_000_000;
    const limiter = createRateLimiter(100, 60_000, () => t);
    const busy = vi.fn(async () => response({}, 429, { 'Content-Type': 'application/json', 'Retry-After': '30' }));
    expect(await searchOff('oats', { fetch: asFetch(busy), limiter })).toMatchObject({ status: 'error', message: expect.stringMatching(/busy.*30 s/) });
    // Held: no request goes out until the server's 30 s have passed.
    expect(await searchOff('oats', { fetch: asFetch(busy), limiter })).toMatchObject({ status: 'error', message: expect.stringMatching(/a few searches a minute/) });
    expect(busy).toHaveBeenCalledTimes(1);
    t += 31_000;
    const wall = vi.fn(async () => response('<html><title>Page accessible to users with an Open Food Facts account</title>Please sign in</html>', 503, { 'Content-Type': 'text/html' }));
    expect(await searchOff('oats', { fetch: asFetch(wall), limiter })).toMatchObject({ status: 'error', message: expect.stringMatching(/signed-in/) });
    expect(await searchOff('oats', { fetch: asFetch(wall), limiter })).toMatchObject({ status: 'error' });
    expect(wall).toHaveBeenCalledTimes(1); // two minutes' hold without a Retry-After
    t += 121_000;
    expect(await searchOff('oats', { fetch: asFetch(async () => response({ products: [] })), limiter })).toEqual({ status: 'ok', products: [] });
  });

  it('other failures and odd bodies are errors, not crashes', async () => {
    expect(await searchOff('oats', { fetch: asFetch(async () => response({}, 500)), limiter: free() })).toMatchObject({ status: 'error' });
    expect(await searchOff('oats', { fetch: asFetch(async () => response('not json', 200, { 'Content-Type': 'text/plain' })), limiter: free() })).toMatchObject({ status: 'error', message: expect.stringMatching(/unexpected/) });
  });

  it('keeps to its own budget of 6 searches a minute (under OFF’s 10)', async () => {
    let t = 0;
    const limiter = createRateLimiter(6, 60_000, () => t);
    const fetch = vi.fn(async () => response(OFF_BODY));
    for (let i = 0; i < 6; i++) {
      t += 1000;
      expect((await searchOff(`food ${i}`, { fetch: asFetch(fetch), limiter })).status).toBe('ok');
    }
    t += 1000;
    expect(await searchOff('one more', { fetch: asFetch(fetch), limiter })).toMatchObject({ status: 'error', message: expect.stringMatching(/Try again in 54 s/) });
    expect(fetch).toHaveBeenCalledTimes(6);
    t = 61_001; // the first search has left the window
    expect((await searchOff('one more', { fetch: asFetch(fetch), limiter })).status).toBe('ok');
  });

  it('Retry-After as seconds or a date, within sane bounds', () => {
    expect(retryAfterMs('30')).toBe(30_000);
    expect(retryAfterMs('1')).toBe(10_000);
    expect(retryAfterMs('99999')).toBe(600_000);
    expect(retryAfterMs(new Date(5_000_000 + 120_000).toUTCString(), 5_000_000)).toBe(120_000);
    expect(retryAfterMs('soon')).toBeNull();
    expect(retryAfterMs(null)).toBeNull();
  });
});

describe('online results as foods', () => {
  const [YOG, BAR] = parseOffSearch(OFF_BODY);

  it('only the food words go online, not a typed amount', () => {
    expect(onlineQueryWords('150 g fage total')).toBe('fage total');
    expect(onlineQueryWords('fage total 200 g')).toBe('fage total');
    // A trailing number without a unit is more likely part of the name.
    expect(onlineQueryWords('fage total 2')).toBe('fage total 2');
    expect(onlineQueryWords('  7 up  ')).toBe('7 up');
  });

  it('a result is stored exactly as the barcode screen stores the same product', () => {
    const id = saveOffProduct(YOG)!;
    const f = getFood(id)!;
    const expected = evaluateFoodForm(valuesFromProduct(YOG)).input!;
    expect(f).toMatchObject({ name: expected.name, brand: 'Fage', barcode: '5201054017999', source: 'off', sourceRef: 'off:5201054017999', servings: expected.servings, facts: expected.facts });
    expect(f.per100).toMatchObject({ kcal: 54, protein: 10.3 });
    expect(f.servings).toEqual([{ label: '1 serving (170 g)', grams: 170, default: true }]);
    // Opening it again (from search or the cache) reuses the stored food.
    expect(saveOffProduct(YOG)).toBe(id);
    expect(findFoodBySourceRef('off:5201054017999')?.id).toBe(id);
  });

  it('reuses the user’s own food with the same barcode instead of adding a second one', () => {
    const mine = saveFood({ name: 'My protein bar', barcode: '0016000275287', servings: [{ label: '1 bar', grams: 45, default: true }], per100: n({ kcal: 390 }) });
    expect(saveOffProduct(BAR)).toBe(mine);
  });

  it('products whose values fail the label checks are not offered or stored', () => {
    const broken: ParsedProduct = { ...YOG, barcode: '5000000000001', per100: n({ kcal: 120, protein: 60, carbs: 60, fat: 10 }) };
    expect(foodInputFromProduct(broken)).toBeNull();
    expect(usableOffProducts([YOG, broken, BAR]).map((p) => p.barcode)).toEqual([YOG.barcode, BAR.barcode]);
    expect(saveOffProduct(broken)).toBeNull();
  });

  it('logs in grams, ounces and the label serving like any food, and shows up in recents and offline search', () => {
    const id = saveOffProduct(BAR)!;
    const a = logFood({ foodId: id, date: '2026-12-20', meal: 'snack', quantity: 1, unit: '1 bar' });
    const b = logFood({ foodId: id, date: '2026-12-20', meal: 'snack', quantity: 2, unit: 'oz' });
    const c = logFood({ foodId: id, date: '2026-12-20', meal: 'snack', quantity: 25, unit: 'g' });
    expect(getEntry(a)).toMatchObject({ grams: 40, nutrients: { kcal: 160 }, brand: 'Bar Co' });
    expect(getEntry(b)!.grams).toBeCloseTo(56.7, 1);
    expect(getEntry(c)!.nutrients.kcal).toBe(100);
    expect(recentFoods(5).map((f) => f.id)).toContain(id);
    expect(searchFoodResults('protein bar').foods.map((f) => f.id)).toContain(id);
  });

  it('row text: per 100 g, the label serving and missing macros', () => {
    expect(labelServingLine(BAR.serving, BAR.per100)).toBe('Label serving: 1 bar (40 g) · 160 kcal');
    expect(labelServingLine(YOG.serving, YOG.per100)).toBe('Label serving: 1 serving (170 g) · 92 kcal');
    expect(labelServingLine(null, YOG.per100)).toBeNull();
    expect(missingMacrosLine({ missing: ['fat', 'fiber'] })).toBe('No fat data');
    expect(missingMacrosLine({ missing: ['protein', 'carbs', 'fat'] })).toBe('No protein, carbs or fat data');
    expect(missingMacrosLine({ missing: ['sodium'] })).toBeNull();
    expect(offProductAsFood(YOG)).toMatchObject({ id: 'off:5201054017999', source: 'off', brand: 'Fage', isReference: false });
    expect(savedAgo(1000, 1000 + 30_000)).toBe('just now');
    expect(savedAgo(0, 5 * 60_000)).toBe('5 min ago');
    expect(savedAgo(0, 3 * 3600_000)).toBe('3 h ago');
    expect(savedAgo(0, 26 * 3600_000)).toBe('1 day ago');
  });
});

describe('online results kept on this device', () => {
  const products = parseOffSearch(OFF_BODY);

  it('the same search, however it is typed, comes back without the network; opening a result works offline', () => {
    const fetch = vi.fn();
    cacheOnlineResults('Fage  Total', 'off', products, 1000);
    const hit = cachedOnlineResults<ParsedProduct>('  fage total ', 'off', 2000);
    expect(hit?.at).toBe(1000);
    expect(hit?.items.map((p) => p.barcode)).toEqual(products.map((p) => p.barcode));
    expect(cachedOnlineResults('fage total', 'fdc', 2000)).toBeNull();
    const id = saveOffProduct(hit!.items[0])!;
    expect(getFood(id)?.source).toBe('off');
    expect(fetch).not.toHaveBeenCalled();
    expect(normalizeOnlineQuery(' A  b ')).toBe('a b');
  });

  it('keeps the newest few searches per source, replaces repeats, skips empty results and expires old ones', () => {
    for (let i = 0; i < ONLINE_CACHE_SEARCHES + 2; i++) cacheOnlineResults(`food ${i}`, 'off', products, 1000 + i);
    cacheOnlineResults('fdc search', 'fdc', [{ fdcId: 1 }], 900);
    expect(cachedOnlineResults('food 0', 'off', 5000)).toBeNull();
    expect(cachedOnlineResults('food 1', 'off', 5000)).toBeNull();
    expect(cachedOnlineResults(`food ${ONLINE_CACHE_SEARCHES + 1}`, 'off', 5000)).not.toBeNull();
    // The other source keeps its own slots.
    expect(cachedOnlineResults('fdc search', 'fdc', 5000)).not.toBeNull();
    cacheOnlineResults('food 9', 'off', products.slice(0, 1), 6000);
    expect(cachedOnlineResults('food 9', 'off', 7000)).toMatchObject({ at: 6000, items: [{ barcode: products[0].barcode }] });
    cacheOnlineResults('nothing', 'off', [], 7000);
    expect(cachedOnlineResults('nothing', 'off', 7000)).toBeNull();
    expect(cachedOnlineResults('food 9', 'off', 6000 + ONLINE_CACHE_MAX_AGE_MS)).toBeNull();
    clearOnlineResults();
    expect(cachedOnlineResults(`food ${ONLINE_CACHE_SEARCHES + 1}`, 'off', 5000)).toBeNull();
  });

  it('ignores a damaged cache and starts again', () => {
    kvSet(ONLINE_CACHE_KEY, { v: 1, entries: [{ q: 1 }, null, { q: 'ok', source: 'off', at: 5, items: 'x' }] });
    expect(cachedOnlineResults('ok', 'off', 10)).toBeNull();
    kvSet(ONLINE_CACHE_KEY, 'garbage');
    expect(cachedOnlineResults('ok', 'off', 10)).toBeNull();
    cacheOnlineResults('ok', 'off', products, 10);
    expect(cachedOnlineResults('ok', 'off', 20)?.items).toHaveLength(products.length);
  });

  it('is per database (a different profile or a restore starts empty)', () => {
    cacheOnlineResults('fage', 'off', products, 10);
    expect(cachedOnlineResults('fage', 'off', 20)).not.toBeNull();
    const d = createSqlJsDb(SQL);
    migrate(d);
    setDb(d);
    ensureSingletons();
    expect(cachedOnlineResults('fage', 'off', 20)).toBeNull();
  });
});

// ───────────────────────── Repeating a meal ─────────────────────────

describe('repeat an empty meal from the last day it was eaten', () => {
  const TODAY = '2026-12-23';

  it('offers yesterday’s meal with its count, calories and names, and copies it in one go', () => {
    logFood({ foodId: OATS, date: addDays(TODAY, -1), meal: 'breakfast', quantity: 60, unit: 'g' });
    logFood({ foodId: BANANA, date: addDays(TODAY, -1), meal: 'breakfast', quantity: 1, unit: '1 medium' });
    logFood({ foodId: EGG, date: addDays(TODAY, -3), meal: 'breakfast', quantity: 2, unit: '1 large' });
    const r = lastMeals(TODAY).get('breakfast')!;
    expect(r).toMatchObject({ fromDate: addDays(TODAY, -1), entries: 2, names: [REFS[1].name, REFS[2].name] });
    expect(r.nutrients.kcal).toBeCloseTo(379 * 0.6 + 89 * 1.18, 6);
    const t = repeatMealText(r, TODAY);
    expect(t.title).toBe('Repeat yesterday');
    expect(t.summary).toBe('2 items · 332\u00a0kcal');
    expect(t.detail).toBe('2 items · 332\u00a0kcal · Cereals, oats + Bananas, raw');

    const ids = copyMeal(r.fromDate, 'breakfast', TODAY);
    expect(ids).toHaveLength(2);
    const copied = entriesFor(TODAY, 'breakfast');
    expect(copied.map((e) => [e.foodId, e.quantity, e.unit, e.source])).toEqual([
      [OATS, 60, 'g', 'copy'],
      [BANANA, 1, '1 medium', 'copy'],
    ]);
    expect(dayTotals(TODAY).kcal).toBeCloseTo(r.nutrients.kcal, 6);
    // Undo removes exactly what was added.
    deleteEntries(ids);
    expect(entriesFor(TODAY, 'breakfast')).toEqual([]);
  });

  it('falls back to the last day the meal had entries, ignoring other meals, deleted entries and later days', () => {
    logFood({ foodId: EGG, date: addDays(TODAY, -4), meal: 'breakfast', quantity: 2, unit: '1 large' });
    logFood({ foodId: OATS, date: addDays(TODAY, -1), meal: 'lunch', quantity: 50, unit: 'g' });
    const gone = logFood({ foodId: BANANA, date: addDays(TODAY, -2), meal: 'breakfast', quantity: 1, unit: '1 medium' });
    deleteEntry(gone);
    logFood({ foodId: BANANA, date: addDays(TODAY, 1), meal: 'breakfast', quantity: 1, unit: '1 medium' });
    logFood({ foodId: BANANA, date: TODAY, meal: 'snack', quantity: 1, unit: '1 medium' });
    const last = lastMeals(TODAY);
    expect(last.get('breakfast')).toMatchObject({ fromDate: addDays(TODAY, -4), entries: 1 });
    expect(last.get('lunch')?.fromDate).toBe(addDays(TODAY, -1));
    expect(last.has('snack')).toBe(false); // today's own entries aren't "last time"
    expect(repeatMealText(last.get('breakfast')!, TODAY).title).toBe('Repeat from 4 days ago');
    // Repeating copies that day's meal.
    expect(repeatLastMeal(TODAY, 'breakfast')).toHaveLength(1);
    expect(entriesFor(TODAY, 'breakfast').map((e) => e.foodId)).toEqual([EGG]);
    expect(repeatLastMeal(TODAY, 'dinner')).toEqual([]);
  });

  it('looks back a limited window, and includes quick adds', () => {
    logFood({ foodId: EGG, date: addDays(TODAY, -45), meal: 'breakfast', quantity: 2, unit: '1 large' });
    quickAdd({ date: addDays(TODAY, -2), meal: 'dinner', name: 'Takeaway', kcal: 800 });
    const last = lastMeals(TODAY);
    expect(last.has('breakfast')).toBe(false);
    expect(lastMeals(TODAY, 60).get('breakfast')?.fromDate).toBe(addDays(TODAY, -45));
    expect(last.get('dinner')).toMatchObject({ entries: 1, names: ['Takeaway'], nutrients: { kcal: 800 } });
    expect(repeatMealText(lastMeals(TODAY, 60).get('breakfast')!, TODAY).title).toMatch(/^Repeat from [A-Z][a-z]{2}, [A-Z][a-z]{2} \d+$/);
  });

  it('day words read naturally in a sentence', () => {
    expect(dayWords(addDays(TODAY, -1), TODAY)).toBe('yesterday');
    expect(dayWords(addDays(TODAY, 1), TODAY)).toBe('tomorrow');
    expect(dayWords(addDays(TODAY, -3), TODAY)).toBe('3 days ago');
    expect(dayWords(addDays(TODAY, -10), TODAY)).toMatch(/^[A-Z][a-z]{2}, /);
  });
});

// ───────────────────────── Editing the diary ─────────────────────────

describe('editing, moving and quick adds', () => {
  const D = '2026-12-20';

  it('moves an entry to another day (and back with undo), keeping its values', () => {
    const id = logFood({ foodId: EGG, date: D, meal: 'breakfast', quantity: 2, unit: '1 large' });
    const before = getEntry(id)!;
    updateEntry(id, { date: addDays(D, -1) });
    expect(entriesFor(D)).toEqual([]);
    expect(getEntry(id)).toMatchObject({ date: addDays(D, -1), meal: 'breakfast', quantity: 2, grams: 100 });
    expect(dayTotals(addDays(D, -1)).kcal).toBeCloseTo(before.nutrients.kcal, 6);
    updateEntry(id, { date: D, meal: 'lunch' });
    expect(getEntry(id)).toMatchObject({ date: D, meal: 'lunch' });
    // Quick adds move too.
    const q = quickAdd({ date: D, meal: 'snack', kcal: 200 });
    updateEntry(q, { date: addDays(D, 1) });
    expect(getEntry(q)).toMatchObject({ date: addDays(D, 1), nutrients: { kcal: 200 } });
  });

  it('logs to a past date and changes units without losing the weight', () => {
    const id = logFood({ foodId: OATS, date: addDays(D, -7), meal: 'breakfast', quantity: 1, unit: '1 cup' });
    expect(dayTotals(addDays(D, -7)).kcal).toBeCloseTo(379 * 0.81, 6);
    updateEntry(id, { quantity: 3, unit: 'oz' });
    expect(getEntry(id)!.grams).toBeCloseTo(85.05, 1);
    updateEntry(id, { quantity: 40, unit: 'g' });
    expect(getEntry(id)).toMatchObject({ grams: 40, unit: 'g' });
    expect(getEntry(id)!.nutrients.kcal).toBeCloseTo(379 * 0.4, 6);
  });

  it('a quick add whose calories are cleared works them out from the macros again', () => {
    const id = quickAdd({ date: D, meal: 'lunch', name: 'Burrito', kcal: 700, protein: 30, carbs: 80, fat: 20 });
    updateQuickAdd(id, { kcal: null, protein: 40, carbs: 80, fat: 20 });
    expect(getEntry(id)!.nutrients.kcal).toBe(40 * 4 + 80 * 4 + 20 * 9);
    // Left out = kept.
    updateQuickAdd(id, { name: 'Big burrito' });
    expect(getEntry(id)).toMatchObject({ name: 'Big burrito', nutrients: { kcal: 660, protein: 40 } });
    // A cleared macro is 0.
    updateQuickAdd(id, { kcal: 500, fat: null });
    expect(getEntry(id)!.nutrients).toMatchObject({ kcal: 500, fat: 0 });
    expect(() => updateQuickAdd(id, { kcal: null, protein: 0, carbs: 0, fat: 0 })).toThrow(/calories/);
  });
});
