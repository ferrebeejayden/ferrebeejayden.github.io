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
