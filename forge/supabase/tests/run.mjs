#!/usr/bin/env node
/**
 * Database security tests against a real, throwaway PostgreSQL cluster.
 *
 *   npm run test:db                 # from forge/
 *   node supabase/tests/run.mjs [filter]
 *
 * What it does:
 *  1. initdb a temporary cluster (in $FORGE_PG_TMP or the OS temp dir) and start it on a free
 *     localhost port (or $FORGE_PG_PORT). When run as root, the server runs as the `postgres` user.
 *  2. Creates a template database with Supabase stand-ins (supabase-stub.sql), applies every
 *     supabase/migrations/*.sql in filename order (stopping at the first error), then helpers.sql.
 *  3. Runs each tests/*.test.sql in a fresh copy of that database. Assertions print
 *     "ok - …" / "not ok - …" notices; any unexpected SQL error also fails the file.
 *  4. Stops the cluster and deletes it (set FORGE_PG_KEEP=1 to keep it for debugging).
 *
 * Needs PostgreSQL 15+ server binaries: $PG_BIN, else `pg_config --bindir`, else
 * /usr/lib/postgresql/16/bin. No npm dependencies.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, chownSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, '..', 'migrations');
const filter = process.argv[2] ?? '';

function pgBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  try {
    return execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim();
  } catch {
    return '/usr/lib/postgresql/16/bin';
  }
}
const BIN = pgBin();
if (!existsSync(join(BIN, 'initdb'))) {
  console.error(`PostgreSQL server binaries not found in ${BIN}. Set PG_BIN.`);
  process.exit(2);
}

const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
/** Runs a server-side binary, as `postgres` when we are root (initdb refuses to run as root). */
function server(cmd, args, opts = {}) {
  const full = join(BIN, cmd);
  const r = asRoot ? spawnSync('runuser', ['-u', 'postgres', '--', full, ...args], { encoding: 'utf8', ...opts }) : spawnSync(full, args, { encoding: 'utf8', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} failed (${r.status}):\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

const port = Number(process.env.FORGE_PG_PORT) || (await freePort());
const root = mkdtempSync(join(process.env.FORGE_PG_TMP ?? tmpdir(), 'forge-pg-'));
const data = join(root, 'data');
if (asRoot) {
  const uid = Number(execFileSync('id', ['-u', 'postgres'], { encoding: 'utf8' }).trim());
  const gid = Number(execFileSync('id', ['-g', 'postgres'], { encoding: 'utf8' }).trim());
  chownSync(root, uid, gid);
}
chmodSync(root, 0o700);

function psql(db, args, input) {
  return spawnSync(join(BIN, 'psql'), ['-X', '-q', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', db, ...args], {
    encoding: 'utf8',
    input,
    env: { ...process.env, PGOPTIONS: '--client-min-messages=notice' },
  });
}
function psqlStrict(db, file) {
  const r = psql(db, ['-v', 'ON_ERROR_STOP=1', '-f', file]);
  if (r.status !== 0) throw new Error(`Applying ${file} failed:\n${r.stderr}`);
}
function sql(db, text) {
  const r = psql(db, ['-v', 'ON_ERROR_STOP=1', '-c', text]);
  if (r.status !== 0) throw new Error(`SQL failed: ${text}\n${r.stderr}`);
  return r.stdout;
}

let failed = 0;
let passed = 0;
let started = false;
try {
  server('initdb', ['-D', data, '-U', 'postgres', '--auth=trust', '--encoding=UTF8', '--no-sync', '--no-instructions']);
  server('pg_ctl', ['-D', data, '-l', join(root, 'server.log'), '-w', '-o', `-p ${port} -k ${root} -c listen_addresses=127.0.0.1 -c fsync=off -c synchronous_commit=off -c full_page_writes=off`, 'start']);
  started = true;

  sql('postgres', 'create database forge_template');
  psqlStrict('forge_template', join(here, 'supabase-stub.sql'));
  const migrations = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  // FORGE_SQL_SETUP=1: apply supabase/setup.sql as one script, as a new project's owner does.
  const viaSetup = process.env.FORGE_SQL_SETUP === '1';
  if (viaSetup) psqlStrict('forge_template', join(here, '..', 'setup.sql'));
  else for (const m of migrations) psqlStrict('forge_template', join(migrationsDir, m));
  psqlStrict('forge_template', join(here, 'helpers.sql'));
  console.log(`# PostgreSQL ${sql('postgres', 'show server_version').split('\n')[2]?.trim()} on port ${port}; applied ${migrations.length} migrations${viaSetup ? ' (as supabase/setup.sql)' : ''}`);

  const files = readdirSync(here)
    .filter((f) => f.endsWith('.test.sql') && f.includes(filter))
    .sort();
  for (const [i, f] of files.entries()) {
    const db = `t${i}`;
    sql('postgres', `create database ${db} template forge_template`);
    const r = psql(db, ['-f', join(here, f)]);
    const out = `${r.stdout}\n${r.stderr}`;
    const lines = out.split('\n');
    let filePass = 0;
    const problems = [];
    for (const line of lines) {
      const m = line.match(/NOTICE:\s+(not ok|ok) - (.*)$/);
      if (m) {
        if (m[1] === 'ok') filePass++;
        else problems.push(`not ok - ${m[2]}`);
        continue;
      }
      if (/(^|\s)(ERROR|FATAL):/.test(line)) problems.push(`unexpected ${line.trim()}`);
    }
    passed += filePass;
    failed += problems.length;
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${f} (${filePass} passed${problems.length ? `, ${problems.length} failed` : ''})`);
    for (const p of problems) console.log(`     ${p}`);
    if (!filePass && !problems.length) {
      failed++;
      console.log('     no assertions ran');
    }
  }
  console.log(`# ${passed} passed, ${failed} failed`);
} catch (e) {
  failed++;
  console.error(e instanceof Error ? e.message : e);
} finally {
  if (started) {
    try {
      server('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']);
    } catch (e) {
      console.error(String(e));
    }
  }
  if (process.env.FORGE_PG_KEEP) console.log(`# kept cluster at ${root} (user ${asRoot ? 'postgres' : userInfo().username})`);
  else rmSync(root, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
