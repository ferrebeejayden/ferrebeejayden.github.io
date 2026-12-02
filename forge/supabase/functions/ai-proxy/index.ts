/**
 * ai-proxy — Supabase Edge Function that holds the AI provider keys.
 *
 * The app sends one turn at a time (history + new input). This function adds the server-side
 * system prompt and tool definitions, calls the provider, and returns the reply plus any tool
 * calls. Tools run on the user's phone against local data, so this server never stores or sees
 * more than the messages of the current request. Nothing is logged except usage counters.
 *
 * Secrets (supabase secrets set ...): ANTHROPIC_API_KEY, optional OPENAI_API_KEY + AI_OPENAI_MODEL,
 * optional AI_ANTHROPIC_MODEL, AI_DAILY_REQUEST_LIMIT (default 300).
 * SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
 */
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import OpenAI from 'openai';

import { MAX_REQUEST_BYTES, type ProxyError, type ProxyRequest } from '../_shared/aiTools.ts';
import { anthropicTurn } from './anthropic.ts';
import { openaiConfigured, openaiTurn } from './openai.ts';
import { validateRequest } from './validate.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-client-info, apikey',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra } });
const fail = (status: number, code: ProxyError['code'], error: string, retry?: number) => json({ error, code, retry_after_sec: retry } satisfies ProxyError, status, retry ? { 'Retry-After': String(retry) } : {});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail(405, 'bad_request', 'POST only');

  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return fail(401, 'unauthorized', 'Sign-in required');
  const url = Deno.env.get('SUPABASE_URL')!;
  const authClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
  const { data: auth, error: authErr } = await authClient.auth.getUser(token);
  if (authErr || !auth.user) return fail(401, 'unauthorized', 'Session expired — sign in again');

  const raw = await req.text();
  if (raw.length > MAX_REQUEST_BYTES) return fail(413, 'too_large', 'Conversation is too long — start a new one');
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

  // Per-user daily quota, counted atomically in Postgres (see migrations: ai_usage_hit).
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const limit = Number(Deno.env.get('AI_DAILY_REQUEST_LIMIT') ?? 300);
  const { data: allowed, error: quotaErr } = await admin.rpc('ai_usage_hit', { p_user: auth.user.id, p_limit: limit });
  if (quotaErr) return fail(503, 'upstream', 'Usage check failed — try again');
  if (allowed === false) return fail(429, 'rate_limited', 'Daily assistant limit reached — it resets at midnight UTC', 3600);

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
