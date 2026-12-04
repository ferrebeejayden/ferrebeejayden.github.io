/** React bindings for toastStore (placement registrations, layers, the current message). */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { currentToast, isTopToastLayer, pushToastLayer, registerToastBottom, subscribeToasts, toastVersion } from './toastStore';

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
  useSyncExternalStore(subscribeToasts, toastVersion, toastVersion);
  return layer != null && isTopToastLayer(layer);
}

/** The message on screen now (re-renders on every toast change). */
export function useCurrentToast() {
  useSyncExternalStore(subscribeToasts, toastVersion, toastVersion);
  return currentToast();
}
