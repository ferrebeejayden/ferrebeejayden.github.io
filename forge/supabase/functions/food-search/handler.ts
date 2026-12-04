/**
 * food-search request handling, with its dependencies injected so it can be tested without
 * Deno or the network. index.ts wires it to Supabase auth, the FDC key secret and fetch.
 *
 * Every request needs the app's Supabase session (an anonymous sign-in is fine). The FDC
 * key never leaves the server; only the trimmed search results go back.
 */
import { MAX_BODY_BYTES, trimFdcSearch, validateFoodSearch } from './validate.ts';

export const FDC_SEARCH_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const DATA_TYPES = 'Foundation,SR Legacy,Branded,Survey (FNDDS)';
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 300;
const UPSTREAM_TIMEOUT_MS = 8000;

export type ErrorCode = 'bad_request' | 'unauthorized' | 'forbidden' | 'rate_limited' | 'not_configured' | 'upstream' | 'too_large';

export interface Deps {
  /** FoodData Central API key (secret FDC_API_KEY). */
  apiKey: string | undefined;
  /** Resolves a Supabase access token to a user id, or null when invalid. */
  verifyUser: (token: string) => Promise<string | null>;
  fetch: typeof fetch;
  now: () => number;
  /** Requests per user per minute / per day (best effort: counted per function instance). */
  perMinute: number;
  perDay: number;
  /** Upstream calls per instance per minute, protecting the shared key (FDC allows ~1,000/hour). */
  upstreamPerMinute: number;
  /**
   * Secret ALLOWED_ORIGINS, same rule as the other functions (`_shared/http.ts`): when set,
   * browsers on other sites are refused; native apps send no Origin and are unaffected.
   */
  allowedOrigins?: string[];
}

function corsFor(req: Request, allowed: string[]): Record<string, string> {
  const origin = req.headers.get('Origin');
  return {
    'Access-Control-Allow-Origin': !allowed.length ? '*' : origin && allowed.includes(origin) ? origin : allowed[0],
    'Access-Control-Allow-Headers': 'authorization, content-type, x-client-info, apikey',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    ...(allowed.length ? { Vary: 'Origin' } : {}),
  };
}

export function createHandler(deps: Deps): (req: Request) => Promise<Response> {
  const hits = new Map<string, number[]>();
  const daily = new Map<string, { day: number; n: number }>();
  let upstream: number[] = [];
  const cache = new Map<string, { at: number; body: unknown }>();

  /** Sliding one-minute window + calendar-day (UTC) counter per user. */
  function allow(user: string): number | null {
    const t = deps.now();
    const recent = (hits.get(user) ?? []).filter((x) => t - x < 60_000);
    if (recent.length >= deps.perMinute) return Math.max(1, Math.ceil((60_000 - (t - recent[0])) / 1000));
    const day = Math.floor(t / 86_400_000);
    const d = daily.get(user);
    const n = d && d.day === day ? d.n : 0;
    if (n >= deps.perDay) return Math.ceil(((day + 1) * 86_400_000 - t) / 1000);
    recent.push(t);
    hits.set(user, recent);
    daily.set(user, { day, n: n + 1 });
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((x) => t - x < 60_000)) hits.delete(k);
    return null;
  }

  const allowed = (deps.allowedOrigins ?? []).map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);

  return async (req: Request): Promise<Response> => {
    const CORS = corsFor(req, allowed);
    const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra } });
    const fail = (status: number, code: ErrorCode, error: string, retry?: number) => json({ error, code, ...(retry ? { retry_after_sec: retry } : {}) }, status, retry ? { 'Retry-After': String(retry) } : {});
    const origin = req.headers.get('Origin');
    if (allowed.length && origin && !allowed.includes(origin)) return fail(403, 'forbidden', 'This site may not use the food search');
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'POST') return fail(405, 'bad_request', 'POST only');

    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return fail(401, 'unauthorized', 'Sign-in required');
    let user: string | null = null;
    try {
      user = await deps.verifyUser(token);
    } catch {
      user = null;
    }
    if (!user) return fail(401, 'unauthorized', 'Session expired — sign in again');

    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return fail(413, 'too_large', 'Request too large');
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400, 'bad_request', 'Invalid JSON');
    }
    const v = validateFoodSearch(body);
    if (!v.ok) return fail(400, 'bad_request', v.error);

    const wait = allow(user);
    if (wait != null) return fail(429, 'rate_limited', 'Too many searches — try again shortly', wait);

    const key = `${v.value.query.toLowerCase()}|${v.value.pageSize}`;
    const t = deps.now();
    const hit = cache.get(key);
    if (hit && t - hit.at < CACHE_TTL_MS) return json({ ...(hit.body as object), cached: true });
    if (!deps.apiKey) return fail(503, 'not_configured', 'Online food search is not set up on this server');

    upstream = upstream.filter((x) => t - x < 60_000);
    if (upstream.length >= deps.upstreamPerMinute) return fail(429, 'rate_limited', 'The search server is busy — try again in a minute', 30);
    upstream.push(t);

    const url = `${FDC_SEARCH_URL}?query=${encodeURIComponent(v.value.query)}&pageSize=${v.value.pageSize}&dataType=${encodeURIComponent(DATA_TYPES)}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
    let res: Response;
    try {
      res = await deps.fetch(url, { headers: { Accept: 'application/json', 'X-Api-Key': deps.apiKey }, signal: ctrl.signal });
    } catch {
      return fail(502, 'upstream', 'Could not reach USDA FoodData Central');
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 401 || res.status === 403) return fail(503, 'not_configured', 'The server’s USDA key was rejected');
    if (res.status === 429) return fail(429, 'rate_limited', 'USDA FoodData Central is rate limiting — try again later', 60);
    if (!res.ok) return fail(502, 'upstream', 'USDA FoodData Central returned an error');
    let data: unknown;
    try {
      data = await res.json();
    } catch {
      return fail(502, 'upstream', 'USDA FoodData Central sent an unexpected response');
    }
    const out = { ...trimFdcSearch(data, v.value.pageSize), source: 'usda-fdc' };
    cache.set(key, { at: t, body: out });
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
    return json({ ...out, cached: false });
  };
}
