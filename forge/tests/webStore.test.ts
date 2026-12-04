/**
 * IndexedDB snapshot store used by the web build (src/db/webStore.ts), exercised against
 * fake-indexeddb, which implements real IndexedDB transaction semantics in Node.
 */
import 'fake-indexeddb/auto';

import { IDBFactory } from 'fake-indexeddb';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { migrate } from '@/db/migrations';
import { createSqlJsDb } from '@/db/sqljs';
import { backupKey, CHUNK_SIZE, claimAndLoad, diffChunks, getBackup, getMeta, IDB_NAME, isSqliteFile, LEGACY_KEY, listBackups, openIdb, putBackup, readSnapshot, STORE, StoreError, writeSnapshot } from '@/db/webStore';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const opened: IDBDatabase[] = [];
async function freshIdb() {
  const factory = new IDBFactory();
  const d = await openIdb(factory);
  opened.push(d);
  return { d, factory };
}
afterEach(() => {
  for (const d of opened.splice(0)) d.close();
});

function sampleDb(rows = 50) {
  const db = createSqlJsDb(SQL);
  migrate(db);
  for (let i = 0; i < rows; i++) db.run('INSERT INTO kv (key, value, updated_at) VALUES (?, ?, 0)', [`k${i}`, 'x'.repeat(200)]);
  return db;
}

