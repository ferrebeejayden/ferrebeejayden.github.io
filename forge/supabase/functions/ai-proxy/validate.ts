/** Structural validation of ai-proxy request bodies (pure, so it is unit-tested in the app's test suite). */
import { IMAGE_TYPES, MAX_IMAGE_CHARS, type DataCategory, type ProxyRequest } from '../_shared/aiTools.ts';

export const MAX_HISTORY = 200;

const CATEGORIES: DataCategory[] = ['training', 'nutrition', 'body', 'sleep_recovery', 'activity', 'profile'];

/** Structural validation of the request body. Returns an error message or null. */
export function validateRequest(b: unknown): string | null {
  if (!b || typeof b !== 'object') return 'Body must be an object';
  const r = b as Partial<ProxyRequest>;
  if (r.provider !== 'anthropic' && r.provider !== 'openai') return 'Unknown provider';
  if (r.task !== 'chat' && r.task !== 'log' && r.task !== 'insight') return 'Unknown task';
  if (!r.permissions || typeof r.permissions !== 'object' || Object.keys(r.permissions).some((k) => !CATEGORIES.includes(k as DataCategory))) return 'Invalid permissions';
  if (!Array.isArray(r.history) || r.history.length > MAX_HISTORY) return 'Invalid history';
  const i = r.input as ProxyRequest['input'] | undefined;
  if (!i) return 'Missing input';
  if (i.type === 'text') {
    if (typeof i.text !== 'string' || !i.text.trim() || i.text.length > 4000) return 'Message must be 1–4000 characters';
    if (i.data != null && (typeof i.data !== 'string' || i.data.length > 60000)) return 'Data snapshot too large';
    if (i.image != null) {
      const img = i.image;
      if (typeof img !== 'object' || !IMAGE_TYPES.includes(img.media_type) || typeof img.data !== 'string') return 'Invalid image';
      if (!img.data.length || img.data.length > MAX_IMAGE_CHARS) return 'Photo is too large';
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(img.data)) return 'Image must be base64';
    }
  } else if (i.type === 'tool_results') {
    if (!Array.isArray(i.results) || !i.results.length || i.results.some((x) => typeof x?.id !== 'string' || typeof x?.content !== 'string' || x.content.length > 60000)) return 'Invalid tool results';
  } else return 'Unknown input type';
  return null;
}
