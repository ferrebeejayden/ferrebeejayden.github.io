/**
 * Network calls for the optional online food sources, without React Native imports so they
 * are tested with a mocked fetch. lookup.ts supplies the platform, key storage and session.
 *
 *  - Open Food Facts barcode lookup: no key, only the barcode is sent.
 *  - USDA FoodData Central search, either
 *      own key: the user's free api.data.gov key, kept on this device, sent only to
 *               api.nal.usda.gov; or
 *      server:  Forge's food-search function, which holds a key as a server secret and needs
 *               the app's (anonymous) Supabase session.
 */
import { fdcSearchUrl, offProductUrl, parseFdcSearch, parseOffResponse, type FdcFood, type ParsedProduct } from '@/core/nutrition/foodApis';

export type OnlineFailure = { status: 'offline' | 'error'; message: string };
export type BarcodeLookup = { status: 'found'; product: ParsedProduct } | { status: 'not_found' } | OnlineFailure;
export type FdcSearch = { status: 'ok'; foods: FdcFood[] } | { status: 'unauthorized'; message: string } | { status: 'unavailable'; message: string } | OnlineFailure;

export interface NetOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** False when the platform knows it is offline (navigator.onLine): fail fast with a clear message. */
  online?: boolean;
  /** Running in a browser (affects headers and how a blocked request is explained). */
  web?: boolean;
}

async function fetchJson(url: string, init: RequestInit, o: NetOptions, fallbackTimeout: number): Promise<{ ok: boolean; status: number; body: unknown }> {
  const f = o.fetch ?? fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? fallbackTimeout);
  try {
    const res = await f(url, { ...init, headers: { Accept: 'application/json', ...(init.headers as Record<string, string> | undefined) }, signal: ctrl.signal });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { ok: res.ok, status: res.status, body };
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
    const headers: Record<string, string> = o.web ? {} : { 'User-Agent': 'Forge/1.0 (offline-first fitness app)' };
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
