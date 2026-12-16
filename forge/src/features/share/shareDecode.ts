/**
 * Reads a shared workout or plan back from a file, a pasted message or just the code (see
 * shareCode.ts for the format). Screens load this module with import() when they need it, so
 * the schema library (zod, through shareSchema.ts) is not part of the start-up bundle.
 */
import { jsonDepth, MAX_JSON_DEPTH, withoutUnsafeKeys } from '@/db/jsonShape';
import type { ShareSnapshot } from '@/features/social/share';
import { parseSnapshot } from '@/features/social/shareSchema';

import { CODE_END, CODE_START, MAX_SHARE_CHARS } from './shareCode';

export { parseSnapshot };

function base64ToUtf8(s: string): string | null {
  try {
    const bin = atob(s);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Strips control and direction-override characters from every string (keeps new lines in text). */
function cleanStrings(v: unknown): unknown {
  if (typeof v === 'string') return v.replace(/[\u0000-\u0009\u000b-\u001f\u007f‪-‮⁦-⁩]/g, ''); // eslint-disable-line no-control-regex
  if (Array.isArray(v)) return v.map(cleanStrings);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanStrings(x)]));
  return v;
}

export type DecodeResult = { ok: true; snapshot: ShareSnapshot } | { ok: false; error: string };

/**
 * Reads a shared workout or plan from a file's contents, a whole pasted message, or just the
 * code. Never throws.
 */
export function decodeShare(input: unknown): DecodeResult {
  if (typeof input !== 'string' || !input.trim()) return { ok: false, error: 'Paste the shared text or choose a file first.' };
  if (input.length > MAX_SHARE_CHARS) return { ok: false, error: 'That is too large to be a shared workout or plan.' };
  let json: string | null;
  const text = input.trim();
  const start = text.indexOf(CODE_START);
  if (start >= 0) {
    const end = text.indexOf(CODE_END, start);
    json = base64ToUtf8(text.slice(start + CODE_START.length, end < 0 ? undefined : end).replace(/[^A-Za-z0-9+/=]/g, ''));
  } else if (text.startsWith('{')) json = text;
  else json = /^[A-Za-z0-9+/=\s]+$/.test(text) ? base64ToUtf8(text.replace(/\s/g, '')) : null;
  if (!json) return { ok: false, error: 'That isn’t a Forge share. Copy the whole message, including the code at the end.' };
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: 'This shared item is damaged. Ask for it to be shared again.' };
  }
  if (jsonDepth(raw) > MAX_JSON_DEPTH) return { ok: false, error: 'This shared item is damaged.' };
  if (raw && typeof raw === 'object' && (raw as { format?: unknown }).format === 'forge-backup') return { ok: false, error: 'That is a full backup. Restore it from Export & import instead.' };
  const r = parseSnapshot(cleanStrings(withoutUnsafeKeys(raw)));
  return r.ok ? { ok: true, snapshot: r.snapshot } : { ok: false, error: r.error };
}
