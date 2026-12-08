# Design system

Source: `src/ui/tokens.ts` (tokens and themes), `src/ui/theme.tsx` (provider),
`src/ui/primitives.tsx`, `src/ui/inputs.tsx`, `src/ui/layout.tsx`, `src/ui/components.tsx`,
`src/ui/responsive.ts`, `src/ui/nav.ts`, `src/ui/Sidebar.tsx`, `src/ui/charts.tsx` and
`src/ui/MuscleMap.tsx`.

The look (1.2.0): a dark canvas, raised surfaces with thin outlines so cards separate cleanly,
one accent used sparingly for primary actions and progress, and secondary colours that mean
something (muscle groups, macros, achievements, training categories). One emphasised
`HeroCard` per screen at most. No gradients or decorative animation.

## Themes

Eleven preset looks (Settings → Appearance and the onboarding quick picker), each with its own
surfaces, accent and secondary accent, plus a custom look. New installs start on Graphite;
existing users keep the look they had (migration v9). "Match device" switches between a chosen
dark look and a chosen light look with the system setting.

| Look | Canvas | Accent / secondary | Notes |
|---|---|---|---|
| Graphite | neutral `#0F1012` | steel blue `#8AA9E3` / teal | Default for new installs |
| Midnight Blue | navy `#070B14` | blue / teal | |
| Royal Purple | plum `#0C0914` | violet / pink | |
| Crimson | wine `#0D0809` | red / orange | Danger stays distinct from the accent (icon + label) |
| Ember | warm charcoal `#0D0A08` | orange / red | |
| Evergreen | green-grey `#0A0F0D` | teal / orange | |
| Monochrome | black `#0A0A0A` | white / steel | Status colours keep their hue |
| Light | `#F4F5F7` | steel `#345BB0` / teal | Separate light palette, not an inversion |
| Paper | warm `#F5F2EC` | teal / steel | |
| True Black | `#000000` | steel / teal | For OLED screens |
| Forge Original | graphite `#0B0C0E` | lime `#C6F36B` / blue | The default look of 1.0–1.2, unchanged |

In the interface, lime appears only in Forge Original and as one accent choice; no component
hard-codes it (the app icon and one social avatar colour still use it).

**Accent and secondary:** a look's own, one of nine presets (steel, lime, blue, orange, pink,
violet, teal, red, white) or a **custom colour**. Every accent goes through `fitAccent()`,
which adjusts lightness until accent text is at least 4.6:1 on the background, card and input
surfaces and picks black or white for text on accent buttons.

**Custom looks:** light, dark or true black, with the user's background and card colours.
`customSurfaces()` keeps the background at 7:1 for body text and the cards at AA for secondary
text, nudging a colour only as far as needed; True black keeps a pure black background.
Editing the background or cards of a preset starts a custom look from that preset's colours,
so nothing jumps. When a custom colour had to change, the editor shows "Adjusted for readable
text" with the colour chosen and the colour shown (`colourNotes`, `accentAdjusted`).

**Shape and feel** (`Appearance`, `uiMetrics`): density, corners, card borders, animation
(full, reduced, off; the system reduce-motion setting caps it at reduced), tab labels, a
solid or translucent tab bar, widget style (filled, outlined, minimal: `widgetFrame`) and icon
tiles (colour, subtle, mono). Looks change colours only; they never reset these.

The rules for what each Appearance control writes are in
`src/features/settings/appearance/model.ts` (tests/appearanceEditor.test.ts). Stored values:
`prefs.theme` (a preset id, `system` or `custom`; the pre-1.2 `dark` still means Forge
Original), `prefs.accent` (`theme`, a preset key or `custom`), `prefs.custom_accent` and
`prefs.appearance`.

| Token (Forge Original) | Value | Use |
|---|---|---|
| `bg` | `#0B0C0E` | Screen background |
| `surface` / `surface2` / `surface3` | `#16181C` / `#1F2227` / `#2A2E35` | Cards, inputs, pressed states |
| `border` / `borderStrong` | 6% / 12% white | Card and group outlines (every level-1 card has a 1 px border so cards read as separate on every theme) |
| `text` / `textMuted` / `textFaint` | `#F2F4F7` / `#A1A7B0` / `#8A909A` | Hierarchy (every text tone passes WCAG AA, 4.5:1, on `bg`, `surface` and `surface2`) |
| `accent` / `accentDim` / `onAccent` | `#C6F36B` / `#2B3820` / `#0B0C0E` | Primary actions, rings, selection |
| `success` / `warning` / `danger` / `info` | `#7BE08A` / `#F5C15C` / `#FF6B6B` / `#7AA7FF` | Status only, always with an icon or label |
| `protein` / `carbs` / `fat` / `fiber` | `#82AC30` / `#5B8EF0` / `#CC8A33` / `#9DD67A` | Macro series (validated for colour-vision deficiency) |
| `muscle.*` | Chest `#338ced`, Back `#e76624`, Shoulders `#00a888`, Arms `#d28e05`, Legs `#e24d8b`, Core `#0aac23` | Muscle-group chips, bars and the heat map |
| `category.*` | strength, hypertrophy, cardio, mobility, recovery | Plan and session tags (reuse the muscle hues) |
| `gold` / `goldDim` | `#F2C14E` (Light `#8A6200`) | Achievements and PR badges |

