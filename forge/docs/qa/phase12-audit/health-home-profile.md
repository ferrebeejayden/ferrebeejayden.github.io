# Forge 1.5.1 audit: Health, Home, Profile and progression, games, integrations, onboarding

Scope: (A) Health tab and its pages, (B) Home and widget editing, (C) Profile, progression, achievements and avatar, (D) the rest-time games, (E) native health integrations, PWA limits and reminders, (F) onboarding and the tour.
Method: I read the source and drove the built 1.5.1 PWA (`p12/dist-151`, base `/forge/`) in headless Chromium with an iPhone 13 profile (390×844) and a 1280×800 desktop window. Time zone was Europe/London, and the clock was fixed with `page.clock.install` for the sleep and DST checks.
Profiles: three fresh onboardings (casual health, fat loss, bodybuilder) and the seeded long-term user from `e2e/seed.cjs`.
- Scripts are in `$OUT/scripts/` (`a-onboard.cjs`, `b-health.cjs`, `c-sleep.cjs`, `d-home.cjs`, `e-profile.cjs`, `f-avatar.cjs`). The XP output is in `$OUT/e-profile.log`.
- Screenshots are in `$OUT/shots/`.
- `$OUT` = `<scratch>/p12/audit/health-home-profile`.

All results come from Chromium emulation. Nothing here was checked on a physical phone. The repository was not modified.

---

## 1. Prioritised issues

