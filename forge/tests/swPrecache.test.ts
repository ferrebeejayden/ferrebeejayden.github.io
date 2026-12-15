/**
 * The service worker's install step (scripts/pwa/sw.template.js), run against in-memory fakes of
 * fetch and Cache Storage: it stores the verified network response itself (so the browser can
 * reuse compiled script code on later starts), rebuilds redirected responses from the verified
 * bytes, reuses the previous version's copy, and refuses content whose hash doesn't match. Also
 * the fetch step for exercise illustrations (demos/), the one thing kept at runtime.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

const TEMPLATE = readFileSync(new URL('../scripts/pwa/sw.template.js', import.meta.url), 'utf8');
const SCOPE = 'https://example.test/forge/';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

class FakeCache {
  entries = new Map<string, Response>();
  async match(req: string | { url: string }) {
    const r = this.entries.get(typeof req === 'string' ? req : req.url);
    return r ? r.clone() : undefined;
  }
  async put(req: string | { url: string }, res: Response) {
    this.entries.set(typeof req === 'string' ? req : req.url, res);
  }
}

class FakeCaches {
  stores = new Map<string, FakeCache>();
  async keys() {
    return [...this.stores.keys()];
  }
  async open(name: string) {
    if (!this.stores.has(name)) this.stores.set(name, new FakeCache());
    return this.stores.get(name)!;
  }
  async delete(name: string) {
    return this.stores.delete(name);
  }
  async match(req: string) {
    for (const c of this.stores.values()) {
      const r = await c.match(req);
      if (r) return r;
    }
    return undefined;
  }
}

/** A response the browser reports as having followed a redirect. */
class Redirected extends Response {
  get redirected() {
    return true;
  }
  clone(): Response {
    return Object.setPrototypeOf(super.clone(), Redirected.prototype);
  }
}

type Files = Record<string, { body: string; redirected?: boolean; servedBody?: string }>;

/** Installs a worker built for `files` (rel → content) and returns the caches and fetched URLs. */
async function install(files: Files, { build = '20261204.120000', caches = new FakeCaches(), net = { online: true }, unlisted = {} as Files } = {}) {
  const entries = Object.entries(files).map(([rel, f]) => [rel, sha(f.body)]);
  const code = TEMPLATE.replace("'__BUILD__'", JSON.stringify(build)).replace("'__VERSION__'", JSON.stringify('9.9.9')).replace('/*__PRECACHE__*/ []', JSON.stringify(entries));
  const handlers: Record<string, (e: unknown) => void> = {};
  const fetched: string[] = [];
  const fetch = async (req: string | { url: string }) => {
    const url = typeof req === 'string' ? req : req.url;
    if (!net.online) throw new TypeError('Failed to fetch');
    fetched.push(url);
    const rel = url.slice(SCOPE.length) || 'index.html';
    const f = files[rel] ?? unlisted[rel];
    if (!f) return new Response('missing', { status: 404 });
    const init = { headers: { 'content-type': rel.endsWith('.js') ? 'application/javascript' : 'text/html', 'x-from': 'network' } };
    return f.redirected ? new Redirected(f.servedBody ?? f.body, init) : new Response(f.servedBody ?? f.body, init);
  };
  const self = {
    registration: { scope: SCOPE, active: null },
    addEventListener: (name: string, fn: (e: unknown) => void) => (handlers[name] = fn),
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() },
  };
  runInNewContext(code, { self, caches, fetch, crypto: globalThis.crypto, Headers, Response, URL });
  let done: Promise<unknown> = Promise.resolve();
  handlers.install({ waitUntil: (p: Promise<unknown>) => (done = p) });
  await done;
  return { caches, fetched, handlers, net, cache: await caches.open(`forge-precache-${build}`) };
}

