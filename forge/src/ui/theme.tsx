import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, useColorScheme } from 'react-native';

import {
  DEFAULT_APPEARANCE,
  DEFAULT_UI,
  palette,
  resolvePalette,
  uiMetrics,
  type AccentChoice,
  type Appearance,
  type MotionLevel,
  type Palette,
  type ThemeId,
  type ThemeMode,
  type ThemePreference,
  type UiMetrics,
} from './tokens';
import { useDisplayFont } from './fonts';
import { applyWebTheme } from './web';

export interface Theme {
  c: Palette;
  mode: ThemeMode;
  /** Theme shown: a preset id, or `custom`. */
  theme: ThemeId | 'custom';
  accent: AccentChoice;
  textScale: number;
  /** Motion is reduced or off (the app setting or the system "reduce motion" preference). */
  reduceMotion: boolean;
  /** Motion level after the system preference: system "reduce motion" caps it at `reduced`. */
  motion: MotionLevel;
  dark: boolean;
  /** Shape and feel: card padding, radii, borders, navigation, widget style, panels, glow, type and effects. */
  ui: UiMetrics;
  appearance: Appearance;
  /** Custom colours Forge adjusted so text stays readable (shown in the appearance editor). */
  adjusted: ('background' | 'surface')[];
}

const ThemeCtx = createContext<Theme>({
  c: palette('original', 'theme'),
  mode: 'dark',
  theme: 'original',
  accent: 'theme',
  textScale: 1,
  reduceMotion: false,
  motion: 'full',
  dark: true,
  ui: DEFAULT_UI,
  appearance: DEFAULT_APPEARANCE,
  adjusted: [],
});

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
  appearance = DEFAULT_APPEARANCE,
  scoped = false,
  children,
}: {
  pref: ThemePreference;
  accent: AccentChoice;
  customAccent?: string | null;
  textScale?: number;
  /** Parsed appearance (`Preferences.appearance`); its motion level already reflects the older reduce-motion switch. */
  appearance?: Appearance;
  /** A nested preview: provides the look to its children without repainting the web page (background, theme-color, focus ring). */
  scoped?: boolean;
  children: ReactNode;
}) {
  const system = useColorScheme();
  const systemReduce = useSystemReduceMotion();
  const scheme = system === 'light' ? 'light' : 'dark';
  const motion: MotionLevel = systemReduce && appearance.motion === 'full' ? 'reduced' : appearance.motion;
  // The display face renders only once it has loaded; until then headings use the system font.
  const displayFont = useDisplayFont(appearance.typography === 'display');
  const value = useMemo<Theme>(() => {
    const r = resolvePalette({ pref, accent, customAccent, appearance, systemScheme: scheme });
    // Effects follow the motion level after the system setting (reduced motion never animates).
    const ui: UiMetrics = { ...uiMetrics({ ...appearance, motion }), displayFont };
    return {
      c: r.c,
      mode: r.c.mode,
      theme: r.id,
      accent,
      textScale,
      reduceMotion: motion !== 'full',
      motion,
      dark: r.c.mode !== 'light',
      ui,
      appearance,
      adjusted: r.adjusted,
    };
  }, [pref, accent, customAccent, appearance, scheme, textScale, motion, displayFont]);
  useEffect(() => {
    if (Platform.OS === 'web' && !scoped) applyWebTheme(value.c, value.reduceMotion);
  }, [value.c, value.reduceMotion, scoped]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export const useTheme = () => useContext(ThemeCtx);
