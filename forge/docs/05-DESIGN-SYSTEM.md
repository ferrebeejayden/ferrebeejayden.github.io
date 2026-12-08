# Design system

Source: `src/ui/tokens.ts` (tokens and themes), `src/ui/theme.tsx` (provider),
`src/ui/primitives.tsx`, `src/ui/inputs.tsx`, `src/ui/layout.tsx`, `src/ui/components.tsx`,
`src/ui/panels.ts` and `src/ui/PanelSheen.tsx` (panel style, glow, display type),
`src/ui/fonts.ts`, `src/ui/progression/` (progression components), `src/ui/responsive.ts`,
`src/ui/nav.ts`, `src/ui/Sidebar.tsx`, `src/ui/charts.tsx` and `src/ui/MuscleMap.tsx`.

The look (1.2.0): a dark canvas, raised surfaces with thin outlines so cards separate cleanly,
one accent used sparingly for primary actions and progress, and secondary colours that mean
something (muscle groups, macros, achievements, training categories). One emphasised
`HeroCard` per screen at most. With the standard style there are no gradients or decorative
animation; the Style options (glass panels, glow, display type, progression effects) add a
few, under the rules in [System look and progression components](#system-look-and-progression-components).

## Themes

Twelve preset looks (Settings → Appearance and the onboarding quick picker), each with its own
surfaces, accent and secondary accent, plus a custom look. New installs start on Graphite;
existing users keep the look they had (migration v9). "Match device" switches between a chosen
dark look and a chosen light look with the system setting.

| Look | Canvas | Accent / secondary | Notes |
|---|---|---|---|
| Graphite | neutral `#0F1012` | steel blue `#8AA9E3` / teal | Default for new installs |
| System | midnight `#03060D` | electric blue `#3E9BFF` / ice blue `#7FDBFF` | Choosing it also turns on its style (below) |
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

**Style** (Settings → Appearance → Style, 1.4): panels (solid, glass), glow (off, subtle,
strong), headings and numbers (standard, display) and progression effects (off, on). The
defaults draw exactly as 1.3, and stored JSON without these fields parses to the defaults.
Choosing **System** (gallery or onboarding) turns on glass + subtle + display + effects
(`SYSTEM_STYLE`); every other look leaves the style options as they are, and custom looks
can use them too. Reset (on the section) returns them to the defaults.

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
- **Progression:** `src/ui/progression/` (below).

## System look and progression components

System is a calm status-window look: deep midnight surfaces, electric and ice blues, luminous
hairlines and translucent layered panels. It is a fitness app's progress display, not a game:
no classes, enemies, guilds, battles, magic or currencies, and plain fitness words (level, XP,
rank, streak, records).

### Tokens

| Token (System) | Value | Notes |
|---|---|---|
| `bg` | `#03060D` | Deep black-blue |
| `surface` / `surface2` / `surface3` | `#0A1222` / `#0F1A30` / `#16233F` | Navy layers |
| `border` / `borderStrong` | `rgba(120,170,255,0.13)` / `rgba(130,185,255,0.26)` | Blue-tinted hairlines |
| `text` / `textMuted` / `textFaint` | `#E8F1FF` / `#9BAECB` / `#8095B6` | Cool whites, AA on every surface |
| `accent` / `accent2` | `#3E9BFF` "Electric blue" / `#7FDBFF` "Ice blue" | Through `fitAccent()` like every accent |

System uses the `blue` and `teal` accent keys with its own colours (`ThemeDef.own`), so the
shared accent rows and every other look are unchanged; `accentName()` shows the own names.

Style values (`src/ui/panels.ts`, pure and unit tested):

- `glassFill`: `surface` with 4% of the accent at 70% opacity (dark), white at 72% (light).
- Edge: the accent lifted 30% toward white (dark) at 17% opacity, 32% with strong borders
  (light: the accent at 20% / 34%).
- Highlight: white at 3.5% (dark) / 60% (light) fading down over the top 55% of a panel.
- `screenBackdrop`: the background with 8% (light 5%) of the accent, fading to the plain
  background over the top 440 px of a screen. One static element per screen.
- `UiMetrics` gains `panels`, `glow`, `typography`, `fx` (`off` / `static` / `animated`) and
  `displayFont` (the display face is chosen and loaded).

### Panel anatomy

1. **Backdrop**: the faint screen gradient behind everything (`Screen`).
2. **Fill**: the semi-opaque glass fill. No backdrop blur: blur is slow on long lists in mobile
   Safari, and readability comes from the fill (checked for AA on its real composites).
3. **Edge**: a hairline border in the edge colour, and a luminous line along the top edge
   that fades out before the corners (`PanelSheen`).
4. **Highlight**: a soft white gradient over the top half (`PanelSheen`).
5. **Corners** (`SystemPanel` only): brighter L segments traced on the border.
6. **Header** (`SystemPanel` / `PanelHeader`): a tick, an overline title, a fading rule and an
   optional right-hand slot.

Glass applies to level-1 `Card`s, `Group`s, `HeroCard`, Home widgets (`widgetFrame`,
`FrameView`), `SystemPanel` and the tab bar's top edge. Sheets stay opaque (content moving
behind a sheet hurts reading) and get the edge and highlight only. A glass panel in a modal
sits on an opaque base (`LevelUpOverlay`).

