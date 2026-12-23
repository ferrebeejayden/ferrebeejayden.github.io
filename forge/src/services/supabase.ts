/**
 * Optional Supabase backend (account, cloud backup/sync, AI proxy auth).
 * Configure with EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY (the anon key is a
 * public client key; access is enforced by row-level security). Without them every feature that
 * needs the backend reports "not configured" and the app keeps working offline.
 */
import 'react-native-url-polyfill/auto';

import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const URL_ = process.env.EXPO_PUBLIC_SUPABASE_URL;
const ANON = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

/** SecureStore values should stay under ~2 KB, so long session JSON is split into chunks. */
const CHUNK = 1800;
const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const n = Number(await SecureStore.getItemAsync(`${key}.n`));
    if (!n) return SecureStore.getItemAsync(key);
    const parts = await Promise.all(Array.from({ length: n }, (_, i) => SecureStore.getItemAsync(`${key}.${i}`)));
    return parts.some((p) => p == null) ? null : parts.join('');
  },
  async setItem(key: string, value: string): Promise<void> {
    await secureStorage.removeItem(key);
    const n = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < n; i++) await SecureStore.setItemAsync(`${key}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK));
    await SecureStore.setItemAsync(`${key}.n`, String(n));
  },
  async removeItem(key: string): Promise<void> {
    const n = Number(await SecureStore.getItemAsync(`${key}.n`));
    for (let i = 0; i < n; i++) await SecureStore.deleteItemAsync(`${key}.${i}`);
    await SecureStore.deleteItemAsync(`${key}.n`);
    await SecureStore.deleteItemAsync(key);
  },
};

let client: SupabaseClient | null = null;

export const backendConfigured = () => !!URL_ && !!ANON;
/** Friends works in this build: the optional server, or the stand-in Friends server of test builds (EXPO_PUBLIC_SOCIAL_STUB). */
export const friendsConfigured = () => process.env.EXPO_PUBLIC_SOCIAL_STUB === '1' || backendConfigured();

export function supabase(): SupabaseClient | null {
  if (!backendConfigured()) return null;
  return (client ??= createClient(URL_!, ANON!, {
    auth: { storage: Platform.OS === 'web' ? undefined : secureStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  }));
}

/**
 * A client fixed to one signed-in session's access token, with no sign-in state of its own. A
 * sync round uses it from start to finish, so signing out, signing in as someone else or an email
 * link opened in another tab during the round can't make it read or write another account.
 */
export function clientFor(accessToken: string): SupabaseClient | null {
  if (!backendConfigured()) return null;
  return createClient(URL_!, ANON!, { accessToken: async () => accessToken });
}

export async function currentSession(): Promise<Session | null> {
  const s = supabase();
  if (!s) return null;
  const { data } = await s.auth.getSession();
  return data.session;
}

/**
 * Session for calling the AI proxy. Uses the signed-in account if there is one, otherwise an
 * anonymous Supabase session (requires "Allow anonymous sign-ins" in the Supabase project) so
 * the assistant works without creating an account.
 */
export async function sessionForAi(): Promise<Session | null> {
  const existing = await currentSession();
  if (existing) return existing;
  const s = supabase();
  if (!s) return null;
  const { data, error } = await s.auth.signInAnonymously();
  return error ? null : data.session;
}

export const functionUrl = (name: string) => (URL_ ? `${URL_.replace(/\/$/, '')}/functions/v1/${name}` : null);
