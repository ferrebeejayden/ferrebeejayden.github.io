/**
 * Network calls for the optional online food sources, without React Native imports so they
 * are tested with a mocked fetch. lookup.ts supplies the platform, key storage and session.
 *
 *  - Open Food Facts barcode lookup: no key, only the barcode is sent.
 *  - Open Food Facts keyword search: no key, only the search words are sent; on an explicit
 *    action only, and held to a few searches a minute (OFF allows about 10 per IP).
 *  - USDA FoodData Central search, either
 *      own key: the user's free api.data.gov key, kept on this device, sent only to
 *               api.nal.usda.gov; or
 *      server:  Forge's food-search function, which holds a key as a server secret and needs
 *               the app's (anonymous) Supabase session.
 */
import { fdcSearchUrl, offProductUrl, offSearchUrl, parseFdcSearch, parseOffResponse, parseOffSearch, type FdcFood, type ParsedProduct } from '@/core/nutrition/foodApis';

export type OnlineFailure = { status: 'offline' | 'error'; message: string };
export type BarcodeLookup = { status: 'found'; product: ParsedProduct } | { status: 'not_found' } | OnlineFailure;
export type FdcSearch = { status: 'ok'; foods: FdcFood[] } | { status: 'unauthorized'; message: string } | { status: 'unavailable'; message: string } | OnlineFailure;
export type OffSearch = { status: 'ok'; products: ParsedProduct[] } | OnlineFailure;

/** How a native build names itself to Open Food Facts (browsers don't let a page set User-Agent). */
export const OFF_USER_AGENT = 'Forge/1.0 (offline-first fitness app)';

export interface NetOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** False when the platform knows it is offline (navigator.onLine): fail fast with a clear message. */
  online?: boolean;
  /** Running in a browser (affects headers and how a blocked request is explained). */
  web?: boolean;
}

interface FetchResult {
  ok: boolean;
  status: number;
  /** Parsed JSON, or null when the body isn't JSON (an HTML error page, say). */
  body: unknown;
  /** The raw body text (empty when it couldn't be read). */
  text: string;
  /** The Retry-After header, when the server sent (and exposed) one. */
  retryAfter: string | null;
}

async function fetchJson(url: string, init: RequestInit, o: NetOptions, fallbackTimeout: number): Promise<FetchResult> {
  const f = o.fetch ?? fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? fallbackTimeout);
  try {
    const res = await f(url, { ...init, headers: { Accept: 'application/json', ...(init.headers as Record<string, string> | undefined) }, signal: ctrl.signal });
    let text = '';
    let body: unknown = null;
    try {
      if (typeof res.text === 'function') {
        text = await res.text();
        body = text ? JSON.parse(text) : null;
      } else body = await res.json();
    } catch {
      body = null;
    }
    let retryAfter: string | null = null;
    try {
      retryAfter = res.headers?.get?.('retry-after') ?? null;
    } catch {
      retryAfter = null;
    }
    return { ok: res.ok, status: res.status, body, text, retryAfter };
  } finally {
    clearTimeout(timer);
  }
}

const isAbort = (e: unknown) => e instanceof Error && (e.name === 'AbortError' || /abort/i.test(e.message));

/** Looks a barcode up on Open Food Facts. Never throws. */
export async function lookupOff(code: string, o: NetOptions = {}): Promise<BarcodeLookup> {
  if (o.online === false) return { status: 'offline', message: 'You’re offline. Barcode lookup needs an internet connection — foods you scanned before still work, or enter it from the label.' };
  try {
    // Browsers forbid/preflight a custom User-Agent; native apps identify themselves as OFF asks.
    const headers: Record<string, string> = o.web ? {} : { 'User-Agent': OFF_USER_AGENT };
    const res = await fetchJson(offProductUrl(code), { headers }, o, 9000);
    if (res.status === 404) return { status: 'not_found' };
    if (res.status === 429) return { status: 'error', message: 'Open Food Facts is busy right now. Try again in a minute.' };
    if (!res.ok && res.status >= 500) return { status: 'error', message: 'Open Food Facts is unavailable right now.' };
    const parsed = parseOffResponse(res.body, code);
    if (parsed.status === 'found') return parsed;
    if (parsed.status === 'not_found') return { status: 'not_found' };
    return { status: 'error', message: 'Open Food Facts sent an unexpected response.' };
  } catch (e) {
    if (isAbort(e)) return { status: 'offline', message: 'The lookup timed out. Check your connection and try again.' };
    return { status: 'offline', message: o.web ? 'Couldn’t reach Open Food Facts. Check your connection (or a content blocker) and try again.' : 'You seem to be offline. Barcode lookup needs an internet connection.' };
  }
}

