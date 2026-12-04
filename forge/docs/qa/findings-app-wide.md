# QA findings: app-wide screens (workstream H)

Scope: onboarding, the Home dashboard and its settings, the Profile tab, settings (appearance, units, goals, notifications, dashboard, data, AI, about), templates, programs, history, the progress report, the tab bar, the shared UI kit (`src/ui/*`), the Training tab and `src/features/training/*`. Baseline `7c70043`. Checked in the exported web build in Chromium phone emulation unless a row says otherwise.

| # | Issue found | Severity | Fix | Status |
|---|---|---|---|---|
| 1 | Text contrast below WCAG AA across the app: `textFaint` (#6E747E dark, #8A919C light) was 3.2–3.9:1 on cards; light lime/orange/pink/teal accents, success and warning were below 4.5:1 on their tints. 219 failing pairs. | high | New tokens (dark `textFaint` #8A909A, light #636A75, deeper light accents/success/warning). `tests/contrast.test.ts` checks every tone on bg/surface/surface2 in dark, OLED and light. | fixed: 219 → 0 |
| 2 | "Delete all data" button was white on #FF6B6B (2.8:1) in dark mode. | med | Danger buttons fill #C93636 in dark. | fixed |
| 3 | Touch targets under 44×44 px everywhere (small buttons 36, chips 36, segments 38, switches 40×20, text links 19 px tall, Home water button 28, sheet close, toast actions): 2,578 hits. | high | Same look, 44 px pressable areas (negative margins; react-native-web ignores `hitSlop`); full-height segments; whole settings rows toggle; small buttons ≥ 44 px wide. | fixed: 2,578 → 70 (all are calendar day cells at 360 px wide, 42×42 and touching) |
| 4 | Time/number fields ran past the screen edge on Goals and Notifications at every phone width (web `<input>` intrinsic width). | high | `TextField` `minWidth: 0`; meal times two per row. | fixed: 20 → 0 |
| 5 | Screen readers on the web could not tell which segment, tab, switch, radio or chip was on: react-native-web 0.21 ignores `accessibilityState`. | high | `aria-selected`/`aria-checked`/`aria-expanded`/`aria-disabled` props in the UI kit, tab bar, calendar and these screens (`aria-pressed` for toggle chips and calendar days on the web). The audit now flags controls without state. | fixed in this area (iPhone 13: 218 → 0 outside health); remaining call sites in other areas were converted during the merge |
| 6 | Steppers showed a bare "− 3 +" in settings rows. | med | `Stepper showLabel` + hint, used in settings, programs, templates. | fixed |
| 7 | Desktop (1280 px) stretched phone UI edge to edge. | med | 640 px centred column for screens, sheets, tab bar, active-workout bar. | fixed |
| 8 | No keyboard focus indicator on the web. | med | 2 px `:focus-visible` ring (keyboard only). | fixed |
| 9 | iOS Safari / Android Chrome keyboard covers sheets and footers (web viewport isn't resized). | med | `useWebKeyboard()` from `visualViewport`; sheets, dialogs and footers lift above it; maths unit-tested. | partial: needs a physical phone |
| 10 | Page background and `theme-color` stayed white in dark mode (flash, white overscroll). | low | `applyWebTheme` sets them from the palette. | fixed |
| 11 | Reduced motion ignored the system setting on the web. | low | `prefers-reduced-motion` applies too. | fixed |
| 12 | Home, Training, History, Programs and Report kept yesterday's date after midnight when left open. | high | `useToday()`: one timer to the next midnight plus a foreground re-check. | fixed (tested) |
| 13 | Repeating the last workout took 4 taps. | med | "Repeat {last workout}" on Home's workout card when nothing is planned, plus the recent template. | fixed: 1 tap (flows.cjs) |
| 14 | Widget sizes were stored with defaults but never rendered or editable. | med | Compact and full variants for every widget; size control per widget. | fixed |
| 15 | Dashboard settings: Reset overwrote the layout with no way back. | low | Show/hide, size, up/down per widget; Reset has Undo. | fixed |
| 16 | Home "Workouts" and Training "Total" counted training days, not sessions. | med | `sessionTotals().count`. | fixed |
| 17 | Redo setup reset answers: units forced to lb/in (and bar weight reset), goal reset to Muscle building, weight blank; finishing logged a duplicate weigh-in, started a new goal from today (losing progress) and overwrote the onboarding date. | high | Prefills everything from profile, prefs, goal and latest weigh-in; logs only changed weight/body fat; updates the same goal; resets bar/plates only on a unit change; swaps the water goal only if still default; keeps the birth date if age is unchanged; asks before discarding; "Save changes" returns where it was opened. | fixed: flows.cjs (name prefilled, unit change persists after reload) |
| 18 | Onboarding never asked distance/fluid units or week start; first run always US units. | med | Region-based defaults (unit-tested); distance and fluids follow the length choice; "Week starts on". | fixed |
| 19 | Goals: sex showed and saved "Male" when unset; average steps not editable; 5′11.6″ became 5′12″ and every save rewrote height; no plain Save path for some fields; edits discarded silently. | med | Blank sex until chosen, steps field, exact height round-trip, "Save" and "Update targets", unsaved-changes prompt. | fixed |
| 20 | Notifications on the web look like they schedule reminders but a closed web app can't; permission denial gave no feedback. | med | Card explaining web vs installed app; toasts on denial/failure; grouped sections, labelled steppers. | fixed (wording) |
| 21 | Profile had no route to history, programs or reports; "Privacy" and "About" were two rows to one screen. | low | Training section (history with count, programs & templates, reports); one About row. | fixed |
| 22 | Appearance: accent swatches had no radio semantics; text-size stepper unlabelled. | low | Radio group with checked state; labelled stepper. | fixed |
| 23 | About cut data-source descriptions to two lines. | low | `ListRow subtitleLines` (0 = unlimited). | fixed |
| 24 | Templates: no per-set target reps/weight, no set reorder/duplicate. | high | Set rows with type tag, target reps, target weight in the user's unit; options panel to move, duplicate, remove, retype; Add set copies the last working set. | fixed |
| 25 | "Superset with next" made a new group instead of joining; removing/moving left a superset of one. | med | Supersets normalised to adjacent runs of 2+, renumbered; badge on the first member. | fixed (tested) |
| 26 | Folders could not be renamed or deleted. | med | Folder sheet (template screen, Training tab, long-press header): create with duplicate check, rename, delete keeping templates. | fixed (tested) |
| 27 | Leaving template/program/goals edits discarded changes silently; removing an exercise had no undo; saving a new template left a blank editor in the back stack. | med | Unsaved-changes confirm, Undo toast, route replaced on first save. | fixed |
| 28 | Template edits must never change logged workouts. | high | Test: rename, reorder, retype, change targets, superset, remove, duplicate, delete; session deep-equals its snapshot. Same check in the browser. | verified |
| 29 | Weekly programs started on the tapped day, so Monday's workout landed on Thursday. | high | Start choices aligned to the week start (This week / Next week / In 2 weeks); past days this week left empty, never missed; sheet shows the first workout. | fixed (tested) |
| 30 | Pause then resume restarted at week 1; pause had no confirmation though it removes planned days. | high | Resume in the paused week on the same weekdays; Restart still offered; pause confirms. | fixed (tested + flows.cjs: week 6 before and after) |
| 31 | Only "+1 day" shift, no undo; finished programs stayed "Active". | med | Shift sheet (+1/+2/+7) with Undo; Finished state with Mark complete / Run again. | fixed |
| 32 | Rest days must never count as missed. | high | Confirmed and covered by a test. | verified |
| 33 | Program editor: unlabelled steppers, icon button inside a pressable card, deload block didn't follow length changes, "Add block" hidden until the first block. | low | Labelled steppers, one target per card, deload follows the last week, button always shown, day type as chips. | fixed |
| 34 | History: newest 50 only, re-queried every loaded row per page, no filters, no end of list, no match count. | med | SQL search (LIKE wildcards escaped), period/records/template filters, 40-row pages appended (any data change reloads), count in header, "That's everything · N workouts". | fixed (see Measurements) |
| 35 | Sharing a workout/report did nothing in browsers without Web Share (most desktops). | med | `shareText()`: native sheet → Web Share → clipboard → .txt download, each confirmed. | fixed: clipboard path verified |
| 36 | Report water always in ml; CSV export silent. | low | User's fluid unit; progress + toast. | fixed |
| 37 | Deleting a workout opened from a link left a dead screen. | low | Toast, then back or to History. | fixed |
| 38 | Calendar days announced as "2026-12-01, Completed". | low | Spoken as the formatted date. | fixed |
| 39 | On the web a change made < ~400 ms before reload/close is lost (debounced IndexedDB save; the page-hide flush doesn't finish). | high | Owned by the PWA workstream (`src/db/open.web.ts`), which replaced the debounced save with early, incremental saves plus a synchronous localStorage journal. Reproduced by `flows.cjs` `reload-right-after-write`. | fixed in the PWA workstream; re-checked after the merge |
| 40 | Exported `index.html` lacks `viewport-fit=cover`, so safe-area insets are 0 in an installed iPhone PWA. | med | Owned by the PWA build (`scripts/build-pwa.mjs`). | handled at merge (see the PWA findings) |

## Key flows (taps from the starting screen, `e2e/flows.cjs`, iPhone 13)

| Flow | Before | After | Notes |
|---|---|---|---|
| Start today's planned workout (Home) | 1 | 1 | Survives a reload ("Resume workout") |
| Start a template (Home) | 2 | 2 | Training tab → Start |
| Repeat last workout (Home) | 4 | 1 | When nothing is planned today |
| Log water (Home) | 1 | 1 | 28 px → 44 px target; persists after reload |
| Search history, open, share | 3 | 3 | Share now works on desktop (clipboard) |
| Shift program a day | 1 | 2 | Gains +2/+7 and Undo |
| Pause program | 1 | 2 | Now confirmed |
| Redo setup, change one answer | 11 | 11 | Other answers are now kept, not reset |

## Measurements

UI audit, 264 screen checks (22 routes × 6 viewports × 2 themes):

| | Before | After |
|---|---|---|
| Elements past the screen edge | 20 | 0 |
| Targets < 44 px | 2,578 | 70 (calendar at 360 px) |
| Text below AA | 219 | 0 |
| Controls without ARIA state | 218 (iPhone 13 only) | 48 (habit checkboxes, health area) |
| Console errors | 0 | 0 |

History with ~1,000 workouts (iPhone 13 emulation, baseline and fixed builds alternated, two runs each; the machine was shared, so expect noise):

| | Before | After |
|---|---|---|
| First card | 1.21–1.29 s | 1.20 s |
| DOM nodes (initial / after scrolling to the end) | 548 / 862 | 477 / 903 |
| Scroll to the end | 6.3–7.7 s | 6.3–6.8 s |
| Long tasks while scrolling | 8–13 (452–899 ms) | 1–2 (50–356 ms) |
| End of list shown | no | yes |
| Search "Deadlift" | 93–102 ms | 102–107 ms |

One 40-row page costs ~1.2 ms; the old approach re-queried all loaded rows each page (~30 ms at 400–1,000 rows).

An intermediate version with a smaller FlatList window (`windowSize` 9) left a blank list that stopped loading after a long fling. It was caught by `e2e/history-perf.cjs` and fixed by returning to the default window; long-scroll probes now reach the end with cards visible.

## Verification

- `npx vitest run` on the workstream branch: 419 passed (22 files), including `tests/appWide.test.ts` (16) and `tests/contrast.test.ts` (4). `npm run typecheck` passes.
- `node e2e/ui-audit.cjs <dist> <out>`: SE 375×667, iPhone 13 390×844, Pro Max 430×932, Pixel 7 412×915, small 360×800, desktop 1280×800; dark and light; safe-area insets emulated; demo data seeded through the app's backup restore.
- `node e2e/flows.cjs <dist> <out>`: 8/8 flows pass on the workstream branch; the PWA-owned `reload-right-after-write` failed there (#39) and was fixed by the PWA workstream.
- `node e2e/history-perf.cjs <dist> <out> --sessions 1000`.
- All Chromium emulation. Touch feel, iOS Safari keyboard/toolbars, the installed PWA, VoiceOver/TalkBack and real-device performance need physical phones.

## Remaining limitations

- Not checked on devices or in WebKit: keyboard handling (#9), safe areas (#40), screen-reader output beyond ARIA attributes.
- Calendar cells are 42×42 px on 360 px-wide phones (touching, no dead space).
- The web build can't schedule reminders while closed; the screen says so.
