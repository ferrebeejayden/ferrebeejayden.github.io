/**
 * How Home widgets are drawn for Appearance → Widgets: "filled" cards on the surface colour,
 * "outlined" cards (no fill, a visible border) or "minimal" (no card at all: content with
 * spacing). Corner radius, padding and border follow Appearance → Layout. Pure.
 */
import type { Palette, UiMetrics } from '@/ui/tokens';

export interface WidgetChrome {
  backgroundColor: string;
  borderWidth: number;
  borderColor: string;
  borderRadius: number;
  /** Padding inside a widget. */
  padding: number;
  /** Space between widgets in the grid. */
  gap: number;
}

export function widgetChrome(ui: Pick<UiMetrics, 'widgets' | 'cardPad' | 'cardRadius' | 'borderWidth' | 'borderTone' | 'gap'>, c: Pick<Palette, 'surface' | 'border' | 'borderStrong'>): WidgetChrome {
  switch (ui.widgets) {
    case 'outlined':
      // Without a fill the border is the card, so it is always drawn (and in the stronger tone).
      return { backgroundColor: 'transparent', borderWidth: Math.max(1, ui.borderWidth), borderColor: c.borderStrong, borderRadius: ui.cardRadius, padding: ui.cardPad, gap: ui.gap };
    case 'minimal':
      // No card: a little padding and wider gaps keep widgets apart.
      return { backgroundColor: 'transparent', borderWidth: 0, borderColor: 'transparent', borderRadius: ui.cardRadius, padding: 4, gap: ui.gap + 12 };
    default:
      return { backgroundColor: c.surface, borderWidth: ui.borderWidth, borderColor: c[ui.borderTone], borderRadius: ui.cardRadius, padding: ui.cardPad, gap: ui.gap };
  }
}
