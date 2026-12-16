/**
 * Sharing a workout or training plan without an account or a server (AW-11): as a
 * `.forge.json` file, or as plain text with a readable summary and a code block that Forge
 * reads back. Both carry the same snapshot as "Share with friends" (features/social/share.ts):
 * exercises, sets, reps, rest and notes, never target weights or workout history.
 *
 * Anything pasted or opened is untrusted: it is size-limited, decoded without evaluating
 * anything, cleaned of control characters and checked by the strict snapshot schema. Importing
 * always adds new copies (importSnapshot) and never changes what the user already has.
 */
import { jsonDepth, MAX_JSON_DEPTH, withoutUnsafeKeys } from '@/db/jsonShape';
import { previewSnapshot, type ShareSnapshot, type SnapshotPreview } from '@/features/social/share';
import { parseSnapshot } from '@/features/social/shareSchema';

export const CODE_START = '--- forge share v1 ---';
export const CODE_END = '--- end of forge share ---';
/** Pasted text or opened files larger than this are refused before decoding. */
export const MAX_SHARE_CHARS = 2_000_000;
/** Codes longer than this are too long for most messaging apps; the file is offered instead. */
export const LONG_CODE_CHARS = 60_000;

function utf8ToBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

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

/** The file's contents (pretty-printed so it is readable in any text editor). */
export function shareFileText(s: ShareSnapshot): string {
  return JSON.stringify(s, null, 2);
}

/** "Push A.forge.json", with characters file systems reject removed. */
export function shareFileName(name: string): string {
  const clean = name
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ') // eslint-disable-line no-control-regex
    .replace(/\.{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '')
    .trim()
    .slice(0, 60)
    .trim();
  return `${clean || 'forge-share'}.forge.json`;
}

/** Readable summary, then the code. Pasting the whole message (or just the code) imports it. */
export function shareText(s: ShareSnapshot, p: SnapshotPreview = previewSnapshot(s)): string {
  const lines = [`${p.name} (Forge ${p.kind === 'program' ? 'training plan' : 'workout'})`, p.subtitle, ''];
  for (const t of p.templates) {
    if (p.kind === 'program') lines.push(t.name);
    t.exercises.forEach((e, i) => lines.push(`${p.kind === 'program' ? '  ' : ''}${i + 1}. ${e.name}${e.sets ? ` · ${e.sets} × ${e.reps || '?'}` : ''}`));
    lines.push('');
  }
  lines.push('To add it in Forge: Profile → Export & import → Import a shared workout or plan, then paste this message.', '', CODE_START);
  const code = utf8ToBase64(JSON.stringify(s));
  for (let i = 0; i < code.length; i += 76) lines.push(code.slice(i, i + 76));
  lines.push(CODE_END);
  return lines.join('\n');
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
