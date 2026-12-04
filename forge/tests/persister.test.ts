/**
 * Web save scheduler (src/db/persister.ts): debounce + max wait, immediate flush, retries with
 * visible errors, pipelined saves, pause during migrations, and stopping when superseded.
 * Also an end-to-end check with real sql.js + IndexedDB semantics (fake-indexeddb).
 */
import 'fake-indexeddb/auto';

import { IDBFactory } from 'fake-indexeddb';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrate } from '@/db/migrations';
import { Persister, PersistStateStore, type PersistTarget } from '@/db/persister';
import { createSqlJsDb } from '@/db/sqljs';
import { claimAndLoad, classifyError, diffChunks, openIdb, readSnapshot, StoreError, writeSnapshot } from '@/db/webStore';

type WriteCall = { bytes: Uint8Array; base: Uint8Array | null; baseGeneration: number | null; changed: number[]; resolve: (g?: number) => void; reject: (e: unknown) => void };

function fakeTarget() {
  let version = 0;
  let open = false;
  const calls: WriteCall[] = [];
  let gen = 0;
  const target: PersistTarget = {
    exportBytes: () => new Uint8Array([version & 255, 0, 0, 0]),
    inTransaction: () => open,
    diff: (base, next) => (base && base[0] === next[0] ? [] : [0]),
    write: (a) =>
      new Promise((resolve, reject) => {
        calls.push({
          ...a,
          resolve: (g) => resolve({ generation: g ?? ++gen, chunksWritten: a.changed.length, bytesWritten: 4 }),
          reject,
        });
      }),
  };
  return {
    target,
    calls,
    bump: () => version++,
    setOpen: (v: boolean) => (open = v),
  };
}

describe('Persister scheduling', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('coalesces a burst of writes into one save shortly after the last write', async () => {
    const f = fakeTarget();
    const p = new Persister(f.target, { debounceMs: 150, maxWaitMs: 1000, baseGeneration: 0 });
    for (let i = 0; i < 5; i++) {
      f.bump();
      p.markDirty();
      await vi.advanceTimersByTimeAsync(20);
    }
    expect(f.calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(150);
    expect(f.calls).toHaveLength(1);
    expect(p.store.get().status).toBe('saving');
    f.calls[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(p.store.get()).toMatchObject({ status: 'saved', saves: 1, lastError: null });
  });

  it('never waits longer than maxWait while writes keep coming', async () => {
    const f = fakeTarget();
    const p = new Persister(f.target, { debounceMs: 150, maxWaitMs: 1000, baseGeneration: 0 });
    for (let t = 0; t < 1200; t += 100) {
      f.bump();
      p.markDirty();
      await vi.advanceTimersByTimeAsync(100);
      if (f.calls.length) break;
    }
    expect(f.calls).toHaveLength(1);
  });

  it('flushNow saves immediately and resolves once the save is committed', async () => {
    const f = fakeTarget();
    const p = new Persister(f.target, { baseGeneration: 0 });
    f.bump();
    p.markDirty();
    const done = p.flushNow();
    expect(f.calls).toHaveLength(1); // started synchronously (matters inside pagehide)
    let settled = false;
    void done.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    f.calls[0].resolve();
    expect(await done).toBe(true);
  });

  it('surfaces failures, retries with backoff and recovers', async () => {
    const f = fakeTarget();
    const p = new Persister(f.target, { baseGeneration: 0, retryDelaysMs: [1000, 5000] });
    f.bump();
    p.markDirty();
    void p.flushNow();
    f.calls[0].reject(new StoreError('quota', 'The quota has been exceeded.'));
    await vi.advanceTimersByTimeAsync(0);
    expect(p.store.get()).toMatchObject({ status: 'error', failures: 1, lastError: { kind: 'quota' } });
    expect(p.isDirty).toBe(true);
    await vi.advanceTimersByTimeAsync(999);
    expect(f.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.calls).toHaveLength(2);
    // After a failure the next save is a full rewrite (never a diff against bytes that never landed).
    expect(f.calls[1].base).toBeNull();
    f.calls[1].reject(new StoreError('quota', 'still full'));
    await vi.advanceTimersByTimeAsync(0);
    expect(p.store.get().failures).toBe(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.calls).toHaveLength(3);
    f.calls[2].resolve(7);
    await vi.advanceTimersByTimeAsync(0);
    expect(p.store.get()).toMatchObject({ status: 'saved', failures: 0, lastError: null });
  });

  it('pipelines a save started while the previous one is committing, diffed against it', async () => {
    const f = fakeTarget();
    const base = new Uint8Array([0, 0, 0, 0]);
    const p = new Persister(f.target, { base, baseGeneration: 4 });
    f.bump();
    p.markDirty();
    void p.flushNow();
    f.bump();
    p.markDirty();
    void p.flushNow();
    expect(f.calls).toHaveLength(2);
    expect(f.calls[0]).toMatchObject({ base, baseGeneration: 4 });
    expect(f.calls[1].base).toBe(f.calls[0].bytes);
    expect(f.calls[1].baseGeneration).toBe(5);
    // If the first fails, the second is refused by the store (conflict) and a full rewrite follows.
    f.calls[0].reject(new StoreError('unknown', 'disk error'));
    f.calls[1].reject(new StoreError('conflict', 'An earlier save did not complete.'));
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.calls.length).toBeGreaterThanOrEqual(3);
    expect(f.calls[2].base).toBeNull();
  });

  it('pauses during migrations and saves once resumed', async () => {
    const f = fakeTarget();
    const p = new Persister(f.target, { baseGeneration: 0 });
    p.pause();
    f.bump();
    p.markDirty();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await p.flushNow()).toBe(false);
    expect(f.calls).toHaveLength(0);
    expect(p.store.get().status).toBe('paused');
    p.resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.calls).toHaveLength(1);
  });

  it('waits for an open transaction to finish before exporting', async () => {
    const f = fakeTarget();
    const p = new Persister(f.target, { baseGeneration: 0 });
    f.setOpen(true);
    f.bump();
    p.markDirty();
    await vi.advanceTimersByTimeAsync(500);
    expect(f.calls).toHaveLength(0);
    f.setOpen(false);
    await vi.advanceTimersByTimeAsync(50);
    expect(f.calls).toHaveLength(1);
  });

  it('stops for good when another tab superseded this one', async () => {
    const f = fakeTarget();
    const p = new Persister(f.target, { baseGeneration: 0 });
    const lost = vi.fn();
    p.onLost(lost);
    f.bump();
    p.markDirty();
    void p.flushNow();
    f.calls[0].reject(new StoreError('superseded', 'Forge was opened in another tab or window.'));
    await vi.advanceTimersByTimeAsync(0);
    expect(lost).toHaveBeenCalledWith('superseded');
    expect(p.store.get()).toMatchObject({ status: 'stopped', stoppedReason: 'superseded' });
    f.bump();
    p.markDirty();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f.calls).toHaveLength(1);
  });

  it('shares state through a PersistStateStore', () => {
    const store = new PersistStateStore();
    const seen: string[] = [];
    store.subscribe((s) => seen.push(s.status));
    const f = fakeTarget();
    const p = new Persister(f.target, { baseGeneration: 0 }, store);
    f.bump();
    p.markDirty();
    expect(store.get().mode).toBe('idb');
    expect(seen).toContain('dirty');
  });
});