| ID | Sev | Screen | Evidence | Root cause (file:line) | Suggested fix | Effort |
|---|---|---|---|---|---|---|
| HH-1 | P0 | Water (Health › Water, Health tab, Home water widget) | The daily water goal cannot be changed anywhere. Every user sees "of 2.5 L goal" and "Line = daily goal (2.5 L)", or "of 85 oz goal" after switching to oz (`shots/b-water-ml.png`, `b-water-oz.png`). The screen subtitle reads "Drinks, goal and electrolytes", and searching the page found no goal control. In the same view the Note says "Needs vary with heat, activity and body size". This is a one-size target the user cannot change. | Defaults only: `src/db/migrations.ts:86` (2957 ml) and `src/features/profile/locale.ts:119` (2500 ml / 2957 ml). Only `src/features/onboarding/save.ts:101` ever writes `water_goal_ml`, and only when the fluid unit changes. No screen calls `updatePreferences({ water_goal_ml })`. Sleep (`src/app/health/sleep.tsx:132`) and steps (`src/app/health/activity.tsx:149`) do have goal steppers. | Add a "Daily goal" stepper or field on the Water screen, like the Sleep goal card. Allow "No goal", which hides the ring and progress bars. Describe the default as a starting point, not a recommendation. | S |
| HH-2 | P0 | Progression (status window, Level screen, achievements) | XP is recalculated over the whole history from the current sleep and step goals. On the seeded user (baseline 472/850 XP at Level 9): sleep goal 8 h→4 h gives **688 XP (+216)**; 4 h→10 h gives **352 XP (−120)**; step goal 9,000→1,000 gives **557 XP (+85)** (`e-profile.log`, lines 1–7). So lowering a goal, even to an unhealthy 4 h of sleep, pays out XP for past days, and raising it takes earned XP away. "30 nights of good sleep" also depends on the goal. This contradicts docs/13 ("Nothing rewards unhealthy behaviour", "editing … only changes the inputs"). | `src/core/progression/engine.ts:541-565` compares every past day with the *current* `stepGoal` and `sleepGoalMin` (`src/db/repos/progression.ts:99-100`). The steppers accept a 4 h sleep goal (`sleep.tsx:132`, min 240) and a 1,000-step goal (`activity.tsx:149`). | Keep goal history (effective-from dates) and score each day against the goal in force that day. Alternatively, score sleep XP against a fixed healthy floor such as ≥ 7 h − grace, whatever the goal. Add an engine test that changing a goal never changes past XP. | M |
| HH-3 | P0 | Notifications, Habits, Supplements, Sleep, Recovery, Connections (PWA) | **Notifications:** the page says "The web app can’t schedule reminders *while it’s closed*. Your choices … are used by the iOS and Android apps" (`e-settings-notifications-dark.png`). In fact the PWA never fires any reminder, open or closed: every scheduling call returns early on web. Workout reminders, weekly check-in and supplement reminders still show as on by default. **Habits:** the Habits screen says "Reminders are local notifications on this device and respect your quiet hours", which is false in the PWA. **Native-app wording:** several places refer to "the iPhone or Android app" or "the iOS and Android apps" as if users could install one, but the README says users get the PWA "without an app store". | `src/services/notifications.ts:8-14,31-33,45-46` (no-ops on web); `src/app/settings/notifications.tsx:50`; `src/app/health/habits.tsx:130`; `src/features/health/reminders.ts:61`; `HabitParts.tsx:170`; `SupplementParts.tsx:150`; `src/app/health/sleep.tsx:192`; `src/core/health/readiness.ts:164`; `src/app/health/connections.tsx:74`; `DEFAULT_NOTIFICATIONS` at `src/db/repos/settings.ts:244-256`. | Web copy: "Reminders can’t be sent by the web app. The rest-timer alert works while Forge is open." Turn reminder switches off or disable them on web, and mark them "Not available in the web app". Make the Habits note platform-aware. Replace "the iPhone/Android app" with "a native build (not available yet)" until a store app exists. | S |
| HH-4 | P1 | Sleep (History, averages) | I logged a second night that overlaps the first (00:15–07:00 on top of 23:30–06:45). Save succeeded with no warning, but the entry **never appears** in History, so it cannot be seen, edited or deleted. History showed only "Wed, Dec 16 · 11:30 PM – 6:45 AM" (`c-sleep-dark-full.png`, `c-sleep.cjs` output). | `effectiveSleep` (`src/db/repos/health/sleep.ts:112-117`) runs `dedupeIntervals` (`src/core/health/dedupe.ts:46-55`) even between two *manual* records. The History list uses those filtered records (`src/app/health/sleep.tsx:36,165`). | In History, list every record and mark overlapping ones "Not counted (overlaps …)". Remove duplicates only between different sources, or warn in the sheet before saving ("This overlaps your 23:30–06:45 night: replace it?"). | S |
| HH-5 | P1 | Home (new users) | Three onboardings with different goals (General health, Fat loss, Muscle building) all produced the same Home: an empty status window, then steps, sleep, water and weight (`ob-casual-07-home.png`, `ob-fatloss-07-home.png`, `ob-bodybuilder-07-home.png`). The fat-loss user gets no nutrition or weight-trend widget. The bodybuilder gets no today’s workout, strength or protein widget. | `DEFAULT_DASHBOARD` (`src/db/repos/settings.ts:113-136`) is the same for everyone. Onboarding (`src/features/onboarding/save.ts`) never writes `dashboard`. `withTodayWorkout` (`src/features/home/layout.ts:79`) runs only when a plan is activated. | Map the primary goal to a starting layout: fat loss → nutrition + weight trend; muscle or strength → today’s workout + recent records + calories & macros; general health → steps, sleep, water. Apply it only when Home is still the untouched default, which `isDefaultLayout` already checks. Add a preset for each in Layouts. | S |
| HH-6 | P1 | Onboarding | Sex, age, height and current weight are **required** (Continue stays disabled on an empty Body step: `ob-*-03-body-empty.png`). Training sessions, work type and steps are also required. A casual user who only wants steps, sleep and water must do all of it, and their weight is logged as a measurement. Only Appearance can be skipped. The Welcome screen mentions training, nutrition targets and offline use, but not health tracking, character progression or that Forge is free (`ob-casual-01-welcome.png`). The flow offers no guided setup for nutrition, Health, Home or character (the tour only ends with "Create your first plan"). | `canContinue` (`src/features/onboarding/form.ts:320-343`); `OPTIONAL_STEPS = ['Appearance']` (`form.ts:30`); the welcome rows are at `src/app/onboarding.tsx:186-191`. | Make Body and Activity skippable ("Set up nutrition later"), with nutrition targets left unset until filled in. Add two rows to the welcome: "Health in one place" and "Optional character progression". Add a line saying Forge is free. Add an optional "What do you want on Home?" step that uses the presets from HH-5. | M |
| HH-7 | P1 | Health tab | The Today card always shows steps, sleep, water and weight. Readiness is always the first row. No setting hides a metric or chooses which ones appear, unlike Home (`e-health-light.png`). A user who doesn’t weigh in still sees "Log weight", and "1 of 4 logged today" counts metrics they may not track. | `healthTiles` (`src/features/health/summary.ts:76-150`) always pushes the four core tiles. `src/app/(tabs)/health.tsx:83-118` renders them with no preference. `loggedTodayText` (`summary.ts:155`) hard-codes the four. | Add a `health_metrics` preference (visible and ordered) with an "Edit Health" sheet, reusing the Home catalogue pattern. Keep it separate from the Home widgets, and count only the metrics shown. | M |
| HH-8 | P1 | Progress photos | Photos live only in this browser’s IndexedDB. They are excluded from backups and sync, and there is **no export or download** (`e-body-photos-dark.png` copy: "never uploaded, synced or included in backups. Clearing this site’s data … removes them"). The copy is honest, but changing phones or clearing site data loses every photo, and the owner goal lists export. | `src/features/body/photoStore.web.ts:19-20`; `PORTABLE_TABLES` (`src/db/repos/backup.ts:26-27`). | Add "Export photos" (a zip of JPEGs plus a JSON of date, pose and notes) and "Import photos" in Body › Photos and Export & import. Keep photos out of the normal backup by default. | M |
| HH-9 | P2 | Status window (new user) | A brand-new user sees no Level 1. The status window reads "Log a workout to start your level … Nothing is shown until there is something real to show" (`ob-casual-07-home.png`, `b-level-new.png`). That stays true after logging 9,400 steps (`b-home-after-logging.png`). The wording points only at workouts, yet steps, sleep, habits and check-ins also earn XP: a confusing message for a casual user who chose "I don’t train yet". | `EMPTY_STATUS` and `hasProgress` (`src/features/progression/model.ts:28-37`); `StatusWidget.tsx:262-264`. | Show a clean "Level 1 · 0 / 50 XP", with "XP comes from workouts, steps and sleep goals, habits and check-ins" and links to the first actions. Keep it free of sample numbers. | S |
| HH-10 | P2 | Water | Quick-add offers two fixed sizes: 250/500 ml or 8/16 oz. There are no custom containers or bottle sizes, and the quick-add buttons can’t be edited. Undo works: +250, +500, toast Undo, "Undo last", +500 leaves 500 ml (`b-health.cjs` output, `b-water-toast.png`). | `quickAddMl` (`src/core/health/hydration.ts:20-23`); `WaterQuickAdd.tsx:76` (`.slice(0, 2)`). | Add a "My containers" list (name and size, e.g. "Bottle 750 ml") that drives the quick-add buttons, editable on the Water screen. | M |
| HH-11 | P2 | Measurements | "Log all" offers only waist, hips, chest, shoulders, neck, arm, forearm, thigh, calf and glutes. There is no custom field (`b-measure-sheet.png`). | `MEASUREMENT_KINDS` and `MEASUREMENT_LABELS` (`src/db/repos/body.ts:12-27`), a closed list. CSV import mirrors it (`src/core/health/importCsv.ts:16`). | Add user-defined measurement kinds (name, unit length/%/none, optional left/right) stored in a small table. Chart them like the built-ins. | M |
| HH-12 | P2 | Steps | History shows only a rolling "Daily average" over 7 or 30 days. There are no calendar-week or month averages and no walking-duration estimate. "≈ 211 kcal from walking" is shown, but not minutes (`b-steps.png`). Nothing explains how a logged walking cardio session relates to the step count. | `src/app/health/activity.tsx:121-137` (7/30 segmented only). Nothing in the code converts steps to minutes. | Add week, month and 90-day averages. Add "≈ 1 h 25 min of walking at ~100 steps/min (estimate)", with the step rate adjustable. Add a note: "Steps from a walk you also log as cardio are already in your step count." | S |
| HH-13 | P2 | Workouts (from readiness) | A readiness score under 40 automatically holds the suggested progression in every workout started that day: "Readiness is low today — hold last time’s numbers instead of adding". The user can’t turn this off. The owner goal says recovery never auto-changes workouts. | `currentBuildContext` and `readinessToday` (`src/features/workout/build.ts:317-329,150`); `src/core/training/progression.ts:301-302,389-450`. | Gate it behind a setting ("Let readiness hold progression", default off or ask). Otherwise show the hold as a suggestion the user accepts. | S |
| HH-14 | P2 | Sleep and time fields | The sleep sheet accepts both "23:30" and "1:30 pm". It always displays 12-hour times ("11:30 PM", `c-sleep.cjs`) even with the en-GB locale. Settings time fields (quiet hours, reminders) are 24-hour only ("Use 24-hour HH:MM"). There is no clock-format preference. | `formatClockMin` (`src/core/health/time.ts:21-26`); `formatClock` (`src/core/dates.ts:169-175`); `src/features/settings/TimeInput.tsx:13,28`. | Add a 12 h / 24 h preference, defaulting from the locale. Use it in both formatters and in `TimeInput`. | S |
| HH-15 | P2 | Reminders | There are no reminders for recovery check-ins, backups or plan changes. Water, weigh-in, steps, bedtime, meals, weekly check-in, photos, habits and supplements exist, but native builds only (see HH-3). | `NotificationPrefs` (`src/db/repos/settings.ts:223-243`). | Add "Daily check-in" and "Backup reminder (every N weeks)" to native. In the PWA, show an in-app "Due today" card on Home when the app opens, as the photos screen already does for photo schedules. | M |
| HH-16 | P2 | Import (Health) | Only CSV in particular layouts can be imported. Apple Health’s own export (export.zip / export.xml), the main user-exported file for iPhone owners, is not supported. Water and cardio can’t be imported. | `src/core/health/importCsv.ts:1-40`; `src/app/health/import.tsx`. | Add an Apple Health export.xml parser for steps, sleep, weight, resting HR and workouts, run in a worker, using the existing dedupe and source = "file". | L |
| HH-17 | P2 | Health (mobility) | Health has no mobility page or log. "Mobility" exists only as a progression attribute fed by mobility-category exercises (`e-level-dark.png`: "Mobility — Nothing counted yet"). | No mobility route under `src/app/health`. | Add a quick "Mobility / stretching session" log (minutes and areas), or point the Health list to mobility templates. Count it toward the Mobility attribute. | M |
| HH-18 | P3 | Sleep schedule | For a night split into 22:00–01:30 and 02:30–06:30, the "bedtime" is the longest segment’s (02:30). The average bedtime then reads 1:00 AM when both nights actually began at 22:00–23:30 (`c-sleep-dark-full.png`). | `sleepNights` takes `main` = longest record (`src/db/repos/health/sleep.ts:129`). | Use the earliest bedtime and latest wake among a night’s non-nap records. | S |
| HH-19 | P3 | Sleep sheet | "Time asleep" shows bed-to-wake time (time in bed). The note below admits it includes time awake. | `SleepSheet.tsx:107`. | Rename it "Time in bed", or subtract a typical sleep latency only if the user enters one. | S |
| HH-20 | P3 | Health tab, Home weight | A new user with one weigh-in sees "Trend 64 kg (est.)" built from a single reading (`ob-casual-07-home.png`). | `summary.ts:124-125`; the Home weight widget. | Hide the trend until about 5 weigh-ins exist ("Trend after a few weigh-ins"). | S |
| HH-21 | P3 | Rest games | The game screen keeps the rest timer and the workout, and never awards XP (e2e 24/24 passed). It shows only a truncated "Next: Bench Press (Barbell) · Set…" (`shots/games/390x844-03-snake.jpg`). Previous performance, cues, notes and recent PRs are reachable only by going back to the workout. | `GameRestBar.tsx:47,121-124`. | Add an "Up next" sheet to the game header: the next set’s target, last time’s numbers, one cue and recent PRs. | S |
| HH-22 | P3 | Connections, Profile | End-user copy speaks to developers: "a development or store build — not Expo Go", "the Simulator has limited Health data". The Profile row subtitle "Apple Health and Health Connect" appears in the PWA where neither works (`e-health-connections-dark.png`). | `src/app/health/connections.tsx:33-44,74`; `src/features/profile/settingsGroups.ts:77`. | On web, title the row "Import & connections" with the subtitle "Apple Health needs a native app (not available yet) · import files". Move the developer requirements to docs. | S |
| HH-23 | P3 | Home › Layouts | There are only two presets (Minimal, Detailed), described in text. There is no visual preview before "Use", although Undo exists (`d-iphone13-layouts.png`). | `LAYOUTS` (`src/features/home/layout.ts:105-124`); `EditSheets.tsx:135-160`. | Add goal presets (HH-5) and a small thumbnail or "Preview" that shows the grid before applying. | M |
| HH-24 | P3 | Recovery (light) | The soreness body map is very pale grey on white in light mode, so muscle outlines are hard to see (`e-health-recovery-light.png`). | Body-map colours in the light palette. | Raise the outline and fill contrast to at least 3:1 (non-text). | S |

