/**
 * Sharing a workout or training plan without an account or a server (AW-11): as a
 * `.forge.json` file, or as plain text with a readable summary and a code block that Forge
 * reads back. Both carry the same snapshot as "Share with friends" (features/social/share.ts):
 * exercises, sets, reps, rest and notes, never target weights or workout history.
 *
 * Anything pasted or opened is untrusted: it is size-limited, decoded without evaluating
 * anything, cleaned of control characters and checked by the strict snapshot schema. Importing
 * always adds new copies (importSnapshot) and never changes what the user already has.
 *
 * Reading a share back lives in shareDecode.ts, which screens load with import() when needed:
 * it brings the schema library, which would otherwise load on every start-up.
 */
import { previewSnapshot, type ShareSnapshot, type SnapshotPreview } from '@/features/social/share';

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