describe('classifyError', () => {
  it('recognises quota errors from every engine', () => {
    expect(classifyError(new DOMException('x', 'QuotaExceededError'))).toBe('quota');
    expect(classifyError(new Error('Database or disk is full'))).toBe('quota');
    expect(classifyError(new DOMException('x', 'UnknownError'))).toBe('unknown');
    expect(classifyError(new StoreError('superseded', 'x'))).toBe('superseded');
  });
});

describe('web persistence end to end (sql.js + IndexedDB)', () => {
  it('saves each change incrementally, survives a reload, and a second tab fences out the first', async () => {
    const SQL = await initSqlJs();
    const factory = new IDBFactory();
    const d = await openIdb(factory);
    const loaded = await claimAndLoad(d);
    const db = createSqlJsDb(SQL, loaded.bytes);
    const p = new Persister(
      {
        exportBytes: () => db.raw.export(),
        inTransaction: () => db.inTransaction(),
        diff: diffChunks,
        write: (a) => writeSnapshot(d, { epoch: loaded.epoch, ...a }),
      },
      { base: loaded.bytes, baseGeneration: loaded.generation, debounceMs: 5, maxWaitMs: 20 },
    );
    migrate(db);
    p.markDirty();
    expect(await p.flushNow()).toBe(true);
    for (let i = 0; i < 20; i++) {
      db.run("INSERT INTO workout_sessions (id, name, started_at, date) VALUES (?, 'Push', ?, '2026-12-01')", [`s${i}`, i]);
      p.markDirty();
    }
    expect(await p.flushNow()).toBe(true);
    const st = p.store.get();
    expect(st.last?.chunksWritten).toBeLessThan(Math.ceil(st.last!.dbBytes / 65536));

    // "Reload": a new tab loads what is on disk.
    const tab2 = await claimAndLoad(d);
    const db2 = createSqlJsDb(SQL, tab2.bytes);
    expect(db2.get<{ n: number }>('SELECT count(*) AS n FROM workout_sessions')?.n).toBe(20);

    // The first tab keeps writing: its save is refused and it stops instead of clobbering tab 2.
    db.run("INSERT INTO workout_sessions (id, name, started_at, date) VALUES ('late', 'Pull', 99, '2026-12-02')");
    p.markDirty();
    expect(await p.flushNow()).toBe(false);
    expect(p.store.get().status).toBe('stopped');
    const onDisk = createSqlJsDb(SQL, await readSnapshot(d));
    expect(onDisk.get<{ n: number }>("SELECT count(*) AS n FROM workout_sessions WHERE id = 'late'")?.n).toBe(0);
    d.close();
  });
});