---

## 2. What works well: keep

- **Home editing is solid on phone and desktop** (`d-home.cjs`, `d-*-edit*.png`, `d-desktop-home-custom.png`):
  - remove with an Undo toast;
  - Compact/Expanded size toggle;
  - an "Add widgets" catalogue;
  - "Move earlier/later" in the widget options, as a keyboard and screen-reader path;
  - pointer drag on the handle;
  - Layouts (Minimal/Detailed) with Undo, and "Restore default".
  The layout survived a reload exactly. A saved layout never gains new widgets on upgrade (`mergeDashboard`, `settings.ts:199-221`), and the 1.4 status window arrives hidden behind a dismissible notice.
- **Sleep maths is correct**:
  - overnight entries;
  - naps kept separate;
  - "future wake time" validation;
  - non-overlapping segments summed;
  - DST verified in the browser: 23:30→07:00 shows 6h 30m on 29 Mar 2026 and 8h 30m on 25 Oct 2026, matching real elapsed time.
  Bedtime consistency handles midnight wrap. Both 24-hour and am/pm input are accepted.
- **Water**: unit switching (2.5 L ↔ 85 oz), quick-add with an Undo toast plus "Undo last", any drink counted at face value, electrolytes optional, and the "Needs vary…" note.
- **Readiness**: transparent and modest. It shows component scores and "What went into it", gives no number until there is enough data ("Check in for an estimate"), marks confidence, and says it is not a medical assessment (`e-health-recovery-*.png`).
- **Progression design** (docs/13, engine):
  - XP is derived from logs, with no banking, so edit, restore or re-save can’t duplicate it;
  - daily and weekly caps;
  - rest days and recovery breaks don’t break streaks;
  - food, water, weight and games never count.
  The Level screen shows XP by source (week / 4 weeks / all time), per-attribute history, exercise ranks labelled "not strength standards", and achievements with "next to aim for" (`e-level-dark.png`, `e-attr-strength-*.png`). HH-2 is the exception.
