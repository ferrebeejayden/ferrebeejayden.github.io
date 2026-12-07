#!/usr/bin/env node
/**
 * Assembles the GitHub Pages artifact: the portfolio's existing root files, unchanged, plus the
 * built PWA under /<base>/ and a site-wide 404.html that hands /forge/* deep links to the app
 * (GitHub Pages has no SPA fallback). App source, docs and dotfiles are never copied.
 *
 *   node scripts/assemble-pages.mjs --repo .. --app dist --out ../_site --base /forge
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeBase, notFoundPage, withRedirect404 } from './pwa/lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const repo = resolve(opt('repo', join(HERE, '../..')));
const app = resolve(opt('app', join(HERE, '../dist')));
const out = resolve(opt('out', join(repo, '_site')));
const base = normalizeBase(opt('base', '/forge'));
if (!base) throw new Error('assemble-pages needs a sub-path base such as /forge');
const appFolder = base.slice(1);

/** Top-level repo entries that are never published (_config.yml only guards branch builds). */
const EXCLUDE = new Set(['forge', 'node_modules', '_site', '_config.yml', appFolder]);
const excluded = (name) => name.startsWith('.') || EXCLUDE.has(name);

if (!existsSync(join(app, 'index.html')) || !existsSync(join(app, 'sw.js'))) throw new Error(`${app} is not a PWA build (run node scripts/build-pwa.mjs first)`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const copied = [];
for (const name of readdirSync(repo)) {
  if (excluded(name)) continue;
  const src = join(repo, name);
  if (resolve(src) === out) continue;
  cpSync(src, join(out, name), { recursive: true });
  copied.push(name + (statSync(src).isDirectory() ? '/' : ''));
}
if (!copied.includes('index.html')) console.warn('! repository root has no index.html; the site root will 404');

cpSync(app, join(out, appFolder), { recursive: true });

const own404 = join(repo, '404.html');
writeFileSync(join(out, '404.html'), existsSync(own404) ? withRedirect404(readFileSync(own404, 'utf8'), base) : notFoundPage(base));

console.log(`▸ Pages artifact: ${out}`);
console.log(`  root (unchanged): ${copied.join(', ') || '(nothing)'}`);
console.log(`  app: ${base}/ (from ${app})`);
console.log(`  404.html: ${existsSync(own404) ? "portfolio's own + /forge deep-link redirect" : 'generated (deep-link redirect for ' + base + '/*, plain 404 elsewhere)'}`);
