/**
 * ai-proxy — Supabase Edge Function that holds the AI provider keys.
 *
 * The app sends one turn at a time (history + new input). This function adds the server-side
 * system prompt and tool definitions, calls the provider, and returns the reply plus any tool
 * calls. Tools run on the user's phone against local data, so this server never stores or sees
 * more than the messages of the current request. Nothing is logged except usage counters.
 *
 * Secrets (supabase secrets set ...): ANTHROPIC_API_KEY, optional OPENAI_API_KEY + AI_OPENAI_MODEL,
 * optional AI_ANTHROPIC_MODEL, AI_DAILY_REQUEST_LIMIT (per email account, default 300),
 * AI_ANON_DAILY_LIMIT (per anonymous session, default 50), AI_GLOBAL_DAILY_LIMIT (all users
 * together, default 2000: the hard cap on what the owner's provider key can be charged per day),
 * AI_ALLOW_ANONYMOUS ("false" requires an email account), ALLOWED_ORIGINS (see _shared/http.ts).
 * SUPABASE_URL and the project's keys are provided by the platform.
 */
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import OpenAI from 'openai';

import { MAX_REQUEST_BYTES, type ProxyError, type ProxyRequest } from '../_shared/aiTools.ts';
import { anonKey, bearer, corsHeaders, originAllowed, readCapped, serviceKey } from '../_shared/http.ts';
import { anthropicTurn } from './anthropic.ts';
import { openaiConfigured, openaiTurn } from './openai.ts';
import { validateRequest } from './validate.ts';

const intEnv = (name: string, fallback: number) => {
  const n = Number(Deno.env.get(name));
  return Deno.env.get(name) != null && Number.isInteger(n) && n >= 0 ? n : fallback;
};

Deno.serve(async (req) => {
  const CORS = corsHeaders(req);
  const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra } });
  const fail = (status: number, code: ProxyError['code'], error: string, retry?: number) => json({ error, code, retry_after_sec: retry } satisfies ProxyError, status, retry ? { 'Retry-After': String(retry) } : {});

  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail(405, 'bad_request', 'POST only');
  if (!originAllowed(req)) return fail(403, 'unauthorized', 'This site may not use the assistant server');

  const token = bearer(req);
  if (!token) return fail(401, 'unauthorized', 'Sign-in required');
  const url = Deno.env.get('SUPABASE_URL')!;
  const authClient = createClient(url, anonKey(), { auth: { persistSession: false } });
  const { data: auth, error: authErr } = await authClient.auth.getUser(token);
  if (authErr || !auth.user) return fail(401, 'unauthorized', 'Session expired — sign in again');
  const anonymous = auth.user.is_anonymous === true;
  if (anonymous && Deno.env.get('AI_ALLOW_ANONYMOUS') === 'false') return fail(401, 'unauthorized', 'Sign in with your email (Settings → Backup & sync) to use the assistant');

  // Size is checked while reading, before the whole body is in memory.
  const raw = await readCapped(req, MAX_REQUEST_BYTES);
  if (raw == null) return fail(413, 'too_large', 'Conversation is too long — start a new one');
  let body: ProxyRequest;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, 'bad_request', 'Invalid JSON');
  }
  const invalid = validateRequest(body);
  if (invalid) return fail(400, 'bad_request', invalid);

  if (body.provider === 'anthropic' && !Deno.env.get('ANTHROPIC_API_KEY')) return fail(503, 'not_configured', 'Anthropic is not configured on this server');
  if (body.provider === 'openai' && !openaiConfigured()) return fail(503, 'not_configured', 'OpenAI is not configured on this server');

  // Per-user and server-wide daily quotas, counted atomically in Postgres (migrations: ai_quota_hit).
  // Refused requests are not counted, so nobody can use up the shared budget by hammering.
  const admin = createClient(url, serviceKey(), { auth: { persistSession: false } });
  const limit = anonymous ? intEnv('AI_ANON_DAILY_LIMIT', 50) : intEnv('AI_DAILY_REQUEST_LIMIT', 300);
  let verdict: string;
  const quota = await admin.rpc('ai_quota_hit', { p_user: auth.user.id, p_limit: limit, p_global_limit: intEnv('AI_GLOBAL_DAILY_LIMIT', 2000) });
  if (!quota.error) verdict = String(quota.data);
  else {
    // Database without the hardening migration yet: fall back to the per-user counter.
    const legacy = await admin.rpc('ai_usage_hit', { p_user: auth.user.id, p_limit: limit });
    if (legacy.error) return fail(503, 'upstream', 'Usage check failed — try again');
    verdict = legacy.data === false ? 'user_limit' : 'ok';
  }
  if (verdict === 'user_limit')
    return fail(429, 'rate_limited', anonymous ? 'Daily assistant limit reached — sign in with your email for more, or wait until midnight UTC' : 'Daily assistant limit reached — it resets at midnight UTC', 3600);
  if (verdict === 'global_limit') return fail(429, 'rate_limited', 'The assistant has reached today’s limit on this server — try again tomorrow', 3600);
  if (verdict !== 'ok') return fail(503, 'upstream', 'Usage check failed — try again');

  try {
    const out = body.provider === 'anthropic' ? await anthropicTurn(body) : await openaiTurn(body);
    if (out.usage) await admin.rpc('ai_usage_tokens', { p_user: auth.user.id, p_input: out.usage.input_tokens, p_output: out.usage.output_tokens });
    return json(out);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError || err instanceof OpenAI.RateLimitError) return fail(429, 'rate_limited', 'The AI provider is busy — try again shortly', 30);
    if (err instanceof Anthropic.BadRequestError || err instanceof OpenAI.BadRequestError) return fail(400, 'bad_request', 'The conversation could not be processed — start a new one');
    if (err instanceof Anthropic.APIError || err instanceof OpenAI.APIError) return fail(502, 'upstream', 'The AI provider returned an error');
    return fail(502, 'upstream', 'Could not reach the AI provider');
  }
});
