import type { ProxyError, ProxyRequest, ProxyResponse } from '@shared/aiTools';

import { backendConfigured, functionUrl, sessionForAi } from '@/services/supabase';

export class AiError extends Error {
  constructor(
    message: string,
    readonly code: ProxyError['code'] | 'offline',
    readonly retryAfterSec?: number,
  ) {
    super(message);
  }
}

export const aiAvailable = () => backendConfigured();

/** Sends one turn to the ai-proxy edge function. Provider keys live only on that server. */
export async function sendTurn(req: ProxyRequest, signal?: AbortSignal): Promise<ProxyResponse> {
  const url = functionUrl('ai-proxy');
  if (!url) throw new AiError('The assistant server is not configured in this build.', 'not_configured');
  const session = await sessionForAi();
  if (!session) throw new AiError('Could not start an assistant session. Check your connection.', 'unauthorized');
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(req),
      signal,
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new AiError('You appear to be offline. Everything else in Forge still works.', 'offline');
  }
  const body = (await res.json().catch(() => null)) as ProxyResponse | ProxyError | null;
  if (!res.ok || !body || 'error' in body) {
    const err = body && 'error' in body ? body : null;
    throw new AiError(err?.error ?? `Assistant error (${res.status})`, err?.code ?? 'upstream', err?.retry_after_sec);
  }
  return body;
}
