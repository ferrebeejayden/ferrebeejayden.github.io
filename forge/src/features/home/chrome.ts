/**
 * How Home widgets are drawn for Appearance → Widgets: "filled" cards on the surface colour,
 * "outlined" cards (no fill, a visible border) or "minimal" (no card at all: content with
 * spacing), as glass panels when Appearance → Style says so. Corner radius, padding and border
 * follow Appearance → Layout. Pure; the rules live in `widgetFrame` (ui/tokens) so the
 * appearance previews draw widgets exactly as Home does.
 */
import { widgetFrame, type Palette, type UiMetrics, type WidgetFrame } from '@/ui/tokens';

export type WidgetChrome = WidgetFrame;

export function widgetChrome(
  ui: Pick<UiMetrics, 'widgets' | 'cardPad' | 'cardRadius' | 'borderWidth' | 'borderTone' | 'gap'> & Partial<Pick<UiMetrics, 'panels' | 'glow'>>,
  c: Pick<Palette, 'surface' | 'border' | 'borderStrong'> & Partial<Pick<Palette, 'mode' | 'bg' | 'surface2' | 'accent'>>,
): WidgetChrome {
  return widgetFrame(c, ui);
}
