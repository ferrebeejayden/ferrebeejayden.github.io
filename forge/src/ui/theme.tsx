import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { palette, type AccentKey, type Palette, type ThemeMode, type ThemePreference } from './tokens';

export interface Theme {
  c: Palette;
  mode: ThemeMode;
  accent: AccentKey;
  textScale: number;
  reduceMotion: boolean;
  dark: boolean;
}

const ThemeCtx = createContext<Theme>({ c: palette('dark', 'lime'), mode: 'dark', accent: 'lime', textScale: 1, reduceMotion: false, dark: true });

export function ThemeProvider({ pref, accent, textScale = 1, reduceMotion = false, children }: { pref: ThemePreference; accent: AccentKey; textScale?: number; reduceMotion?: boolean; children: ReactNode }) {
  const system = useColorScheme();
  const mode: ThemeMode = pref === 'system' ? (system === 'light' ? 'light' : 'dark') : pref;
  const value = useMemo<Theme>(() => ({ c: palette(mode, accent), mode, accent, textScale, reduceMotion, dark: mode !== 'light' }), [mode, accent, textScale, reduceMotion]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export const useTheme = () => useContext(ThemeCtx);