function put(d: IDBDatabase, key: string, value: unknown) {
  return new Promise<void>((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
function del(d: IDBDatabase, key: string) {
  return new Promise<void>((resolve) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
  });
}
function rawGet(d: IDBDatabase, key: string) {
  return new Promise<unknown>((resolve) => {
    const r = d.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result);
  });
}

describe('diffChunks', () => {
  const make = (n: number, fill = 1) => new Uint8Array(n).fill(fill);
  it('finds exactly the changed chunks', () => {
    const a = make(CHUNK_SIZE * 4);
    const b = a.slice();
    expect(diffChunks(a, b)).toEqual([]);
    b[CHUNK_SIZE * 2 + 17] = 9;
    expect(diffChunks(a, b)).toEqual([2]);
    b[3] = 9;
    expect(diffChunks(a, b)).toEqual([0, 2]);
  });
  it('treats growth, shrinkage and no base correctly', () => {
    const a = make(CHUNK_SIZE * 2);
    const grown = new Uint8Array(CHUNK_SIZE * 2 + 4096);
    grown.set(a);
    expect(diffChunks(a, grown)).toEqual([2]);
    const shrunk = a.slice(0, CHUNK_SIZE + 4096);
    expect(diffChunks(a, shrunk)).toEqual([1]);
    expect(diffChunks(null, a)).toEqual([0, 1]);
  });
  it('handles unaligned views', () => {
    const buf = new Uint8Array(CHUNK_SIZE * 2 + 1);
    const a = buf.subarray(1);
    const b = a.slice();
    b[CHUNK_SIZE + 5] = 7;
    expect(diffChunks(a, b)).toEqual([1]);
  });
});

describe('snapshot store', () => {
  it('starts empty, claims a new epoch on every open, and round-trips a database', async () => {
    const { d } = await freshIdb();
    const first = await claimAndLoad(d);
    expect(first).toMatchObject({ bytes: null, epoch: 1, source: 'empty' });
    const db = sampleDb();
    const bytes = db.raw.export();
    const w = await writeSnapshot(d, { epoch: first.epoch, bytes, base: null, baseGeneration: null });
    expect(w.chunksWritten).toBe(Math.ceil(bytes.length / CHUNK_SIZE));
    const second = await claimAndLoad(d);
    expect(second.epoch).toBe(2);
    expect(second.source).toBe('snapshot');
    expect(second.generation).toBe(w.generation);
    expect(second.bytes).toEqual(bytes);
    const reopened = createSqlJsDb(SQL, second.bytes);
    expect(reopened.get<{ n: number }>('SELECT count(*) AS n FROM kv')?.n).toBe(50);
  });

  it('writes only the chunks that changed', async () => {
    const { d } = await freshIdb();
    const { epoch } = await claimAndLoad(d);
    const db = sampleDb(2000); // several chunks
    const v1 = db.raw.export();
    const w1 = await writeSnapshot(d, { epoch, bytes: v1, base: null, baseGeneration: null });
    expect(w1.chunksWritten).toBeGreaterThan(3);
    db.run("UPDATE kv SET value = 'changed' WHERE key = 'k1999'");
    const v2 = db.raw.export();
    const w2 = await writeSnapshot(d, { epoch, bytes: v2, base: v1, baseGeneration: w1.generation });
    expect(w2.chunksWritten).toBeLessThanOrEqual(2);
    expect(w2.generation).toBe(w1.generation + 1);
    expect(await readSnapshot(d)).toEqual(v2);
  });

  it('fences out a tab that was superseded by a newer one', async () => {
    const { d } = await freshIdb();
    const a = await claimAndLoad(d);
    const dbA = sampleDb(10);
    const wA = await writeSnapshot(d, { epoch: a.epoch, bytes: dbA.raw.export(), base: null, baseGeneration: null });
    const b = await claimAndLoad(d); // second tab opens
    const dbB = createSqlJsDb(SQL, b.bytes);
    dbB.run("INSERT INTO kv (key, value) VALUES ('fromB', '1')");
    const fromB = dbB.raw.export();
    await writeSnapshot(d, { epoch: b.epoch, bytes: fromB, base: b.bytes, baseGeneration: b.generation });
    // Tab A writes again with its stale epoch: must be refused and leave B's data alone.
    dbA.run("INSERT INTO kv (key, value) VALUES ('fromA', '1')");
    const stale = writeSnapshot(d, { epoch: a.epoch, bytes: dbA.raw.export(), base: null, baseGeneration: wA.generation });
    await expect(stale).rejects.toMatchObject({ kind: 'superseded' });
    expect(await readSnapshot(d)).toEqual(fromB);
  });

  it('refuses a diff whose base generation is not the stored one', async () => {
    const { d } = await freshIdb();
    const { epoch } = await claimAndLoad(d);
    const db = sampleDb(10);
    const v1 = db.raw.export();
    const w1 = await writeSnapshot(d, { epoch, bytes: v1, base: null, baseGeneration: null });
    db.run("INSERT INTO kv (key, value) VALUES ('x', '1')");
    await expect(writeSnapshot(d, { epoch, bytes: db.raw.export(), base: v1, baseGeneration: w1.generation - 1 })).rejects.toMatchObject({ kind: 'conflict' });
    expect(await readSnapshot(d)).toEqual(v1);
  });

  it('is atomic: a write that fails half-way (quota) leaves the previous snapshot intact', async () => {
    const { d } = await freshIdb();
    const { epoch } = await claimAndLoad(d);
    const db = sampleDb(3000);
    const v1 = db.raw.export();
    const w1 = await writeSnapshot(d, { epoch, bytes: v1, base: null, baseGeneration: null });
    for (let i = 0; i < 3000; i += 50) db.run('UPDATE kv SET value = ? WHERE key = ?', ['y'.repeat(150), `k${i}`]);
    const v2 = db.raw.export();
    expect(diffChunks(v1, v2).length).toBeGreaterThan(2);
    // Make the third chunk put fail like a full disk would.
    const proto = IDBObjectStore.prototype as unknown as { put: (...a: unknown[]) => IDBRequest };
    const realPut = proto.put;
    let puts = 0;
    proto.put = function (this: IDBObjectStore, ...args: unknown[]) {
      if (++puts === 3) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return realPut.apply(this, args);
    };
    try {
      const err = await writeSnapshot(d, { epoch, bytes: v2, base: v1, baseGeneration: w1.generation }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(StoreError);
      expect((err as StoreError).kind).toBe('quota');
    } finally {
      proto.put = realPut;
    }
    expect(puts).toBeGreaterThanOrEqual(3);
    const after = await readSnapshot(d);
    expect(after).toEqual(v1);
    expect((await getMeta(d))?.generation).toBe(w1.generation);
    expect(isSqliteFile(after)).toBe(true);
  });

  it('converts the legacy single-value format once and keeps the original as a backup', async () => {
    const { d } = await freshIdb();
    const legacy = sampleDb(20).raw.export();
    await put(d, LEGACY_KEY, legacy);
    const first = await claimAndLoad(d);
    expect(first.source).toBe('legacy');
    expect(first.bytes).toEqual(legacy);
    expect(await rawGet(d, LEGACY_KEY)).toBeUndefined();
    expect((await getBackup(d, backupKey('legacy')))?.bytes).toEqual(legacy);
    const second = await claimAndLoad(d);
    expect(second.source).toBe('snapshot');
    expect(second.bytes).toEqual(legacy);
  });

  it('recovers from the newest backup if the snapshot is unreadable, and never silently starts empty', async () => {
    const { d } = await freshIdb();
    const { epoch } = await claimAndLoad(d);
    const good = sampleDb(30).raw.export();
    await putBackup(d, 1, good, 'test');
    await writeSnapshot(d, { epoch, bytes: sampleDb(5).raw.export(), base: null, baseGeneration: null });
    await del(d, 'db:chunk:000000'); // simulate damage
    const r = await claimAndLoad(d);
    expect(r.source).toBe('backup');
    expect(r.recoveredFrom).toBe('backup:v1');
    expect(r.bytes).toEqual(good);
    expect(await readSnapshot(d)).toEqual(good);

    const { d: d2 } = await freshIdb();
    const c = await claimAndLoad(d2);
    await writeSnapshot(d2, { epoch: c.epoch, bytes: sampleDb(5).raw.export(), base: null, baseGeneration: null });
    await del(d2, 'db:chunk:000000');
    await expect(claimAndLoad(d2)).rejects.toMatchObject({ kind: 'corrupt' });
    // Nothing was deleted: the remaining chunks and meta are still there for manual recovery.
    expect(await getMeta(d2)).toBeTruthy();
  });

  it('keeps the three newest pre-migration backups', async () => {
    const { d } = await freshIdb();
    const bytes = sampleDb(1).raw.export();
    for (const v of [1, 2, 3, 4, 5]) await putBackup(d, v, bytes, `v${v}`, v);
    const list = await listBackups(d);
    expect(list.map((b) => b.key).sort()).toEqual(['backup:v3', 'backup:v4', 'backup:v5']);
  });

  it('opens the same IndexedDB database name as earlier builds', async () => {
    const factory = new IDBFactory();
    const d = await openIdb(factory);
    opened.push(d);
    expect(d.name).toBe(IDB_NAME);
    expect([...d.objectStoreNames]).toEqual([STORE]);
  });
});
