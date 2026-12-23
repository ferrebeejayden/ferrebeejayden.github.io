#!/usr/bin/env node
/**
 * Production web build of Forge as an installable, offline-capable PWA.
 *
 *   node scripts/build-pwa.mjs                     # base /forge, output dist/
 *   node scripts/build-pwa.mjs --base / --out dist # served at the domain root instead
 *   node scripts/build-pwa.mjs --skip-export       # only re-run the PWA post-processing
 *
 * Steps: `expo export --platform web` with FORGE_BASE_URL (app.config.js turns it into
 * experiments.baseUrl, so every asset URL, router link and deep link carries the base),
 * then: copy icons, write manifest.webmanifest, inject the <head> tags into index.html,
 * and generate sw.js with a SHA-256 precache manifest of every exported file.
 */
import { spawnSync, execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildIdFrom, headTags, injectHead, normalizeBase, precacheEntries, scopeOf, webManifest } from './pwa/lib.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);

const base = normalizeBase(opt('base', process.env.FORGE_BASE_URL ?? '/forge'));
const outDir = resolve(ROOT, opt('out', 'dist'));
// The commit actually checked out (a rollback deploy checks out an older one than GITHUB_SHA).
const gitSha = (() => {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return process.env.GITHUB_SHA ?? '';
  }
})();
const builtAt = new Date();
// The release version (package.json, kept equal to app.json by tests/release.test.ts).
const appVersion = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const buildId = opt('build-id', process.env.FORGE_BUILD_ID) || buildIdFrom({ sha: gitSha, date: builtAt });

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

if (!flag('skip-export')) {
  console.log(`▸ expo export (web) → ${relative(ROOT, outDir)} with base "${base || '/'}", version ${appVersion}, build ${buildId}`);
  const env = { ...process.env, FORGE_BASE_URL: base, EXPO_PUBLIC_PWA: '1', EXPO_PUBLIC_BUILD_ID: buildId, EXPO_PUBLIC_BUILD_TIME: builtAt.toISOString(), EXPO_PUBLIC_APP_VERSION: appVersion, CI: process.env.CI ?? '1' };
  const r = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', outDir, '--clear'], { cwd: ROOT, env, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const indexPath = join(outDir, 'index.html');
if (!existsSync(indexPath)) throw new Error(`No ${indexPath}; did the export run?`);

// 1. Static PWA assets (icons, launch images) from assets/pwa.
const pwaSrc = join(ROOT, 'assets/pwa');
for (const f of walk(pwaSrc)) {
  const rel = relative(pwaSrc, f);
  if (rel === 'splash.json' || rel === 'icon-maskable.svg') continue;
  const dest = join(outDir, rel === 'icon.svg' ? 'icons/icon.svg' : rel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(f, dest);
}
const splash = JSON.parse(readFileSync(join(pwaSrc, 'splash.json'), 'utf8'));

// 2. Manifest.
writeFileSync(join(outDir, 'manifest.webmanifest'), JSON.stringify(webManifest(base, { buildId }), null, 2) + '\n');

// 3. <head> tags. Check the export really used the base path before going further.
let html = readFileSync(indexPath, 'utf8');
if (base && !html.includes(`src="${base}/_expo/`)) throw new Error(`index.html scripts are not under ${base}/ — is experiments.baseUrl applied (app.config.js)?`);
// The schema library is meant to load only when a shared workout is opened (features/share/
// shareDecode.ts is imported on demand). A static import from two screens moves it into the
// start-up scripts (+200 KB gzip in 1.6 development), so fail the build if that happens again.
for (const src of html.matchAll(/<script[^>]+src="([^"]+)"/g)) {
  const file = join(outDir, src[1].slice(base.length).replace(/^\//, ''));
  if (existsSync(file) && readFileSync(file, 'utf8').includes('ZodString')) throw new Error(`${src[1]} loads at start-up and contains zod; import features/share/shareDecode with import() instead of statically.`);
}
if (!html.includes('forge-shell')) html = injectHead(html, headTags(base, splash, { buildId, supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL }));
writeFileSync(indexPath, html);
// Links in account emails land on a real file, not on 404.html: the 404 redirect would copy the
// URL fragment (which carries one-time sign-in tokens) into a query string sent to the server.
for (const route of ['account/callback']) {
  mkdirSync(join(outDir, route), { recursive: true });
  writeFileSync(join(outDir, route, 'index.html'), html);
}

// 4. Build info (fetched network-only by nobody in particular; handy for checking a deploy).
writeFileSync(join(outDir, 'version.json'), JSON.stringify({ version: appVersion, build: buildId, builtAt: builtAt.toISOString(), commit: gitSha || null, base: scopeOf(base) }, null, 2) + '\n');

// 5. Service worker with the precache manifest.
const files = walk(outDir).map((p) => ({ rel: relative(outDir, p).split('\\').join('/'), data: readFileSync(p) }));
const entries = precacheEntries(files);
const template = readFileSync(join(ROOT, 'scripts/pwa/sw.template.js'), 'utf8');
const sw = template.replace("'__BUILD__'", JSON.stringify(buildId)).replace("'__VERSION__'", JSON.stringify(appVersion)).replace('/*__PRECACHE__*/ []', JSON.stringify(entries));
if (sw.includes('__BUILD__') || sw.includes('__VERSION__') || sw.includes('__PRECACHE__')) throw new Error('sw.template.js placeholders not replaced');
writeFileSync(join(outDir, 'sw.js'), sw);

const total = entries.reduce((n, e) => n + e[2], 0);
console.log(`▸ PWA ready: ${entries.length} files precached (${(total / 1024 / 1024).toFixed(2)} MB), scope ${scopeOf(base)}, version ${appVersion}, build ${buildId}`);