- **Game features master switch**: one switch hides levels, XP, ranks, achievements, celebrations and games everywhere. Home loses the status window cleanly, and Level shows "Progression is switched off … nothing was deleted" (`e-home-gamification-off.png`).
- **Avatar**: an original, locally drawn cartoon builder with 12 skin tones, 21 hairstyles (including hijab and turban), facial hair, 6 builds, clothes, 16 extras, poses, backgrounds and Randomise. It never reads photos (`f-avatar-builder-full.png`, docs/15).
- **Rest games**: `e2e/games.cjs` on 1.5.1 passed **24/24** (`shots/games/games-e2e.json`):
  - the timer keeps counting while a game runs and while it is paused;
  - the workout draft and scroll position are kept;
  - "Rest over" never navigates by itself;
  - the switch removes the entry;
  - games never write the timer or give XP.
- **Honest PWA timer copy**: Workout settings says iPhone/iPad pause web apps and the alert comes on return, while the timer stays correct. `restAlert.ts` documents the limits accurately.
- **Connections** says plainly "Not available in the web app" and offers manual entry and CSV import with a source priority.
- **Existing users are never pushed back into onboarding** (`(tabs)/_layout.tsx:10` checks `onboarded_at`). The tour is seeded as done for existing users and can be replayed from Profile; the tour can be skipped.
- **Visual quality**: Health, Sleep, Home, Level and Notifications screens are clean and uncluttered in dark and light, with no console errors in any run.

