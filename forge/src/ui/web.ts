/**
 * Web-only UI glue for the PWA: document colours, focus rings for keyboard users, reduced
 * motion, and the on-screen keyboard height (iOS Safari and Android Chrome overlay the keyboard
 * on the page instead of resizing it, so bottom sheets and footers must lift themselves).
 * Everything here is a no-op on native.
 */
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import type { Palette } from './tokens';

const STYLE_ID = 'forge-ui-web';

const CSS = `
* { -webkit-tap-highlight-color: transparent; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
[role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="link"], a, button { outline: none; }
[role="button"]:focus-visible, [role="tab"]:focus-visible, [role="switch"]:focus-visible, [role="checkbox"]:focus-visible,
[role="radio"]:focus-visible, [role="link"]:focus-visible, a:focus-visible, button:focus-visible {
  outline: 2px solid var(--forge-focus, #C6F36B); outline-offset: 2px;
}
[data-focus="inset"]:focus-visible { outline-offset: -3px; }
input, textarea { outline: none; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
}
html[data-reduce-motion="1"] *, html[data-reduce-motion="1"] *::before, html[data-reduce-motion="1"] *::after {
  animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important;
}
`;

/** Applies the theme to the document (background, colour scheme, focus colour, motion). */
export function applyWebTheme(c: Palette, reduceMotion: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--forge-focus', c.accent);
  root.style.backgroundColor = c.bg;
  root.style.colorScheme = c.mode === 'light' ? 'light' : 'dark';
  root.dataset.reduceMotion = reduceMotion ? '1' : '0';
  if (document.body) document.body.style.backgroundColor = c.bg;
  // Browser chrome (address bar, installed-app title bar) follows the theme's background.
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', c.bg));
  if (!document.getElementById(STYLE_ID)) {
    const s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }
}

/**
 * Height of the part of the layout viewport hidden by the on-screen keyboard: the layout
 * viewport minus the visible (visual) viewport and its scroll offset. Small differences
 * (browser toolbars collapsing, pinch zoom rounding) are ignored.
 */
export function keyboardInset(layoutHeight: number, visualHeight: number, visualOffsetTop: number): number {
  const d = layoutHeight - visualHeight - visualOffsetTop;
  return d > 80 ? Math.round(d) : 0;
}

/** Live keyboard inset and visible height on web (0 / null on native and without a keyboard). */
export function useWebKeyboard(): { inset: number; visibleHeight: number | null } {
  const [state, setState] = useState<{ inset: number; visibleHeight: number | null }>({ inset: 0, visibleHeight: null });
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const update = () => {
      const inset = keyboardInset(window.innerHeight, vv.height, vv.offsetTop);
      setState((s) => (s.inset === inset && s.visibleHeight === (inset ? vv.height : null) ? s : { inset, visibleHeight: inset ? vv.height : null }));
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  return state;
}

/** RN-web passes `dataSet` through as data-* attributes (not in the RN types). */
export const insetFocus = Platform.OS === 'web' ? ({ dataSet: { focus: 'inset' } } as object) : {};
