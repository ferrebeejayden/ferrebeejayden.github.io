/**
 * Opt-in benchmark: FORGE_PERF=1 npx vitest run tests/webPersistence.perf.test.ts
 * Builds a realistic multi-year database and measures what a web flush costs on the main
 * thread (sql.js export). Set FORGE_PERF_OUT=/path/large.sqlite to keep the file for the
 * in-browser measurement in e2e/pwa.spec.cjs.
 */
import { writeFileSync } from 'node:fs';

import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';

import { migrate } from '@/db/migrations';
import { createSqlJsDb } from '@/db/sqljs';

import { fillLargeDb } from './helpers/largeDb';

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

describe.runIf(process.env.FORGE_PERF)('web persistence cost on a large database', () => {
  it('measures export() and a small write + export', async () => {
    const SQL = await initSqlJs();
    const db = createSqlJsDb(SQL);
    migrate(db);
    let t = performance.now();
    const counts = fillLargeDb(db);
    const fillMs = performance.now() - t;

    const exportMs: number[] = [];
    let bytes: Uint8Array = new Uint8Array();
    for (let i = 0; i < 7; i++) {
      t = performance.now();
      bytes = db.raw.export();
      exportMs.push(performance.now() - t);
    }
    // A typical write (logging one set) followed by a flush.
    const writeThenExport: number[] = [];
    for (let i = 0; i < 7; i++) {
      t = performance.now();
      db.run("INSERT INTO kv (key, value, updated_at) VALUES ('bench', ?, 0) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [String(i)]);
      db.raw.export();
      writeThenExport.push(performance.now() - t);
    }
    t = performance.now();
    const reopened = new SQL.Database(bytes);
    const openMs = performance.now() - t;
    t = performance.now();
    const check = reopened.exec('PRAGMA quick_check')[0].values[0][0];
    const quickCheckMs = performance.now() - t;
    reopened.close();

    const report = {
      counts,
      bytes: bytes.length,
      mb: +(bytes.length / 1024 / 1024).toFixed(2),
      fillMs: Math.round(fillMs),
      exportMsMedian: +median(exportMs).toFixed(1),
      exportMsAll: exportMs.map((x) => +x.toFixed(1)),
      writeThenExportMsMedian: +median(writeThenExport).toFixed(1),
      openFromBytesMs: +openMs.toFixed(1),
      quickCheckMs: +quickCheckMs.toFixed(1),
      quickCheck: check,
    };
    console.log('FORGE_PERF', JSON.stringify(report));
    if (process.env.FORGE_PERF_OUT) writeFileSync(process.env.FORGE_PERF_OUT, bytes);
    expect(check).toBe('ok');
    expect(counts.workouts).toBe(1500);
  }, 120_000);
});
