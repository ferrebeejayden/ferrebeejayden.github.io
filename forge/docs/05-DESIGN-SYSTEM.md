# Design system

Source: `src/ui/tokens.ts` (tokens), `src/ui/theme.tsx` (provider), `src/ui/primitives.tsx`,
`src/ui/inputs.tsx`, `src/ui/layout.tsx`, `src/ui/charts.tsx` and `src/ui/MuscleMap.tsx`.
The default look follows the mockups: a near-black canvas, raised charcoal surfaces and a lime
accent used sparingly for primary actions and progress.

## Themes

`dark` (default), `oled` (true black), `light`, and `system` to follow the device. There are
six accents (lime, blue, orange, pink, violet, teal); each has a deeper light-mode shade so
contrast holds on white. Text size scales from 80% to 150% and the system font scale is
respected. There are also reduce-motion and haptics toggles.

| Token (dark) | Value | Use |
|---|---|---|
| `bg` | `#0B0C0E` | Screen background |
| `surface` / `surface2` / `surface3` | `#16181C` / `#1F2227` / `#2A2E35` | Cards, inputs, pressed states |
| `text` / `textMuted` / `textFaint` | `#F2F4F7` / `#A1A7B0` / `#8A909A` | Hierarchy (every text tone passes WCAG AA, 4.5:1, on `bg`, `surface` and `surface2`) |
| `accent` / `accentDim` / `onAccent` | `#C6F36B` / `#2B3820` / `#0B0C0E` | Primary actions, rings, selection |
| `success` / `warning` / `danger` / `info` | `#7BE08A` / `#F5C15C` / `#FF6B6B` / `#7AA7FF` | Status only, always with an icon or label |
| `protein` / `carbs` / `fat` / `fiber` | `#82AC30` / `#5B8EF0` / `#CC8A33` / `#9DD67A` | Macro series (validated for colour-vision deficiency) |

Light mode uses `text` `#0E1116`, `textMuted` `#5A616C`, `textFaint` `#636A75`, `success`
`#1C7D35`, `warning` `#935C00` and `danger` `#C93636`, and the light accents lime `#477010`,
blue `#2F5FD0`, orange `#9A5100`, pink `#B02A64`, violet `#6A47D6` and teal `#0A715D`, so text
and white-on-accent buttons pass AA on white and on the light surfaces. `tests/contrast.test.ts`
checks every text tone and accent against the screen, card and input surfaces in every mode;
run it when you change a colour.

Spacing runs on a 4-pt scale (`xxs` 2 … `xxxl` 32). Radii are `sm` 8, `md` 12, `lg` 16,
`xl` 22, `xxl` 28 and `pill`.

## Type

`display` 34, `title` 28, `h1` 22, `h2` 18, `h3` 16, `body` 16, `small` 14, `caption` 12,
`overline` 11 (uppercase), and `metric` / `metricLarge` for numbers. Numbers use tabular
figures so columns line up in the set table.

## Components

- **Primitives:** `Text` (variant and tone), `Icon` (Ionicons), `Card` (levels 1–3, optionally
  pressable), `Row`/`Stack`, `Button` (`primary`, `secondary`, `tonal`, `ghost`, `danger`;
  `sm`, `md`, `lg`), `IconButton`, `Chip`, `Badge`, `ProgressBar`, `Pill`, `Dot`, `Divider`.
- **Inputs:** `TextField`, `NumberField` (locale decimals, units suffix), `Segmented`,
  `Stepper` (`showLabel` puts the label and an optional `hint` on the left, for settings rows
  where a bare "− 3 +" would be ambiguous), `Toggle` and `SwitchRow`, `OptionList`, `Sheet`
  (bottom sheet), `confirm()` dialogs, `toast()` with undo.
- **Layout:** `Screen` (safe area, keyboard avoidance, optional footer, tab-bar padding,
  `onBack` to guard unsaved changes), `Section`, `Group`/`ListRow` (`subtitleLines`, default
  2), `StatTile`, `EmptyState` (optional action button), `TextAction`. Screens, the tab bar and
  the active-workout bar centre in a 640 px column (`contentColumn`) on wide windows so the
  desktop web build reads as an intentional single column rather than stretched phone UI.
- **Web (`src/ui/web.ts`):** sets the document background and `theme-color` to the palette,
  draws a 2 px focus ring for keyboard users only (`:focus-visible`), honours reduced motion,
  and `useWebKeyboard()` reports the on-screen keyboard height from `visualViewport` so
  footers and sheets lift above it on iOS Safari and Android Chrome.
- **Charts:** `Ring`, `LineChart` (raw dots and trend line), `BarChart`, `HBars`,
  `Sparkline`, `Legend`, plus `MuscleMap` (front and back body heat map).
- **Workout:** `SetRow` (SET / PREVIOUS / weight / REPS / ✓, matching the mockup),
  `ExerciseCard`, `RestTimerPanel` (−30 s, time, +30 s), `QuickLogBar`, `ActiveWorkoutBar`.

## Accessibility

- Touch targets are at least 44 pt (52 pt for workout controls). Small visual controls
  (`Button` `sm`, `IconButton` with a small `box`, `Chip`) keep their look and extend the hit
  area with negative margins, since react-native-web ignores `hitSlop`. Interactive elements
  have roles and labels, and live regions announce timer and logging results.
- Selection state uses the `aria-selected` / `aria-checked` / `aria-expanded` props, not
  `accessibilityState`: react-native-web 0.21 ignores `accessibilityState`, so on the web a
  screen reader could not tell which segment, switch or option was on. React Native maps the
  `aria-*` props to the same native state. Toggle chips use `aria-pressed` on the web.
- `e2e/ui-audit.cjs` checks overflow, target size, contrast, missing ARIA state and console
  errors on every screen at six phone and desktop sizes in both themes (Chromium emulation).
- Colour is never the only signal: statuses carry icons and text, and charts have legends and
  labels. The muscle map has a list alternative.
- Estimates are labelled ("est.", "Estimate" badges, captions under charts).
- Dark and light palettes are defined separately rather than inverted.
