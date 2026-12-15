import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

import {
  buildIdFrom,
  deepLinkTarget,
  encodePath,
  headTags,
  injectHead,
  normalizeBase,
  notFoundPage,
  precacheEntries,
  redirect404Script,
  scopeOf,
  sha256,
  shellBootScript,
  shouldPrecache,
  webManifest,
  withRedirect404,
} from '../scripts/pwa/lib.mjs';

/** Runs the site-wide 404 script for a URL and returns where it redirects (null = stays on the 404 page). */
function run404(href: string, base = '/forge'): string | null {
  const u = new URL(href);
  let target: string | null = null;
  runInNewContext(redirect404Script(base), { location: { pathname: u.pathname, search: u.search, hash: u.hash, replace: (t: string) => (target = t) } });
  return target;
}

/** Runs the shell boot script at a URL; returns the URL it restores (null = untouched). */
function runBoot(href: string, base = '/forge'): string | null {
  const u = new URL(href);
  let restored: string | null = null;
  const listeners: string[] = [];
  runInNewContext(shellBootScript(base), {
    location: { pathname: u.pathname, search: u.search, hash: u.hash },
    history: { state: null, replaceState: (_s: unknown, _t: string, url: string) => (restored = url) },
    window: { addEventListener: (name: string) => listeners.push(name) },
  });
  expect(listeners).toContain('beforeinstallprompt');
  return restored;
}

describe('base path', () => {
  it('normalises the base', () => {
    expect(normalizeBase('/forge/')).toBe('/forge');
    expect(normalizeBase('forge')).toBe('/forge');
    expect(normalizeBase('/')).toBe('');
    expect(normalizeBase('')).toBe('');
    expect(normalizeBase(undefined)).toBe('');
    expect(() => normalizeBase('/a b')).toThrow();
    expect(() => normalizeBase('/x"><script>')).toThrow();
    expect(scopeOf('/forge')).toBe('/forge/');
    expect(scopeOf('')).toBe('/');
  });
});

