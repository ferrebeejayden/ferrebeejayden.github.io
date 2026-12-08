# Phase 9.1 report: mobile-first redesign, personalization and nutrition accuracy (1.3.0)

What changed in Forge 1.3.0 after the owner tested 1.2.0 on their iPhone, how it was tested,
and what is still open.

**How to read the test results.** Every browser result here comes from **Chromium with device
emulation** (Playwright profiles for a 320 px narrow phone, iPhone SE, iPhone 13, a 430 px iPhone
Pro Max size, a 360 px Android phone, Pixel 7, an 820 × 1180 tablet and a 1280 × 800 desktop window) on Linux,
including an emulated "installed app" (standalone) display mode and emulated safe-area insets.
That is not Safari or WebKit, and **nothing in this phase was run on a physical iPhone, Android
phone, tablet or computer**. The checks that need a real phone are listed in section 13 and in
the app (Profile › Check this device).

Contents:
1. [Summary](#1-summary)
2. [What was wrong on the phone, and what changed](#2-what-was-wrong-on-the-phone-and-what-changed)
3. [Navigation: what each tab holds now](#3-navigation-what-each-tab-holds-now)
4. [Home and widgets](#4-home-and-widgets)
5. [Appearance](#5-appearance)
6. [Maintenance calories and targets](#6-maintenance-calories-and-targets)
7. [Several goals](#7-several-goals)
8. [Onboarding](#8-onboarding)
9. [Week start, profile picture, progression](#9-week-start-profile-picture-progression)
10. [Data preservation and migration](#10-data-preservation-and-migration)
11. [Test results](#11-test-results)
12. [Screenshots](#12-screenshots)
13. [Remaining limitations](#13-remaining-limitations)
14. [Deployment](#14-deployment)

## 1. Summary

1.3.0 reorganises the app instead of adding to it:

- **Every tab has one job and one structure** (title, the main block, a short action bar, then
  lists). Scroll length on an iPhone 13 screen fell by 16–50 % on the four hub tabs, and the
  default Home now fits on one screen.
- **Home** shows the greeting, profile picture, steps, sleep, water and weight. Everything else
  is an optional widget, edited in place like a phone home screen.
- **Appearance**: the default for new installs is Graphite, a neutral dark look with a
  restrained steel-blue accent. 11 looks plus custom colours, layout, text, motion, navigation
  and widget styles, with live previews and automatic contrast adjustment. Lime is no longer
  hard-coded anywhere; existing users keep the look they had.
- **Maintenance calories** are now resting energy × one activity multiplier by default, with an
  optional detailed method whose parts never overlap. For the reported case the estimate falls
  from 3,061 to about 2,940 kcal, and protein rises from 124 g to 177 g.
- **Several goals** work together: a habit or health goal no longer decides nutrition for
  someone who lifts.
- **Onboarding** is eight short steps with a logo, a progress bar, a compact goal picker, an
  appearance step and an optional profile picture, ending in "Get started".
- **Nothing was removed and no existing data is changed.** Saved targets are never rewritten;
  a "Review your targets" card shows old and new numbers and waits for a choice.

Everything stays free: no new services, no paid APIs, no subscriptions, no new dependencies.

## 2. What was wrong on the phone, and what changed

| Reported on the iPhone | Cause in 1.2.0 | 1.3.0 |
|---|---|---|
| Too much empty space at the bottom | Tab bar 64 pt; content bottom padding = tab bar + 16 + safe area (114 pt on an iPhone 13) | Tab bar 54 pt; padding = tab bar + safe area + one block gap (102 pt). Screens without a tab bar: safe area + 12 instead of safe area + 20. The safe area itself is always kept |
| Unused black band under the navigation and under the onboarding buttons (installed app) | In an installed iPhone web app with a translucent status bar, the page was sized to a viewport shorter than the screen by the status-bar height | In standalone mode the root is sized to the large viewport, capped so nothing changes where 100 % is already the full screen. Browser tabs are unchanged. **Emulated only**: needs a check on the phone (section 13) |
| Content fading under the navigation | Translucent blurred tab bar by default | A solid tab bar by default (its colour composited to opaque); translucent is an option under Appearance › Navigation |
| Card padding too large | Fixed 16 pt card padding, 16 pt screen padding, 12 pt gaps | Density setting: Comfortable (default) 14 / 16 / 12, Compact 12 / 14 / 8, Spacious 18 / 20 / 16 (card / screen / gap) |
| Unnecessary vertical scrolling | Every feature on every tab as its own card | Lists and grouped rows; see the lengths below |
| Repetitive cards | Four meal cards, separate "fully logged" card, quick tiles repeated on Home and tabs, the same metric in two places | One food diary card; one Today list on Health; quick actions once, on their own tab |
| Oversized explanations | Paragraphs under headings | One line, with the detail behind an "i" or an expandable row |
| Inconsistent hierarchy | Each tab laid out differently | Same structure on every hub tab |

Scroll length of each tab with the demo data (iPhone 13 emulation, 844 pt tall with a 797 pt
scrolling area, dark). Both builds were measured with the same script: 1.2.0 rebuilt from its
release commit and the final 1.3.0 build.

| Tab | 1.2.0 | 1.3.0 | Change |
|---|---:|---:|---:|
| Home (default layout) | 2,882 pt (3.6 screens) | fits on one screen | no scrolling |
| Training | 2,851 pt | 1,558 pt | −45 % |
| Nutrition | 1,695 pt | 1,431 pt | −16 % |
| Health | 2,827 pt | 1,414 pt | −50 % |
| Profile | 2,040 pt | 1,388 pt | −32 % |

## 3. Navigation: what each tab holds now

| Tab | Top | Main block | Action bar | Lists below |
|---|---|---|---|---|
| Home | Picture, date, greeting, Edit | Steps, sleep, water, weight (2 × 2) | – | Optional widgets |
| Training | Title | Today's workout (Start, Preview, Change) | Freestyle workout · Build a workout · Build a plan | This week (calendar, done/planned, streak, plans, next workouts); My workouts (4 with Start, See all → full manager); Library: Training plans, Exercise library, Workout history, Personal records, Progress, Gyms & equipment |
| Nutrition | Title, Insights, Settings | Date, eaten vs target, remaining, protein / carbs / fat / fiber; check-in prompt | Search food · Scan · Quick add · Saved meals (· Photo estimate with the assistant on) | Food diary (all meals, Copy yesterday, Day fully logged); Plan & cook: Recipes, Meal plans, Grocery list, Targets, Weekly check-in |
| Health | Title, Health connections | Today: readiness, steps, sleep, water (+ 250 ml), weight (30-day change) | – | Habits; Supplements; More health: Cardio, Recovery check-in, Body & measurements, Progress photos, Import from a file |
| Profile | Picture (opens the editor), name, goal · age · since | Logged stats only: workouts, hours trained, records | – | You (Goals, Profile picture, Training preferences, Friends); Preferences (Appearance, Units, Workout settings, Notifications, Home widgets); Data & privacy; Help & about |

Where things moved (nothing was removed):

| In 1.2.0 | In 1.3.0 |
|---|---|
| Training header icons (history, progress, exercises) | Training › Library rows |
| Training quick tiles and "Explore plans" carousel | Action bar; Library › Training plans |
| "My training plan" card, plan strip, paused and draft plans, consistency row | Inside This week |
| Full My workouts manager (collections, favourite, duplicate, move, share) | Training › My workouts › See all (`/templates`) |
| Gyms, records and muscle-volume links | Library (muscle volume is inside Progress) |
| Nutrition quick tiles and photo estimate | Nutrition action bar |
| Four meal cards and the "fully logged" card | One Food diary card |
| Health readiness card, metric tile grid, water quick-add card, weight sparkline | Health › Today rows (full controls one tap away) |
| Health connections row, "Your data" import | Health header icon (also in Profile); More health › Import from a file |
| Profile hero and "Edit profile & goals" | Profile header and Goals |
| Profile weight and goal-weight stats | Weight on Health; goal weight in Goals |
| Profile training group (history, plans, progress, reports) | Training tab (reports through Progress) |
| Home's today's workout, nutrition, readiness, plan and other cards | Optional Home widgets (and their own tabs) |

## 4. Home and widgets

- The one existing editor was rebuilt (no second system): Edit Home in the header, a long press
  on any widget, or Profile › Home widgets.
- In edit mode: remove (−), drag to rearrange, resize between compact (half width) and expanded
  (full width) where a widget supports it, add from a catalogue grouped by Training, Nutrition,
  Health, Progress and Social, Minimal or Detailed layouts, Restore default, and Undo.
- 22 widgets (20 in 1.2.0, plus new Cardio and Friends widgets). Only the four basics are on by default.
- Appearance › Widgets: filled cards, outlined, or minimal (no card). Cards that are also used
  elsewhere (today's workout, coach) follow the same style on Home.
- Progression, levels and attributes are **not shown**: they don't exist yet, and Home shows
  nothing in their place rather than a placeholder number.
- Existing users: a Home layout someone changed keeps its order, sizes and hidden widgets;
  widgets added since appear hidden at the end (except coach and goal progress, as before). A
  layout that was never changed moves to the new default.

## 5. Appearance

- **Looks:** Graphite (new default), Midnight Blue, Royal Purple, Crimson, Ember, Evergreen,
  Monochrome, Light, Paper, True Black and Forge Original (the 1.2 lime look), plus Custom.
  Each tile is a live miniature of the app.
- **Custom:** accent, secondary accent, background and card colours, each with a swatch row, a
  hex field and hue / saturation / lightness sliders; dark, light or true black.
- **Layout and feel:** corner style (sharp, subtle, default, round), borders (none, subtle,
  strong), density, text size, motion (full, reduced, off; the system setting is respected),
  navigation (solid or translucent, labels always / selected / never), widget style, icon style.
- **Contrast:** colours go through the same AA fitting as the presets. When a colour has to
  change noticeably, the editor says so ("Your background is shown darker so text on it stays
  readable") and shows the colour chosen and the colour used. Tests check every preset × accent
  × secondary, and custom colours in every mode, for 4.5:1 text and 3:1 icons.
- **Onboarding** has an appearance step; it can be skipped.
- **Existing users keep their look.** Anyone on Light, True Black or Match device with the
  default accent keeps the lime accent they had; Forge Original keeps lime; Match device keeps
  the original dark look for dark mode. Only new installs start on Graphite.
- No component hard-codes lime. Remaining lime values are the Forge Original preset, the legacy
  upgrade rules, the friend-avatar colour choice "lime" and a server-side default in the
  optional Friends schema.
- The app icon and splash screens use the same forged F, now steel blue on graphite.

## 6. Maintenance calories and targets

Full method, every number and references: [../nutrition-calculations.md](../nutrition-calculations.md).
`tests/tdeeRegression.test.ts` reproduces the numbers below.

**The reported case:** male, 21, 5 ft 10 in (177.8 cm), 195 lb (88.45 kg), six 60-minute
lifting sessions a week at moderate effort, desk job, 6,000 steps a day.

**What 1.2.0 did.** 1,896 resting + 474 "everyday movement" (resting × 1.25) + 186 walking +
199 training + 306 digestion = **3,061 kcal**, target 2,960. The "everyday movement" factor was a
lifestyle multiplier that already includes a typical day's walking and activity, and walking,
training and digestion were then added again on top. Protein followed only the first goal
("consistent habits", 1.4 g/kg = 124 g) and carbs filled the rest (456 g).

**1.3.0, standard method (default).**

| | Value |
|---|---|
| Resting energy (Mifflin–St Jeor) | 10 × 88.45 + 6.25 × 177.8 − 5 × 21 + 5 = 1,895.8 → shown as about 1,900 |
| Activity level suggested | Moderately active (× 1.55) |
| Maintenance | 1,895.8 × 1.55 = 2,938 → **about 2,940 kcal**, likely 2,640–3,230 (±10 %) |

How the level is suggested: training counts in "hard-equivalent hours" (sessions × hours ×
effort weight: easy 0.5, moderate 0.7, hard 1.0). Six 60-minute moderate sessions = 4.2 h, worth
2 points; a desk job and 6,000 steps add nothing, so the suggestion is moderately active. Six
lifting days alone do **not** make someone "very active". Planned but not yet started training
is shown as a what-if only. The person can pick any level by hand.

| Level | Multiplier | Maintenance for this person |
|---|---:|---:|
| Sedentary | 1.2 | 2,270 |
| Lightly active | 1.375 | 2,610 |
| **Moderately active** (suggested) | 1.55 | **2,940** |
| Very active | 1.725 | 3,270 |
| Extremely active | 1.9 | 3,600 |

**Detailed method (optional, never combined with a multiplier).** Resting 1,900 + everyday
movement without walking 530 + walking 190 + training 200 (3.5 MET, net 2.5 MET) + digestion
310 (10 % of the total) = **about 3,120 kcal** (PAL 1.65, likely 2,810–3,440). Each activity is
counted once.

**Target options** (from 2,940), each shown as maintenance, adjustment, target and the expected
weekly change:

| Option | Target | Expected change |
|---|---:|---|
| Maintenance | 2,940 | stable |
| −100 | 2,840 | about −0.1 kg (0.2 lb) a week |
| −200 | 2,740 | about −0.2 kg (0.4 lb) a week |
| −300 | 2,640 | about −0.3 kg (0.6 lb) a week |
| −500 | 2,440 | about −0.5 kg (1.0 lb) a week |
| Small surplus (+250) | 3,190 | about +0.2 kg (0.5 lb) a week |
| Custom deficit / surplus | within the safety limits | shown live |

Rates use 7,700 kcal per kg, labelled as a short-term approximation (Hall 2011; Thomas 2013).
Energy is shown to the nearest 10 kcal and maintenance as a range, to avoid false precision.

**Weekly check-in (adaptive).** Needs at least 7 fully logged days and 3 weigh-ins before it
moves maintenance; reports its confidence in words; implausible results (often missed logging)
count at half weight; changes are capped at 150 kcal a week and are only applied when the person
taps Apply.

**Existing users.** Saved targets are never changed by the new formula. When the calculation
now differs noticeably from a calculated target (at least 100 kcal and 4 %, or 15 g and 10 %
protein), "Review your targets" appears on Nutrition › Targets, Nutrition settings and as a short
notice on Home, with old and new side by side. "Use new targets" saves a new row from today
(history kept); "Keep mine" hides it until the numbers change. Targets set by hand are never
reviewed.

**References** (full list with identifiers in the nutrition document): Mifflin et al. 1990;
Frankenfield et al. 2005 and 2013; Ramirez-Marrero et al. 2014 (the multipliers are conventional,
not validated); FAO/WHO/UNU 2004; NASEM 2023; Westerterp 2004; ACSM walking equation and Hall et
al. 2004; Compendium of Physical Activities 2011 and 2024; Byrne et al. 2005; Tudor-Locke and
Bassett 2004; Morton et al. 2018; Jäger et al. (ISSN) 2017; Helms et al. 2014; Thomas, Erdman and
Burke (ACSM) 2016; IOM 2005; Hall et al. 2011; Thomas et al. 2013; Garthe et al. 2011; Barakat et
al. 2020; Iraki et al. 2019. Items that are Forge's own assumptions or could not be confirmed are
listed in the nutrition document's "Assumptions and items not validated" table.

## 7. Several goals

Goals are grouped as body composition (lose fat, build muscle, recomposition, maintain),
performance (strength, athletic, endurance, cardio fitness) and health and habits (general
health, mobility, recovery, habits). Up to three; the first is the main goal for training style.

- Calories follow the body-composition goals only (fat loss + muscle building → a small deficit,
  "recomposition").
- Protein follows the goal that needs most. Anyone who lifts gets at least 1.6 g/kg; muscle
  building, recomposition and fat loss with lifting use about 1.8–2.2 g/kg (Morton 2018; ISSN
  2017; Helms 2014). For BMI 30 or more an adjusted reference weight is used.
- Fat stays within 20–35 % of calories; carbs fill the rest within a range set by the training
  (3–5 g/kg for this case, 5–7 g/kg with endurance), so carbs no longer swallow everything left.
  Fiber is 14 g per 1,000 kcal and counted inside carbs.
- Health and habit goals never lower calories or protein. Conflicts are explained, never blocked.

The five combinations from the brief, for the same person:

| Goals | Calories | Protein | Fat | Carbs | Fiber |
|---|---:|---|---|---|---:|
| Consistent habits + fat loss + muscle building | 2,840 (recomposition) | 177 g (2.0 g/kg, 25 %) | 79 g (25 %) | 355 g (4.0 g/kg, 50 %) | 40 g |
| Strength + fat loss | 2,440 (−500) | 177 g (2.0 g/kg, 29 %) | 68 g (25 %) | 280 g (3.2 g/kg, 46 %) | 34 g |
| Muscle building + endurance | 3,190 (+250) | 159 g (1.8 g/kg, 20 %) | 87 g (24.5 %) | 443 g (5.0 g/kg, 56 %) | 45 g |
| Recomposition + general health | 2,840 | 177 g | 79 g | 355 g | 40 g |
| Maintenance + strength | 2,940 | 142 g (1.6 g/kg, 19 %) | 82 g (25 %) | 409 g (4.6 g/kg, 56 %) | 41 g |

Every row adds up: 4 × protein + 4 × carbs + 9 × fat is within 5 kcal of the target
(`tests/multiGoal.test.ts`; goal order does not change the result).

## 8. Onboarding

Welcome, then eight steps with "Step x of 8", a segmented progress bar and Back everywhere:

| Step | Asks for | Notes |
|---|---|---|
| Welcome | – | Logo, one line, three feature rows, privacy line, Restore from a backup, **Get started** |
| 1 About you | Optional profile picture, name, units | Skip keeps initials |
| 2 Body | Sex, age, height, weight, body fat (optional) | |
| 3 Goals | Up to 3, in a 2-column grid on one screen | Selected: tint, 2 pt border, check mark and bold text (not colour alone); "Main" badge; trade-offs in one expandable line |
| 4 Training | Experience, week start, training days (in week-start order), session length, equipment | Injuries and style in one optional disclosure |
| 5 Right now | Sessions done now, effort, work day, steps, step goal | Shows the suggested activity level |
| 6 Food & sleep | Diet, allergies, bed and wake time | Optional, Skip |
| 7 Appearance | Look and mode, applied live | Optional, Skip restores the previous look |
| 8 Your plan | Maintenance, adjustment, target, rate, macros; target options | Details collapsed; **Get started** (Save changes when redoing setup) |

- The offline claim is corrected everywhere: "Tracking works without a connection; food search,
  sync and Friends need one" (Welcome, About, Sync, Health connections).
- Redoing setup never overwrites what wasn't changed: hand-set targets, sleep goal, picture and
  look are only written when changed or when the person turns on "Update my nutrition targets".
- Checked at 320 × 568, 375 × 667, 390 × 844 and 430 × 932, dark and light, and at 130 % text
  size: no horizontal scroll, nothing under the footer, no console errors (emulation).

## 9. Week start, profile picture, progression

- **Week start** (Sunday or Monday) now drives the month calendar, Training's This week, habit
  and supplement weekday pickers and their schedule text, plan rows, notification day pickers,
  Settings › Goals training days and onboarding's day picker. Rolling "last 7 days" charts
  deliberately ignore it. `tests/weekStart.test.ts`.
- **Profile picture:** initials (from the name, editable) on a colour, or a photo cropped to a
  256 px square on the device. On the web it is stored in the profile row (at most about 60 KB);
  on iPhone and Android in the app's private folder. Nothing is uploaded.
- **Progression:** not built in this phase, by design. There are no levels, classes or
  attributes, and nothing pretends to measure them.

## 10. Data preservation and migration

- **Migration 9** adds five nullable columns only: `preferences.appearance_json`,
  `profile.avatar_json`, `profile.tdee_method`, `profile.standard_activity`,
  `profile.training_intensity`. Nothing is renamed or removed (`tests/migrationsAdditive.test.ts`),
  so an older build that is rolled back to opens the upgraded data without migrating or
  rewriting it (behaviour added in 1.1.0; unit test: the rollback case in
  `tests/safeMigrate.test.ts`). Also checked end to end in Chromium emulation: demo data restored
  on 1.2.0 (20 workouts, water 1.08 L), opened by 1.3.0 (migrated; water logged to 1.33 L), opened
  again by 1.2.0 (20 workouts, 1.33 L, Nutrition and Home working), then by 1.3.0 again, all on the
  same origin and database ([`rollback/`](../screenshots/phase9.1/rollback/)).
- In the same step, legacy looks are pinned so nobody's colours change (section 5), and a Home
  layout identical to a past default moves to the new default; any other layout is kept.
  `updated_at` is not touched, so sync does not treat it as a new edit.
- The same rules run when a 1.2 backup or synced row without the new fields is restored.
- Before migrating, Forge keeps a safety copy and restores it if the migration fails
  (unchanged).
- Saved nutrition targets, workouts, food, history, measurements, photos and settings are not
  modified. Existing users are not sent back through setup.
- Verified in tests (`tests/appearance.test.ts`: a real v8 database upgraded to v9; a 1.2 backup
  row restored) and on the live site (section 14: a 1.2.0 profile with a Light theme and a
  rearranged Home, opened again after the update).

## 11. Test results

Everything below ran on Linux in this environment. **Browser results are Chromium with device
emulation, not physical devices and not Safari.** Builds are named by commit: `01b2722` is the
1.3.0 candidate, `73f4eb3` the same plus the text-field tap-area fix, and `64c3751` the
released commit (adds the device checklist, release-note wording and the logo in the sidebar).

| Suite | What it covers | Result |
|---|---|---|
| Typecheck (`tsc --noEmit`) | Whole app | Clean |
| Unit tests (Vitest) | 98 files, including the new `tdeeRegression`, `multiGoal`, `appearanceEditor`, `appearance` (v8 → v9 upgrade, 1.2 backups), `weekStart`, `avatar`, `onboarding`, `homeDashboard` suites | **1,627 passed**, 3 skipped (need a live Supabase or a Linux-only path) |
| Lint | – | Not run: no ESLint configuration (section 13) |
| Phone UI audit (`e2e/ui-audit.cjs`), build `73f4eb3` | 98 screens (every tab, workout, builder, plans, nutrition, health, settings, sheets and toasts) on iPhone SE (375 × 667), a 360 × 800 Android phone and iPhone 13 (390 × 844), dark | 294 screen checks: horizontal overflow 0, touch targets under 44 pt 0, text below AA contrast 0, controls in the safe-area bands 0, missing ARIA state 0, input keyboard issues 0, console errors 0; 20 toast-over-controls (section 13) and 113 truncations, all reviewed one-line summaries (exercise and muscle lists) |
| Phone UI audit, build `01b2722` | iPhone SE (375 × 667) and iPhone 13 (390 × 844), dark and light | 392 screen checks: overflow 0, small targets 0, contrast 0, safe-area 0, console errors 0; 25 toast-over-controls (section 13) and 118 reviewed truncations |
| Wide UI audit, build `64c3751` (released commit) | The same 98 screens on an 820 × 1180 tablet (rail) and a 1280 × 800 desktop window (sidebar), dark and light | 392 screen checks: overflow 0, small targets 0, contrast 0, safe-area 0, console errors 0; 4 toast-over-controls in a workout (section 13) and 128 reviewed truncations |
| End-to-end journeys (`e2e/journeys.cjs`), build `73f4eb3` | 14 journeys × iPhone 13 and Pixel 7 profiles: onboarding, gym and machine, build a workout, warm-up and working sets, browser killed mid-workout, finish, repeat days later, previous performance, progression, meals / water / steps / sleep / weight, weekly check-in, export and restore, share with a friend, install and offline | **28 of 28 passed**, no console errors |
| Short flows (`e2e/flows.cjs`), builds `01b2722` and `73f4eb3` | Start a planned or saved workout, log water, pause / repeat / resume a plan, shift with undo, redo setup keeps answers, history search and share, editing a workout keeps history, reload right after a write | **9 of 9 passed** on both |
| PWA and durability (`e2e/pwa.spec.cjs`), two builds of `01b2722` | Install and manifest, service worker scope, offline cold start, offline workout and food, reload / tab close / renderer crash right after a write, full browser restart offline, update prompt with a running workout, two tabs, deep links, large database (1,500 workouts, 30,000 food entries) | **63 of 63 passed**; update downloads in the background without reloading, the running workout and food log survive it |
| Rollback, 1.2.0 ↔ 1.3.0 (section 10) | Same database opened by 1.2.0, 1.3.0, 1.2.0, 1.3.0 | Data and later writes kept in every direction |
| Onboarding layout (`e2e/onboarding-shots.cjs`) | Every step at 320, 375, 390 and 430 pt wide, dark and light, 130 % text | 98 checks, 0 issues; Goals fits one iPhone 13 screen (1.12 screens with three goals and the trade-off line open) |
| Tab lengths (section 2) | Same script on 1.2.0 and 1.3.0 | Training −45 %, Nutrition −16 %, Health −50 %, Profile −32 %, Home fits one screen |

**Brief checklist.**

| Asked for | Checked by |
|---|---|
| Widget add, remove, rearrange, resize, compact / expanded, restore, persistence | `tests/homeDashboard.test.ts`, the Home screenshots, journey 1 (Home after setup) |
| Theme persistence and existing themes kept | `tests/appearance.test.ts` (v8 → v9, 1.2 backups and sync rows), rollback check, production check after the update (section 14) |
| Contrast | Every preset × accent × secondary and custom colours in tests; 0 AA failures in the audits |
| Navigation and safe areas | Audits (controls in the safe-area bands: 0), tab lengths, journeys |
| Week start | `tests/weekStart.test.ts` (calendar, This week, pickers, plan rows, notifications, onboarding) |
| Maintenance (standard and detailed), unit conversions, protein, macro totals | `tests/tdeeRegression.test.ts` (195 lb and 5 ft 10 in convert exactly; 1.2.0 reproduced; standard, levels, detailed method, target options and rates), `tests/multiGoal.test.ts` (five combinations, 4P + 4C + 9F within 5 kcal) |
| Saved targets not changed | `tests/tdeeRegression.test.ts` (reading the plan never writes; review offers old vs new; dismiss keeps; accept saves a new row and keeps history; hand-set targets never reviewed) |
| Data preserved | Migration and backup tests, rollback check, PWA durability, production upgrade check |
| Offline | PWA suite and journey 14 (offline cold start, offline logging) |

## 12. Screenshots

All screenshots are **Chromium emulation** at the stated CSS size (2× pixels on phones), with the
demo data restored through Profile › Export & import, unless a folder says otherwise.

| Folder | What it shows |
|---|---|
| [`phase9.1/compare/`](../screenshots/phase9.1/compare/) | **Before (1.2.0) and after (1.3.0) side by side**, iPhone 13 size: Home, Edit Home, Training, Nutrition, Nutrition targets, Health, Profile, Appearance, the first onboarding screen and Home in light mode |
| [`phase9.1/before/`](../screenshots/phase9.1/before/) and [`phase9.1/after/`](../screenshots/phase9.1/after/) | The same screens as single images |
| [`phase9.1/tabs/`](../screenshots/phase9.1/tabs/) | Training, Nutrition, Health and Profile before and after, top of the screen and full length |
| [`phase9.1/home/`](../screenshots/phase9.1/home/) | Default Home, edit mode (remove, drag, resize), the add-widget catalogue, the Detailed layout, and Home on a tablet |
| [`phase9.1/appearance/`](../screenshots/phase9.1/appearance/) | The look gallery, the full Appearance screen, the custom colour editor with its contrast note, layout / text / motion, navigation and widget styles, and Training in a custom compact look, Graphite, Royal Purple and Paper |
| [`phase9.1/onboarding/`](../screenshots/phase9.1/onboarding/) | Every onboarding step, with three goals selected, the plan with details open, and light mode on an iPhone SE |
| [`phase9.1/rollback/`](../screenshots/phase9.1/rollback/) | The rollback check in section 10 |
| [`dark/`](../screenshots/dark/), [`light/`](../screenshots/light/), [`android/`](../screenshots/android/), [`tablet/`](../screenshots/tablet/), [`desktop/`](../screenshots/desktop/) | The full screenshot set, refreshed from the 1.3.0 build (index in [`../screenshots/README.md`](../screenshots/README.md)) |

## 13. Remaining limitations

1. **No physical-device testing.** Nothing in this phase ran on a real iPhone, Android phone,
   tablet or computer, and no WebKit/Safari engine is available here. These need checking on the
   iPhone, in the installed Home Screen app and in Safari:
   - the black band under the tab bar and under the onboarding buttons is gone (the fix is
     emulated only, because headless Chromium does not reproduce iOS's standalone viewport);
   - the bottom padding above the home indicator looks right, and nothing hides under the
     status bar or the tab bar, in portrait and landscape;
   - the solid tab bar, a chosen look and a custom accent survive closing and reopening the app;
   - text fields: tapping anywhere in the box focuses it, and the keyboard does not zoom;
   - choosing a profile picture from Photos, and that it is still there after a restart;
   - data is still there after a few days without opening the app (Safari storage rules).
   The in-app checklist (Profile › Check this device) lists the same checks.
2. **Toasts during a workout** (for example "Set removed · Undo") can sit over set rows for their
   4 seconds; the audit counts these as "toast over controls". Unchanged from 1.2.0.
3. **Friends server default colour.** The optional Friends database schema still defaults a
   profile colour to lime when a client sends none. The app always sends a colour (blue for new
   profiles), so this only matters for rows written by something else. Changing it needs a
   migration in the owner's own Supabase project, which was not run (no credentials used).
4. **Lint is not run.** The project has no ESLint configuration (`npx expo lint` would create
   one); typecheck and unit tests run instead.
5. **Nutrition numbers are estimates.** Activity multipliers are conventional, not validated
   for a given person; the detailed method's parts are population averages; the weekly check-in
   uses rolling 7- and 14-day windows rather than the chosen week start. The nutrition document
   lists every assumption that is Forge's own.
6. **Progression is not built.** Levels and attributes are deliberately absent until they can be
   based on real measurements; Home shows nothing in their place.
7. **Native apps were not built or run.** Only the web app (PWA) is deployed. The native code
   paths (profile picture file storage, health connections) compile and are unit-tested but were
   not run on iOS or Android.
8. **Notices on Home.** For existing users, "What's new", "Review your targets" and the backup
   reminder sit above the widgets until dismissed, so Home can need a short scroll at first.
9. **Deliberate truncation.** Long exercise lists and muscle lists in rows end with "…" on narrow
   phones; the full text is on the detail screen and in the screen-reader label.
10. **Scroll lengths** in section 2 use the demo data; real lengths depend on what is logged.

## 14. Deployment

Deployed on 8 December 2026 the same way as 1.2.0:

1. `main` fast-forwarded to `64c3751` (from `2832c84`, the 1.2.0 release).
2. GitHub's automatic "pages build and deployment" run for that push was **cancelled** by the
   Pages guard before it published, so raw source never reached the site.
3. "Deploy site + Forge to GitHub Pages" dispatched on `main`: build, deploy and its own verify
   job all succeeded.
4. Live: https://ferrebeejayden.github.io/forge/ serves **1.3.0, build
   `20261208.170305-64c3751`** (`version.json`, the page's build stamp and the service worker
   agree).

Checks against the live site afterwards (`e2e/prod.cjs` and `e2e/upgrade.cjs`; Chromium with
iPhone 13 and Pixel 7 emulation through this environment's proxy, **not physical phones**):

| Run | Result |
|---|---|
| The two phone profiles saved on 1.2.0 (a workout with 2 sets, a food entry and 16 oz of water) reopened after the deploy: "Update ready" offered, Restart, data checked | **18 of 18 passed**: same workout, sets, food and water; "What's new in Forge 1.3.0" shown once; Profile shows 1.3.0 |
| The 1.2.0 profile with the Light theme and a rearranged Home (Habits first, workout card hidden) | **5 of 5 passed**: update offered and applied; background and lime accent unchanged; Habits-first Home kept; 20 workouts, 290 sets, 142 food entries, 223 water logs, 40 weigh-ins and 4 workouts saved, all still there |
| Fresh visitor on the new version, both profiles | **42 of 42 passed**: app shell, manifest, service worker files match their hashes, no source or docs published, portfolio page byte-identical, onboarding to Home (Nutrition shows 0 of 2,700 kcal), deep links, a workout with the rest timer, bundled food search, an Open Food Facts barcode lookup, offline use of all five tabs; Welcome visible in 1,468 ms (iPhone) and 1,303 ms (Pixel) on a cold cache |

**Rollback**, if 1.3.0 has to be withdrawn: dispatch the same workflow with `ref` = the 1.2.0
commit `2832c84` (docs/12-RELEASES-AND-ROLLBACK.md). Section 10 shows 1.2.0 opening data that
1.3.0 has migrated.

**Still to do on the phone** (section 13): install from Safari and run Profile › Check this
device, especially "Edges of the installed app".
