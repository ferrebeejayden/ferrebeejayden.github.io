/**
 * React bindings for toastStore (placement registrations, layers, the current message).
 *
 * Every read of the store goes through a `useSyncExternalStore` snapshot: the React Compiler
 * memoizes plain calls like `currentToast()` as if they were pure, so a component that read the
 * store directly would keep showing its first value.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { currentToast, pushToastLayer, registerToastBottom, reservedBottom, subscribeToasts, topToastLayer } from './toastStore';

/**
 * Keeps toasts above a bar fixed to the bottom of the window (`px` from the bottom edge) while
 * `active` (pass the screen's focus state). `null` or 0 registers nothing.
 */
export function useToastBottom(px: number | null | undefined, active = true): void {
  const reg = useRef<ReturnType<typeof registerToastBottom> | null>(null);
  const want = active && px != null && px > 0 ? Math.round(px) : null;
  useEffect(() => {
    if (want == null) {
      reg.current?.remove();
      reg.current = null;
      return;
    }
    if (reg.current) reg.current.update(want);
    else reg.current = registerToastBottom(want);
  }, [want]);
  useEffect(
    () => () => {
      reg.current?.remove();
      reg.current = null;
    },
    [],
  );
}

/** Registers a toast layer while mounted; true when it is the top-most one (and should render). */
export function useToastLayer(): boolean {
  const [layer, setLayer] = useState<number | null>(null);
  useEffect(() => {
    const l = pushToastLayer();
    setLayer(l.id);
    return l.remove;
  }, []);
  const top = useSyncExternalStore(subscribeToasts, topToastLayer, topToastLayer);
  return layer != null && layer === top;
}

/** The message on screen now (a new object for every toast, null when none). */
export function useCurrentToast() {
  return useSyncExternalStore(subscribeToasts, currentToast, currentToast);
}

/** Height reserved at the bottom of the window by registered bars (see `useToastBottom`). */
export function useReservedBottom(): number {
  return useSyncExternalStore(subscribeToasts, reservedBottom, reservedBottom);
}
