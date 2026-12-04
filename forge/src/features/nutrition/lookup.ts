/**
 * Online food lookups. All optional conveniences — everything else works offline.
 *
 *  - Open Food Facts (barcodes): no key; only the scanned code is sent. Works on web too.
 *  - USDA FoodData Central (search), two ways:
 *      own key — the user's free api.data.gov key, kept only on this device (keychain /
 *                keystore on iOS/Android, this browser's storage on the web) and sent
 *                only to api.nal.usda.gov;
 *      server  — Forge's food-search function holds a key as a server secret; the app
 *                sends the query with its (anonymous) Supabase session. No key in the app.
 *
 * Network code lives in onlineSearch.ts (tested with a mocked fetch).
 */
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { FdcFood } from '@/core/nutrition/foodApis';
import { findFoodBySourceRef, saveFood } from '@/db/repos/nutrition';
import { backendConfigured, functionUrl, sessionForAi } from '@/services/supabase';

import { lookupOff, onlineSearchMode, searchFdcDirect, searchFdcServer, type BarcodeLookup, type FdcSearch, type OnlineSearchMode } from './onlineSearch';

export type { BarcodeLookup, FdcSearch, OnlineFailure, OnlineSearchMode } from './onlineSearch';

const isWeb = Platform.OS === 'web';
/** navigator.onLine on the web (false = definitely offline); native: unknown → try. */
const online = (): boolean | undefined => (isWeb && typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : undefined);

/** Looks a barcode up on Open Food Facts. Never throws. */
export const lookupOpenFoodFacts = (code: string, timeoutMs = 9000): Promise<BarcodeLookup> => lookupOff(code, { web: isWeb, online: online(), timeoutMs });

// ───────────────────────── USDA FoodData Central ─────────────────────────

const FDC_KEY = 'forge.usda_fdc_api_key';

/** Where the user's own key would be kept: device secure storage, this browser, or nowhere. */
export type KeyStorage = 'secure' | 'browser' | 'none';

function browserStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export async function fdcKeyStorage(): Promise<KeyStorage> {
  if (isWeb) return browserStorage() ? 'browser' : 'none';
  try {
    return (await SecureStore.isAvailableAsync()) ? 'secure' : 'none';
  } catch {
    return 'none';
  }
}

export async function getFdcKey(): Promise<string | null> {
  const where = await fdcKeyStorage();
  try {
    if (where === 'browser') return browserStorage()?.getItem(FDC_KEY) || null;
    if (where === 'secure') return (await SecureStore.getItemAsync(FDC_KEY)) || null;
  } catch {
    // Storage blocked (private window) or unavailable.
  }
  return null;
}

export async function setFdcKey(key: string | null): Promise<void> {
  const where = await fdcKeyStorage();
  if (where === 'none') throw new Error('This device can’t store the key.');
  const k = key?.trim();
  if (where === 'browser') {
    const s = browserStorage();
    if (!s) throw new Error('This browser can’t store the key (private window?).');
    if (k) s.setItem(FDC_KEY, k);
    else s.removeItem(FDC_KEY);
    return;
  }
  if (k) await SecureStore.setItemAsync(FDC_KEY, k);
  else await SecureStore.deleteItemAsync(FDC_KEY);
}

/** Whether this build has Forge's search server (needs the optional Supabase backend). */
export const searchServerConfigured = () => backendConfigured() && !!functionUrl('food-search');

export const currentSearchMode = (ownKey: string | null): OnlineSearchMode => onlineSearchMode(ownKey, searchServerConfigured());

/** Online USDA search with whichever mode is available. Never throws. */
export function searchOnline(query: string, ownKey: string | null): Promise<FdcSearch> {
  const mode = currentSearchMode(ownKey);
  if (mode === 'own_key') return searchFdcDirect(query, ownKey!, { web: isWeb, online: online() });
  if (mode === 'server')
    return searchFdcServer(query, {
      url: functionUrl('food-search'),
      token: async () => (await sessionForAi())?.access_token ?? null,
      web: isWeb,
      online: online(),
    });
  return Promise.resolve({ status: 'unavailable', message: 'Online search isn’t set up. Add your own free USDA key in Nutrition settings.' });
}

/** Stores an FDC result as a local food (reused if it was saved before). Returns the food id. */
export function saveFdcFood(f: FdcFood): string {
  const ref = `fdc:${f.fdcId}`;
  const existing = findFoodBySourceRef(ref);
  if (existing) return existing.id;
  return saveFood({ name: f.name, brand: f.brand, barcode: f.barcode, servings: f.serving ? [f.serving] : [], per100: f.per100, source: 'fdc', sourceRef: ref, facts: f.facts });
}