### Glow rules

`glow(color, level, kind, mode)` returns a CSS `box-shadow` (React Native 0.76+ and the web
both take the string) or nothing. Emblems and rings glow with a wider, faint SVG stroke that
follows the shape.

- **Off**: nothing anywhere.
- **Subtle**: progress fills, primary buttons, emblems, the selected tab and the one
  emphasised panel (`HeroCard`, a toned `SystemPanel`).
- **Strong**: brighter, and a soft halo on every card and widget.
- Light looks get half the strength (a coloured glow on white reads as a smudge).
- A glow never carries meaning and never sits on text, inputs or list rows.

### Typography

Display type is **Oxanium** (SIL Open Font License 1.1, `@expo-google-fonts/oxanium`), a
squared face that suits figures. Only two weights ship, SemiBold 600 and Bold 700 (registered
as `ForgeDisplay-SemiBold` and `ForgeDisplay-Bold`): 58.9 KB of TTF (about 33 KB gzipped),
precached by the service worker so it works offline, and loaded with `expo-font` only once
someone chooses Display.

- Used by `display`, `title`, `h1`, `h2`, `overline`, `metric` and `metricLarge` only: headings,
  levels and numbers. Body text, labels, buttons and inputs always use the system font.
- The weight picks the file (700 and up: Bold) and `fontWeight` is reset to normal, so there
  is never a synthesised bold. Tracking is set per variant (`displayFace`).
- Until the font has loaded, text renders in the system font. Line heights come from the type
  scale, so the swap never moves anything vertically (a heading may rewrap once).

### Motion rules

`fx = effectsMode(effects, motion)`: **animated** only with progression effects on and
Animation at Full (the system reduce-motion setting caps it at Reduced), **static** (the
holographic tint, nothing moves) with Reduced or Off, and **off** when effects are off.

- `XpBar`: a 600 ms fill when the value changes; a level-up fills to the end, empties and fills
  to the new value (320 + 420 ms); with `animated`, one sweep of light. Instant otherwise,
  and never on first render.
- Emblems: one shine when `pulseKey` changes. `ProgressRing`: a short tween with Full motion.
- `LevelUpOverlay`: at most 1.5 s (`overlayTimeline`): a 220 ms entrance, one ring burst, one
  scan line (`animated`), then a 140 ms fade. Reduced or Off: it simply appears and goes, with
  a still ring. A tap anywhere or Continue closes it at once. It never holds anything up (show
  it after saving), plays a success haptic through `services/haptics` (off with Settings ›
  Haptics), and on iOS and Android waits for Continue while a screen reader is on.
  react-native-web cannot tell, so on the web it always closes on its own: also show the new
  level in place.
- Nothing loops.

### Progression components (`src/ui/progression/`)