describe('service worker precache', () => {
  it('stores the verified network response itself, body intact', async () => {
    const { cache } = await install({ 'index.html': { body: '<html>' }, '_expo/app.js': { body: 'console.log(1)' } });
    const js = cache.entries.get(`${SCOPE}_expo/app.js`)!;
    expect(js.headers.get('x-from')).toBe('network');
    expect(js.headers.get('content-type')).toBe('application/javascript');
    expect(await js.clone().text()).toBe('console.log(1)');
    expect(await cache.entries.get(`${SCOPE}index.html`)!.clone().text()).toBe('<html>');
  });

  it('rebuilds a redirected response from the verified bytes', async () => {
    const { cache } = await install({ '_expo/app.js': { body: 'x()', redirected: true } });
    const js = cache.entries.get(`${SCOPE}_expo/app.js`)!;
    expect(js.redirected).toBe(false);
    expect(js.headers.get('x-from')).toBeNull();
    expect(js.headers.get('content-type')).toBe('application/javascript');
    expect(await js.text()).toBe('x()');
  });

  it('reuses the previous version’s copy of an unchanged file without downloading it', async () => {
    const files = { '_expo/a.js': { body: 'a()' }, '_expo/b.js': { body: 'b()' } };
    const first = await install(files, { build: '20261201.000000' });
    const second = await install({ ...files, '_expo/b.js': { body: 'b2()' } }, { build: '20261204.000000', caches: first.caches });
    expect(second.fetched).toEqual([`${SCOPE}_expo/b.js`]);
    expect(await second.cache.entries.get(`${SCOPE}_expo/a.js`)!.clone().text()).toBe('a()');
    expect(await second.cache.entries.get(`${SCOPE}_expo/b.js`)!.clone().text()).toBe('b2()');
  });

  it('refuses to install content that does not match its hash', async () => {
    await expect(install({ '_expo/app.js': { body: 'good()', servedBody: 'stale()' } })).rejects.toThrow(/Content mismatch/);
  });
});

describe('service worker: exercise illustrations', () => {
  const IMG = `${SCOPE}demos/v1/everkinetic/push-up-start.webp`;
  async function get(handlers: Record<string, (e: unknown) => void>, url: string) {
    let res: Promise<Response> | undefined;
    handlers.fetch({ request: { method: 'GET', url, mode: 'no-cors', headers: new Headers() }, respondWith: (p: Promise<Response>) => (res = p) });
    return res;
  }

  it('keeps an illustration the first time it is shown and serves it offline afterwards', async () => {
    // Served but not in the precache list, as the build leaves demos/ out (tests/pwaBuild.test.ts).
    const w = await install({ 'index.html': { body: '<html>' } }, { unlisted: { 'demos/v1/everkinetic/push-up-start.webp': { body: 'webp' } } });
    expect(w.fetched).toEqual([`${SCOPE}index.html`]);
    w.fetched.length = 0;
    expect(await (await get(w.handlers, IMG))!.text()).toBe('webp');
    expect(w.fetched).toEqual([IMG]);
    expect(await (await w.caches.open('forge-media-v1')).match(IMG)).toBeDefined();
    w.net.online = false;
    expect(await (await get(w.handlers, IMG))!.text()).toBe('webp');
    expect(w.fetched).toEqual([IMG]);
  });

  it('gives a network error offline for one never shown, and stores nothing else at runtime', async () => {
    const w = await install({ 'index.html': { body: '<html>' } });
    w.net.online = false;
    const res = await get(w.handlers, `${SCOPE}demos/v1/everkinetic/dip-end.webp`);
    expect(res!.type).toBe('error');
    w.net.online = true;
    await get(w.handlers, `${SCOPE}demos/v1/everkinetic/missing.webp`); // 404: not kept
    expect((await w.caches.open('forge-media-v1')).entries.size).toBe(0);
    await get(w.handlers, `${SCOPE}other/thing.json`); // outside demos/: never kept
    expect([...w.caches.stores.keys()].sort()).toEqual(['forge-media-v1', 'forge-precache-20261204.120000']);
  });

  it('removes illustration caches from an older set when it activates', async () => {
    const w = await install({ 'index.html': { body: '<html>' } });
    await w.caches.open('forge-media-v0');
    await w.caches.open('forge-media-v1');
    let done: Promise<unknown> = Promise.resolve();
    w.handlers.activate({ waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
    expect([...w.caches.stores.keys()].sort()).toEqual(['forge-media-v1', 'forge-precache-20261204.120000']);
  });
});
