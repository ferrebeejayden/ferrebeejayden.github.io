/**
 * Accessibility props for a react-native-svg <Svg>. On the web it renders a real <svg> and passes
 * props straight through, so React Native's accessibility props would land in the DOM as unknown
 * attributes (and React warns); the web gets ARIA instead.
 */
import { Platform } from 'react-native';

/** A meaningful picture with a name ("Muscles trained: chest, triceps"). */
export function svgLabel(label: string): Record<string, unknown> {
  return Platform.OS === 'web' ? { role: 'img', 'aria-label': label } : { accessible: true, accessibilityRole: 'image', accessibilityLabel: label };
}

/** Decoration next to text that already says the same thing: hidden from screen readers. */
export const svgHidden: Record<string, unknown> =
  Platform.OS === 'web' ? { 'aria-hidden': true, focusable: 'false' } : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' };

/**
 * A tap handler for an SVG shape or group. react-native-svg's onPress uses the responder system,
 * which on the web leaks its handler props into the DOM; a plain click works there. (On the web
 * react-native-svg replaces onClick with onPress unless onPress is exactly null.)
 */
export function svgPress(fn: (() => void) | undefined): Record<string, unknown> {
  if (!fn) return {};
  return Platform.OS === 'web' ? { onClick: fn, onPress: null } : { onPress: fn };
}
