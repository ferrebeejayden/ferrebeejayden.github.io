# Phase 12 report: Forge 1.6.0

What 1.6.0 changes, how it was checked, and what is still open. The audit, issue register and
checklist are in [phase12-plan.md](phase12-plan.md). Each workstream has its own short note
(`phase12-w*.md`), and the six audits are in [phase12-audit/](phase12-audit/).

**How to read the test results.** Every browser result comes from **Chromium with device
emulation** (Playwright: iPhone SE, iPhone 13, Pixel 7, a 360 px Android phone and a desktop
window) on a shared Linux machine. That is not Safari or WebKit, and **nothing in this phase ran
on a physical phone, tablet or computer**. The checks that need a real phone are in
[section 7](#7-on-a-physical-phone).

## 1. Summary

1.6.0 fixes what the audit found most wrong and reworks the five main experiences around daily
use:

- **Calories are honest.** Maintenance counts the training you do now, not the plan you hope to
  follow, and comes with a likely range. The weekly check-in uses complete days only, moves a
  target by at most 150 kcal, and changes nothing until you apply it. Stored targets are never
  rewritten; the update leaves them exactly as they were.
- **Training counts sets one way.** Direct sets count 1, helping sets ½, warm-ups and grip 0,
  everywhere: plans, the weekly breakdown and analytics. Every focus muscle gets more than the
  same plan without it. This settles the U3, J5 and J8 failures (section 3).
- **Logging a workout is calmer.** The suggestion, the set rows and the bottom bar show the same
  numbers; a heavier suggestion waits for Use. Timed sets have a hold timer, drop sets are one
  tap.
- **Nutrition is a daily tool.** Diary, Recipes and Plan; search that forgives typos and reads
  amounts; one-tap repeat of what you logged last time; undo everywhere; a meal planner with a
  shopping list in real pieces and prices only you enter.
- **Health and Home fit the person.** Your own water goal and containers, a mobility log, step
  averages, an Apple Health export import, Home layouts per main goal, and empty Steps and Sleep
  tiles that open straight into the entry.
- **Your data is safer.** Restore by category with a preview and undo, photo export, share codes
  without an account, and checked backup columns.

## 2. What changed, by experience

| Area | Change | Status |
|---|---|---|
| Home | Ready-made layouts per main goal; an untouched 1.4/1.5 Home moves to the 1.6 default, an arranged one is never changed; daily quests; a real Level 1 start | complete |
| Training | Fractional volume model; focus muscles always gain; coverage minimums; home plans without a bar; a new first screen; change today's workout for today or every week; favourites; exercise page leads with last time and the demonstration | complete |
| Workout logging | One set of numbers in suggestion, rows and dock; hold timer; drop sets; "+ Set" in the dock; effort as "@2" | partial: reusable warm-up routines and rest-screen alternatives are not built |
| Analytics and history | One strength line per machine; exercise History tab; History scrolls years of workouts smoothly and searches as you type | complete |
| Nutrition calculations | Forge estimate with a range; adaptive expenditure (28 complete days, robust slope, Kalman filter); macros in g/kg, g/lb or %; safety limits | complete |
| Nutrition daily use | Diary / Recipes / Plan; typo-tolerant search with amounts; last amounts; undo; barcodes for shop codes; saved meals scale | complete |
| Meal planning | Week plan from your recipes and preferences, leftovers, pantry, shopping list in pieces, your own prices | complete |
| Health | Water goal and containers, mobility log, step averages, sleep overlaps, 5 weigh-ins before a trend, 12/24-hour clock, honest reminders, Apple Health file import | complete; live Apple Health sync needs a native app |
| Profile and progression | Character sheet; step and sleep XP judged by that day's goal with healthy floors from 17 December (earned XP kept) | complete |
| Demonstrations | 98 exercises with checked illustrations that cross-fade; 37 video links labelled "not reviewed by Forge" | complete; no video has been watched and verified |
| Data safety | Restore preview by category, merge or replace, undo; photo ZIP; share files and codes; CSV formula guard | complete |
| Look | Desktop Home and Profile layouts, charts with even axes, food names that lead with the food, one H1 per screen | partial: Minimal and Classic theme presets not made |

## 3. The training and nutrition problems in the brief

**U3, J5 and J8 (volume).** The old tests counted only direct sets, so a plan that trained a
muscle well through compound lifts failed. The requirement was revised (as the brief allows) to
the fractional model: every major area needs an estimated total of at least 6 sets a week, side
delts, biceps and triceps need direct work, and all five focus areas in J8 must gain, emphasis by
at least 2 sets. The tests got stricter where it mattered, not looser. Details:
[phase12-w1.md](phase12-w1.md) and `docs/training-volume.md`.

**A future goal is not current training.** "I want to train six times a week" no longer becomes
six sessions in the maintenance estimate. Training Forge hasn't been told about counts as none
until the person says, and the planned amount is shown only as a what-if.

**Targets never change by themselves.** The check-in suggests; Apply changes. Auto-adjust is off
by default, limited to 100 kcal and undoable. The upgrade test now fails if any stored target
row differs after an update (section 5).

**Reference tests.** The energy, target, macro and adaptive modules were checked against an
independent model written inside the tests (never imported from Forge):
`nutrition.calc` (36 tests), `nutritionAudit` (17), `forgeEstimate` (14), `adaptiveKalman` (17,
25 random seeds), and for training `contribution` (18) and `planQuality` (135 generated plans).
Meal planning and shopping amounts use hand-computed expectations (`mealPlanner` 20,
`grocery.purchase` 18). The method and formulas are in `docs/nutrition-calculations.md`.

## 4. Test results

Release candidate: build `20261216.181703-23f15b4` (commit `23f15b4`). Browser suites ran on
that build unless the row says otherwise.

| Suite | Result |
|---|---|
| Typecheck (`tsc --noEmit`) | clean |
| Unit and integration (vitest) | **3,691 passed**, 4 skipped, 209 files |
| Database rules (Postgres, `npm run test:db`) | **323 passed** |
| Training journeys (iPhone 13, desktop) | **58 of 58**, plus 2 that need outside sites (1.5.1: 54 of 58) |
| Usability journeys (iPhone 13, desktop) | **30 of 30** (1.5.1: 28 of 30) |
| Story journeys, 14 days of one user (iPhone 13, Pixel 7) | **28 of 28** (on the Friends test build) |
| Exercise demonstrations | **18 of 18** |
| Installed app, offline and updates (iPhone 13, Pixel 7, desktop, deep links, a 1,500-workout database) | **63 of 63** (built from `23f15b4`) |
| Upgrade rehearsals from live 1.5.1 profiles | **10 of 10** (section 5) |
| Screen audit: every screen on iPhone 13, a small phone and desktop, dark and light | **822 screens**: no overflow, no console errors, every control named. Remaining warnings below |

**Fixed while testing.** The full runs found real problems, now fixed:

- The share decoder pulled the zod schema library into start-up (+12% start-up JavaScript); it
  now loads only when a share is opened, and the build fails if it ever comes back.
- An empty Steps tile opened the steps page with the entry folded away below the chart. "Tap to
  add" now opens the entry with the keyboard, under the count; Sleep opens its log sheet.
- The check-in card said "1 complete day (29%)", mixing two bases, and a Confirm that kept the
  target said "New targets applied". Both now say what happened.
- Share hid "Send to friends in Forge" in builds whose Friends server works.
- On narrow cards "of 8" wrapped away from "Week 6".
- From the screen audit: light-theme Health tile names were too faint (3.7:1, now at least
  4.5:1), the last set's effort ("@2") in the logger was faint, and the "what earns XP" chips on
  a new Home were 36 px tall; they now have a 44 px touch area. Still open: some coloured icons on
  tinted tiles reach only 2.2–2.9:1, which is below the 3:1 aim for icons. Each one has a text
  label beside it.

**Test requirements revised** (the brief allows revising outdated assumptions; none were relaxed
to get a pass):

| Test | Old assumption | Now |
|---|---|---|
| U3, J5 | Every area needs 4 direct sets | Every major area needs an estimated total of 6 sets a week (direct 1, helping ½), and side delts, biceps and triceps need direct work |
| J8 | A focus muscle may stay the same | All five focus areas must gain; emphasis by at least 2 sets (stricter) |
| J11 | One week after setup, the check-in changes calories | One week is too little: the first 10 days after a target change are left out. The check-in must say what's missing, keep the target and change nothing. The adjustment maths is covered by unit tests |
| Story and PWA journeys | Water on every Home, old screen wording | 1.6 Homes follow the main goal; water is logged on Health. Wording and day-bar checks follow the new screens |

The 1.5.1 failures (U3, J5 and J8) are fixed in the generator and the counting model; J8's test
got stricter at the same time.

## 5. Upgrade safety

Updating must never lose or rewrite anything. What the update does and doesn't touch:

- **Database v12** adds goal history (changing a step, sleep or water goal never rewrites past
  days) and tables for routines, bookmarks, nutrition days, prices and the pantry. No existing
  row is rewritten. Calorie and macro targets are stored values and stay exactly as they were.
- **Home.** A Home the person never changed moves to the 1.6 default (status, today's workout,
  daily quests, calories, weight, the week); steps, sleep and water stay on the Health tab and
  Edit Home adds them back. An arranged Home is kept exactly, the same rule as 1.3 and 1.4. The
  release notes say so.
- **XP.** Level and XP are recomputed from history. The healthy step and sleep floors apply from
  17 December 2026, so nothing already earned is taken back (a 1.5.1 profile shows Level 9,
  3,312 XP on both versions).
- **Onboarding** is not shown again after an update.

Two browser profiles were saved on the live 1.5.1 before this release and copied for a rehearsal
on the release candidate (`20261216.181703-23f15b4`, Chromium with iPhone 13 emulation, the copy
opened in the new build with service workers blocked, so the update prompt itself is checked
only after the deploy):

| Profile | Result |
|---|---|
| A customised user: Light theme, lime accent, Habits-first Home with the workout card hidden, 21 workouts | **6 of 6 passed**: look, Home and settings unchanged; 21 workouts, 303 sets, 158 food entries, 229 water logs, 37 weigh-ins and 4 saved workouts; the one target row byte-for-byte the same and Nutrition still showing 2,300 kcal |
| A user with an active 5-day Upper / Lower + PPL plan | **4 of 4 passed**: every row there and the plan still active; all 61 planned days from today keep their date, workout and status; Training shows the same week |

The original profiles stay untouched for the real check after the deploy (section 9).

## 6. Performance

All numbers are Chromium with Pixel 7 emulation and 4× CPU throttling on a shared 4-core
machine: about a mid-range phone, **not a measurement on a real phone**. 1.5.1 (`f7699ed`) and
the release candidate were served the same way (gzip, Pages-like caching), with five interleaved
runs per scenario; medians in milliseconds. "Small" is a week of data, "large" three years
(about 620 workouts and 3,900 food entries).

| Start-up | First paint | Home fully drawn | Tap → Training drawn |
|---|---|---|---|
| Cold, small | 1,276 → 1,300 | 2,981 → 3,368 (+13%) | 669 → 468 (−30%) |
| Cold, large | 1,176 → 1,236 | 2,720 → 3,120 (+15%) | 693 → 431 (−38%) |
| Warm, small | 704 → 688 | 1,384 → 1,612 (+16%) | 499 → 325 (−35%) |
| Warm, large | 740 → 692 | 1,783 → 1,964 (+10%) | 643 → 345 (−46%) |

- **First paint is unchanged.** "Home fully drawn" waits for the last Home widget. The 1.6 Home
  draws more (status, today's workout with its muscles, quests, calories, weight and the week:
  about 1,260 page elements against 760), so it finishes 0.2–0.4 s later. Next step: draw the
  widgets below the fold after the first frame.
- **Training opens 30–46% faster** after a tap (fewer queries on first open, shared live reads).
- **Start-up JavaScript** is 1,936 KB gzip against 1,809 KB (+7%); all JavaScript 2,772 KB against
  2,530 KB (+10%), most of it in screens that load only when opened. A build check keeps the
  schema library out of start-up.
- **History** (three years, from [phase12-w2b.md](phase12-w2b.md)): scrolling to the end took
  12–17 s and now takes about 4 s; a key press in search reaches the screen in about 40 ms
  instead of about 95 ms.
- **Saving** on a 34 MB database writes about 135 KB per change, in 55 ms at normal speed and
  250 ms at 4× CPU (PWA suite).

## 7. On a physical phone

**Nothing in this phase has been tested on a real phone, tablet or computer.** Profile › Check
this device has a new **Forge 1.6** group with nine checks, also printed in
[`docs/11-DEVICE-TESTING.md`](../11-DEVICE-TESTING.md#forge-16):

1. Update from 1.5.1 (targets, level and an arranged Home unchanged).
2. Log a workout with the bottom bar (one set of numbers, "+ Set", the hold timer's beep).
3. Search and log food with the phone keyboard (typos, amounts, last amounts, undo).
4. Scan a barcode with the camera (including a shop's own code).
5. Weekly check-in (nothing changes until a button).
6. Steps and sleep from the Health tab (the entry opens with the keyboard).
7. Import an Apple Health export on an iPhone.
8. Share a workout with a friend (file or text code, no account).
9. Exercise demonstrations (cross-fade, Reduce Motion, tap-to-load video).

The earlier checks still apply, especially installing from Safari, the rest timer with the screen
locked, offline use, and installing an update over existing data.

## 8. Limitations and what's next

- **Not built:** reusable warm-up routines, alternatives on the rest screen, and the Minimal and
  Classic theme presets.
- **Live Apple Health or Health Connect sync** needs a native app (and an Apple Developer
  membership), so the web app imports export files only and says so.
- **Background reminders** don't exist on the web without a push server; due reminders wait on
  the Health tab, and a calendar file can be exported.
- **Video links** are found by title and checked to exist, but nobody has watched them; they are
  labelled "not reviewed by Forge".
- **Start-up JavaScript grew** by about 7% (section 6), mostly new feature code shared by the
  tabs.
- After a workout is moved to "every Thursday", one missed earlier that week can still be
  offered. It really was missed, so this is correct, but it can look surprising.
- The main content area has no `main` landmark yet.

## 9. Deployment

DEPLOY_SECTION
