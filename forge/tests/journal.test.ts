/**
 * Last-moment save journal (src/db/journal.ts): what isn't committed to IndexedDB when the
 * page goes away is recovered on the next start, but only on top of a snapshot it matches.
 */
import 'fake-indexeddb/auto';

import { IDBFactory } from 'fake-indexeddb';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';

import { applyJournal, buildJournal, clearJournal, decodeChunk, encodeChunk, JOURNAL_KEY, readJournal, writeJournal, type StorageLike, type UnsavedState } from '@/db/journal';
import { migrate } from '@/db/migrations';
import { Persister } from '@/db/persister';
import { createSqlJsDb } from '@/db/sqljs';
import { claimAndLoad, diffChunks, openIdb, writeSnapshot } from '@/db/webStore';

const CS = 512; // small chunks (a SQLite file is a multiple of 512 bytes)

/** A fake "SQLite file": valid header followed by `n` chunks filled with the given bytes. */
function file(fill: number[]): Uint8Array {
  const out = new Uint8Array(CS * fill.length);
  fill.forEach((v, i) => out.fill(v, i * CS, (i + 1) * CS));
  out.set(new TextEncoder().encode('SQLite format 3\0'), 0);
  return out;
}

function memStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

describe('journal encoding', () => {
  it('round-trips every byte value through base64 (no JSON escaping of control bytes)', () => {
    const b = new Uint8Array(70_000).map((_, i) => (i * 31) & 255);
    const s = encodeChunk(b);
    expect(/^[A-Za-z0-9+/=]*$/.test(s)).toBe(true);
    expect(decodeChunk(s)).toEqual(b);
  });
});

describe('buildJournal / applyJournal', () => {
  const committed = file([1, 2, 3, 4]);
  const inFlight = file([1, 9, 3, 4]); // a save still being written: chunk 1 changed
  const latest = file([1, 2, 3, 7]); // newest state: chunk 1 changed back, chunk 3 changed

  const u: UnsavedState = { bytes: latest, minGeneration: 5, candidates: [committed, inFlight] };

  it('restores the newest state on top of the committed snapshot or the in-flight one', () => {
    const j = buildJournal(u, 3, { chunkSize: CS })!;
    expect(j.minGeneration).toBe(5);
    expect(j.maxGeneration).toBe(6);
    // chunk 1 must be in it although latest equals committed there: the in-flight save may land.
    expect(Object.keys(j.chunks).map(Number).sort()).toEqual([1, 3]);
    expect(applyJournal({ bytes: committed, generation: 5, epoch: 3 }, j)).toEqual(latest);
    expect(applyJournal({ bytes: inFlight, generation: 6, epoch: 3 }, j)).toEqual(latest);
  });

  it('is ignored when it does not match what is stored', () => {
    const j = buildJournal(u, 3, { chunkSize: CS })!;
    expect(applyJournal({ bytes: latest, generation: 7, epoch: 3 }, j)).toBeNull(); // a later save landed: already on disk
    expect(applyJournal({ bytes: committed, generation: 4, epoch: 3 }, j)).toBeNull();
    expect(applyJournal({ bytes: committed, generation: 5, epoch: 4 }, j)).toBeNull(); // another tab owned the data
    expect(applyJournal({ bytes: committed, generation: 5, epoch: 3 }, null)).toBeNull();
  });

  it('handles the file growing and shrinking', () => {
    const grown = file([1, 2, 3, 4, 5, 6]);
    const jg = buildJournal({ bytes: grown, minGeneration: 0, candidates: [committed] }, 1, { chunkSize: CS })!;
    expect(Object.keys(jg.chunks).map(Number).sort()).toEqual([4, 5]);
    expect(applyJournal({ bytes: committed, generation: 0, epoch: 1 }, jg)).toEqual(grown);
    const shrunk = file([1, 2]);
    const js = buildJournal({ bytes: shrunk, minGeneration: 0, candidates: [committed] }, 1, { chunkSize: CS });
    // Nothing differs in the remaining chunks, but the size does.
    expect(js).toBeNull();
    const shrunk2 = file([1, 8]);
    const js2 = buildJournal({ bytes: shrunk2, minGeneration: 0, candidates: [committed] }, 1, { chunkSize: CS })!;
    expect(applyJournal({ bytes: committed, generation: 0, epoch: 1 }, js2)).toEqual(shrunk2);
  });

  it('works on an empty store (everything journaled) and refuses incomplete or foreign data', () => {
    const j = buildJournal({ bytes: committed, minGeneration: 0, candidates: [null] }, 1, { chunkSize: CS })!;
    expect(Object.keys(j.chunks)).toHaveLength(4);
    expect(applyJournal({ bytes: null, generation: 0, epoch: 1 }, j)).toEqual(committed);
    const partial = { ...j, chunks: { ...j.chunks } };
    delete partial.chunks[2];
    expect(applyJournal({ bytes: null, generation: 0, epoch: 1 }, partial)).toBeNull();
    const notSqlite = buildJournal({ bytes: new Uint8Array(CS * 2).fill(5), minGeneration: 0, candidates: [null] }, 1, { chunkSize: CS })!;
    expect(applyJournal({ bytes: null, generation: 0, epoch: 1 }, notSqlite)).toBeNull();
  });

  it('is skipped when too large for localStorage', () => {
    expect(buildJournal({ bytes: file([1, 2, 3, 4]), minGeneration: 0, candidates: [null] }, 1, { chunkSize: CS, maxBytes: CS * 2 })).toBeNull();
  });

  it('storage helpers survive a full or blocked localStorage', () => {
    const s = memStorage();
    const j = buildJournal(u, 3, { chunkSize: CS })!;
    expect(writeJournal(s, j)).toBe(true);
    expect(readJournal(s)).toEqual(j);
    clearJournal(s);
    expect(s.map.has(JOURNAL_KEY)).toBe(false);
    const full: StorageLike = {
      getItem: () => '{not json',
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
      removeItem: () => {},
    };
    expect(writeJournal(full, j)).toBe(false);
    expect(readJournal(full)).toBeNull();
    expect(writeJournal(null, j)).toBe(false);
  });
});

