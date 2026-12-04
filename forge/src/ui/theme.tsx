import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, useColorScheme } from 'react-native';

import { palette, type AccentKey, type Palette, type ThemeMode, type ThemePreference } from './tokens';
import { applyWebTheme } from './web';

export interface Theme {
  c: Palette;
  mode: ThemeMode;
  accent: AccentKey;
  textScale: number;
  /** The app setting OR the system "reduce motion" preference. */
  reduceMotion: boolean;
  dark: boolean;
}

const ThemeCtx = createContext<Theme>({ c: palette('dark', 'lime'), mode: 'dark', accent: 'lime', textScale: 1, reduceMotion: false, dark: true });

/** System reduce-motion setting (iOS/Android accessibility, `prefers-reduced-motion` on web). */
function useSystemReduceMotion(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((v) => alive && setOn(!!v))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v: boolean) => setOn(!!v));
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return on;
}

export function ThemeProvider({ pref, accent, textScale = 1, reduceMotion = false, children }: { pref: ThemePreference; accent: AccentKey; textScale?: number; reduceMotion?: boolean; children: ReactNode }) {
  const system = useColorScheme();
  const systemReduce = useSystemReduceMotion();
  const mode: ThemeMode = pref === 'system' ? (system === 'light' ? 'light' : 'dark') : pref;
  const reduce = reduceMotion || systemReduce;
  const value = useMemo<Theme>(() => ({ c: palette(mode, accent), mode, accent, textScale, reduceMotion: reduce, dark: mode !== 'light' }), [mode, accent, textScale, reduce]);
  useEffect(() => {
    if (Platform.OS === 'web') applyWebTheme(value.c, reduce);
  }, [value.c, reduce]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export const useTheme = () => useContext(ThemeCtx);
