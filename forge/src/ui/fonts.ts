/**
 * The display face (Appearance → Style → Typography → Display): Oxanium (SIL Open Font
 * License, from @expo-google-fonts/oxanium), two cuts only, about 29 KB each. Headings, levels
 * and metrics use it; body text always stays in the system font.
 *
 * - Loaded only when someone chooses the display type. Until it has loaded (or if it fails),
 *   text renders in the system font: nothing is ever invisible. Line heights come from the type
 *   scale, so swapping fonts never moves the layout vertically.
 * - The web build exports both files as assets, so the service worker precaches them with the
 *   rest of the app and the face works offline from the first launch.
 * - Only the two files are required here, never the package index (which would bundle all
 *   seven weights).
 */
import * as Font from 'expo-font';
import { useEffect, useSyncExternalStore } from 'react';

import { DISPLAY_FACES } from './panels';

const SOURCES: Record<string, number> = {
  [DISPLAY_FACES.semibold]: require('@expo-google-fonts/oxanium/600SemiBold/Oxanium_600SemiBold.ttf') as number,
  [DISPLAY_FACES.bold]: require('@expo-google-fonts/oxanium/700Bold/Oxanium_700Bold.ttf') as number,
};

type State = 'idle' | 'loading' | 'ready' | 'failed';
let state: State = 'idle';
const listeners = new Set<() => void>();
const set = (s: State) => {
  state = s;
  for (const l of listeners) l();
};

const loaded = () => Object.keys(SOURCES).every((name) => Font.isLoaded(name));

/** Loads the display face once (a no-op once loaded, and after a failure: the system font stays). */
export function loadDisplayFont(): void {
  if (state === 'loading' || state === 'ready' || state === 'failed') return;
  if (loaded()) return set('ready');
  set('loading');
  const map = Object.fromEntries(Object.entries(SOURCES).map(([name, uri]) => [name, { uri, display: Font.FontDisplay.SWAP }]));
  Font.loadAsync(map)
    .then(() => set('ready'))
    .catch(() => set('failed'));
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const snapshot = () => state === 'ready';

/** Whether the display face can be used now; starts loading it when `wanted`. */
export function useDisplayFont(wanted: boolean): boolean {
  const ready = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (wanted) loadDisplayFont();
  }, [wanted]);
  return wanted && ready;
}
