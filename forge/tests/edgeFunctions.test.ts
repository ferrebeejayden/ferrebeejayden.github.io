/**
 * The delete-account and ai-proxy edge functions, run in Node with a stand-in for the Deno
 * globals and the Supabase client (the SQL they call is tested against PostgreSQL in supabase/tests).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const env: Record<string, string | undefined> = {};
const handlers: ((req: Request) => Promise<Response>)[] = [];
(globalThis as unknown as { Deno: unknown }).Deno = { env: { get: (k: string) => env[k] }, serve: (h: (req: Request) => Promise<Response>) => handlers.push(h) };

const calls: { rpc: { name: string; args: Record<string, unknown> }[]; deleted: string[] } = { rpc: [], deleted: [] };
const rpcResult: Record<string, { data: unknown; error: unknown }> = {};
const USERS: Record<string, { id: string; is_anonymous: boolean }> = { 'tok-alice': { id: 'alice', is_anonymous: false }, 'tok-anon': { id: 'anon-1', is_anonymous: true } };
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      getUser: async (t: string) => (USERS[t] ? { data: { user: USERS[t] }, error: null } : { data: { user: null }, error: { message: 'bad jwt' } }),
      admin: { deleteUser: async (id: string) => (calls.deleted.push(id), { error: null }) },
    },
    rpc: async (name: string, args: Record<string, unknown>) => (calls.rpc.push({ name, args }), rpcResult[name] ?? { data: null, error: null }),
  }),
}));
const turns: unknown[] = [];
vi.mock('../supabase/functions/ai-proxy/anthropic.ts', () => ({ anthropicTurn: async (b: unknown) => (turns.push(b), { text: 'hi', tool_calls: [], usage: { input_tokens: 10, output_tokens: 5 } }) }));
vi.mock('../supabase/functions/ai-proxy/openai.ts', () => ({ openaiConfigured: () => false, openaiTurn: async () => ({}) }));

let deleteAccount: (req: Request) => Promise<Response>;
let aiProxy: (req: Request) => Promise<Response>;
beforeAll(async () => {
  await import('../supabase/functions/delete-account/index.ts');
  await import('../supabase/functions/ai-proxy/index.ts');
  [deleteAccount, aiProxy] = handlers;
});
beforeEach(() => {
  for (const k of Object.keys(env)) delete env[k];
  for (const k of Object.keys(rpcResult)) delete rpcResult[k];
  calls.rpc = [];
  calls.deleted = [];
  turns.length = 0;
  env.SUPABASE_URL = 'https://example.supabase.co';
  env.ANTHROPIC_API_KEY = 'test-key';
});

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://example.supabase.co/functions/v1/x', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('delete-account', () => {
  it('requires a valid session and an explicit confirmation', async () => {
    expect((await deleteAccount(post({ confirm: 'DELETE' }))).status).toBe(401);
    expect((await deleteAccount(post({ confirm: 'DELETE' }, auth('forged')))).status).toBe(401);
    expect((await deleteAccount(post({}, auth('tok-alice')))).status).toBe(400);
    expect((await deleteAccount(post('not json', auth('tok-alice')))).status).toBe(400);
    expect(calls.rpc).toHaveLength(0);
    expect(calls.deleted).toHaveLength(0);
  });

  it('deletes the caller’s server rows, then the sign-in — never someone named in the body', async () => {
    rpcResult.delete_user_data = { data: { sync_rows: 3, ai_usage: 1, profile: 1 }, error: null };
    const res = await deleteAccount(post({ confirm: 'DELETE', user_id: 'victim', p_user: 'victim' }, auth('tok-alice')));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true, removed: { sync_rows: 3, ai_usage: 1, profile: 1 } });
    expect(calls.rpc).toEqual([{ name: 'delete_user_data', args: { p_user: 'alice' } }]);
    expect(calls.deleted).toEqual(['alice']);
  });

  it('keeps the sign-in when the data could not be deleted (so the person can retry)', async () => {
    rpcResult.delete_user_data = { data: null, error: { message: 'boom' } };
    expect((await deleteAccount(post({ confirm: 'DELETE' }, auth('tok-alice')))).status).toBe(503);
    expect(calls.deleted).toHaveLength(0);
  });

  it('refuses browsers on other sites when ALLOWED_ORIGINS is set; native apps send no Origin', async () => {
    env.ALLOWED_ORIGINS = 'https://owner.github.io';
    expect((await deleteAccount(post({ confirm: 'DELETE' }, { ...auth('tok-alice'), Origin: 'https://evil.example' }))).status).toBe(403);
    const ok = await deleteAccount(post({ confirm: 'DELETE' }, { ...auth('tok-alice'), Origin: 'https://owner.github.io' }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://owner.github.io');
    expect((await deleteAccount(post({ confirm: 'DELETE' }, auth('tok-alice')))).status).toBe(200);
  });
});

describe('ai-proxy', () => {
  const turn = { provider: 'anthropic', task: 'chat', permissions: {}, history: [], input: { type: 'text', text: 'How was my week?' } };

  it('counts against per-user and global daily limits, then calls the provider', async () => {
    rpcResult.ai_quota_hit = { data: 'ok', error: null };
    const res = await aiProxy(post(turn, auth('tok-alice')));
    expect(res.status).toBe(200);
    expect(calls.rpc[0]).toEqual({ name: 'ai_quota_hit', args: { p_user: 'alice', p_limit: 300, p_global_limit: 2000 } });
    expect(calls.rpc[1]).toMatchObject({ name: 'ai_usage_tokens', args: { p_user: 'alice', p_input: 10, p_output: 5 } });
    expect(turns).toHaveLength(1);
  });

  it('gives anonymous sessions a smaller limit, or refuses them when AI_ALLOW_ANONYMOUS=false', async () => {
    rpcResult.ai_quota_hit = { data: 'ok', error: null };
    env.AI_ANON_DAILY_LIMIT = '20';
    expect((await aiProxy(post(turn, auth('tok-anon')))).status).toBe(200);
    expect(calls.rpc[0].args).toMatchObject({ p_user: 'anon-1', p_limit: 20 });
    env.AI_ALLOW_ANONYMOUS = 'false';
    const res = await aiProxy(post(turn, auth('tok-anon')));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toMatch(/Sign in with your email/);
    expect(turns).toHaveLength(1);
  });

  it('stops at the server-wide limit and when the user is over theirs', async () => {
    rpcResult.ai_quota_hit = { data: 'global_limit', error: null };
    const g = await aiProxy(post(turn, auth('tok-alice')));
    expect(g.status).toBe(429);
    expect((await g.json()).error).toMatch(/limit on this server/);
    rpcResult.ai_quota_hit = { data: 'user_limit', error: null };
    expect((await aiProxy(post(turn, auth('tok-alice')))).status).toBe(429);
    expect(turns).toHaveLength(0);
  });

  it('falls back to the old per-user counter on a database without the new function', async () => {
    rpcResult.ai_quota_hit = { data: null, error: { message: 'Could not find the function', code: 'PGRST202' } };
    rpcResult.ai_usage_hit = { data: false, error: null };
    expect((await aiProxy(post(turn, auth('tok-alice')))).status).toBe(429);
    expect(calls.rpc.map((c) => c.name)).toEqual(['ai_quota_hit', 'ai_usage_hit']);
  });

  it('refuses oversized bodies before reading them, with or without a Content-Length', async () => {
    rpcResult.ai_quota_hit = { data: 'ok', error: null };
    const big = JSON.stringify({ ...turn, history: [{ role: 'user', content: 'x'.repeat(1_300_000) }] });
    expect((await aiProxy(post(big, { ...auth('tok-alice'), 'Content-Length': String(big.length) }))).status).toBe(413);
    const stream = new ReadableStream({
      start(c) {
        for (let i = 0; i < 20; i++) c.enqueue(new TextEncoder().encode('x'.repeat(100_000)));
        c.close();
      },
    });
    const chunked = new Request('https://example.supabase.co/functions/v1/ai-proxy', { method: 'POST', headers: auth('tok-alice'), body: stream, duplex: 'half' } as RequestInit);
    expect((await aiProxy(chunked)).status).toBe(413);
    expect(calls.rpc).toHaveLength(0);
  });

  it('needs a valid session', async () => {
    expect((await aiProxy(post(turn))).status).toBe(401);
    expect((await aiProxy(post(turn, auth('forged')))).status).toBe(401);
  });
});