// ───────────────────────── Open Food Facts search ─────────────────────────

/** A sliding-window request budget, plus a hold after the server says it is overloaded. */
export interface RateLimiter {
  /** 0 when a request may go now (and counts it), else the ms until one may. */
  take(): number;
  /** Holds every request for `ms` (after a 429 or 503). */
  pause(ms: number): void;
}

export function createRateLimiter(max: number, windowMs: number, clock: () => number = Date.now): RateLimiter {
  let stamps: number[] = [];
  let until = 0;
  return {
    take() {
      const t = clock();
      if (t < until) return until - t;
      stamps = stamps.filter((s) => t - s < windowMs);
      if (stamps.length >= max) return Math.max(1, windowMs - (t - stamps[0]));
      stamps.push(t);
      return 0;
    },
    pause(ms) {
      until = Math.max(until, clock() + ms);
    },
  };
}

/** Forge's own budget for OFF searches: 6 a minute, under the ~10 a minute OFF allows per IP. */
export const offSearchLimiter = createRateLimiter(6, 60_000);

/** Retry-After (seconds or an HTTP date) in ms, kept between 10 s and 10 min; null when absent or unreadable. */
export function retryAfterMs(v: string | null, nowMs: number = Date.now()): number | null {
  if (!v) return null;
  const secs = Number(v.trim());
  const ms = Number.isFinite(secs) ? secs * 1000 : Date.parse(v) - nowMs;
  if (!Number.isFinite(ms)) return null;
  return Math.min(600_000, Math.max(10_000, ms));
}

const seconds = (ms: number) => (ms >= 90_000 ? `${Math.ceil(ms / 60_000)} min` : `${Math.ceil(ms / 1000)} s`);

/**
 * Searches Open Food Facts for packaged and branded foods. Never throws. Sends only the search
 * words; on native the app names itself in User-Agent as OFF asks (a browser can't).
 */
export async function searchOff(query: string, o: NetOptions & { limiter?: RateLimiter } = {}): Promise<OffSearch> {
  const q = query.trim();
  if (q.length < 2) return { status: 'ok', products: [] };
  if (o.online === false) return { status: 'offline', message: 'You’re offline. Online search needs an internet connection — your foods and the built-in foods still work.' };
  const limiter = o.limiter ?? offSearchLimiter;
  const wait = limiter.take();
  if (wait > 0) return { status: 'error', message: `Open Food Facts allows only a few searches a minute. Try again in ${seconds(wait)}.` };
  try {
    const headers: Record<string, string> = o.web ? {} : { 'User-Agent': OFF_USER_AGENT };
    const res = await fetchJson(offSearchUrl(q), { headers }, o, 12000);
    if (res.status === 429 || res.status === 503) {
      const hold = retryAfterMs(res.retryAfter) ?? (res.status === 429 ? 60_000 : 120_000);
      limiter.pause(hold);
      // OFF sometimes answers anonymous searches with a "sign in to use this page" wall (503).
      if (res.status === 503 && /account|sign in|log ?in/i.test(res.text))
        return { status: 'error', message: 'Open Food Facts is only letting signed-in website users search right now. Barcode scanning still works.' };
      return { status: 'error', message: `Open Food Facts is busy right now. Try again in ${seconds(hold)} — barcode scanning still works.` };
    }
    if (!res.ok) return { status: 'error', message: 'Open Food Facts search is unavailable right now.' };
    const body = res.body as { products?: unknown } | null;
    if (!body || typeof body !== 'object' || !Array.isArray(body.products)) return { status: 'error', message: 'Open Food Facts sent an unexpected response.' };
    return { status: 'ok', products: parseOffSearch(body) };
  } catch (e) {
    if (isAbort(e)) return { status: 'offline', message: 'Open Food Facts search timed out. Check your connection and try again.' };
    return { status: 'offline', message: o.web ? 'Couldn’t reach Open Food Facts. Check your connection (or a content blocker) and try again.' : 'You seem to be offline. Online search needs an internet connection.' };
  }
}

