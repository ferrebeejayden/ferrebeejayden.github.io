/**
 * Single-writer guard for the web database across tabs and windows (including an installed
 * PWA window next to a browser tab of the same site).
 *
 * The whole database lives in memory in each tab and is saved as a snapshot, so two active
 * tabs would silently overwrite each other. Exactly one tab may hold the Web Lock
 * `forge-db-writer`; any other tab waits (and shows a message) until it is closed or the user
 * moves Forge to it. Moving is a polite hand-off over BroadcastChannel: the active tab saves,
 * pauses and releases the lock. If it doesn't answer (frozen or hung), the user can take over
 * by force (`steal`). Saves are additionally fenced by an epoch in IndexedDB (webStore.ts), so
 * even a tab that missed the hand-off can never overwrite newer data.
 */

export type WriterStatus = 'idle' | 'acquiring' | 'active' | 'waiting' | 'lost' | 'unsupported';

export interface WriterState {
  status: WriterStatus;
  /** Why the lock was lost ('handoff', 'stolen', 'superseded'). */
  reason: string | null;
  /** A hand-off request was sent and not answered within the timeout. */
  unresponsive: boolean;
}

interface LockLike {
  request(name: string, options: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }, cb: (lock: unknown) => unknown): Promise<unknown>;
}

interface ChannelLike {
  postMessage(msg: unknown): void;
  addEventListener(type: 'message', fn: (ev: { data: unknown }) => void): void;
  close?(): void;
}

export interface WriterLockEnv {
  locks?: LockLike | null;
  channel?: ChannelLike | null;
  handoffTimeoutMs?: number;
}

type Msg = { type: 'handoff-request'; from: string } | { type: 'released'; from: string };

export const LOCK_NAME = 'forge-db-writer';

export class WriterLock {
  private state: WriterState = { status: 'idle', reason: null, unresponsive: false };
  private listeners = new Set<(s: WriterState) => void>();
  private releaseHeld: (() => void) | null = null;
  private queued: AbortController | null = null;
  private beforeRelease: (() => Promise<unknown>) | null = null;
  private readonly id = Math.random().toString(36).slice(2);
  private readonly timeout: number;
  private acquiredWaiters: (() => void)[] = [];

  constructor(private env: WriterLockEnv) {
    this.timeout = env.handoffTimeoutMs ?? 4000;
    env.channel?.addEventListener('message', (ev) => void this.onMessage(ev.data as Msg));
  }

  get = () => this.state;
  subscribe = (fn: (s: WriterState) => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  private set(patch: Partial<WriterState>) {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l(this.state);
    if (this.state.status === 'active' || this.state.status === 'unsupported') for (const w of this.acquiredWaiters.splice(0)) w();
  }

  /** Called (and awaited, with a timeout) before this tab hands the lock to another tab. */
  setBeforeRelease(fn: () => Promise<unknown>) {
    this.beforeRelease = fn;
  }

  /**
   * Resolves once this tab is the writer. If another tab is active, the status becomes
   * 'waiting' and this resolves when that tab closes or hands over.
   */
  async acquire(): Promise<void> {
    if (!this.env.locks) {
      this.set({ status: 'unsupported' });
      return;
    }
    this.set({ status: 'acquiring' });
    if (await this.request({ ifAvailable: true })) return;
    this.set({ status: 'waiting' });
    this.queue();
    await new Promise<void>((r) => this.acquiredWaiters.push(r));
  }

  /** Requests the lock; resolves true once held (and marks the state active). */
  private request(opts: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }): Promise<boolean> {
    const locks = this.env.locks!;
    return new Promise<boolean>((resolve) => {
      let held = false;
      locks
        .request(LOCK_NAME, opts, (lock) => {
          if (!lock) {
            resolve(false);
            return undefined;
          }
          held = true;
          return new Promise<void>((release) => {
            this.releaseHeld = release;
            this.set({ status: 'active', reason: null, unresponsive: false });
            resolve(true);
          });
        })
        .then(
          () => undefined, // released by us
          () => {
            // Rejected: the request was aborted before it was granted, or the held lock was stolen.
            if (held) {
              this.releaseHeld = null;
              if (this.state.status === 'active') this.set({ status: 'lost', reason: 'stolen' });
            } else resolve(false);
          },
        );
    });
  }

  private queue() {
    this.queued?.abort();
    const ctrl = new AbortController();
    this.queued = ctrl;
    void this.request({ signal: ctrl.signal }).then((ok) => {
      if (this.queued === ctrl) this.queued = null;
      return ok;
    });
  }

  /**
   * Moves Forge to this tab: asks the active tab to save and release. Resolves 'acquired'
   * (a tab that was waiting continues starting up; a tab that had lost the lock should reload)
   * or 'timeout' when nobody answered (offer `forceTakeOver`).
   */
  async takeOver(): Promise<'acquired' | 'timeout' | 'unsupported'> {
    if (!this.env.locks) return 'unsupported';
    if (this.state.status === 'active') return 'acquired';
    if (this.state.status === 'lost') this.queue();
    this.env.channel?.postMessage({ type: 'handoff-request', from: this.id } satisfies Msg);
    const got = await new Promise<boolean>((resolve) => {
      const t = setTimeout(() => {
        off();
        resolve(false);
      }, this.timeout);
      const off = this.subscribe((s) => {
        if (s.status === 'active') {
          clearTimeout(t);
          off();
          resolve(true);
        }
      });
    });
    if (got) return 'acquired';
    this.set({ unresponsive: true });
    return 'timeout';
  }

  /** Takes the lock even though the active tab didn't answer. Its unsaved changes (if any) are lost. */
  async forceTakeOver(): Promise<boolean> {
    if (!this.env.locks) return false;
    const queued = this.queued;
    const ok = await this.request({ steal: true });
    if (ok) {
      queued?.abort();
      if (this.queued === queued) this.queued = null;
    }
    return ok;
  }

  /** Gives up the lock (after a hand-off) or records that a save found a newer writer. */
  markLost(reason: string) {
    this.queued?.abort();
    this.queued = null;
    const release = this.releaseHeld;
    this.releaseHeld = null;
    if (this.state.status !== 'lost') this.set({ status: 'lost', reason });
    release?.();
  }

  /** Releases the lock without marking it lost (used right before reloading). */
  release() {
    const release = this.releaseHeld;
    this.releaseHeld = null;
    release?.();
  }

  private async onMessage(msg: Msg | null) {
    if (!msg || typeof msg !== 'object' || msg.from === this.id) return;
    if (msg.type === 'handoff-request' && this.state.status === 'active') {
      if (this.beforeRelease) {
        await Promise.race([this.beforeRelease().catch(() => {}), new Promise((r) => setTimeout(r, Math.max(500, this.timeout - 1000)))]);
      }
      this.markLost('handoff');
      this.env.channel?.postMessage({ type: 'released', from: this.id } satisfies Msg);
    }
  }
}

export function browserWriterLockEnv(): WriterLockEnv {
  const nav = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { locks?: LockLike });
  let channel: ChannelLike | null = null;
  try {
    channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('forge-db');
  } catch {
    channel = null;
  }
  return { locks: nav?.locks ?? null, channel };
}

let shared: WriterLock | null = null;
/** The app-wide guard (web). On native it reports 'unsupported' and never blocks. */
export function writerLock(): WriterLock {
  if (!shared) shared = new WriterLock(typeof window === 'undefined' ? {} : browserWriterLockEnv());
  return shared;
}
