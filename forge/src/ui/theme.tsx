import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, useColorScheme } from 'react-native';

import { palette, resolveTheme, type AccentChoice, type Palette, type ThemeId, type ThemeMode, type ThemePreference } from './tokens';
import { applyWebTheme } from './web';

export interface Theme {
  c: Palette;
  mode: ThemeMode;
  theme: ThemeId;
  accent: AccentChoice;
  textScale: number;
  /** The app setting OR the system "reduce motion" preference. */
  reduceMotion: boolean;
  dark: boolean;
}

const ThemeCtx = createContext<Theme>({ c: palette('original', 'theme'), mode: 'dark', theme: 'original', accent: 'theme', textScale: 1, reduceMotion: false, dark: true });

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

export function ThemeProvider({
  pref,
  accent,
  customAccent = null,
  textScale = 1,
  reduceMotion = false,
  children,
}: {
  pref: ThemePreference;
  accent: AccentChoice;
  customAccent?: string | null;
  textScale?: number;
  reduceMotion?: boolean;
  children: ReactNode;
}) {
  const system = useColorScheme();
  const systemReduce = useSystemReduceMotion();
  const theme = resolveTheme(pref, system === 'light' ? 'light' : 'dark');
  const reduce = reduceMotion || systemReduce;
  const value = useMemo<Theme>(() => {
    const c = palette(theme, accent, customAccent);
    return { c, mode: c.mode, theme, accent, textScale, reduceMotion: reduce, dark: c.mode !== 'light' };
  }, [theme, accent, customAccent, textScale, reduce]);
  useEffect(() => {
    if (Platform.OS === 'web') applyWebTheme(value.c, reduce);
  }, [value.c, reduce]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export const useTheme = () => useContext(ThemeCtx);
