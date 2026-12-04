/**
 * State behind `toast()` (see inputs.tsx), kept free of React so it can be unit-tested.
 *
 * Placement rule: a toast never covers a control.
 *  - Screens register what is fixed to the bottom of the window while they are focused: the
 *    tab bar (plus the "workout in progress" bar), a footer, the active workout's dock and
 *    rest timer. The toast sits just above the tallest of them, or above the home indicator
 *    when nothing is registered.
 *  - A bottom sheet (a Modal) covers the screen and anything rendered beneath it, so each open
 *    sheet adds a toast layer inside its own Modal; only the top-most layer shows the toast,
 *    at the top of the window (above the sheet, which never reaches the status bar).
 */

export interface ToastMessage {
  id: number;
  message: string;
  action?: string;
  onAction?: () => void;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let current: ToastMessage | null = null;
let seq = 0;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
/** Open toast layers, bottom (root screen) first. */
let layers: number[] = [];
let layerSeq = 0;
/** Bottom obstructions (px from the window's bottom edge) by registration id. */
const bottoms = new Map<number, number>();
let bottomSeq = 0;
/** Bumped on every change so `useSyncExternalStore` snapshots stay cheap and stable. */
let version = 0;

function notify() {
  version++;
  for (const l of [...listeners]) l();
}

export function subscribeToasts(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const toastVersion = () => version;
export const currentToast = () => current;

/** Shows a message; messages with an action stay longer (5 s vs 2.6 s). */
export function showToast(message: string, action?: { label: string; onPress: () => void }): number {
  if (hideTimer) clearTimeout(hideTimer);
  const id = ++seq;
  current = { id, message, action: action?.label, onAction: action?.onPress };
  hideTimer = setTimeout(() => hideToast(id), action ? 5000 : 2600);
  notify();
  return id;
}

/** Hides the toast (only if it is still `id`, when given). */
export function hideToast(id?: number): void {
  if (!current || (id != null && current.id !== id)) return;
  current = null;
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = null;
  notify();
}

/** Adds a toast layer (root host or an open sheet); returns its id and a remover. */
export function pushToastLayer(): { id: number; remove: () => void } {
  const id = ++layerSeq;
  layers = [...layers, id];
  notify();
  return {
    id,
    remove: () => {
      layers = layers.filter((x) => x !== id);
      notify();
    },
  };
}

export const isTopToastLayer = (id: number) => layers.length > 0 && layers[layers.length - 1] === id;

/** Registers a bottom obstruction of `px`; call the returned function to update or remove it. */
export function registerToastBottom(px: number): { update: (px: number) => void; remove: () => void } {
  const id = ++bottomSeq;
  bottoms.set(id, px);
  notify();
  return {
    update: (next) => {
      if (bottoms.get(id) === next) return;
      bottoms.set(id, next);
      notify();
    },
    remove: () => {
      if (bottoms.delete(id)) notify();
    },
  };
}

/** Distance of the toast's bottom edge from the window's bottom edge. */
export function toastBottom(safeBottom: number, gap = 8): number {
  let max = 0;
  for (const v of bottoms.values()) if (Number.isFinite(v) && v > max) max = v;
  return max > 0 ? max + gap : Math.max(safeBottom, 0) + 16;
}

/** Test helper: forget all state. */
export function resetToasts(): void {
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = null;
  current = null;
  layers = [];
  bottoms.clear();
  notify();
}
