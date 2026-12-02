/**
 * Regenerates .expo/types/router.d.ts (Expo Router typed routes) without starting the dev
 * server, so `npm run typecheck` works in CI and fresh clones.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const appDir = path.join(root, 'src/app');
const generator = require.resolve('@expo/router-server/build/typed-routes/generate', { paths: [require.resolve('@expo/cli/package.json', { paths: [require.resolve('expo/package.json')] })] });
const { getTypedRoutesDeclarationFile } = require(generator);

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.[tj]sx?$/.test(e.name)) files.push('./' + path.relative(appDir, p).split(path.sep).join('/'));
  }
})(appDir);

const ctx = Object.assign(() => ({ default: () => null }), { keys: () => files, resolve: (k) => k, id: 'app' });
const out = path.join(root, '.expo/types/router.d.ts');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, getTypedRoutesDeclarationFile(ctx));
console.log(`typed routes: ${files.length} files -> ${path.relative(root, out)}`);
