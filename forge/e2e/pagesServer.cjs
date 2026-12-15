/**
 * A tiny static server that behaves like GitHub Pages for what matters to the PWA:
 *   - no SPA fallback: unknown paths get the site-wide /404.html with status 404;
 *   - /dir redirects (301) to /dir/, /dir/ serves dir/index.html, /page serves page.html;
 *   - Cache-Control: max-age=600 and ETag / If-None-Match revalidation;
 *   - the served folder can be swapped at runtime (simulates a new deployment).
 * Usage: node e2e/pagesServer.cjs <site folder> [port]
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function createPagesServer({ root, port, host = '127.0.0.1', log = false, files = {} }) {
  let dir = path.resolve(root);
  const stats = { requests: 0, notFound: 0, bytes: 0, byPath: new Map() };

  const isFile = (p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  };
  const isDir = (p) => {
    try {
      return fs.statSync(p).isDirectory();
    } catch {
      return false;
    }
  };

  function send(req, res, file, status = 200) {
    const data = fs.readFileSync(file);
    const etag = '"' + crypto.createHash('sha1').update(data).digest('hex').slice(0, 16) + '"';
    const headers = {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'max-age=600',
      ETag: etag,
      'Access-Control-Allow-Origin': '*',
    };
    if (status === 200 && req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    res.writeHead(status, { ...headers, 'Content-Length': data.length });
    if (req.method !== 'HEAD') stats.bytes += data.length;
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  const server = http.createServer((req, res) => {
    stats.requests++;
    const url = new URL(req.url, 'http://x');
    let rel;
    try {
      rel = decodeURIComponent(url.pathname);
    } catch {
      rel = url.pathname;
    }
    stats.byPath.set(url.pathname, (stats.byPath.get(url.pathname) || 0) + 1);
    if (log) console.log(req.method, url.pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end();
    }
    // Extra files outside the site (test fixtures), e.g. { '/__e2e/seed.sqlite': '/path/file' }.
    if (files[url.pathname]) return send(req, res, files[url.pathname]);
    const full = path.join(dir, rel);
    if (!full.startsWith(dir)) {
      res.writeHead(400);
      return res.end();
    }
    if (isDir(full)) {
      if (!url.pathname.endsWith('/')) {
        res.writeHead(301, { Location: url.pathname + '/' + url.search });
        return res.end();
      }
      if (isFile(path.join(full, 'index.html'))) return send(req, res, path.join(full, 'index.html'));
    } else if (isFile(full)) return send(req, res, full);
    else if (isFile(full + '.html')) return send(req, res, full + '.html');
    stats.notFound++;
    const page = path.join(dir, '404.html');
    if (isFile(page)) return send(req, res, page, 404);
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404');
  });

  return {
    stats,
    url: `http://${host}:${port}`,
    setRoot(next) {
      dir = path.resolve(next);
    },
    start: () => new Promise((resolve, reject) => server.once('error', reject).listen(port, host, () => resolve())),
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}

module.exports = { createPagesServer };

if (require.main === module) {
  const root = process.argv[2] || '_site';
  const port = Number(process.argv[3] || 8201);
  const s = createPagesServer({ root, port, log: true });
  s.start().then(() => console.log(`Serving ${root} like GitHub Pages at ${s.url}/`));
}
