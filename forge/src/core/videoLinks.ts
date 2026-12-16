/**
 * Video links for exercises and machines (pure; no React, no network).
 *
 * Forge never makes up a video address. A built-in exercise gets a YouTube *search* link (the
 * results are YouTube's, not reviewed by Forge) unless a video in `VERIFIED_VIDEOS` was checked
 * by hand. People can attach their own link to any exercise (`exercise_prefs.video_url`) and to
 * any machine (`equipment.video_url`): https only, at most `VIDEO_URL_MAX` characters.
 *
 * YouTube and Vimeo links can be shown in an embedded player on the web, but only after an
 * explicit "Load video" tap: loading the player contacts that site. YouTube embeds use the
 * privacy-enhanced youtube-nocookie.com host and Vimeo embeds ask for do-not-track (`dnt=1`).
 */

/** Longest link accepted (real video links are well under 200 characters). */
export const VIDEO_URL_MAX = 500;

export type VideoUrlCheck = { ok: true; url: string } | { ok: false; error: string };

/** Hosts that are YouTube (exact names: "youtube.com.example.org" is not YouTube). */
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);
const YOUTU_BE = new Set(['youtu.be', 'www.youtu.be']);
const VIMEO_HOSTS = new Set(['vimeo.com', 'www.vimeo.com', 'player.vimeo.com']);

/** A YouTube video id: exactly 11 characters from the URL-safe base64 alphabet. */
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
/** A Vimeo video id: digits only. */
const VIMEO_ID = /^\d{1,12}$/;
/** Vimeo's unlisted-video hash. */
const VIMEO_HASH = /^[0-9a-f]{6,20}$/i;