/** Searches FDC directly with the user's own key. On the web the key goes in the query string, which avoids a CORS preflight. */
export async function searchFdcDirect(query: string, key: string, o: NetOptions = {}): Promise<FdcSearch> {
  if (!query.trim()) return { status: 'ok', foods: [] };
  if (o.online === false) return { status: 'offline', message: 'You’re offline. Online search needs an internet connection — the built-in foods still work.' };
  try {
    const url = o.web ? `${fdcSearchUrl(query)}&api_key=${encodeURIComponent(key)}` : fdcSearchUrl(query);
    const res = await fetchJson(url, { headers: o.web ? {} : { 'X-Api-Key': key } }, o, 10000);
    if (res.status === 401 || res.status === 403) return { status: 'unauthorized', message: 'USDA rejected the API key. Check it in Nutrition settings.' };
    if (res.status === 429) return { status: 'error', message: 'Your USDA key’s rate limit was reached. Try again later.' };
    if (!res.ok) return { status: 'error', message: 'USDA FoodData Central is unavailable right now.' };
    return { status: 'ok', foods: parseFdcSearch(res.body) };
  } catch (e) {
    if (isAbort(e)) return { status: 'offline', message: 'USDA search timed out.' };
    // In a browser, a blocked cross-origin request looks exactly like being offline.
    return {
      status: 'offline',
      message: o.web
        ? 'Couldn’t reach USDA FoodData Central from this browser. Check your connection; if it keeps failing, the browser may be blocking the request.'
        : 'You seem to be offline. USDA search needs an internet connection.',
    };
  }
}

export interface ServerSearchOptions extends NetOptions {
  /** The food-search function URL, or null when this build has no backend. */
  url: string | null;
  /** Access token of the app's Supabase session (signed in or anonymous). */
  token: () => Promise<string | null>;
}

/** Searches FDC through Forge's food-search function (the key stays on the server). */
export async function searchFdcServer(query: string, o: ServerSearchOptions): Promise<FdcSearch> {
  if (!query.trim()) return { status: 'ok', foods: [] };
  if (!o.url) return { status: 'unavailable', message: 'This version of Forge has no search server configured.' };
  if (o.online === false) return { status: 'offline', message: 'You’re offline. Online search needs an internet connection — the built-in foods still work.' };
  let token: string | null = null;
  try {
    token = await o.token();
  } catch {
    token = null;
  }
  if (!token) return { status: 'unavailable', message: 'Couldn’t start a session with Forge’s search server. Check your connection and try again.' };
  try {
    const res = await fetchJson(
      o.url,
      { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ query: query.trim().slice(0, 80), pageSize: 25 }) },
      o,
      12000,
    );
    const msg = typeof (res.body as { error?: unknown } | null)?.error === 'string' ? (res.body as { error: string }).error : null;
    if (res.status === 404) return { status: 'unavailable', message: 'Forge’s search server isn’t set up yet (the food-search function isn’t deployed).' };
    if (res.status === 401) return { status: 'unavailable', message: 'Forge’s search server didn’t accept the session. Try again later.' };
    if (res.status === 503) return { status: 'unavailable', message: msg ?? 'Online search isn’t set up on Forge’s server.' };
    if (res.status === 429) return { status: 'error', message: msg ?? 'Too many searches — try again shortly.' };
    if (res.status === 400) return { status: 'error', message: msg ?? 'That search couldn’t be sent.' };
    if (!res.ok) return { status: 'error', message: msg ?? 'Online search is unavailable right now.' };
    return { status: 'ok', foods: parseFdcSearch(res.body) };
  } catch (e) {
    if (isAbort(e)) return { status: 'offline', message: 'Online search timed out.' };
    return { status: 'offline', message: 'You seem to be offline. Online search needs an internet connection.' };
  }
}

export type OnlineSearchMode = 'own_key' | 'server' | 'none';

/** The user's own key wins (nothing goes through Forge's server); else the server if this build has one. */
export const onlineSearchMode = (ownKey: string | null, serverConfigured: boolean): OnlineSearchMode => (ownKey ? 'own_key' : serverConfigured ? 'server' : 'none');
