/// <reference path="../supabase/functions/_shared/deno-shim.d.ts" />
/**
 * Online food sources with a mocked network: the app's clients (Open Food Facts, USDA with
 * the user's own key, USDA through Forge's food-search function) and the function itself.
 */
import { describe, expect, it, vi } from 'vitest';

import { createHandler, type Deps } from '../supabase/functions/food-search/handler';
import { trimFdcSearch, validateFoodSearch } from '../supabase/functions/food-search/validate';
import { lookupOff, onlineSearchMode, searchFdcDirect, searchFdcServer } from '@/features/nutrition/onlineSearch';

const FDC_BODY = {
  totalHits: 1,
  foods: [
    {
      fdcId: 2345678,
      description: 'GREEK YOGURT, PLAIN',
      dataType: 'Branded',
      brandOwner: 'Dairy Co',
      gtinUpc: '012345678905',
      servingSize: 170,
      servingSizeUnit: 'g',
      householdServingFullText: '1 container',
      ingredients: 'Cultured pasteurized nonfat milk',
      marketCountry: 'United States',
      foodNutrients: [
        { nutrientId: 1008, nutrientName: 'Energy', unitName: 'KCAL', value: 59 },
        { nutrientId: 1003, nutrientName: 'Protein', unitName: 'G', value: 10.3 },
        { nutrientId: 1005, unitName: 'G', value: 3.6 },
        { nutrientId: 1004, unitName: 'G', value: 0.4 },
        { nutrientId: 1087, nutrientName: 'Calcium', unitName: 'MG', value: 110 },
      ],
    },
  ],
};

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('Open Food Facts lookup', () => {
  it('found: parses the product with its allergen data; web sends no custom User-Agent', async () => {
    const fetch = vi.fn(async () => response({ status: 1, product: { code: '5000159484695', product_name: 'Cereal bar', nutriments: { 'energy-kcal_100g': 410 }, allergens_tags: ['en:gluten', 'en:milk'] } }));
    const r = await lookupOff('5000159484695', { fetch: fetch as unknown as typeof globalThis.fetch, web: true });
    expect(r.status === 'found' && r.product.facts?.contains).toEqual(['gluten', 'milk']);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('world.openfoodfacts.org/api/v2/product/5000159484695.json?fields=');
    expect(url).toContain('allergens_tags');
    expect((init.headers as Record<string, string>)['User-Agent']).toBeUndefined();
  });

  it('native identifies itself; not found; busy', async () => {
    const fetch = vi.fn(async () => response({ status: 0 }, 404));
    expect(await lookupOff('123456789012', { fetch: fetch as unknown as typeof globalThis.fetch })).toEqual({ status: 'not_found' });
    expect(((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>)['User-Agent']).toMatch(/^Forge\//);
    const busy = await lookupOff('123456789012', { fetch: (async () => response({}, 429)) as unknown as typeof globalThis.fetch });
    expect(busy).toMatchObject({ status: 'error' });
  });

  it('offline: fails fast without a request when the browser says so, and on network errors', async () => {
    const fetch = vi.fn();
    expect(await lookupOff('5000159484695', { fetch: fetch as unknown as typeof globalThis.fetch, web: true, online: false })).toMatchObject({ status: 'offline', message: expect.stringMatching(/offline/) });
    expect(fetch).not.toHaveBeenCalled();
    const failing = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof globalThis.fetch;
    expect(await lookupOff('5000159484695', { fetch: failing, web: true })).toMatchObject({ status: 'offline' });
  });
});

describe('USDA search with the user’s own key', () => {
  it('web puts the key in the query string (no preflight); native uses the header', async () => {
    const fetch = vi.fn(async () => response(FDC_BODY));
    const web = await searchFdcDirect('greek yogurt', 'MY-KEY-123', { fetch: fetch as unknown as typeof globalThis.fetch, web: true });
    expect(web.status === 'ok' && web.foods[0]).toMatchObject({
      fdcId: 2345678,
      name: 'Greek Yogurt, Plain',
      per100: { kcal: 59, protein: 10.3 },
      facts: { source: 'fdc', ingredients: 'Cultured pasteurized nonfat milk' },
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/^https:\/\/api\.nal\.usda\.gov\/fdc\/v1\/foods\/search\?query=greek%20yogurt.*&api_key=MY-KEY-123$/);
    expect((init.headers as Record<string, string>)['X-Api-Key']).toBeUndefined();
    await searchFdcDirect('greek yogurt', 'MY-KEY-123', { fetch: fetch as unknown as typeof globalThis.fetch });
    const [url2, init2] = fetch.mock.calls[1] as unknown as [string, RequestInit];
    expect(url2).not.toContain('api_key');
    expect((init2.headers as Record<string, string>)['X-Api-Key']).toBe('MY-KEY-123');
  });

  it('bad key, rate limit, blocked request', async () => {
    const f = (status: number) => (async () => response({}, status)) as unknown as typeof globalThis.fetch;
    expect(await searchFdcDirect('oats', 'bad', { fetch: f(403) })).toMatchObject({ status: 'unauthorized' });
    expect(await searchFdcDirect('oats', 'k', { fetch: f(429) })).toMatchObject({ status: 'error' });
    const blocked = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof globalThis.fetch;
    expect(await searchFdcDirect('oats', 'k', { fetch: blocked, web: true })).toMatchObject({ status: 'offline', message: expect.stringMatching(/browser may be blocking/) });
  });
});

describe('USDA search through Forge’s server', () => {
  it('sends the query with the session token and parses the trimmed reply', async () => {
    const fetch = vi.fn(async () => response({ ...trimFdcSearch(FDC_BODY), source: 'usda-fdc', cached: false }));
    const r = await searchFdcServer('greek yogurt', { url: 'https://x.supabase.co/functions/v1/food-search', token: async () => 'jwt', fetch: fetch as unknown as typeof globalThis.fetch });
    expect(r.status === 'ok' && r.foods.map((f) => f.name)).toEqual(['Greek Yogurt, Plain']);
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt');
    expect(JSON.parse(String(init.body))).toEqual({ query: 'greek yogurt', pageSize: 25 });
  });

  it('explains when the server is missing, not deployed or has no key', async () => {
    const f = (status: number, body: unknown = {}) => (async () => response(body, status)) as unknown as typeof globalThis.fetch;
    expect(await searchFdcServer('oats', { url: null, token: async () => 'jwt' })).toMatchObject({ status: 'unavailable' });
    expect(await searchFdcServer('oats', { url: 'u', token: async () => null })).toMatchObject({ status: 'unavailable' });
    expect(await searchFdcServer('oats', { url: 'u', token: async () => 'jwt', fetch: f(404) })).toMatchObject({ status: 'unavailable', message: expect.stringMatching(/isn’t deployed/) });
    expect(await searchFdcServer('oats', { url: 'u', token: async () => 'jwt', fetch: f(503, { error: 'Online food search is not set up on this server', code: 'not_configured' }) })).toEqual({
      status: 'unavailable',
      message: 'Online food search is not set up on this server',
    });
    expect(await searchFdcServer('oats', { url: 'u', token: async () => 'jwt', fetch: f(429, { error: 'Too many searches — try again shortly' }) })).toEqual({
      status: 'error',
      message: 'Too many searches — try again shortly',
    });
  });

  it('mode: your own key first, then the server, else offline foods only', () => {
    expect(onlineSearchMode('k', true)).toBe('own_key');
    expect(onlineSearchMode(null, true)).toBe('server');
    expect(onlineSearchMode(null, false)).toBe('none');
  });
});

// ───────────────────────── The food-search function ─────────────────────────

function setup(over: Partial<Deps> = {}) {
  let t = Date.UTC(2026, 11, 3, 12);
  const upstream = vi.fn(async () => response(FDC_BODY));
  const deps: Deps = {
    apiKey: 'SERVER-KEY',
    verifyUser: async (token) => (token === 'good' ? 'user-1' : token === 'other' ? 'user-2' : null),
    fetch: upstream as unknown as typeof fetch,
    now: () => t,
    perMinute: 3,
    perDay: 5,
    upstreamPerMinute: 100,
    ...over,
  };
  const handle = createHandler(deps);
  const call = (body: unknown, token: string | null = 'good', method = 'POST') =>
    handle(
      new Request('https://x/functions/v1/food-search', {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
      }),
    );
  return { call, upstream, advance: (ms: number) => (t += ms) };
}

describe('food-search function', () => {
  it('requires a valid session', async () => {
    const s = setup();
    expect((await s.call({ query: 'oats' }, null)).status).toBe(401);
    expect((await s.call({ query: 'oats' }, 'forged')).status).toBe(401);
    expect(s.upstream).not.toHaveBeenCalled();
  });

  it('validates input', async () => {
    const s = setup();
    for (const bad of [{}, { query: 'a' }, { query: 'x'.repeat(81) }, { query: 'oats\u0000' }, { query: 'oats', pageSize: 100 }, { query: 'oats', extra: 1 }, [1], 'not json']) {
      expect((await s.call(bad)).status).toBe(400);
    }
    expect((await s.call({ query: 'x'.repeat(3000) })).status).toBe(413);
    expect((await s.call(null, 'good', 'GET')).status).toBe(405);
    expect(s.upstream).not.toHaveBeenCalled();
    expect(validateFoodSearch({ query: '  greek   yogurt ' })).toEqual({ ok: true, value: { query: 'greek yogurt', pageSize: 25 } });
  });

  it('keeps the key on the server and returns only trimmed fields', async () => {
    const s = setup();
    const res = await s.call({ query: 'Greek yogurt', pageSize: 10 });
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const body = (await res.json()) as { foods: Record<string, unknown>[]; cached: boolean };
    expect(body.cached).toBe(false);
    expect(Object.keys(body.foods[0]).sort()).toEqual(['brandOwner', 'dataType', 'description', 'fdcId', 'foodNutrients', 'gtinUpc', 'householdServingFullText', 'ingredients', 'servingSize', 'servingSizeUnit']);
    expect((body.foods[0].foodNutrients as unknown[]).length).toBe(4); // calcium dropped
    expect(JSON.stringify(body)).not.toContain('SERVER-KEY');
    const [url, init] = s.upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('query=Greek%20yogurt&pageSize=10');
    expect(url).not.toContain('SERVER-KEY');
    expect((init.headers as Record<string, string>)['X-Api-Key']).toBe('SERVER-KEY');
  });

  it('caches repeated searches', async () => {
    const s = setup();
    await s.call({ query: 'oats' });
    const again = (await (await s.call({ query: 'OATS' })).json()) as { cached: boolean };
    expect(again.cached).toBe(true);
    expect(s.upstream).toHaveBeenCalledTimes(1);
  });

  it('rate limits per user per minute and per day', async () => {
    const s = setup();
    for (let i = 0; i < 3; i++) expect((await s.call({ query: `oats ${i}` })).status).toBe(200);
    const limited = await s.call({ query: 'oats 4' });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect((await s.call({ query: 'oats 4' }, 'other')).status).toBe(200); // other users unaffected
    s.advance(61_000);
    expect((await s.call({ query: 'oats 5' })).status).toBe(200);
    expect((await s.call({ query: 'oats 6' })).status).toBe(200);
    s.advance(61_000);
    expect((await s.call({ query: 'oats 7' })).status).toBe(429); // 5 a day
  });

  it('upstream problems map to clear errors', async () => {
    expect((await setup({ apiKey: undefined }).call({ query: 'oats' })).status).toBe(503);
    expect((await setup({ fetch: (async () => response({}, 403)) as unknown as typeof fetch }).call({ query: 'oats' })).status).toBe(503);
    expect((await setup({ fetch: (async () => response({}, 429)) as unknown as typeof fetch }).call({ query: 'oats' })).status).toBe(429);
    expect((await setup({ fetch: (async () => response({}, 500)) as unknown as typeof fetch }).call({ query: 'oats' })).status).toBe(502);
    const down = (async () => {
      throw new Error('network');
    }) as unknown as typeof fetch;
    expect((await setup({ fetch: down }).call({ query: 'oats' })).status).toBe(502);
  });

  it('answers CORS preflight', async () => {
    const s = setup();
    const res = await s.call(null, null, 'OPTIONS');
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('authorization');
  });

  it('with ALLOWED_ORIGINS, refuses other sites but not native apps (no Origin)', async () => {
    const handle = createHandler({
      apiKey: 'SERVER-KEY',
      verifyUser: async () => 'user-1',
      fetch: (async () => response(FDC_BODY)) as unknown as typeof fetch,
      now: () => Date.UTC(2026, 11, 3, 12),
      perMinute: 10,
      perDay: 10,
      upstreamPerMinute: 10,
      allowedOrigins: ['https://ferrebeejayden.github.io/', ''],
    });
    const req = (origin: string | null, method = 'POST') =>
      handle(
        new Request('https://x/functions/v1/food-search', {
          method,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer good', ...(origin ? { Origin: origin } : {}) },
          body: method === 'POST' ? JSON.stringify({ query: 'oats' }) : undefined,
        }),
      );
    const mine = await req('https://ferrebeejayden.github.io');
    expect(mine.status).toBe(200);
    expect(mine.headers.get('Access-Control-Allow-Origin')).toBe('https://ferrebeejayden.github.io');
    expect(mine.headers.get('Vary')).toBe('Origin');
    expect((await req('https://evil.example')).status).toBe(403);
    expect((await req('https://evil.example', 'OPTIONS')).status).toBe(403);
    expect((await req(null)).status).toBe(200);
  });
});