---

## 3. Owner goals: status

| Goal | Status | Evidence / files |
|---|---|---|
| Health hub comprehensive but uncluttered | exists | `(tabs)/health.tsx`, `e-health-*.png` |
| Every metric optional; choose what shows on Health | **missing** | HH-7 (`summary.ts:76`) |
| Choose what shows on Home, independently | exists (Home only) | `features/home/*` |
| Steps: manual entry and corrections | exists | `health/activity.tsx` (save/clear per day) |
| Steps distinct from cardio, no duplicates | partial | no double counting in code, but no explanation (HH-12) |
| Steps: daily/weekly/monthly averages | partial | rolling 7/30-day only (HH-12) |
| Steps: custom goal | exists | `activity.tsx:149` (but see HH-2) |
| Steps: walking-duration estimate | missing | HH-12 |
| Water: custom target | **missing** | HH-1 |
| Water: bottle sizes, custom containers | missing | HH-10 |
| Water: quick-add, undo, oz and ml | exists | `WaterQuickAdd.tsx`, `b-water-*.png` |
| Water: no one-size target claims | **missing** | HH-1 |
| Sleep: bedtime/wake, overnight, 12 h input, naps, quality, goal | exists | `SleepSheet.tsx`, `c-sleep.cjs` |
| Sleep: 24-hour display | partial | HH-14 |
| Sleep: multiple periods | partial | non-overlapping only; overlaps vanish (HH-4); bedtime from longest segment (HH-18) |
| Sleep: consistency charts | exists | `sleep.tsx` (bedtime SD, 7/30-day bars) |
| Sleep: midnight, time-zone and DST correctness | exists | verified in the browser for both DST changes |
| Measurements: weight, waist, chest, hips, arms, thighs, calves, optional body fat | exists | `body.ts:14-27`, `body/index.tsx` |
| Measurements: custom fields | missing | HH-11 |
| Measurements: individual trends | exists | `body/measurements.tsx` (per site and side) |
| Measurements: no inferred body composition | exists | no Navy or other inference found |
| Recovery: transparent overview (sleep vs baseline, volume, soreness, RHR, energy) | exists | `core/health/readiness.ts`, `health/recovery.tsx` |
| Recovery: not medical; says when data is insufficient | exists | `readiness.ts` (gaps, `enough`) |
| Recovery: never auto-changes workouts | partial | HH-13 |
| Native: web vs native vs entitlements vs unsupported clearly separated | partial | Connections is honest about web; other copy implies a native app exists (HH-3, HH-22) |
| Native: manual/import alternatives from user-exported files | partial | CSV only (HH-16) |
| No false claim of Apple Health sync in the PWA | exists | `connections.tsx:69-74` |
| Timer accuracy in background/locked/reopened | exists | timestamp-based timer, `restAlert.ts`, `settings/training.tsx:117`; games e2e |
| No false claims about background notifications | **missing** | HH-3 |
| Home: add/remove/reorder/resize, compact/expanded, reset | exists | `HomeEditor.tsx`, `layout.ts`; verified on phone and desktop |
| Home: presets | partial | 2 presets |
| Home: preview | partial | text only (HH-23) |
| Home: intuitive on mobile and desktop | exists | `d-*.png` |
| Home: layouts survive upgrades with no unwanted widgets | exists | `mergeDashboard`, `tests/homeDashboard.test.ts` |
| Home: goal-based defaults | **missing** | HH-5 |
| Character: status window, level, XP, recent XP, attribute history, ranks, achievements, milestones | exists | `progress/level.tsx`, `progress/attribute/[key].tsx`, `e-level-*.png` |
| Character: manhwa-inspired look | partial | the System look exists; default Graphite is a clean card |
| Character: clear Level 1 starting state | missing | HH-9 |
| Character: gameplay attributes distinct from measured ability | exists | ranks and attributes copy, docs/13 |
| Character: no rewards for unsafe behaviour | partial | HH-2 |
| Character: rest days don't break streaks | exists | docs/13 §1.4, engine |
| Character: no duplicate XP on edit/restore/re-save | partial | log-derived XP, but goal edits rewrite history (HH-2) |
| Character: gamification can be disabled entirely | exists | `core/progression/prefs.ts`, `e-home-gamification-off.png` |
| Avatar: hair, colours, skin, face, facial hair, clothing, backgrounds, accessories, body style | exists | `features/avatar/*`, docs/15 |
| Avatar: no inference from photos | exists | `avatarPhoto.ts` |
| Photos: front/side/back, date, notes, compare, side-by-side, local, delete, private | exists | `body/photos.tsx`, `photo-session.tsx`, `photo-compare.tsx` |
| Photos: export | missing | HH-8 |
| Games: optional, quick, keep timer and workout, never XP, no pressure | exists | games e2e 24/24, `games/gate.ts` |
| Games: useful alternatives during rest | partial | HH-21 |
| Onboarding: welcome says what's different | partial | HH-6 (no health, character or "free") |
| Onboarding: short, no repeated questions | partial | 5 steps, mostly required (HH-6) |
| Onboarding: optional guided setup (plan, nutrition, health, Home, character) | partial | plan only, via the tour's last step |
| Onboarding and tutorial: skippable and replayable | partial | tour skippable and replayable, "Redo setup" exists; onboarding itself can't be skipped |
| Existing users never forced through onboarding after updates | exists | `(tabs)/_layout.tsx:10`, `tutorial/state.ts:36` |
| Reminders: workouts, meals, water, sleep | exists (native) | `settings/notifications.tsx` |
| Reminders: check-ins, backups, plan changes | missing | HH-15 |
| Reminders: timing, quiet hours | exists | `settings/notifications.tsx` |
| Reminders: honest about the PWA | **missing** | HH-3 |

