/**
 * delete-account — permanently deletes the caller's Forge account: every server row they own
 * (cloud sync copy, assistant usage counters, Friends profile, friendships, invites, posts, kudos,
 * shared templates/programs, challenges and memberships, rate-limit counters) and then the sign-in
 * itself. Data on the person's devices is not touched.
 *
 * Request: POST with the user's access token (Authorization: Bearer …) and body {"confirm":"DELETE"}.
 * The user id always comes from the verified token, never from the request body.
 * Deploy: supabase functions deploy delete-account (JWT verification stays on).
 */
import { createClient } from '@supabase/supabase-js';

import { anonKey, bearer, corsHeaders, originAllowed, readCapped, serviceKey } from '../_shared/http.ts';

Deno.serve(async (req) => {
  const CORS = corsHeaders(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!originAllowed(req)) return json({ error: 'This site may not call this server' }, 403);

  const token = bearer(req);
  if (!token) return json({ error: 'Sign-in required' }, 401);
  const url = Deno.env.get('SUPABASE_URL')!;
  const authClient = createClient(url, anonKey(), { auth: { persistSession: false } });
  const { data: auth, error: authErr } = await authClient.auth.getUser(token);
  if (authErr || !auth.user) return json({ error: 'Session expired — sign in again' }, 401);

  const raw = await readCapped(req, 1024);
  let confirm: unknown = null;
  try {
    confirm = raw ? (JSON.parse(raw) as { confirm?: unknown }).confirm : null;
  } catch {
    /* handled below */
  }
  if (confirm !== 'DELETE') return json({ error: 'Missing confirmation' }, 400);

  const admin = createClient(url, serviceKey(), { auth: { persistSession: false } });
  // 1. Rows (explicitly, so a partially failed run is easy to retry and the counts are reported).
  const { data: removed, error: dataErr } = await admin.rpc('delete_user_data', { p_user: auth.user.id });
  if (dataErr) return json({ error: 'Could not delete your data — nothing was removed from your account yet. Try again.' }, 503);
  // 2. The sign-in. Every user-owned table also cascades from auth.users, so nothing can be left behind.
  const { error: userErr } = await admin.auth.admin.deleteUser(auth.user.id);
  if (userErr) return json({ error: 'Your data was deleted but the sign-in could not be removed. Try again.' }, 503);
  return json({ deleted: true, removed });
});