describe('web manifest', () => {
  it('is installable under /forge/', () => {
    const m = webManifest('/forge', { buildId: 'b1' });
    expect(m.start_url).toBe('/forge/');
    expect(m.scope).toBe('/forge/');
    expect(m.id).toBe('/forge/');
    expect(m.display).toBe('standalone');
    expect(m.orientation).toBe('portrait');
    expect(m.background_color).toBe('#0B0C0E');
    expect(m.short_name.length).toBeLessThanOrEqual(12);
    const icons = m.icons as { src: string; sizes: string; purpose: string }[];
    expect(icons.some((i) => i.sizes === '192x192' && i.purpose === 'any')).toBe(true);
    expect(icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    expect(icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
    for (const i of icons) expect(i.src.startsWith('/forge/')).toBe(true);
    for (const s of m.shortcuts as { url: string }[]) expect(s.url.startsWith('/forge/')).toBe(true);
  });
});

describe('deep links (404.html → app shell)', () => {
  it('redirects only /forge and /forge/* to the shell, keeping query and hash', () => {
    expect(run404('https://x.github.io/forge/nutrition/search')).toBe('/forge/?__route=' + encodeURIComponent('/nutrition/search'));
    expect(run404('https://x.github.io/forge/workout/abc?x=1#top')).toBe('/forge/?__route=' + encodeURIComponent('/workout/abc?x=1#top'));
    expect(run404('https://x.github.io/forge')).toBe('/forge/?__route=%2F');
  });

  it('leaves other 404s on the portfolio alone', () => {
    expect(run404('https://x.github.io/missing-page')).toBeNull();
    expect(run404('https://x.github.io/forgery/thing')).toBeNull();
    expect(run404('https://x.github.io/projects/forge/x')).toBeNull();
  });

  it('the shell restores the route before the app reads the URL', () => {
    expect(runBoot('https://x.github.io/forge/?__route=' + encodeURIComponent('/nutrition/search'))).toBe('/forge/nutrition/search');
    expect(runBoot('https://x.github.io/forge/?__route=' + encodeURIComponent('/workout/abc?x=1#top'))).toBe('/forge/workout/abc?x=1#top');
    expect(runBoot('https://x.github.io/forge/')).toBeNull();
  });

  it('never restores to another origin or outside the base', () => {
    expect(runBoot('https://x.github.io/forge/?__route=' + encodeURIComponent('//evil.example/x'))).toBe('/forge/');
    expect(runBoot('https://x.github.io/forge/?__route=' + encodeURIComponent('https://evil.example/'))).toBe('/forge/');
    expect(runBoot('https://x.github.io/forge/?__route=' + encodeURIComponent('/\\evil.example'))).toBe('/forge/');
  });

  it('round-trips through deepLinkTarget', () => {
    expect(deepLinkTarget('/forge', 'https://x.github.io/forge/progress/exercise/12')).toEqual({ redirect: '/forge/?__route=%2Fprogress%2Fexercise%2F12', restored: '/forge/progress/exercise/12' });
    expect(deepLinkTarget('/forge', 'https://x.github.io/about')).toBeNull();
  });

  it('adds the redirect to an existing 404 page once', () => {
    const html = '<html><head><title>x</title></head><body>nope</body></html>';
    const once = withRedirect404(html, '/forge');
    expect(once).toContain('__route=');
    expect(withRedirect404(once, '/forge')).toBe(once);
    expect(notFoundPage('/forge')).toContain('__route=');
  });
});

describe('index.html head', () => {
  it('adds manifest, icons, iOS tags and viewport-fit=cover', () => {
    const html = '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" /><title>Forge</title></head><body></body></html>';
    const out = injectHead(html, headTags('/forge', [{ media: '(device-width: 390px)', href: 'splash/a.png' }], { buildId: 'b1' }));
    expect(out).toContain('viewport-fit=cover');
    expect(out.match(/name="viewport"/g)).toHaveLength(1);
    expect(out).toContain('<link rel="manifest" href="/forge/manifest.webmanifest">');
    expect(out).toContain('apple-touch-icon');
    expect(out).toContain('apple-mobile-web-app-capable');
    expect(out).toContain('href="/forge/splash/a.png"');
    expect(out).toContain('<meta name="forge-build" content="b1">');
  });
});

describe('precache manifest', () => {
  it('lists the app but not the worker, metadata, maps or launch images', () => {
    expect(shouldPrecache('index.html')).toBe(true);
    expect(shouldPrecache('_expo/static/js/web/[id]-abc.js')).toBe(true);
    expect(shouldPrecache('sw.js')).toBe(false);
    expect(shouldPrecache('version.json')).toBe(false);
    expect(shouldPrecache('metadata.json')).toBe(false);
    expect(shouldPrecache('_expo/static/js/web/entry.js.map')).toBe(false);
    expect(shouldPrecache('splash/iphone-1170x2532.png')).toBe(false);
  });

  it('leaves the exercise illustrations to the runtime cache', () => {
    expect(shouldPrecache('demos/v1/everkinetic/push-up-start.webp')).toBe(false);
    expect(shouldPrecache('demos/v1/everkinetic/ATTRIBUTION.txt')).toBe(false);
    expect(shouldPrecache('assets/demos.png')).toBe(true);
  });

  it('maps index.html to the scope URL, hashes content and keeps URLs as browsers send them', () => {
    const enc = new TextEncoder();
    const entries = precacheEntries([
      { rel: 'sw.js', data: enc.encode('x') },
      { rel: 'index.html', data: enc.encode('<html>') },
      { rel: '_expo/static/js/web/[id]-1.js', data: enc.encode('a') },
      { rel: 'assets/my font.ttf', data: enc.encode('b') },
    ]);
    expect(entries.map((e) => e[0])).toEqual(['', '_expo/static/js/web/[id]-1.js', 'assets/my%20font.ttf']);
    expect(entries[0][1]).toBe(sha256(enc.encode('<html>')).slice(0, 32));
    expect(entries[0][2]).toBe(6);
    // What a browser's URL parser produces for the same path:
    expect(new URL('_expo/static/js/web/[id]-1.js', 'https://x/forge/').pathname).toBe('/forge/' + encodePath('_expo/static/js/web/[id]-1.js'));
    expect(new URL('assets/@scope/a+b,c.png', 'https://x/forge/').pathname).toBe('/forge/' + encodePath('assets/@scope/a+b,c.png'));
  });

  it('build ids sort by time so old caches are pruned oldest first', () => {
    const a = buildIdFrom({ sha: 'abcdef123', date: new Date('2026-01-02T03:04:05Z') });
    const b = buildIdFrom({ sha: '0000000', date: new Date('2026-11-02T03:04:05Z') });
    expect(a).toBe('20260102.030405-abcdef1');
    expect([b, a].sort()).toEqual([a, b]);
  });
});

describe('content security policy', () => {
  it('allows only the hashed boot script, WebAssembly and the known hosts', async () => {
    const { contentSecurityPolicy, shellBootScript: boot } = await import('../scripts/pwa/lib.mjs');
    const { createHash } = await import('node:crypto');
    const csp = contentSecurityPolicy('/forge');
    const hash = createHash('sha256').update(boot('/forge')).digest('base64');
    expect(csp).toContain(`script-src 'self' 'wasm-unsafe-eval' 'sha256-${hash}'`);
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("connect-src 'self' https://world.openfoodfacts.org https://api.nal.usda.gov;");
    expect(csp).toContain("object-src 'none'");
  });

  it('allows only the two privacy-enhanced video players in frames', async () => {
    const { contentSecurityPolicy } = await import('../scripts/pwa/lib.mjs');
    const frame = contentSecurityPolicy('/forge')
      .split('; ')
      .find((d: string) => d.startsWith('frame-src'));
    expect(frame).toBe('frame-src https://www.youtube-nocookie.com https://player.vimeo.com');
    expect(contentSecurityPolicy('/forge')).not.toMatch(/frame-src[^;]*(\*|www\.youtube\.com)/);
  });

  it('adds the configured Supabase project and ignores anything that is not an https URL', async () => {
    const { contentSecurityPolicy } = await import('../scripts/pwa/lib.mjs');
    expect(contentSecurityPolicy('/forge', { supabaseUrl: 'https://abc.supabase.co' })).toContain('https://abc.supabase.co wss://abc.supabase.co');
    expect(contentSecurityPolicy('/forge', { supabaseUrl: 'http://abc.supabase.co' })).not.toContain('abc.supabase.co');
    expect(contentSecurityPolicy('/forge', { supabaseUrl: 'not a url' })).not.toContain('not a url');
  });

  it('is the first tag in the shell head so it covers the boot script', async () => {
    const { headTags } = await import('../scripts/pwa/lib.mjs');
    expect(headTags('/forge', [], { buildId: 'b1' }).startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true);
  });
});