---

## 4. Relevant existing tests

Unit tests (Vitest, `tests/`):
- **Health:** `health.test.ts`, `healthData.test.ts`, `healthLogic.test.ts`, `healthRepo.test.ts`, `healthSync.test.ts`, `redesignHelpers.test.ts` (health tiles and colours), `summary.test.ts`, `summaryDb.test.ts`, `bodyRepo.test.ts`.
- **Home:** `homeDashboard.test.ts` (merge and upgrade, layouts), `homeGrid.test.ts`, `homeStatus.test.ts`, `homeProgression.test.ts`, `homeEquipment.test.ts`, `trainingDashboard.test.ts`.
- **Progression:** `progressionEngine.test.ts` (59 cases; steps and sleep XP at lines 526-543 use a fixed goal and never test a goal change), `progressionRules.test.ts`, `progressionScreens.test.ts`, `progressionUi.test.ts`, `progressionDb.test.ts`, `progressionBreaks.test.ts`, `progressionMigration.test.ts`, `progressionCompletion.test.ts`, `gameFeatures.test.ts`, `loggingProgression.test.ts`.
- **Avatar and photos:** `avatar.test.ts`, `avatarFigure.test.ts`, `avatarPreview.gen.test.ts`, `photoCompare.test.ts`, `photoSchedule.test.ts`.
- **Games:** `games.test.ts` (40).
- **Onboarding and tutorial:** `onboarding.test.ts` (33), `tutorial.test.ts` (32).

Browser scripts (`e2e/`): `games.cjs` (rerun on 1.5.1, 24/24), `dashboard-shots.cjs`, `status-shots.cjs`, `onboarding-shots.cjs`, `avatar-shots.cjs`, `progression-social-shots.cjs`, `journeys.cjs`, `usability-journeys.cjs`, `upgrade.cjs`.

Gaps that would catch the findings above:
1. No test that changing the sleep or step goal leaves past XP unchanged (HH-2).
2. No test that a manual sleep entry overlapping another manual entry stays visible (HH-4).
3. No test that the water goal can be changed (HH-1).
4. No test of web reminder copy (HH-3).