interface UrlParts {
  host: string;
  /** Path without the query or fragment, e.g. "/watch". */
  path: string;
  query: Map<string, string>;
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

/**
 * Splits an https URL without relying on a URL implementation (the app runs where `URL` may
 * be a partial polyfill). Null for anything that is not a well-formed https URL with a host name.
 */
function parts(url: string): UrlParts | null {
  const m = /^https:\/\/([^/?#\s]+)([^?#\s]*)(\?[^#\s]*)?(#\S*)?$/i.exec(url);
  if (!m) return null;
  const authority = m[1];
  // user:password@host can disguise where a link goes ("https://youtube.com@evil.example").
  if (authority.includes('@')) return null;
  const hostPort = /^([^:]+)(:(\d{1,5}))?$/.exec(authority);
  if (!hostPort) return null;
  const host = hostPort[1].toLowerCase().replace(/\.$/, '');
  if (host.length > 253 || !host.includes('.')) return null;
  for (const label of host.split('.')) if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) return null;
  if (/^\d+$/.test(host.split('.').pop() ?? '')) return null; // bare IPv4 addresses
  const query = new Map<string, string>();
  for (const pair of (m[3] ?? '').slice(1).split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const key = decode(eq < 0 ? pair : pair.slice(0, eq));
    if (!query.has(key)) query.set(key, eq < 0 ? '' : decode(pair.slice(eq + 1)));
  }
  return { host, path: m[2] || '/', query };
}

/**
 * Checks a link typed or pasted by the user. Trims it, adds nothing and changes nothing else:
 * the saved link is exactly what was entered. Plain "youtube.com/…" without a scheme is
 * accepted as https; http and every other scheme are refused.
 */
export function validateVideoUrl(input: string): VideoUrlCheck {
  const raw = input.trim();
  if (!raw) return { ok: false, error: 'Paste a link to a video.' };
  if (raw.length > VIDEO_URL_MAX) return { ok: false, error: `That link is too long (over ${VIDEO_URL_MAX} characters).` };
  // Control characters and whitespace inside a link are never legitimate.
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f]/.test(raw)) return { ok: false, error: 'A link can’t contain spaces.' };
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
  if (hasScheme && !/^https:\/\//i.test(raw)) return { ok: false, error: /^http:\/\//i.test(raw) ? 'Use a secure link (starting with https://).' : 'Only https:// web links can be saved.' };
  const url = hasScheme ? raw : `https://${raw.replace(/^\/+/, '')}`;
  if (url.length > VIDEO_URL_MAX) return { ok: false, error: `That link is too long (over ${VIDEO_URL_MAX} characters).` };
  if (!parts(url)) return { ok: false, error: 'That doesn’t look like a web link.' };
  return { ok: true, url };
}

/**
 * A stored link that is safe to show and open, or null. Used where a link was not typed in this
 * app's editor: restored backups, synced rows, shared files, and again just before rendering
 * (defence in depth, AW-3). Only an explicit `https://` web address that passes the editor's
 * checks is kept; `javascript:`, `data:`, `http:`, `file:` and every other scheme are refused,
 * as are control characters, spaces, user-info tricks and bare IP addresses.
 */
export function safeVideoUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const url = raw.trim();
  if (!/^https:\/\//i.test(url)) return null;
  const check = validateVideoUrl(url);
  return check.ok && check.url === url ? url : null;
}

/**
 * Any external web address the app may open (help pages, sources): `https:` only by default,
 * `http:` only when the caller allows it. Same host checks as video links.
 */
export function safeExternalUrl(raw: unknown, opts: { allowHttp?: boolean } = {}): string | null {
  if (typeof raw !== 'string') return null;
  const url = raw.trim();
  // eslint-disable-next-line no-control-regex
  if (url.length > 2000 || /[\s\u0000-\u001f\u007f]/.test(url)) return null;
  const https = /^https:\/\//i.test(url) ? url : opts.allowHttp && /^http:\/\//i.test(url) ? `https://${url.slice(7)}` : null;
  return https && parts(https) ? url : null;
}

export type VideoLink =
  | { kind: 'youtube'; id: string; startSec: number | null; url: string }
  | { kind: 'vimeo'; id: string; hash: string | null; url: string }
  | { kind: 'link'; host: string; url: string };

/** "1h2m3s", "2m10s", "95s" or "95" → seconds; null when it is not a time. */
export function parseStartTime(t: string | undefined): number | null {
  if (!t) return null;
  if (/^\d{1,6}$/.test(t)) return Number(t) || null;
  const m = /^(?:(\d{1,2})h)?(?:(\d{1,3})m)?(?:(\d{1,5})s)?$/.exec(t);
  if (!m || !(m[1] || m[2] || m[3])) return null;
  const s = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return s > 0 ? s : null;
}

function youtubeId(p: UrlParts): string | null {
  if (YOUTU_BE.has(p.host)) {
    const id = p.path.split('/')[1] ?? '';
    return YT_ID.test(id) ? id : null;
  }
  if (!YOUTUBE_HOSTS.has(p.host)) return null;
  if (p.path === '/watch' || p.path === '/watch/') {
    const v = p.query.get('v') ?? '';
    return YT_ID.test(v) ? v : null;
  }
  const m = /^\/(shorts|embed|live|v|e)\/([^/]+)\/?$/.exec(p.path);
  return m && YT_ID.test(m[2]) ? m[2] : null;
}

function vimeo(p: UrlParts): { id: string; hash: string | null } | null {
  if (!VIMEO_HOSTS.has(p.host)) return null;
  const seg = p.path.split('/').filter(Boolean);
  if (p.host === 'player.vimeo.com') {
    if (seg[0] !== 'video' || !VIMEO_ID.test(seg[1] ?? '')) return null;
    const h = p.query.get('h') ?? null;
    return { id: seg[1], hash: h && VIMEO_HASH.test(h) ? h : null };
  }
  // vimeo.com/123, vimeo.com/123/abcdef (unlisted), vimeo.com/channels/x/123, vimeo.com/groups/x/videos/123
  let i = 0;
  if (seg[0] === 'channels' && seg.length >= 3) i = 2;
  else if (seg[0] === 'groups' && seg[2] === 'videos' && seg.length >= 4) i = 3;
  else if (seg[0] === 'showcase' && seg[2] === 'video' && seg.length >= 4) i = 3;
  if (!VIMEO_ID.test(seg[i] ?? '') || seg.length > i + 2) return null;
  const hash = seg[i + 1] ?? p.query.get('h') ?? null;
  if (hash != null && !VIMEO_HASH.test(hash)) return null;
  return { id: seg[i], hash };
}

/** What a saved link points at. Unknown or malformed links are plain links to open in the browser. */
export function parseVideoLink(url: string): VideoLink | null {
  const p = parts(url.trim());
  if (!p) return null;
  const yt = youtubeId(p);
  if (yt) return { kind: 'youtube', id: yt, startSec: parseStartTime(p.query.get('t') ?? p.query.get('start')), url };
  const vm = vimeo(p);
  if (vm) return { kind: 'vimeo', id: vm.id, hash: vm.hash, url };
  return { kind: 'link', host: p.host.replace(/^www\./, ''), url };
}

/** The privacy-enhanced embed address for a YouTube or Vimeo link (null for other links). */
export function embedUrlFor(link: VideoLink): string | null {
  if (link.kind === 'youtube') return `https://www.youtube-nocookie.com/embed/${link.id}?rel=0&playsinline=1${link.startSec ? `&start=${link.startSec}` : ''}`;
  if (link.kind === 'vimeo') return `https://player.vimeo.com/video/${link.id}?dnt=1${link.hash ? `&h=${link.hash}` : ''}`;
  return null;
}

/** Host the embedded player loads from, for the privacy note. */
export function embedHostFor(link: VideoLink): string | null {
  return link.kind === 'youtube' ? 'youtube-nocookie.com' : link.kind === 'vimeo' ? 'player.vimeo.com' : null;
}

/** Where a link goes, in words: "YouTube", "Vimeo" or the site's name ("example.com"). */
export function videoSiteName(link: VideoLink): string {
  return link.kind === 'youtube' ? 'YouTube' : link.kind === 'vimeo' ? 'Vimeo' : link.host;
}

/** The search phrase used for an exercise: "<name> form". */
export function videoSearchQuery(exerciseName: string): string {
  return `${exerciseName.replace(/\s+/g, ' ').trim()} form`;
}

/** YouTube search results for "<exercise name> form". Results are YouTube's, not reviewed by Forge. */
export function youtubeSearchUrl(exerciseName: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(videoSearchQuery(exerciseName)).replace(/%20/g, '+')}`;
}
