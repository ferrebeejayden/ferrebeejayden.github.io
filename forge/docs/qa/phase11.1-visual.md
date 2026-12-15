# Phase 11.1 visual refinements and the progression introduction (1.5.1, stream F)

What stream F checked on screen for Forge 1.5.1, what it fixed, how the app tour now introduces
character progression and strength tracking, and what is left for the integrator.

**How to read the results.** Every browser result here comes from **Chromium with device
emulation** (Playwright profiles from `e2e/lib.cjs`: desktop 1280 × 800, tablet 820 × 1180,
iPhone 13 390 × 844, iPhone SE 375 × 667), in dark and light. That is not Safari or WebKit, and
**nothing here was run on a physical phone, tablet or computer**.

Contents:
1. [What was checked](#1-what-was-checked)
2. [Findings](#2-findings)
3. [Fixes](#3-fixes)
4. [Introducing progression and strength tracking](#4-introducing-progression-and-strength-tracking)
5. [Tests and browser checks](#5-tests-and-browser-checks)
6. [For the integrator](#6-for-the-integrator)
7. [Not checked](#7-not-checked)
8. [Screenshots](#8-screenshots)

## 1. What was checked

Three builds were compared:

- the **1.5.0 release build** (desktop, dark: Welcome, Home, Training, plans, empty states);
- the **current source before these changes** (integrator foundation `c8a7954`), on desktop,
  tablet and iPhone 13, each in dark and light: 111 screen states;
- the **current source after these changes**, for the before/after shots and the tour runs.

Screens: the Welcome screen (first run), Home, Training, a plan (`/programs/<id>`), Training
plans (`/plans`) and a premade plan preview (`/plans/ppl-3`, looked at only), the sidebar and tab
bar, the empty states (Training with nothing planned, Workout history, Records, Exercises with no
result, My workouts, My training plans), Progress, Settings › Progression and Settings › Units.
Each state was measured for sideways overflow, off-screen controls, text contrast, cut-off text
and touch targets under 44 pt, and looked at by eye. The selected states of the shared controls
(Chip, Segmented, the radio cards in `OptionList`, Toggle, the sidebar) were checked for two
things: the selected one must not be told apart by colour alone, and its boundary must reach
3:1 against what is next to it (WCAG 1.4.11).

Automated contrast check: **0 text contrast failures** across all 111 states. Every cut-off text
found was an intentional clamp (workout history rows, plan descriptions at two lines, long
exercise names in the Exercises carousel).

## 2. Findings

Severity: **high** fails an accessibility criterion or hides information; **medium** clearly
looks wrong; **low** polish.

| # | Screen | Device | Problem | Severity | Fix |
|---|---|---|---|---|---|
| 1 | Segmented controls (Profile › Units, the Plans and Workouts switch on Training plans, setup steps) | All, worst in light | The selected segment differs from the track only by a slightly raised fill: 1.10 to 1.18:1 in every theme, under the 3:1 needed for a selected state. In light it is very hard to see which unit is chosen | High | Fixed: accent outline on the selected segment (section 3.1) |
| 2 | Welcome (first run) | Tablet, desktop | Content sits at the top; the lower half of the window is empty (on the 820 × 1180 tablet more than half of the height) | Medium | Fixed: centred vertically on first run (3.2) |
| 3 | Sidebar shortcuts (My workouts, Training plans, Workout history, Exercise library, Progress) | Desktop | The current page's shortcut is told apart by colour only (tinted icon and a fill that is also the hover fill) | Medium | Fixed: the current page's label is bold (3.3) |
| 4 | Records and Coach empty states | All | Button says "Go to training"; History and the workout screen say "Go to Training" (the tab's name) | Low | Fixed (3.4) |
| 5 | App tour, steps that highlight part of a page | iPhone 13, SE | A highlighted card that runs under the tab bar is ringed over the tab bar | Low | Fixed: the ring stops at the tab bar (3.5) |
| 6 | Exercises: the first chip row (All, Favourites, Recent, Most used) | iPhone 13 (same code on every size) | The chips are cut flat at the top and bottom: the row's scroll view is 40 pt tall and the chips are drawn 44 pt tall | Medium | For the integrator (6.2) |
| 7 | Exercises | All | Two different selected-chip styles on one screen: "All" is a solid accent chip, "All muscles" an outlined tinted chip | Low | For the integrator (6.3) |
| 8 | Exercises header | Tablet, desktop | The "Create" button's tinted background sticks out 8 pt past the content's right edge (the header's right-hand row has a negative margin meant for icon buttons) | Low | For the integrator (6.4) |
| 9 | Training plans (`/plans`) filter chips | iPhone 13 | The chip row is cut at the 16 pt side gutter ("Equipment" is clipped at the gutter instead of running to the screen edge) | Low | For the integrator (6.5) |
| 10 | Plan preview, "Choose versions" row | Desktop, iPhone 13 | On desktop the label and its action are at opposite ends of a 920 pt row; on iPhone the text wraps to three lines beside the link | Low | For the integrator (6.6) |
| 11 | Training sub-screens | Desktop | Left edge moves between sibling screens: My workouts, Exercises and Progress use the wide column (content starts at x = 248), Workout history, Records, Programs and Training plans the default one (x = 304) | Low | For the integrator (6.7) |
| 12 | Training, "This week" rest-day rows | All | Rest rows are 36 pt tall (planned days 44). They are full width and pass WCAG 2.5.8 (24 pt) but not the app's own 44 pt rule | Note | For the integrator (6.8) |
| 13 | Month calendar, selected day | All | Selected day uses the raised surface only (about 1.1:1) | Note | Not changed: the selection is momentary (it opens the day sheet), and the day sheet names the day |
| 14 | Chips (shared) | All | Selected chip is a solid accent fill, at least 3:1 on the page and card in every theme and accent, label at least 4.5:1 on it | Pass | Locked in by `tests/selectedState.test.ts` |
| 15 | Radio cards (`OptionList`), Toggle | All | Selected radio card has an accent border plus a filled radio icon (shape changes too); Toggle moves its knob | Pass | No change |

The 1.5.0 build matched the current source on these screens apart from what the integrator
changed on Training.

## 3. Fixes

### 3.1 Segmented: the selected segment is outlined

`src/ui/inputs.tsx` (Segmented) gives every segment a 1.5 pt border (`SEGMENT_BORDER`,
`src/ui/tokens.ts`), transparent when not selected and the accent when selected, so nothing
moves when the selection changes. The accent is fitted to at least 4.5:1 on the page and cards
already; `tests/selectedState.test.ts` checks it stays at least 3:1 on the track and on the raised
fill for every theme, every accent key and ten custom accents (black, white, grey, pure red,
green, blue, yellow, lilac, dark and light). The same test records why: the raised fill alone is
under 3:1 in every theme.

Before and after (iPhone 13, light): `03-segmented-units-light-before.jpg`,
`04-segmented-units-light-after.jpg`.

### 3.2 Welcome is centred on first run

`src/app/onboarding.tsx` passes a content style of `flexGrow: 1, justifyContent: 'center'` to
the Screen on the Welcome step of a first run only (not on "Redo setup"). A welcome taller than
the window still starts at the top and scrolls as before. Phones are unchanged in practice: the
content already fills the window (setup e2e: 1.00 screens), so nothing moves.

Before and after (tablet, dark): `01-welcome-tablet-before.jpg`, `02-welcome-tablet-after.jpg`.

### 3.3 Sidebar: the current page is bold

`src/ui/Sidebar.tsx` (Shortcut) uses the `smallStrong` text style for the current page's label,
so it no longer relies on colour. The main sections already had a bold label.

Before and after (desktop, light, on Workout history): `05-sidebar-current-before.jpg`,
`06-sidebar-current-after.jpg`.

### 3.4 "Go to Training"

`src/app/progress/records.tsx` and `src/app/progress/coach.tsx`: the empty-state button now
names the tab as everywhere else.

### 3.5 Tour ring stops at the tab bar

On phones the tab bar floats over the bottom of each tab's page. The tour now cuts a highlighted
part of the page off at the tab bar's top edge (`clipAbove` in
`src/features/tutorial/placement.ts`, used by `TutorialOverlay.tsx`), and scrolls it up first when
less than 48 pt of it would show above the bar (`measureAnchor(..., { covered })` in
`anchors.tsx`). Tab bar items themselves are not affected. Shot `08-tour-strength-iphone13-dark.jpg`
shows the result.

## 4. Introducing progression and strength tracking

### 4.1 Where, and why there

**In the app tour, not in setup.** The tour already opens once after setup, can be skipped,
saves that it was seen, and can be replayed from Profile › Help & about › "Show the app tour".
It also highlights the real thing on the real screen, so the explanation sits next to the status
window and the Strength progress card instead of describing them in the abstract. Adding steps
needed only data in `src/features/tutorial/steps.ts` and two anchors. Setup stays as short as it
was; a page there would have explained something the user cannot see yet.

The tour now has nine steps instead of seven:

1. Home
2. **Your status window** (new; Home, highlights the status window)
3. Make Home yours
4. Training
5. **Strength progress** (new; Training, highlights the Strength progress card)
6. Nutrition
7. Health
8. Profile
9. Create your first plan

### 4.2 The copy

**Step 2, "Your status window".**

> Your level, attributes and exercise ranks, worked out only from what you log: mostly your
> workouts and how regularly you train. Nothing shows until there is something real.
>
> - Daily and weekly limits mean extra training earns nothing extra.
> - Planned rest days, and recovery breaks for injury or illness, never break your streak.
> - Games while resting are just for fun: they never give XP.
> - Not for you? Turn off Game features in Profile › Progression, or choose another look in
>   Profile › Appearance.

When the status window is not on screen, the step says why instead of pointing at nothing:

- Game features (or every part of progression) switched off: "Your level, attributes and
  exercise ranks are switched off in Profile › Progression, so the status window is hidden.
  Nothing was deleted: switch them back on and they return, worked out from what you logged."
- Status window removed from Home: "Your status window is not on Home right now. Add it back
  with Edit Home to see your level, attributes and exercise ranks, worked out only from what
  you log."

**Step 5, "Strength progress".**

> Follows your main lifts from the sets you log: the latest top set, an estimated one-rep max
> (est. 1RM) where one makes sense, and your best set.
>
> - Records (PRs) show up after a workout that beats a previous best.
> - Tap Choose lifts to pick up to 6 lifts to follow. Until you do, Forge shows your
>   most-trained ones.

### 4.3 Every claim checked against the code

| Claim | Where it is true |
|---|---|
| Worked out only from what you log; nothing shows until real | XP is a pure function of saved data (`src/core/progression/rules.ts` header, `engine.ts`); the status window shows "Log a workout to start your level" until there is XP (`EMPTY_STATUS`, `features/progression/model.ts`) |
| Mostly workouts and regular training | XP sources in `rules.ts`: workouts, plan sessions, records, improvements, cardio, weekly target and streak; smaller amounts for habits, steps, sleep, check-ins and planned rest days |
| Daily and weekly limits | `rules.ts` per-day and per-week caps (records and improvements 5 exercises a day, cardio 45 a day, habits 15 a day, rest days 2 a week, the weekly target capped at 6 days, the streak bonus at 5 weeks) |
| Rest days and recovery breaks never break the streak | `rules.ts` principles; `engine.ts` skips break weeks and treats planned rest weekdays as rest |
| Games give no XP | Games are not an input to `engine.ts`; Settings › Progression says "games never give XP or rewards" |
| Game features turns it off; another look in Appearance | Settings › Progression, switch "Game features" (`src/app/settings/progression.tsx`); Settings › Appearance › Look (`src/app/settings/appearance.tsx`) |
| Nothing deleted when switched off | Progression is recalculated from logs each time; turning it off stops the calculation (`features/progression/state.ts`) and deletes nothing |
| Strength progress: top set, est. 1RM where meaningful, best set, PRs, Choose lifts, up to 6, most-trained until chosen | `src/features/training/StrengthProgress.tsx`, `MAX_STRENGTH_LIFTS = 6` (`src/db/repos/trainingTab.ts`); records copy on Records: "found automatically when you beat a previous best" |

Nothing in the new copy rewards more training, eating less or training through injury: it says
the opposite (limits, rest days and recovery breaks are safe).

### 4.4 Shown once; existing users

- **New users** see the nine-step tour once after setup. Skip closes it for good; it is saved
  per device (`tutorial.v1`), as before.
- **People who already finished or skipped the 7-step tour** are not sent through it again:
  a tour marked done or skipped stays closed after the update (tested in
  `tests/tutorial.test.ts`, "people who finished or skipped the 7-step tour are not sent through
  the new steps"). They can replay it from Profile › Help & about › "Show the app tour".
- **Someone in the middle of the tour during the update** resumes at the saved step number,
  which may now point one step later than they left it (the index is clamped). Harmless, and
  only possible for a tour left open across the update.
- **Existing users learn about the new steps through the 1.5.1 "What's new" card**, which Home
  already shows once after an update. The release notes are the integrator's file, so the line
  is suggested in section 6.1 rather than added here.

## 5. Tests and browser checks

- `npm run typecheck`: 0 errors.
- `npx vitest run` on the final code: 148 test files passed, 4 skipped; 2,598 tests passed,
  4 skipped (1.5.0 had 2,572 passed). An earlier run made while the browser audit was running
  had one timing failure (`tests/exerciseSearch.test.ts`, "answers in well under a frame",
  p95 20 ms against 16 ms); it passed alone (117 of 117) and in the final run.
- `tests/tutorial.test.ts` (32 tests): step order and anchors, the new copy's claims, the hidden
  variants, the context from saved preferences, a new user starting at step 1 of 9, skip saving
  the tour as seen, done or skipped 7-step tours staying closed, and the tab bar clip.
- `tests/selectedState.test.ts` (3 tests): selected-state contrast for Segmented and Chip.
- `e2e/training-journeys.cjs --only 1,2,3 --devices iphone13,desktop`: journeys 1 (setup),
  2 (tour: nine steps, each on its tab, each with a ring; step 2 rings the status window and
  says only real logs count, games give no XP and where to turn it off; step 5 rings Strength
  progress; Back and Next) and 3 (skip, stays closed, replay from Profile): all pass on both.
  The ring check now looks inside the tour's modal; before, on desktop it found the sidebar
  logo (also a stroked SVG rectangle) and passed without looking at the tour.
- `e2e/onboarding-shots.cjs`: setup and all nine tour steps on iPhone 13, iPhone SE and desktop,
  dark and light (bubble on screen, never over the highlight, no overflow, keyboard on desktop):
  103 checks, all pass, no console errors. Journeys 1 to 3 above: 44 checks, all pass.

## 6. For the integrator

### 6.1 Release note for 1.5.1

Add to the 1.5.1 entry in `src/data/releases.ts`:

> The app tour now explains your status window (level, attributes and exercise ranks come only
> from what you log; rest days and recovery breaks never break a streak; games give no XP) and
> Strength progress. Replay it from Profile › Help & about › Show the app tour.

### 6.2 Exercises: first chip row cut off (finding 6)

`src/features/exercises/ExerciseBrowser.tsx`, the scope chips (around line 206) pass
`style={CHIP}` (`minHeight: touch.min`) to `Chip`. `Chip` already gives a 44 pt target around a
36 pt chip (its outer Pressable has `minHeight: touch.min, marginVertical: -4`); the extra style
makes the visible chip 44 pt, taller than its scroll row. Remove `style={CHIP}` from that `Chip`
(and the `CHIP` constant if nothing else uses it). If the taller look is wanted, raise that
ScrollView's `contentContainerStyle` to `paddingVertical: 6` instead.

### 6.3 Exercises: one selected-chip style (finding 7)

`GroupChip` in the same file draws its selected state as an outlined tint; `Chip` uses a solid
accent fill. Use `Chip` for "All muscles" and the muscle groups (keeping the coloured dot as the
`icon` slot or a leading dot), or give `GroupChip` the same solid fill when selected.

### 6.4 Exercises header: "Create" past the edge (finding 8)

`ScreenHeader`'s right-hand row uses a negative horizontal margin so icon buttons line up with
the edge. A tinted text button then sticks out. Either make "Create" an `IconButton` with the label
as its accessibility label on wide screens, or drop the negative margin when the right-hand
content is not an icon button.

### 6.5 Training plans: filter chips cut at the gutter (finding 9)

In the `/plans` screen (stream C), and the Exercises chip rows too, let the horizontal chip
ScrollView run edge to edge: a negative horizontal margin equal to the screen's side padding on
the ScrollView, and the same padding back on its content container, so the row is cut at the
screen edge, not at the gutter.

### 6.6 Plan preview "Choose versions" row (finding 10)

`src/features/plans/PlanPreview.tsx` (stream B): put the action under the explanation on phones
(a `Stack` below 480 pt) and keep both in one column of at most 640 pt on wide screens.

### 6.7 Content width on Training sub-screens (finding 11)

Pick one: `width="wide"` for all list screens reached from the Training shortcuts, or the
default for all. Today `src/app/templates/index.tsx`, the Exercises screen and Progress are wide;
History, Records, Programs and Training plans are default.

### 6.8 Rest-day rows (finding 12)

`src/features/training/WeekSchedule.tsx`: `minHeight: r.light ? 36 : 44`. If the app's 44 pt rule
should hold everywhere, use 44 and keep the lighter text to show they are rest days.

### 6.9 What this stream changed in integrator files

- `src/features/home/widgets/StatusWidget.tsx`: one line, `{...tutorialAnchor('home.status')}`
  on the status window's Pressable, plus its import.
- `e2e/training-journeys.cjs`: tour parts only (`TOUR_TITLES`, `TOUR_N`, a `ringAround` helper,
  the nine-step walk with checks on steps 2 and 5, and the ring query scoped to the tour's
  modal).

New exports: `stepText`, `tutorialContext` and `TutorialContext` (`src/features/tutorial/steps.ts`);
`clipAbove` (`src/features/tutorial/placement.ts`); `SEGMENT_BORDER` (`src/ui/tokens.ts`). New
anchor ids: `home.status`, `training.strength`. No new settings, no database change.

## 7. Not checked

- Safari, WebKit and Firefox, and any physical device: Chromium emulation only.
- Screen readers: the tour's new points are inside the dialog's description (`aria-describedby`)
  and the dash before each is hidden from assistive technology, but VoiceOver and TalkBack were not
  run.
- Text size above 100 % for the new tour steps (the setup e2e covers 130 % for setup only).
- Every custom theme with every accent on screen: the selected-state rules are tested in unit
  tests for all of them, but only Graphite and the default light look were looked at.
- The workout screen, nutrition and health screens beyond the tour's steps.
- Plan preview and the plan builder were looked at only; they belong to streams B and C.

## 8. Screenshots

In `docs/screenshots/phase11.1/visual/` (JPEG, quality 80, Chromium emulation):

| File | What it shows |
|---|---|
| `01-welcome-tablet-before.jpg` | Welcome on a tablet before: lower half empty |
| `02-welcome-tablet-after.jpg` | After: centred |
| `03-segmented-units-light-before.jpg` | Units in light before: selected unit hard to see |
| `04-segmented-units-light-after.jpg` | After: selected unit outlined |
| `05-sidebar-current-before.jpg` | Sidebar before: current page by colour only |
| `06-sidebar-current-after.jpg` | After: current page bold |
| `07-tour-status-iphone13-dark.jpg` | Tour step 2 on a new profile: the empty status window |
| `08-tour-strength-iphone13-dark.jpg` | Tour step 5: Strength progress, ring stops at the tab bar |
| `09-tour-status-desktop-light.jpg` | Tour step 2 replayed with logged training: the real status window |
| `10-exercises-chips-iphone13-for-integrator.jpg` | Finding 6: the first chip row cut off |
