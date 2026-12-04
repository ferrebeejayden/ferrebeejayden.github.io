/**
 * food-search — Supabase Edge Function that searches USDA FoodData Central for the app, so
 * the web version can search online without shipping an API key in browser code.
 *
 * Optional: the app works fully offline without it (bundled foods), and users can still
 * use their own free key instead. Requires the app's Supabase session (anonymous sign-in
 * is fine); validates input, rate-limits per user (best effort, per instance) and returns
 * only the fields the app parses. Nothing is stored or logged.
 *
 * Secrets (supabase secrets set ...): FDC_API_KEY (free from api.data.gov), optional
 * FOOD_SEARCH_PER_MINUTE (default 20), FOOD_SEARCH_PER_DAY (default 500),
 * FOOD_SEARCH_UPSTREAM_PER_MINUTE (default 15), ALLOWED_ORIGINS (as for the other functions).
 * SUPABASE_URL / SUPABASE_ANON_KEY are
 * provided by the platform.
 */
import { createClient } from '@supabase/supabase-js';

import { createHandler } from './handler.ts';

const authClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
const int = (name: string, fallback: number) => {
  const n = Number(Deno.env.get(name));
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

Deno.serve(
  createHandler({
    apiKey: Deno.env.get('FDC_API_KEY'),
    verifyUser: async (token) => {
      const { data, error } = await authClient.auth.getUser(token);
      return error || !data.user ? null : data.user.id;
    },
    fetch: (input, init) => fetch(input, init),
    now: () => Date.now(),
    perMinute: int('FOOD_SEARCH_PER_MINUTE', 20),
    perDay: int('FOOD_SEARCH_PER_DAY', 500),
    upstreamPerMinute: int('FOOD_SEARCH_UPSTREAM_PER_MINUTE', 15),
    allowedOrigins: (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(','),
  }),
);
