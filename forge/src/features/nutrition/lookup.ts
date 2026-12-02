/**
 * Online food lookups. Both are optional conveniences — everything else works offline.
 *
 *  - Open Food Facts (barcodes): no key; only the scanned code is sent.
 *  - USDA FoodData Central (search): only with the user's own API key, kept in the device
 *    keychain/keystore (expo-secure-store) and sent only to api.nal.usda.gov.
 */
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { fdcSearchUrl, offProductUrl, parseFdcSearch, parseOffResponse, type FdcFood, type ParsedProduct } from '@/core/nutrition/foodApis';
import { findFoodBySourceRef, saveFood } from '@/db/repos/nutrition';

export type OnlineFailure = { status: 'offline' | 'error'; message: string };

async function fetchJson(url: string, headers: Record<string, string>, timeoutMs: number): Promise<{ ok: boolean; status: number; body: unknown }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: ctrl.signal });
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

export type BarcodeLookup = { status: 'found'; product: ParsedProduct } | { status: 'not_found' } | OnlineFailure;

/** Looks a barcode up on Open Food Facts. Never throws. */
export async function lookupOpenFoodFacts(code: string, timeoutMs = 9000): Promise<BarcodeLookup> {
  try {
    // Browsers forbid/preflight a custom User-Agent; native apps identify themselves as OFF asks.
    const headers: Record<string, string> = Platform.OS === 'web' ? {} : { 'User-Agent': 'Forge/1.0 (offline-first fitness app)' };
    const res = await fetchJson(offProductUrl(code), headers, timeoutMs);
    if (res.status === 404) return { status: 'not_found' };
    if (res.status === 429) return { status: 'error', message: 'Open Food Facts is busy right now. Try again in a minute.' };
    if (!res.ok && res.status >= 500) return { status: 'error', message: 'Open Food Facts is unavailable right now.' };
    const parsed = parseOffResponse(res.body, code);
    if (parsed.status === 'found') return parsed;
    if (parsed.status === 'not_found') return { status: 'not_found' };
    return { status: 'error', message: 'Open Food Facts sent an unexpected response.' };
  } catch (e) {
    return { status: 'offline', message: isAbort(e) ? 'The lookup timed out. Check your connection and try again.' : 'You seem to be offline. Barcode lookup needs an internet connection.' };
  }
}

// ───────────────────────── USDA FoodData Central ─────────────────────────

const FDC_KEY = 'forge.usda_fdc_api_key';

/** Secure storage exists on iOS/Android only; the optional FDC search is native-only. */
export async function secureStoreAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

export async function getFdcKey(): Promise<string | null> {
  if (!(await secureStoreAvailable())) return null;
  try {
    return (await SecureStore.getItemAsync(FDC_KEY)) || null;
  } catch {
    return null;
  }
}

export async function setFdcKey(key: string | null): Promise<void> {
  if (!(await secureStoreAvailable())) throw new Error('Secure storage isn’t available on this device.');
  const k = key?.trim();
  if (k) await SecureStore.setItemAsync(FDC_KEY, k);
  else await SecureStore.deleteItemAsync(FDC_KEY);
}

export type FdcSearch = { status: 'ok'; foods: FdcFood[] } | { status: 'unauthorized'; message: string } | OnlineFailure;

export async function searchFdc(query: string, key: string, timeoutMs = 10000): Promise<FdcSearch> {
  if (!query.trim()) return { status: 'ok', foods: [] };
  try {
    const res = await fetchJson(fdcSearchUrl(query), { 'X-Api-Key': key }, timeoutMs);
    if (res.status === 401 || res.status === 403) return { status: 'unauthorized', message: 'USDA rejected the API key. Check it in Nutrition settings.' };
    if (res.status === 429) return { status: 'error', message: 'USDA rate limit reached. Try again later.' };
    if (!res.ok) return { status: 'error', message: 'USDA FoodData Central is unavailable right now.' };
    return { status: 'ok', foods: parseFdcSearch(res.body) };
  } catch (e) {
    return { status: 'offline', message: isAbort(e) ? 'USDA search timed out.' : 'You seem to be offline. USDA search needs an internet connection.' };
  }
}

/** Stores an FDC result as a local food (reused if it was saved before). Returns the food id. */
export function saveFdcFood(f: FdcFood): string {
  const ref = `fdc:${f.fdcId}`;
  const existing = findFoodBySourceRef(ref);
  if (existing) return existing.id;
  return saveFood({ name: f.name, brand: f.brand, barcode: f.barcode, servings: f.serving ? [f.serving] : [], per100: f.per100, source: 'fdc', sourceRef: ref });
}