**Secondary colours.** Muscle groups have a categorical palette checked with the data-viz
validator: a lightness band, a chroma floor, colour-blind separation between neighbours
(ΔE ≥ 10) and normal-vision separation (ΔE ≥ 21), and at least 3:1 on every dark surface.
In Light some groups fall between 2:1 and 3:1 on white, so a muscle colour is **never used
alone**: chips, legends and bars always carry the group name. The macro colours follow the same
rule. `tests/contrast.test.ts` checks every theme × accent × text tone, the custom-accent
fitting, and the muscle, macro and gold colours.

Light mode uses `text` `#0E1116`, `textMuted` `#5A616C`, `textFaint` `#636A75`, `success`
`#1C7D35`, `warning` `#935C00` and `danger` `#C93636`, and deeper light accents (lime
`#477010`, blue `#2F5FD0`, orange `#9A5100`, pink `#B02A64`, violet `#6A47D6`, teal `#0A715D`,
red `#B4232F`, white → `#1F2329`), so text and white-on-accent buttons pass AA on white and on
the light surfaces. Text size scales from 80% to 150% and the system font scale is respected.
There are also reduce-motion and haptics toggles. On the web the browser's `theme-color`
follows the theme.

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
  `onBack` to guard unsaved changes, `width` = `narrow` 640 / `default` 920 / `wide` 1240),
  `Section`, `Group`/`ListRow` (`subtitleLines`, default 2), `StatTile`, `EmptyState`
  (icon ring, primary and optional secondary action, `compact`), `TextAction`, and the
  responsive helpers `Columns` (1 column on phones, up to `max` on wider windows), `Masonry`
  (cards of different heights in balanced columns) and `Split` (main column plus a side
  column that stacks under it on phones).
- **Shared components (`src/ui/components.tsx`):** `HeroCard` (the one emphasised card on a
  screen, tinted with the accent), `IconTile`, `MuscleChip` (muscle colour + name + optional
  set count), `MetaRow` (icon + value pairs such as "6 exercises · 18 sets · ~55 min"),
  `Skeleton`/`SkeletonCard` loading placeholders, `FadeIn` (a 220 ms fade, off when reduce
  motion is on), and `InfoButton`/`ExplanationSheet`/`TitleWithInfo`, the "why?" explanations
  that work offline from `src/core/explanations/`.
- **Web (`src/ui/web.ts`):** sets the document background and `theme-color` to the palette,
  draws a 2 px focus ring for keyboard users only (`:focus-visible`), honours reduced motion,
  and `useWebKeyboard()` reports the on-screen keyboard height from `visualViewport` so
  footers and sheets lift above it on iOS Safari and Android Chrome.
- **Charts:** `Ring`, `LineChart` (raw dots and trend line), `BarChart`, `HBars`,
  `Sparkline`, `Legend`, plus `MuscleMap` (front and back body heat map).
- **Workout:** `SetRow` (SET / PREVIOUS / weight / REPS / ✓, matching the mockup),
  `ExerciseCard`, `RestTimerPanel` (−30 s, time, +30 s), `QuickLogBar`, `ActiveWorkoutBar`.

## Responsive layout

`src/ui/responsive.ts` defines three layouts from the window width (`useBreakpoint()`):

| Width | Layout | Navigation | Content |
|---|---|---|---|
| < 768 px | Phone | Bottom tab bar (5 tabs) | One column, full width |
| 768–1099 px | Tablet | 88 px icon rail on the left | 2 columns where a screen uses `Columns`/`Masonry`/`Split` |
| ≥ 1100 px | Desktop | 248 px sidebar: sections, training shortcuts (My workouts, Training plans, Workout history, Exercise library, Progress), the workout in progress | Up to 3 columns; dashboards use the `wide` width |

Screens choose a content width and a column layout rather than stretching phone cards: lists
and forms stay `narrow`, dashboards (Home, Training, Health, Progress) use `default` or `wide`
with `Columns`/`Masonry`, and editor screens use `Split` (editor plus a summary or preview
column). Sheets open as bottom sheets on phones and as centred dialogs (max 560 px) on tablet
and desktop. Onboarding and invite links hide the navigation. Navigation sections and their
icons live in `src/ui/nav.ts`, shared by the tab bar and the sidebar.

## Motion

Short and functional only: 140/220/320 ms fades and slides for sheets, toasts and cards
appearing. No looping or decorative animation, nothing in the set-logging path waits on an
animation, and reduce motion (or the system setting) turns them off.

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
  errors on every screen at phone, tablet and desktop sizes in both themes (Chromium emulation, not real devices).
- Colour is never the only signal: statuses carry icons and text, and charts have legends and
  labels. The muscle map has a list alternative.
- Estimates are labelled ("est.", "Estimate" badges, captions under charts).
- Dark and light palettes are defined separately rather than inverted.