describe('persister + journal', () => {
  it('journals in-flight and dirty state, and reports when everything is saved', async () => {
    const SQL = await initSqlJs();
    const d = await openIdb(new IDBFactory());
    const loaded = await claimAndLoad(d);
    const db = createSqlJsDb(SQL, loaded.bytes);
    let hold = false;
    const held: { release?: () => void } = {};
    let allSaved = 0;
    const p = new Persister(
      {
        exportBytes: () => db.raw.export(),
        inTransaction: () => db.inTransaction(),
        diff: diffChunks,
        write: async (a) => {
          if (hold) await new Promise<void>((r) => (held.release = r));
          return writeSnapshot(d, { epoch: loaded.epoch, ...a });
        },
      },
      { base: loaded.bytes, baseGeneration: loaded.generation, debounceMs: 5, maxWaitMs: 20, onAllSaved: () => allSaved++ },
    );
    migrate(db);
    p.markDirty();
    expect(await p.flushNow()).toBe(true);
    expect(allSaved).toBe(1);

    // A save is stuck in flight (the page is going away) and one more change follows.
    hold = true;
    db.run("INSERT INTO workout_sessions (id, name, started_at, date) VALUES ('a', 'Push', 1, '2026-12-01')");
    p.markDirty();
    void p.flushNow();
    db.run("INSERT INTO workout_sessions (id, name, started_at, date) VALUES ('b', 'Pull', 2, '2026-12-02')");
    p.markDirty();
    const seen: UnsavedState[] = [];
    void p.flushNow({ journal: (u) => seen.push(u) });
    expect(seen).toHaveLength(1);
    expect(seen[0].candidates).toHaveLength(2); // committed + the stuck save
    const j = buildJournal(seen[0], loaded.epoch)!;
    expect(j).not.toBeNull();

    // Next start: the stuck saves never happened. The journal brings both rows back.
    const next = await claimAndLoad(d);
    const recovered = applyJournal({ bytes: next.bytes, generation: next.generation, epoch: next.previousEpoch }, j)!;
    expect(recovered).not.toBeNull();
    const db2 = createSqlJsDb(SQL, recovered);
    expect(db2.all<{ id: string }>('SELECT id FROM workout_sessions ORDER BY id').map((r) => r.id)).toEqual(['a', 'b']);
    expect(db2.raw.exec('PRAGMA quick_check')[0].values[0][0]).toBe('ok');
    held.release?.();
  });
});
