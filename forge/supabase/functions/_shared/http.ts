/**
 * Small helpers shared by Forge's edge functions: CORS, capped request bodies and the platform's
 * API keys (works with both the legacy anon/service_role keys and the newer publishable/secret keys).
 *
 * Optional secret ALLOWED_ORIGINS (comma-separated, e.g. "https://<you>.github.io"): browsers on
 * other sites are refused. Native apps send no Origin header and are unaffected. Without it any
 * origin may call (the bearer token is still required).
 */

const allowedOrigins = () =>
  (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);

export function corsHeaders(req: Request): Record<string, string> {
  const allowed = allowedOrigins();
  const origin = req.headers.get('Origin');
  const allow = !allowed.length ? '*' : origin && allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, content-type, x-client-info, apikey',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    ...(allowed.length ? { Vary: 'Origin' } : {}),
  };
}

/** False only for a browser request from a site that is not in ALLOWED_ORIGINS. */
export function originAllowed(req: Request): boolean {
  const allowed = allowedOrigins();
  const origin = req.headers.get('Origin');
  return !allowed.length || !origin || allowed.includes(origin);
}

/** Reads the body as text, giving up (null) as soon as it exceeds `max` bytes. */
export async function readCapped(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > max) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    buf.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(buf);
}

const keyFrom = (name: string): string | undefined => {
  try {
    return (JSON.parse(Deno.env.get(name) ?? '{}') as Record<string, string>).default;
  } catch {
    return undefined;
  }
};

/** Public client key (respects row-level security). */
export const anonKey = () => Deno.env.get('SUPABASE_ANON_KEY') ?? keyFrom('SUPABASE_PUBLISHABLE_KEYS') ?? '';
/** Server-only key (bypasses row-level security). Never sent to the app. */
export const serviceKey = () => Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? keyFrom('SUPABASE_SECRET_KEYS') ?? '';

export const bearer = (req: Request) => req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') || null;
