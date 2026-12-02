/**
 * Table-level change notifications. Repositories call emit() after writes; UI hooks
 * subscribe to the tables they read and re-run their queries.
 */
type Listener = () => void;

const versions = new Map<string, number>();
const listeners = new Map<string, Set<Listener>>();
let batchDepth = 0;
const pending = new Set<string>();

export function tableVersion(table: string): number {
  return versions.get(table) ?? 0;
}

export function emit(tables: string | readonly string[]): void {
  const list = typeof tables === 'string' ? [tables] : tables;
  for (const t of list) {
    versions.set(t, (versions.get(t) ?? 0) + 1);
    pending.add(t);
  }
  if (batchDepth === 0) flush();
}

function flush() {
  const fired = new Set<Listener>();
  const tables = [...pending];
  pending.clear();
  for (const t of tables) {
    for (const l of listeners.get(t) ?? []) {
      if (!fired.has(l)) {
        fired.add(l);
        l();
      }
    }
  }
}

/** Coalesces emits from many writes into one notification round. */
export function batch<T>(fn: () => T): T {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0 && pending.size) flush();
  }
}

export function subscribe(tables: readonly string[], l: Listener): () => void {
  for (const t of tables) {
    let s = listeners.get(t);
    if (!s) listeners.set(t, (s = new Set()));
    s.add(l);
  }
  return () => {
    for (const t of tables) listeners.get(t)?.delete(l);
  };
}
