#!/usr/bin/env node
/**
 * A local copy of the Supabase services Forge uses, for end-to-end tests of accounts and sync.
 * Simulated backend testing: the same open-source servers a hosted project runs (Supabase Auth,
 * PostgREST, PostgreSQL), not the hosted service itself.
 *
 *   node supabase/local/stack.mjs [--dir DIR] [--site http://127.0.0.1:8090/forge/]
 *
 * Starts, in the foreground until it gets SIGINT/SIGTERM:
 *  - PostgreSQL 15+ (a throwaway cluster) with Supabase's API roles (roles.sql), Supabase Auth's
 *    own migrations, then every supabase/migrations/*.sql in order;
 *  - Supabase Auth (GoTrue) with email + password sign-up, confirmation required;
 *  - PostgREST for /rest/v1;
 *  - a mail catcher (SMTP) for confirmation, password-reset and email-change messages;
 *  - a gateway on one port laid out like a hosted project: /auth/v1, /rest/v1, and
 *    /__mail?to=ADDRESS to read caught mail (newest first). Like Supabase's gateway it requires
 *    the `apikey` header (anon or service key), except for the links inside emails.
 * Writes DIR/stack.json: { url, anonKey, serviceKey, site }.
 *
 * Binaries: $FORGE_STACK_BIN (a folder with `auth`, `migrations/` and `postgrest`), else they are
 * downloaded once into ~/.cache/forge-stack from the projects' GitHub releases and checked
 * against the pinned SHA-256 below. PostgreSQL server binaries: $PG_BIN, else `pg_config --bindir`.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHmac, createHash, randomBytes } from 'node:crypto';
import { chmodSync, chownSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as httpServer, request as httpRequest } from 'node:http';
import { createServer as tcpServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const DIR = opt('dir', mkdtempSync(join(tmpdir(), 'forge-stack-')));
const SITE = opt('site', 'http://127.0.0.1:8090/forge/');
mkdirSync(DIR, { recursive: true });

const PINS = {
  auth: { version: 'v2.198.0', file: 'auth-v2.198.0-x86.tar.gz', repo: 'supabase/auth', sha256: '5ca93ca47b9daaf23bc601573c57047d4f8aae41e018dde372b2f71056d9a1a5' },
  postgrest: { version: 'v13.0.8', file: 'postgrest-v13.0.8-linux-static-x86-64.tar.xz', repo: 'PostgREST/postgrest', sha256: 'eb4471a7b8112a54e103539f2348c4d7f1c5b9b390649700ad62836e9211e279' },
};

function binaries() {
  if (process.env.FORGE_STACK_BIN) return process.env.FORGE_STACK_BIN;
  const dir = join(homedir(), '.cache', 'forge-stack', `${PINS.auth.version}-${PINS.postgrest.version}`);
  if (existsSync(join(dir, 'auth')) && existsSync(join(dir, 'postgrest'))) return dir;
  mkdirSync(dir, { recursive: true });
  for (const p of Object.values(PINS)) {
    const out = join(dir, p.file);
    execFileSync('curl', ['-sSfL', '-o', out, `https://github.com/${p.repo}/releases/download/${p.version}/${p.file}`]);
    const sum = createHash('sha256').update(readFileSync(out)).digest('hex');
    if (sum !== p.sha256) throw new Error(`${p.file}: checksum ${sum}, expected ${p.sha256}`);
    execFileSync('tar', [p.file.endsWith('.xz') ? 'xJf' : 'xzf', out, '-C', dir]);
  }
  return dir;
}

function pgBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  try {
    return execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim();
  } catch {
    return '/usr/lib/postgresql/16/bin';
  }
}

const freePort = () =>
  new Promise((res, rej) => {
    const s = tcpServer();
    s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });

// ───────────── JWT keys (HS256, like a hosted project's legacy anon / service_role keys) ─────────────
// FORGE_STACK_JWT_SECRET keeps the keys stable across restarts (a test build can embed the anon key).
const JWT_SECRET = process.env.FORGE_STACK_JWT_SECRET || randomBytes(32).toString('hex');
const b64u = (b) => Buffer.from(b).toString('base64url');
function jwt(payload) {
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify(payload));
  return `${head}.${body}.${createHmac('sha256', JWT_SECRET).update(`${head}.${body}`).digest('base64url')}`;
}
const iat = Math.floor(Date.now() / 1000);
const ANON = jwt({ iss: 'supabase', role: 'anon', iat, exp: iat + 10 * 365 * 86400 });
const SERVICE = jwt({ iss: 'supabase', role: 'service_role', iat, exp: iat + 10 * 365 * 86400 });

// ───────────── processes ─────────────
const children = [];
const asRoot = process.getuid?.() === 0;
const BIN = pgBin();
function server(cmd, a) {
  const full = join(BIN, cmd);
  const r = asRoot ? spawnSync('runuser', ['-u', 'postgres', '--', full, ...a], { encoding: 'utf8' }) : spawnSync(full, a, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} failed:\n${r.stdout}\n${r.stderr}`);
}
function start(name, cmd, a, env) {
  const log = join(DIR, `${name}.log`);
  const p = spawn(cmd, a, { env: { PATH: process.env.PATH, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const chunks = [];
  const onData = (d) => {
    chunks.push(d);
    writeFileSync(log, Buffer.concat(chunks));
  };
  p.stdout.on('data', onData);
  p.stderr.on('data', onData);
  p.on('exit', (code) => {
    if (!stopping) {
      console.error(`${name} exited (${code}); see ${log}`);
      stop(1);
    }
  });
  children.push(p);
  return p;
}
async function waitHttp(url, ms = 30_000) {
  const t = Date.now();
  for (;;) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {
      /* not up yet */
    }
    if (Date.now() - t > ms) throw new Error(`${url} did not come up`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

let stopping = false;
let pgData = null;
let pgRoot = null;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGTERM');
  if (pgData)
    try {
      server('pg_ctl', ['-D', pgData, '-m', 'immediate', 'stop']);
    } catch {
      /* already down */
    }
  if (pgRoot && !process.env.FORGE_STACK_KEEP) rmSync(pgRoot, { recursive: true, force: true });
  process.exit(code);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

// ───────────── mail catcher (minimal SMTP: no TLS, no auth) ─────────────
const mail = [];
function decodeQP(s) {
  return s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
function parseMail(raw) {
  const [head, ...rest] = raw.split(/\r?\n\r?\n/);
  const headers = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) headers[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim();
  }
  let body = rest.join('\n\n');
  if (/quoted-printable/i.test(raw)) body = decodeQP(body);
  if (/base64/i.test(headers['content-transfer-encoding'] ?? '')) body = Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
  const links = [...new Set([...body.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => m[0].replace(/&amp;/g, '&')))];
  return { to: headers.to ?? '', subject: headers.subject ?? '', body, links, at: Date.now() };
}
function startSmtp(port) {
  const s = tcpServer((sock) => {
    let buf = '';
    let data = false;
    const send = (l) => sock.write(`${l}\r\n`);
    send('220 forge-local ESMTP');
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      for (;;) {
        if (data) {
          const end = buf.indexOf('\r\n.\r\n');
          if (end < 0) return;
          const raw = buf.slice(0, end).replace(/\r\n\.\./g, '\r\n.');
          buf = buf.slice(end + 5);
          data = false;
          mail.unshift(parseMail(raw));
          send('250 OK');
          continue;
        }
        const i = buf.indexOf('\r\n');
        if (i < 0) return;
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO' || cmd === 'HELO') send('250 forge-local');
        else if (cmd === 'DATA') {
          data = true;
          send('354 End with <CR><LF>.<CR><LF>');
        } else if (cmd === 'QUIT') {
          send('221 Bye');
          sock.end();
        } else send('250 OK');
      }
    });
    sock.on('error', () => {});
  });
  s.listen(port, '127.0.0.1');
  return s;
}

