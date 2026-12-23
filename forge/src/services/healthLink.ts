/**
 * Apple Health through Shortcuts: a personal key that lets an iPhone shortcut send one day's
 * totals (steps, sleep, weight and a few more) to the person's own account. The server keeps only
 * a hash of the key; making a new one stops the old one; disconnecting deletes it. Each send
 * replaces that day's values (it never adds to them); the app receives them with the next sync.
 * See supabase/migrations/20261223000100_accounts_health_link.sql.
 */
import { supabase } from '@/services/supabase';

export interface HealthLinkStatus {
  connected: boolean;
  createdAt: number | null;
  lastUsedAt: number | null;
  last: { date?: string; saved?: string[] } | null;
}

const ms = (v: unknown) => (typeof v === 'string' ? Date.parse(v) || null : null);
const offline = (e: unknown) => /fetch|network|load failed/i.test((e as Error)?.message ?? '');

export async function healthLinkStatus(): Promise<{ status: HealthLinkStatus | null; error: string | null }> {
  const sb = supabase();
  if (!sb) return { status: null, error: 'Accounts aren’t set up in this copy of Forge.' };
  try {
    const { data, error } = await sb.rpc('health_link_status');
    if (error) return { status: null, error: error.message };
    const d = (data ?? {}) as Record<string, unknown>;
    return { status: { connected: !!d.connected, createdAt: ms(d.created_at), lastUsedAt: ms(d.last_used_at), last: (d.last_summary as HealthLinkStatus['last']) ?? null }, error: null };
  } catch (e) {
    return { status: null, error: offline(e) ? 'You appear to be offline.' : (e as Error).message };
  }
}

/** A new key (shown once). Any earlier key stops working. */
export async function createHealthKey(): Promise<{ key: string | null; error: string | null }> {
  const sb = supabase();
  if (!sb) return { key: null, error: 'Accounts aren’t set up in this copy of Forge.' };
  try {
    const { data, error } = await sb.rpc('health_link_create');
    if (error) return { key: null, error: /sign in with email/i.test(error.message) ? 'Sign in with your account first.' : error.message };
    return typeof data === 'string' ? { key: data, error: null } : { key: null, error: 'The server didn’t return a key.' };
  } catch (e) {
    return { key: null, error: offline(e) ? 'You appear to be offline.' : (e as Error).message };
  }
}

export async function revokeHealthKey(): Promise<string | null> {
  const sb = supabase();
  if (!sb) return 'Accounts aren’t set up in this copy of Forge.';
  try {
    const { error } = await sb.rpc('health_link_revoke');
    return error ? error.message : null;
  } catch (e) {
    return offline(e) ? 'You appear to be offline.' : (e as Error).message;
  }
}

/** What the shortcut needs: the address it posts to and the project's public (publishable) key. */
export function shortcutTarget(): { url: string; apikey: string } | null {
  const base = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const apikey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!base || !apikey) return null;
  return { url: `${base.replace(/\/$/, '')}/rest/v1/rpc/health_ingest`, apikey };
}

/** The request body the shortcut sends, with placeholders for the values it fills in. */
export function exampleBody(key: string): string {
  return JSON.stringify({ p_token: key, p_payload: { date: 'yyyy-MM-dd', steps: 0, sleep_minutes: 0, weight_kg: 0 } }, null, 2);
}
