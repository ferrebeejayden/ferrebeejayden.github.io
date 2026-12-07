/**
 * Breakpoints and layout sizes. Phones get the bottom tab bar and one column; tablets a
 * navigation rail and two columns; desktop windows a labelled sidebar and up to three columns.
 * Layouts are composed differently per size class rather than stretched.
 */
import { useWindowDimensions } from 'react-native';

export const BREAKPOINTS = { tablet: 768, desktop: 1100 } as const;
export type Breakpoint = 'phone' | 'tablet' | 'desktop';

export const SIDEBAR_WIDTH = 248;
export const RAIL_WIDTH = 88;

/** Maximum content widths: forms and settings stay readable; dashboards use the room. */
export const CONTENT_WIDTHS = { narrow: 640, default: 920, wide: 1240 } as const;
export type ContentWidth = keyof typeof CONTENT_WIDTHS;

export function breakpointFor(width: number): Breakpoint {
  if (width >= BREAKPOINTS.desktop) return 'desktop';
  if (width >= BREAKPOINTS.tablet) return 'tablet';
  return 'phone';
}

export function navWidthFor(bp: Breakpoint): number {
  return bp === 'desktop' ? SIDEBAR_WIDTH : bp === 'tablet' ? RAIL_WIDTH : 0;
}

/** Columns for a dashboard grid, capped by `max`. */
export function columnsFor(bp: Breakpoint, max = 3): number {
  return Math.min(max, bp === 'desktop' ? 3 : bp === 'tablet' ? 2 : 1);
}

export interface Layout {
  bp: Breakpoint;
  width: number;
  height: number;
  /** Tablet or desktop: side navigation instead of the bottom tab bar. */
  wide: boolean;
  desktop: boolean;
  /** Width of the side navigation (0 on phones). */
  navWidth: number;
  /** Window width minus the side navigation. */
  contentWidth: number;
}

export function layoutFor(width: number, height: number): Layout {
  const bp = breakpointFor(width);
  const navWidth = navWidthFor(bp);
  return { bp, width, height, wide: bp !== 'phone', desktop: bp === 'desktop', navWidth, contentWidth: width - navWidth };
}

export function useBreakpoint(): Layout {
  const { width, height } = useWindowDimensions();
  return layoutFor(width, height);
}