// ───────────── gateway ─────────────
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'access-control-allow-headers': 'authorization,apikey,content-type,x-client-info,prefer,accept-profile,content-profile,range,x-supabase-api-version,x-upsert',
  'access-control-expose-headers': 'content-range,x-supabase-api-version',
  'access-control-max-age': '600',
};
/** Paths an email link opens in a browser, so they carry no apikey (as on Supabase's gateway). */
const OPEN = /^\/auth\/v1\/(verify|callback|authorize)\b/;
function startGateway(port, routes) {
  const s = httpServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS);
      return res.end();
    }
    if (u.pathname === '/__mail') {
      const to = (u.searchParams.get('to') ?? '').toLowerCase();
      res.writeHead(200, { 'content-type': 'application/json', ...CORS });
      return res.end(JSON.stringify(mail.filter((m) => !to || m.to.toLowerCase().includes(to))));
    }
    const route = routes.find((r) => u.pathname.startsWith(r.prefix));
    if (!route) {
      res.writeHead(404, CORS);
      return res.end('{"message":"no route"}');
    }
    const key = req.headers.apikey ?? u.searchParams.get('apikey');
    if (!OPEN.test(u.pathname) && key !== ANON && key !== SERVICE) {
      res.writeHead(401, { 'content-type': 'application/json', ...CORS });
      return res.end('{"message":"No API key found in request"}');
    }
    const headers = { ...req.headers, host: `127.0.0.1:${route.port}` };
    // As on Supabase: a request with only the apikey runs as that key's role.
    if (!headers.authorization && key) headers.authorization = `Bearer ${key}`;
    const p = httpRequest({ host: '127.0.0.1', port: route.port, method: req.method, path: u.pathname.slice(route.prefix.length) + u.search, headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, { ...r.headers, ...CORS });
      r.pipe(res);
    });
    p.on('error', (e) => {
      res.writeHead(502, CORS);
      res.end(JSON.stringify({ message: String(e) }));
    });
    req.pipe(p);
  });
  s.listen(port, '127.0.0.1');
  return s;
}