Presentational and props-driven: they draw what they are given and fetch nothing. Every
component works in every look (dark, light, true black, custom) with solid or glass panels.

| Component | Key props | Notes |
|---|---|---|
| `SystemPanel` | `title`, `right`, `tone` (`default` / `accent` / `gold`), `corners`, `padded`, `gap`, `onPress` | Panel with header and corner accents; one toned panel per screen |
| `XpBar` | `value`, `max`, `level`, `segments` (2–24), `size`, `label`, `showValue`, `unit` | `progressbar` role with min, max, now and "340 of 500 XP" |
| `LevelBadge` | `level`, `size` (`sm` / `md` / `lg`), `caption`, `tone` | Chamfered plate, number in display type |
| `RankBadge` | `rank` (E–S), `size` | Each rank has its own shape: E circle, D rounded square, C diamond, B hexagon, A crest, S seal |
| `AttributeMeter` | `label`, `level`, `value`, `max`, `delta` ("+120 XP"), `icon`, `segments` | Label, level, bar and gain on one row |
| `StatTile` | `label`, `value`, `unit`, `sub`, `delta` (`{ text, tone }`) | Deltas carry an arrow and a sign, never colour alone |
| `ProgressRing` | `progress` or `value`/`max`, `size`, `stroke`, `ticks`, `children` | Ring with optional tick marks and centre content |
| `LevelUpOverlay` | `visible`, `kind` (`level` / `rank` / `attribute`), `level`, `rank`, `subject`, `detail`, `onDismiss`, `duration`, `haptics`, `blocking` | See motion rules. `blocking={false}` floats over the screen with no backdrop and lets touches outside the panel through (the workout summary) |
| `AchievementIcon` | `icon`, `tier` (1–5), `earned`, `size`, `celebrate`, `decorative` | Original glyph per icon key in a frame per tier (ring, double ring, hexagon, notched octagon, seal); locked: dashed and muted. Halo with glow, holographic tint with effects, one shine when `celebrate` and `animated` |

Pure helpers (`model.ts`): `xpFraction`, `clampSegments`, `segmentFills`, `segmentWidth`,
`xpValueText`, `formatDelta`, `wrapsLevel`, `RANK_SHAPES`, `rankPath`, `levelPlatePath`,
`emblemColors` / `rankColors` (outline at least 3:1, letter at least 4.5:1 on the fill and on
the sheen) and `overlayTimeline`; `achievementArt.ts`: `ACHIEVEMENT_GLYPHS`, `tierFrame`,
`achievementBadgeColors` (outline and glyph at least 3:1) and `achievementBadgeSvg` (the same
badge as SVG markup, for share cards). Settings › Appearance › Style shows them all in a live
preview labelled "Sample values", with a "Preview level-up" button.

### Do and don't

- **Do** keep one emphasised panel per screen, label sample values in previews, show every
  rank with its letter and shape, give deltas a sign and an arrow, and show progression only
  from real data from the progression engine.
- **Don't** add backdrop blur to cards or lists, put text on a translucent colour other than
  `panelSkin` / `heroSkin` (they are the ones checked for contrast), glow text or use glow to
  signal state, loop or mount-animate anything, invent numbers, or use game words (classes,
  enemies, guilds, battles, magic, currencies).

Tests: `tests/systemLook.test.ts` (parsing and defaults, the System bundle, metrics mapping,
panel skins, glow, display type), `tests/progressionUi.test.ts` (bar maths, ranks, overlay
timing) and `tests/contrast.test.ts` ("System look and glass panels": every text tone on the
glass and hero composites, sheets, the tab bar and the emblems, across every look, accent
and custom look). `e2e/system-look.cjs` drives the look in the PWA and saves the screenshots
in `docs/screenshots/phase10/system/`; `node e2e/ui-audit.cjs … --look hud --themes system`
audits any screen in System.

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
animation, and reduce motion (or the system setting) turns them off. The one exception is
progression effects: with full motion, a value change may play a single sheen (XP bar, emblem)
and the level-up overlay a single entrance; see the motion rules below.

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
