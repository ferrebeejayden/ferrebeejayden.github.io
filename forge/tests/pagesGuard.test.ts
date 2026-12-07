/**
 * Guards against the GitHub Pages branch build replacing the app with raw source files
 * (see docs/09-DEPLOYMENT.md §2). Text checks only, so no YAML parser is needed.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(REPO, p), 'utf8');
const exists = (p: string) => {
  try {
    readFileSync(join(REPO, p));
    return true;
  } catch {
    return false;
  }
};

describe('GitHub Pages safeguards', () => {
  it('a branch (Jekyll) build can never publish the app source', () => {
    const config = read('_config.yml');
    const excluded = [...config.matchAll(/^\s*-\s*(\S+)\s*$/gm)].map((m) => m[1]);
    expect(excluded).toEqual(expect.arrayContaining(['forge', 'README.md', '.github', 'node_modules']));
    // .nojekyll would make branch builds skip _config.yml and publish everything.
    expect(exists('.nojekyll')).toBe(false);
  });

  it('the guard workflow cancels branch builds on push and restores the app after one', () => {
    const wf = read('.github/workflows/pages-guard.yml');
    expect(wf).toMatch(/push:\s*\n\s*branches: \[main\]/);
    expect(wf).toMatch(/^\s*page_build:/m);
    expect(wf).toContain('select(.name == "pages build and deployment")');
    expect(wf).toContain('/cancel');
    expect(wf).toContain('gh workflow run deploy-forge-pages.yml');
    expect(wf).toMatch(/actions: write/);
    expect(wf).not.toMatch(/secrets\./);
  });

  it('the deploy workflow checks the live app after deploying', () => {
    const wf = read('.github/workflows/deploy-forge-pages.yml');
    expect(wf).toMatch(/verify:\s*\n\s*needs: deploy/);
    expect(wf).toContain('/sw.js');
    expect(wf).toContain('/manifest.webmanifest');
  });

  it('the Pages artifact never includes source, dotfiles or the Jekyll config', () => {
    const src = read('forge/scripts/assemble-pages.mjs');
    const m = src.match(/const EXCLUDE = new Set\(\[([^\]]*)\]\)/);
    expect(m).not.toBeNull();
    for (const name of ["'forge'", "'node_modules'", "'_site'", "'_config.yml'"]) expect(m![1]).toContain(name);
    expect(src).toContain("name.startsWith('.')");
  });
});