// ───────────── main ─────────────
try {
  const bins = binaries();
  const [pgPort, authPort, restPort, smtpPort] = await Promise.all([freePort(), freePort(), freePort(), freePort()]);
  const gwPort = Number(opt('port', 0)) || (await freePort());
  const URL_ = `http://127.0.0.1:${gwPort}`;

  pgRoot = mkdtempSync(join(tmpdir(), 'forge-stack-pg-'));
  pgData = join(pgRoot, 'data');
  if (asRoot) {
    const uid = Number(execFileSync('id', ['-u', 'postgres'], { encoding: 'utf8' }).trim());
    const gid = Number(execFileSync('id', ['-g', 'postgres'], { encoding: 'utf8' }).trim());
    chownSync(pgRoot, uid, gid);
  }
  chmodSync(pgRoot, 0o700);
  server('initdb', ['-D', pgData, '-U', 'postgres', '--auth=trust', '--encoding=UTF8', '--no-sync', '--no-instructions']);
  server('pg_ctl', ['-D', pgData, '-l', join(pgRoot, 'server.log'), '-w', '-o', `-p ${pgPort} -k ${pgRoot} -c listen_addresses=127.0.0.1 -c fsync=off`, 'start']);
  const psql = (file) => {
    const r = spawnSync(join(BIN, 'psql'), ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(pgPort), '-U', 'postgres', '-d', 'postgres', '-f', file], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${file}:\n${r.stderr}`);
  };
  psql(join(here, 'roles.sql'));

  startSmtp(smtpPort);
  start('auth', join(bins, 'auth'), [], {
    GOTRUE_API_HOST: '127.0.0.1',
    PORT: String(authPort),
    API_EXTERNAL_URL: `${URL_}/auth/v1`,
    GOTRUE_DB_DRIVER: 'postgres',
    GOTRUE_DB_DATABASE_URL: `postgres://supabase_auth_admin:local-auth-admin@127.0.0.1:${pgPort}/postgres?sslmode=disable`,
    GOTRUE_DB_MIGRATIONS_PATH: join(bins, 'migrations'),
    GOTRUE_SITE_URL: SITE,
    GOTRUE_URI_ALLOW_LIST: `${SITE}**`,
    GOTRUE_DISABLE_SIGNUP: 'false',
    GOTRUE_JWT_SECRET: JWT_SECRET,
    GOTRUE_JWT_EXP: String(Number(process.env.FORGE_STACK_JWT_EXP) || 3600),
    GOTRUE_JWT_AUD: 'authenticated',
    GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated',
    GOTRUE_JWT_ADMIN_ROLES: 'service_role',
    GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true',
    GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED: 'true',
    GOTRUE_MAILER_AUTOCONFIRM: 'false',
    GOTRUE_MAILER_SECURE_EMAIL_CHANGE_ENABLED: 'true',
    GOTRUE_MAILER_URLPATHS_CONFIRMATION: '/auth/v1/verify',
    GOTRUE_MAILER_URLPATHS_INVITE: '/auth/v1/verify',
    GOTRUE_MAILER_URLPATHS_RECOVERY: '/auth/v1/verify',
    GOTRUE_MAILER_URLPATHS_EMAIL_CHANGE: '/auth/v1/verify',
    GOTRUE_SMTP_HOST: '127.0.0.1',
    GOTRUE_SMTP_PORT: String(smtpPort),
    GOTRUE_SMTP_ADMIN_EMAIL: 'no-reply@forge.test',
    GOTRUE_SMTP_SENDER_NAME: 'Forge (local test)',
    GOTRUE_SMTP_MAX_FREQUENCY: '1s',
    GOTRUE_RATE_LIMIT_EMAIL_SENT: '10000',
    GOTRUE_PASSWORD_MIN_LENGTH: '8',
    GOTRUE_LOG_LEVEL: 'warn',
  });
  await waitHttp(`http://127.0.0.1:${authPort}/health`, 60_000);

  // Our schema, as the SQL editor of a hosted project would apply it (as `postgres`).
  const migrations = readdirSync(join(here, '..', 'migrations'))
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const m of migrations) psql(join(here, '..', 'migrations', m));

  start('rest', join(bins, 'postgrest'), [], {
    PGRST_DB_URI: `postgres://authenticator:local-authenticator@127.0.0.1:${pgPort}/postgres`,
    PGRST_DB_SCHEMAS: 'public',
    PGRST_DB_EXTRA_SEARCH_PATH: 'public,extensions',
    PGRST_DB_ANON_ROLE: 'anon',
    PGRST_JWT_SECRET: JWT_SECRET,
    PGRST_SERVER_HOST: '127.0.0.1',
    PGRST_SERVER_PORT: String(restPort),
    PGRST_LOG_LEVEL: 'warn',
  });
  await waitHttp(`http://127.0.0.1:${restPort}/`, 30_000);

  startGateway(gwPort, [
    { prefix: '/auth/v1', port: authPort },
    { prefix: '/rest/v1', port: restPort },
  ]);
  const info = { url: URL_, anonKey: ANON, serviceKey: SERVICE, site: SITE, pg: `postgres://postgres@127.0.0.1:${pgPort}/postgres`, migrations: migrations.length };
  writeFileSync(join(DIR, 'stack.json'), JSON.stringify(info, null, 2));
  console.log(`forge local stack ready at ${URL_} (${migrations.length} migrations); details in ${join(DIR, 'stack.json')}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  stop(1);
}
