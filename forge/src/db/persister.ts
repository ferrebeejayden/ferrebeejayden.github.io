/**
 * Save scheduler for the web database. Platform-neutral and dependency-injected so the
 * behaviour (debounce, max wait, retries, pipelining, pause/stop) is unit-tested in Node.
 *
 * - Writes mark the database dirty; a save follows within `debounceMs` (coalescing bursts) and
 *   never later than `maxWaitMs` after the first unsaved write.
 * - `flushNow()` saves immediately (page hidden, pagehide, freeze, before an update reload).
 * - A save started while another is still committing is diffed against the in-flight snapshot
 *   and pipelined; the store checks the generation so it can only apply on top of it.
 * - Failures are kept visible (status 'error', `lastError`) and retried with backoff. Quota
 *   errors are reported as such. A 'superseded' failure means another tab took over: saving
 *   stops for good and `onLost` fires.
 * - `flushNow({ journal })` (page hidden / unloading) also hands what isn't committed yet to a
 *   synchronous journal (journal.ts), because the browser may drop an IndexedDB transaction
 *   started while the page goes away.
 */
import type { UnsavedState } from './journal';

export type PersistMode = 'pending' | 'idb' | 'memory' | 'native';
export type PersistStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'paused' | 'stopped';
export type PersistErrorKind = 'quota' | 'superseded' | 'conflict' | 'unavailable' | 'corrupt' | 'unknown';

export interface PersistStats {
  /** Main-thread time to serialise the database (ms). */
  exportMs: number;
  /** Main-thread time to find changed chunks (ms). */
  diffMs: number;
  /** Time from starting the save to the browser confirming it is on disk (ms). */
  commitMs: number;
  chunksWritten: number;
  bytesWritten: number;
  dbBytes: number;
  at: number;
}

export interface PersistState {
  mode: PersistMode;
  status: PersistStatus;
  lastSavedAt: number | null;
  lastError: { kind: PersistErrorKind; message: string; at: number } | null;
  failures: number;
  saves: number;
  last: PersistStats | null;
  /** Set when stored data was recovered from a backup at start-up. */
  recoveredFrom: string | null;
  stoppedReason: string | null;
}

export interface PersistTarget {
  /** Serialises the whole database. */
  exportBytes(): Uint8Array;
  /** True while a write transaction is open (exporting then would fail or be inconsistent). */
  inTransaction(): boolean;
  /** Returns the chunk indices that differ (null base = everything). */
  diff(base: Uint8Array | null, next: Uint8Array): number[];
  write(args: { bytes: Uint8Array; base: Uint8Array | null; baseGeneration: number | null; changed: number[] }): Promise<{ generation: number; chunksWritten: number; bytesWritten: number }>;
}

export interface PersisterOptions {
  debounceMs?: number;
  maxWaitMs?: number;
  retryDelaysMs?: number[];
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
  /** Bytes and generation of what is already stored (from the initial load). */
  base?: Uint8Array | null;
  baseGeneration?: number | null;
  /** Called when every change is committed (nothing dirty, nothing in flight). */
  onAllSaved?: () => void;
}

export interface FlushOptions {
  /** Receives the uncommitted state synchronously, before the save is handed to the store. */
  journal?: (u: UnsavedState) => void;
}

type Listener = (s: PersistState) => void;

export const INITIAL_PERSIST_STATE: PersistState = { mode: 'pending', status: 'idle', lastSavedAt: null, lastError: null, failures: 0, saves: 0, last: null, recoveredFrom: null, stoppedReason: null };

/** Observable persistence state (also used by the native build, where it stays 'native'). */
export class PersistStateStore {
  private state: PersistState = INITIAL_PERSIST_STATE;
  private listeners = new Set<Listener>();
  get = () => this.state;
  set(patch: Partial<PersistState>) {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l(this.state);
  }
  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
}

export class Persister {
  readonly store: PersistStateStore;
  private dirty = false;
  private firstDirtyAt: number | null = null;
  private timer: unknown = null;
  private retryTimer: unknown = null;
  private paused = false;
  private stopped = false;
  /** Last snapshot handed to the store (optimistic base for the next diff). */
  private base: Uint8Array | null;
  /** Generation `base` will have once its save commits; null = unknown (wait, then full rewrite). */
  private baseGen: number | null;
  private inFlight = 0;
  private waiters: (() => void)[] = [];
  private lostListeners = new Set<(reason: string) => void>();
  /** Last snapshot confirmed on disk, and its generation (null = unknown). */
  private committed: Uint8Array | null;
  private committedGen: number | null;
  /** Snapshots handed to the store and not settled yet, oldest first. */
  private pending: Uint8Array[] = [];
  private onAllSaved?: () => void;
  private o: Required<Omit<PersisterOptions, 'base' | 'baseGeneration' | 'onAllSaved'>>;

