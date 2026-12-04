/**
 * Single-writer guard (src/db/writerLock.ts) with an in-memory Web Locks + BroadcastChannel
 * stand-in: a second tab waits, can ask the active tab to hand over (which saves first), and
 * can take over by force when the active tab doesn't answer.
 */
import { describe, expect, it, vi } from 'vitest';

import { WriterLock } from '@/db/writerLock';

/** Minimal exclusive Web Locks implementation (ifAvailable, steal, signal, FIFO queue). */
class FakeLocks {
  private held: { release: () => void; reject: (e: unknown) => void } | null = null;
  private queue: { grant: () => void; signal?: AbortSignal }[] = [];
  request(_name: string, opts: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }, cb: (lock: unknown) => unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const grant = () => {
        let rejectHeld: (e: unknown) => void = () => {};
        const heldPromise = new Promise<void>((res, rej) => {
          rejectHeld = rej;
          void Promise.resolve(cb({ name: 'x' })).then(() => res());
        });
        this.held = { release: () => {}, reject: rejectHeld };
        heldPromise.then(
          () => {
            this.held = null;
            resolve(undefined);
            this.next();
          },
          (e) => reject(e),
        );
      };
      if (opts.steal) {
        const prev = this.held;
        this.held = null;
        prev?.reject(new DOMException('stolen', 'AbortError'));
        grant();
        return;
      }
      if (!this.held && !this.queue.length) return grant();
      if (opts.ifAvailable) {
        void Promise.resolve(cb(null)).then(resolve);
        return;
      }
      const entry = { grant, signal: opts.signal };
      opts.signal?.addEventListener('abort', () => {
        const i = this.queue.indexOf(entry);
        if (i >= 0) this.queue.splice(i, 1);
        reject(new DOMException('aborted', 'AbortError'));
      });
      this.queue.push(entry);
    });
  }
  private next() {
    if (this.held) return;
    const n = this.queue.shift();
    n?.grant();
  }
}

class Hub {
  members = new Set<{ deliver: (m: unknown) => void }>();
  channel() {
    const hub = this;
    const listeners: ((ev: { data: unknown }) => void)[] = [];
    const me = { deliver: (m: unknown) => listeners.forEach((l) => l({ data: m })) };
    hub.members.add(me);
    return {
      postMessage(m: unknown) {
        for (const o of hub.members) if (o !== me) setTimeout(() => o.deliver(structuredClone(m)), 0);
      },
      addEventListener(_t: 'message', fn: (ev: { data: unknown }) => void) {
        listeners.push(fn);
      },
      mute() {
        hub.members.delete(me);
      },
    };
  }
}

const tick = () => new Promise((r) => setTimeout(r, 5));

describe('WriterLock', () => {
  it('lets one tab write; the second waits and continues when the first hands over', async () => {
    const locks = new FakeLocks();
    const hub = new Hub();
    const a = new WriterLock({ locks, channel: hub.channel(), handoffTimeoutMs: 500 });
    const b = new WriterLock({ locks, channel: hub.channel(), handoffTimeoutMs: 500 });
    await a.acquire();
    expect(a.get().status).toBe('active');
    const flushed = vi.fn(async () => {});
    a.setBeforeRelease(flushed);

    let bReady = false;
    void b.acquire().then(() => (bReady = true));
    await tick();
    expect(b.get().status).toBe('waiting');
    expect(bReady).toBe(false);

    expect(await b.takeOver()).toBe('acquired');
    await tick();
    expect(flushed).toHaveBeenCalledTimes(1); // the active tab saved before releasing
    expect(a.get()).toMatchObject({ status: 'lost', reason: 'handoff' });
    expect(b.get().status).toBe('active');
    expect(bReady).toBe(true);
  });

  it('a waiting tab continues by itself when the active tab closes', async () => {
    const locks = new FakeLocks();
    const a = new WriterLock({ locks });
    const b = new WriterLock({ locks });
    await a.acquire();
    const waiting = b.acquire();
    await tick();
    expect(b.get().status).toBe('waiting');
    a.release(); // tab closed
    await waiting;
    expect(b.get().status).toBe('active');
  });

  it('reports an unresponsive tab and can take over by force', async () => {
    const locks = new FakeLocks();
    const hub = new Hub();
    const chA = hub.channel();
    const a = new WriterLock({ locks, channel: chA, handoffTimeoutMs: 100 });
    const b = new WriterLock({ locks, channel: hub.channel(), handoffTimeoutMs: 100 });
    await a.acquire();
    chA.mute(); // frozen tab: never answers
    void b.acquire();
    await tick();
    expect(await b.takeOver()).toBe('timeout');
    expect(b.get().unresponsive).toBe(true);
    expect(await b.forceTakeOver()).toBe(true);
    await tick();
    expect(b.get().status).toBe('active');
    expect(a.get()).toMatchObject({ status: 'lost', reason: 'stolen' });
  });

  it('never blocks where Web Locks are unavailable (epoch fencing still protects data)', async () => {
    const l = new WriterLock({ locks: null });
    await l.acquire();
    expect(l.get().status).toBe('unsupported');
  });
});