  constructor(
    private target: PersistTarget,
    opts: PersisterOptions = {},
    store = new PersistStateStore(),
  ) {
    this.store = store;
    this.base = opts.base ?? null;
    this.baseGen = opts.baseGeneration ?? null;
    this.committed = this.base;
    this.committedGen = this.baseGen;
    this.onAllSaved = opts.onAllSaved;
    this.o = {
      debounceMs: opts.debounceMs ?? 150,
      maxWaitMs: opts.maxWaitMs ?? 1000,
      retryDelaysMs: opts.retryDelaysMs ?? [1000, 2000, 5000, 10_000, 30_000],
      now: opts.now ?? (() => Date.now()),
      setTimer: opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms)),
      clearTimer: opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)),
    };
    store.set({ mode: 'idb' });
  }

  get isDirty() {
    return this.dirty;
  }

  onLost(fn: (reason: string) => void) {
    this.lostListeners.add(fn);
    return () => void this.lostListeners.delete(fn);
  }

  markDirty() {
    if (this.stopped) return;
    const t = this.o.now();
    if (!this.dirty) {
      this.dirty = true;
      this.firstDirtyAt = t;
      if (this.store.get().status !== 'error') this.store.set({ status: this.paused ? 'paused' : 'dirty' });
    }
    if (this.paused) return;
    this.schedule();
  }

  private schedule(delay?: number) {
    if (this.timer != null) this.o.clearTimer(this.timer);
    const sinceFirst = this.firstDirtyAt == null ? 0 : this.o.now() - this.firstDirtyAt;
    const ms = delay ?? Math.max(0, Math.min(this.o.debounceMs, this.o.maxWaitMs - sinceFirst));
    this.timer = this.o.setTimer(() => {
      this.timer = null;
      void this.flushNow();
    }, ms);
  }

  /** Suspends saving (used while migrations run). Writes are remembered. */
  pause() {
    this.paused = true;
    if (this.timer != null) this.o.clearTimer(this.timer);
    this.timer = null;
    if (this.dirty) this.store.set({ status: 'paused' });
  }

  resume() {
    if (!this.paused || this.stopped) return;
    this.paused = false;
    this.store.set({ status: this.dirty ? 'dirty' : 'idle' });
    if (this.dirty) this.schedule(0);
  }

  /** Stops saving for good (another tab took over, or the in-memory data must be discarded). */
  stop(reason: string) {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer != null) this.o.clearTimer(this.timer);
    if (this.retryTimer != null) this.o.clearTimer(this.retryTimer);
    this.timer = this.retryTimer = null;
    this.store.set({ status: 'stopped', stoppedReason: reason });
    for (const l of [...this.lostListeners]) l(reason);
  }

  /** Resolves once everything written so far is committed (or has failed). */
  async settle(): Promise<void> {
    while (this.inFlight > 0) await new Promise<void>((r) => this.waiters.push(r));
  }

  /**
   * Saves now. Resolves true when the data written before the call is committed, false when
   * it could not be saved (the error is in the state and a retry is scheduled).
   */
  async flushNow(opts: FlushOptions = {}): Promise<boolean> {
    if (this.stopped) return false;
    if (this.paused) {
      if (opts.journal && this.dirty) this.journalFrom(null, opts.journal);
      return false;
    }
    if (this.timer != null) {
      this.o.clearTimer(this.timer);
      this.timer = null;
    }
    if (this.retryTimer != null) {
      this.o.clearTimer(this.retryTimer);
      this.retryTimer = null;
    }
    if (!this.dirty) {
      // Nothing new, but saves may still be in flight: journal the newest of them.
      if (opts.journal && this.pending.length) this.journalFrom(this.pending[this.pending.length - 1], opts.journal);
      await this.settle();
      return this.store.get().status !== 'error';
    }
    if (this.target.inTransaction()) {
      this.schedule(20);
      return false;
    }
    // Without a known base generation (start-up race or after a failure) wait for in-flight saves.
    if (this.baseGen == null && this.inFlight > 0) await this.settle();
    if (this.stopped || !this.dirty) return this.store.get().status !== 'error';

    const t0 = this.o.now();
    let bytes: Uint8Array;
    try {
      bytes = this.target.exportBytes();
    } catch (e) {
      this.fail(e);
      return false;
    }
    const t1 = this.o.now();
    if (opts.journal) this.journalFrom(bytes, opts.journal);
    const base = this.baseGen == null ? null : this.base;
    const changed = this.target.diff(base, bytes);
    const t2 = this.o.now();
    this.dirty = false;
    this.firstDirtyAt = null;
    if (base && changed.length === 0 && base.length === bytes.length) {
      if (this.inFlight === 0 && this.store.get().status !== 'error') this.store.set({ status: 'saved' });
      await this.settle();
      return this.store.get().status !== 'error';
    }
    const baseGeneration = base ? this.baseGen : null;
    // Optimistically chain the next diff onto this snapshot.
    this.base = bytes;
    this.baseGen = baseGeneration == null ? null : baseGeneration + 1;
    this.inFlight++;
    this.pending.push(bytes);
    this.store.set({ status: 'saving' });
    const p = this.target.write({ bytes, base, baseGeneration, changed }).then(
      (r) => {
        if (this.baseGen == null && this.base === bytes) this.baseGen = r.generation;
        this.committed = bytes;
        this.committedGen = r.generation;
        const st = this.store.get();
        this.store.set({
          status: this.dirty ? (this.paused ? 'paused' : 'dirty') : this.inFlight > 1 ? 'saving' : 'saved',
          lastSavedAt: this.o.now(),
          lastError: null,
          failures: 0,
          saves: st.saves + 1,
          last: { exportMs: t1 - t0, diffMs: t2 - t1, commitMs: this.o.now() - t0, chunksWritten: r.chunksWritten, bytesWritten: r.bytesWritten, dbBytes: bytes.length, at: this.o.now() },
        });
        return true;
      },
      (e: unknown) => {
        this.fail(e);
        return false;
      },
    );
    const done = p.finally(() => {
      const at = this.pending.indexOf(bytes);
      if (at >= 0) this.pending.splice(at, 1);
      this.inFlight--;
      if (this.inFlight === 0) {
        for (const w of this.waiters.splice(0)) w();
        if (!this.dirty && this.store.get().status === 'saved') this.onAllSaved?.();
      }
    });
    return done;
  }

  /** Hands the uncommitted state to `sink` (`bytes` null = export now). */
  private journalFrom(bytes: Uint8Array | null, sink: (u: UnsavedState) => void) {
    if (this.committedGen == null) return;
    try {
      const latest = bytes ?? (this.target.inTransaction() ? null : this.target.exportBytes());
      if (latest) sink({ bytes: latest, minGeneration: this.committedGen, candidates: [this.committed, ...this.pending] });
    } catch {
      // journaling is best effort; the IndexedDB save still runs
    }
  }

  private fail(e: unknown) {
    const kind = ((e as { kind?: PersistErrorKind } | null)?.kind ?? (/quota/i.test(String((e as Error)?.name ?? '') + String((e as Error)?.message ?? '')) ? 'quota' : 'unknown')) as PersistErrorKind;
    const message = (e as Error)?.message ?? String(e);
    if (kind === 'superseded') {
      this.store.set({ lastError: { kind, message, at: this.o.now() } });
      this.stop('superseded');
      return;
    }
    // Whatever failed, the next save must not be diffed against bytes that never landed.
    this.base = null;
    this.baseGen = null;
    this.dirty = true;
    if (this.firstDirtyAt == null) this.firstDirtyAt = this.o.now();
    const failures = this.store.get().failures + 1;
    this.store.set({ status: 'error', failures, lastError: { kind, message, at: this.o.now() } });
    if (this.stopped || this.paused) return;
    if (kind === 'conflict') {
      // Benign: a pipelined save raced an earlier failure. Rewrite everything right away.
      this.schedule(0);
      return;
    }
    const delays = this.o.retryDelaysMs;
    const delay = delays[Math.min(failures - 1, delays.length - 1)];
    if (this.retryTimer != null) this.o.clearTimer(this.retryTimer);
    this.retryTimer = this.o.setTimer(() => {
      this.retryTimer = null;
      void this.flushNow();
    }, delay);
  }
}
