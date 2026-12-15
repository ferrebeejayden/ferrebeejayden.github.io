# Screenshots

**Chromium mobile emulation, not physical devices.** Taken with Playwright 1.63 by `e2e/ui-audit.cjs` from the exported web build (`scripts/build-pwa.mjs --base /forge`, built with `EXPO_PUBLIC_SOCIAL_STUB=1` so Friends shows its demo world), with the demo backup restored through Settings › Export & import. Real iPhone and Android rendering (fonts, keyboard, notch, home indicator, blur) can differ; see [`../qa/ui-review.md`](../qa/ui-review.md) for what still needs a device.

- `dark/` and `light/`: iPhone 13 / 14 size, 390 × 844 CSS px at 2× (780 × 1688 JPEG), dark and light mode (`prefers-color-scheme`).
- `android/`: the tightest layouts at 360 × 800 CSS px at 2× (small Android phones), `-dark` and `-light`.
- `tablet/` and `desktop/`: 820 × 1180 and 1280 × 800 CSS px at 1×, dark and light. These use the tablet rail and the desktop sidebar, with layouts built for the wider screen rather than a stretched phone layout.
- **1.4.0 (Phase 10)**: everything under `phase10/` is 2× JPEG at 390 × 844 (`-390`, iPhone 13) and 412 × 915 (`-412`, Pixel 7) CSS px, from 1.4.0 test builds; the report is [`../qa/phase10.md`](../qa/phase10.md), section 8.
- `phase10/tabs/`: all five tabs in the System look (`system-home`, `-training`, `-nutrition`, `-health`, `-profile`), from `e2e/ui-audit.cjs --look hud --themes system` (hud is the System look's id) on the stand-in Friends build `20261208.213111-6965f29` with the demo backup.
- `phase10/system/`: the System look's Home, Training, Appearance, Style options, onboarding look step and level-up card (also with reduced motion), next to Graphite and Light (`e2e/system-look.cjs`).
- `phase10/status/`: the status window compact and expanded, the progression screen, an attribute's details, the mastery card, every progression widget, the Home editor groups, empty states, the notice for arranged Homes and everything switched off, in System and Graphite (`e2e/status-shots.cjs`).
- `phase10/completion/` and `phase10/achievements/`: the workout summary with progression, the level-up card, reduced motion, the share card, the record marker during a workout, and the achievement collection, pinned badges, a badge's details and its share card, in System and Graphite (`e2e/completion-shots.cjs`).
- `phase10/games/`: each game while resting, paused, the rest-over state and the workout afterwards (`e2e/games.cjs`; `games-e2e.json` is that run's report).
- `phase10/education/` and `phase10/muscles/`: exercise demonstrations, setup and steps, video links, the library filters and the muscle map, at 390 × 844 (`-iphone13`) and 412 × 915 (`-pixel7`) CSS px at 2×, dark mode. Taken by `e2e/education-shots.cjs`. The two video links in them are placeholders (a YouTube address with a dummy id, and an example.com page); see [`../14-EXERCISE-EDUCATION.md`](../14-EXERCISE-EDUCATION.md).
- `phase10/avatar/` and `phase10/photos/`: the custom avatar builder, sample avatars, the avatar in place, and progress photo sessions, timeline, schedule and comparison at 390 × 844 and 412 × 915 CSS px at 2× (`e2e/avatar-shots.cjs`; the "photos" are drawn mannequins). See [`../15-AVATAR.md`](../15-AVATAR.md), section 6.
- **1.5.0 (Phase 11)**: everything under `phase11/` is Chromium emulation from 1.5.0 test builds, PNG at 2× (iPhone 13, 390 × 844 CSS px, unless the name says `se`, `tablet` or `desktop`), dark unless the name says `light`; the report is [`../qa/phase11.md`](../qa/phase11.md), section 13. `-full` files are the whole scrolled screen.
  - `onboarding-*` and `tutorial-*`: the six setup screens and the seven tour steps on iPhone SE, iPhone 13, tablet and desktop (`e2e/onboarding-shots.cjs`).
  - `builder-rec-*` and `builder-pre-*`: the plan builder's "Recommended for me" path (week, goal, equipment, focus muscles, volume, split cards, workouts, review) and the premade path (choose a plan, days, versions, review), phone and desktop (`e2e/builder-shots.cjs`).
  - `library-*`: the premade library, a plan, a Push version and an active-recovery session.
  - `exercises-*`: the guide, facts, alternatives with reasons, the picker's tiers, filters including hidden exercises, gym equipment and the swap sheet (`e2e/exercises-shots.cjs`).
  - `schedule-*`: plans list, a plan, the day sheet, the week editor, two sessions on a day, a rotation, a missed workout.
  - `workout-*`: a suggestion before and after "Use", the swap choice, a swapped exercise, timed and rep sets (`e2e/workout-shots.cjs`).
  - `analytics-*`: coach cards, exercise charts (with a machine change flagged), the muscle map over 12 weeks, under-trained muscles, consistency, workout length, strength, and game features off (`e2e/analytics-shots.cjs`).
  - `dashboard-*`: the Training dashboard with no plan, planned, rest, recovery, missed, rescheduled, two sessions and strength progress with game features on and off, on phone, tablet, desktop and in the System look (`e2e/dashboard-shots.cjs`).
  - `journeys/`: six JPEGs from the Phase 11 journeys (`e2e/training-journeys.cjs`).
  - `before-*` (1.4.0) and `after-*` (1.5.0): the same training screens on both versions (`e2e/training-shots.cjs`); `compare/` puts them side by side.
- **1.5.1 (Phase 11.1)**: everything under `phase11.1/` is Chromium emulation, iPhone 13 at 2× unless the name says `desktop`, `tablet` or `phone`; `before-` is 1.5.0 and `after-` is a 1.5.1 test build taken while that area was built, so a few numbers differ slightly from the released build (the report, [`../qa/phase11.1.md`](../qa/phase11.1.md), section 10, has the final figures).
  - `activation/`: the draft bug on 1.5.0 (the review, "Saved as draft", Training with "No workout planned", Home) and 1.5.1 after Activate (the card, Training with the week, the next day, Home).
  - `B/`: the beginner 3-day review, the Style step with the two-hard-sets preset, the focus step and Settings › Training preferences.
  - `C/`: specific equipment, a workout at home, comparing versions on desktop and phone, the plan preview and switching a version.
  - `D/`: an exercise illustration in dark and light, the switch back to the drawing, the drawing-only case, the credits and the offline fallback.
  - `E/`: resting with last time, machine setup, before and after a mid-workout reload, a machine at another gym.
  - `visual/`: the tablet welcome, the selected unit, the sidebar's current page and the tour's status and strength steps.
- `phase9.1/`: before (1.2.0) and after (1.3.0) side by side, plus the Home editor, Appearance, onboarding, tab lengths and the rollback check (see [`../qa/phase9.1.md`](../qa/phase9.1.md), section 12).
- `phase9/`: before (1.1.0) and after (1.2.0) side by side, dark mode.
- `phase10/social/`: progression on Friends (privacy switches, a friend's profile, compare, leaderboards, progress challenges, no server configured), from a stub test build with fixture progression; see its [README](phase10/social/README.md).
- iPhone 13 shots emulate the status bar and home indicator as 47 / 34 px safe-area insets (the bands themselves are not drawn); the 360 × 800 shots have none, as in Android Chrome.

Refresh:

```sh
EXPO_PUBLIC_SOCIAL_STUB=1 node scripts/build-pwa.mjs --base /forge --out dist
# Playwright is not a project dependency: this uses a global install
NODE_PATH=$(npm root -g) node e2e/ui-audit.cjs dist /tmp/forge-shots --base /forge/ --viewports iphone13,small --dpr 2 --jpeg 80 --shots docs/screenshots --shots-only
```

Build `20261208.163454-73f4eb3` (1.3.0) for the phone shots; tablet and desktop from the released commit `64c3751` (the same screens plus the logo in the sidebar). New installs start on the Graphite look; the demo backup keeps Match device, so light mode uses Light.

## iPhone 13 (390 × 844)

| #   | Screen              | Shows                                                                  | Dark                                    | Light                                     |
| --- | ------------------- | ---------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------- |
| 01 | Home | Picture, greeting, Edit Home; steps, sleep, water (with a + button) and weight | [dark](dark/01-home.jpg) | [light](light/01-home.jpg) |
| 01a | Home widgets | Add, remove, move and resize widgets, Layouts, Restore default | [dark](dark/01a-home-customize.jpg) | [light](light/01a-home-customize.jpg) |
| 02 | Training | Today's workout; Freestyle, Build a workout, Build a plan; This week; My workouts; Library | [dark](dark/02-training.jpg) | [light](light/02-training.jpg) |
| 03 | Active workout | Set rows, the planned sets ("Plan"), coach hint, current-set dock | [dark](dark/03-workout.jpg) | [light](light/03-workout.jpg) |
| 04  | Rest timer          | Rest panel with undo, ±30 s, skip and one-tap RIR                      | [dark](dark/04-workout-rest-timer.jpg)  | [light](light/04-workout-rest-timer.jpg)  |
| 05  | Set options         | Set type, RIR, notes and per-side logging sheet                        | [dark](dark/05-workout-set-options.jpg) | [light](light/05-workout-set-options.jpg) |
| 06  | Exercise picker     | Search, filters and the Add bar                                        | [dark](dark/06-exercise-picker.jpg)     | [light](light/06-exercise-picker.jpg)     |
| 07  | Finish workout      | Finish sheet                                                           | [dark](dark/07-workout-finish.jpg)      | [light](light/07-workout-finish.jpg)      |
| 08 | Workout summary | Rating, records, muscle map, comparison, save options | [dark](dark/08-workout-summary.jpg) | [light](light/08-workout-summary.jpg) |
| 09 | Workout builder | Build a workout: per-set weight, reps and effort, warm-ups, rest | [dark](dark/09-template.jpg) | [light](light/09-template.jpg) |
| 10 | Training plan | Plan status, week strip, days and plan details | [dark](dark/10-program.jpg) | [light](light/10-program.jpg) |
| 10a | Training plans | 17 premade plans with filters, plus Custom | [dark](dark/10a-plans.jpg) | [light](light/10a-plans.jpg) |
| 10b | Plan detail | A premade plan's week, workouts and weekly sets | [dark](dark/10b-plan-detail.jpg) | [light](light/10b-plan-detail.jpg) |
| 10c | Premade workout | Exercises, sets and rep ranges before saving | [dark](dark/10c-plan-session.jpg) | [light](light/10c-plan-session.jpg) |
| 10d | Plan builder | Guided "Build a training plan" | [dark](dark/10d-plan-build.jpg) | [light](light/10d-plan-build.jpg) |
| 11 | Workout history | Search, filters, month groups | [dark](dark/11-history.jpg) | [light](light/11-history.jpg) |
| 12  | History detail      | A logged workout                                                       | [dark](dark/12-history-detail.jpg)      | [light](light/12-history-detail.jpg)      |
| 13 | Exercise library | Pictograms, scopes (Favourites, Recent, My gym), muscle chips | [dark](dark/13-exercise-library.jpg) | [light](light/13-exercise-library.jpg) |
| 14 | Exercise detail | Muscle map, steps, cues, alternatives | [dark](dark/14-exercise-detail.jpg) | [light](light/14-exercise-detail.jpg) |
| 15  | Create exercise     | Custom exercise form                                                   | [dark](dark/15-exercise-create.jpg)     | [light](light/15-exercise-create.jpg)     |
| 16  | Progress            | Period filter, coach, stat tiles, charts                               | [dark](dark/16-progress.jpg)            | [light](light/16-progress.jpg)            |
| 17  | Progress filter     | Filter sheet                                                           | [dark](dark/17-progress-filter.jpg)     | [light](light/17-progress-filter.jpg)     |
| 18  | Coach               | Training suggestions                                                   | [dark](dark/18-coach.jpg)               | [light](light/18-coach.jpg)               |
| 19  | Reports             | Weekly report                                                          | [dark](dark/19-report.jpg)              | [light](light/19-report.jpg)              |
| 20 | Nutrition | Eaten vs target and macros, check-in prompt, action bar, one Food diary | [dark](dark/20-nutrition-day.jpg) | [light](light/20-nutrition-day.jpg) |
| 21  | Food search         | Search results with serving and macros                                 | [dark](dark/21-food-search.jpg)         | [light](light/21-food-search.jpg)         |
| 22  | Food detail         | Serving chips and nutrients                                            | [dark](dark/22-food-detail.jpg)         | [light](light/22-food-detail.jpg)         |
| 23  | Barcode             | Camera permission prompt and typed barcode (no camera in emulation)    | [dark](dark/23-barcode.jpg)             | [light](light/23-barcode.jpg)             |
| 24  | Recipes             | Recipe list                                                            | [dark](dark/24-recipes.jpg)             | [light](light/24-recipes.jpg)             |
| 25  | Recipe              | Recipe with ingredients                                                | [dark](dark/25-recipe.jpg)              | [light](light/25-recipe.jpg)              |
| 26  | Meal plan           | Week plan                                                              | [dark](dark/26-meal-plan.jpg)           | [light](light/26-meal-plan.jpg)           |
| 27  | Grocery list        | From the meal plan                                                     | [dark](dark/27-grocery.jpg)             | [light](light/27-grocery.jpg)             |
| 28  | Nutrition insights  | Trends and averages                                                    | [dark](dark/28-nutrition-insights.jpg)  | [light](light/28-nutrition-insights.jpg)  |
| 29  | Weekly check-in     | Intake vs weight trend                                                 | [dark](dark/29-weekly-checkin.jpg)      | [light](light/29-weekly-checkin.jpg)      |
| 29a | Nutrition targets | Maintenance range and method, target options with weekly change, macros, safety notes | [dark](dark/29a-nutrition-targets.jpg) | [light](light/29a-nutrition-targets.jpg) |
| 30 | Health | Today list (readiness, steps, sleep, water, weight), habits, supplements, More health | [dark](dark/30-health.jpg) | [light](light/30-health.jpg) |
| 31  | Body weight         | Trend chart and weigh-ins                                              | [dark](dark/31-weight.jpg)              | [light](light/31-weight.jpg)              |
| 32  | Measurements        | Body measurements                                                      | [dark](dark/32-measurements.jpg)        | [light](light/32-measurements.jpg)        |
| 33  | Progress photos     | Photo list                                                             | [dark](dark/33-photos.jpg)              | [light](light/33-photos.jpg)              |
| 34  | Sleep               | Sleep log                                                              | [dark](dark/34-sleep.jpg)               | [light](light/34-sleep.jpg)               |
| 35  | Water               | Water log with quick add                                               | [dark](dark/35-water.jpg)               | [light](light/35-water.jpg)               |
| 36  | Steps               | Activity                                                               | [dark](dark/36-steps.jpg)               | [light](light/36-steps.jpg)               |
| 37  | Cardio              | Cardio history                                                         | [dark](dark/37-cardio.jpg)              | [light](light/37-cardio.jpg)              |
| 38  | Supplements         | Supplement checklist                                                   | [dark](dark/38-supplements.jpg)         | [light](light/38-supplements.jpg)         |
| 38b | Habits              | Habit tracker                                                          | [dark](dark/38b-habits.jpg)             | [light](light/38b-habits.jpg)             |
| 39  | Recovery            | Recovery check-in                                                      | [dark](dark/39-recovery.jpg)            | [light](light/39-recovery.jpg)            |
| 40  | Health connections  | Apple Health / Health Connect / imports                                | [dark](dark/40-health-connections.jpg)  | [light](light/40-health-connections.jpg)  |
| 41  | Friends feed        | Activity feed (demo world)                                             | [dark](dark/41-friends-feed.jpg)        | [light](light/41-friends-feed.jpg)        |
| 41a | Friends setup       | Profile setup with the avatar colour radio group                       | [dark](dark/41a-friends-setup.jpg)      | [light](light/41a-friends-setup.jpg)      |
| 42  | Invite              | Invite a friend                                                        | [dark](dark/42-friends-invite.jpg)      | [light](light/42-friends-invite.jpg)      |
| 43 | Share | Share a workout with a friend | [dark](dark/43-friends-share.jpg) | [light](light/43-friends-share.jpg) |
| 43b | Friends settings    | Privacy and sharing                                                    | [dark](dark/43b-friends-settings.jpg)   | [light](light/43b-friends-settings.jpg)   |
| 44  | Assistant           | Unavailable state without the AI server                                | [dark](dark/44-assistant.jpg)           | [light](light/44-assistant.jpg)           |
| 45  | Gym                 | Gym equipment and machines                                             | [dark](dark/45-gym-equipment.jpg)       | [light](light/45-gym-equipment.jpg)       |
| 50 | Profile | Picture, name, logged stats; You, Preferences, Data & privacy, Help & about | [dark](dark/50-profile.jpg) | [light](light/50-profile.jpg) |
| 51 | Goals | Up to three goals with one primary, target weight, date and pace | [dark](dark/51-settings-goals.jpg) | [light](light/51-settings-goals.jpg) |
| 51a | Training preferences | Style, experience, sets, reps, days, equipment, priorities | [dark](dark/51a-settings-training-prefs.jpg) | [light](light/51a-settings-training-prefs.jpg) |
| 52 | Appearance | Eleven looks as live previews, Custom, mode, layout, text, motion, navigation, widgets | [dark](dark/52-settings-appearance.jpg) | [light](light/52-settings-appearance.jpg) |
| 53  | Training settings   | Units, rest timer, progression                                         | [dark](dark/53-settings-training.jpg)   | [light](light/53-settings-training.jpg)   |
| 54  | Install & offline   | PWA install and offline status                                         | [dark](dark/54-install-offline.jpg)     | [light](light/54-install-offline.jpg)     |
| 59 | Onboarding | Welcome: logo, feature rows, privacy line, Get started | [dark](dark/59-onboarding.jpg) | [light](light/59-onboarding.jpg) |
| 60  | Home (empty)        | Fresh profile                                                          | [dark](dark/60-empty-home.jpg)          | [light](light/60-empty-home.jpg)          |
| 61 | Training (empty) | Fresh profile: start options, quick actions, training plan prompt | [dark](dark/61-empty-training.jpg) | [light](light/61-empty-training.jpg) |
| 62  | Nutrition (empty)   | Fresh profile                                                          | [dark](dark/62-empty-nutrition.jpg)     | [light](light/62-empty-nutrition.jpg)     |
| 63 | Workout history (empty) | Empty state | [dark](dark/63-empty-history.jpg) | [light](light/63-empty-history.jpg) |
| 64  | Progress (empty)    | "No workouts yet" empty state                                          | [dark](dark/64-empty-progress.jpg)      | [light](light/64-empty-progress.jpg)      |
| 65  | Workout (empty)     | A started workout with no exercises                                    | [dark](dark/65-empty-workout.jpg)       | [light](light/65-empty-workout.jpg)       |
| 66  | Check-in (empty)    | Not enough data yet                                                    | [dark](dark/66-empty-checkin.jpg)       | [light](light/66-empty-checkin.jpg)       |
| 67  | Supplements (empty) | Empty state                                                            | [dark](dark/67-empty-supplements.jpg)   | [light](light/67-empty-supplements.jpg)   |

## Small Android (360 × 800)

| Screen           | Dark                                           | Light                                            |
| ---------------- | ---------------------------------------------- | ------------------------------------------------ |
| Home             | [dark](android/01-home-dark.jpg)               | [light](android/01-home-light.jpg)               |
| Training         | [dark](android/02-training-dark.jpg)           | [light](android/02-training-light.jpg)           |
| Rest timer       | [dark](android/04-workout-rest-timer-dark.jpg) | [light](android/04-workout-rest-timer-light.jpg) |
| Exercise library | [dark](android/13-exercise-library-dark.jpg)   | [light](android/13-exercise-library-light.jpg)   |
| Progress         | [dark](android/16-progress-dark.jpg)           | [light](android/16-progress-light.jpg)           |
| Nutrition        | [dark](android/20-nutrition-day-dark.jpg)      | [light](android/20-nutrition-day-light.jpg)      |
| Food search      | [dark](android/21-food-search-dark.jpg)        | [light](android/21-food-search-light.jpg)        |
| Recovery         | [dark](android/39-recovery-dark.jpg)           | [light](android/39-recovery-light.jpg)           |
| Home (empty)     | [dark](android/60-empty-home-dark.jpg)         | [light](android/60-empty-home-light.jpg)         |

## Tablet (820 × 1180) and desktop (1280 × 800)

Chromium emulation at 1×, not physical devices.

| Screen | Shows | Tablet | Desktop |
| --- | --- | --- | --- |
| Home | Greeting, picture and the four basics in one row; Edit Home | [dark](tablet/dark/home.jpg) · [light](tablet/light/home.jpg) | [dark](desktop/dark/home.jpg) · [light](desktop/light/home.jpg) |
| Training | Today's workout and action bar; This week (calendar) beside My workouts and Library | [dark](tablet/dark/training.jpg) · [light](tablet/light/training.jpg) | [dark](desktop/dark/training.jpg) · [light](desktop/light/training.jpg) |
| Active workout | Set table with the planned sets and current-set dock | [dark](tablet/dark/workout.jpg) · [light](tablet/light/workout.jpg) | [dark](desktop/dark/workout.jpg) · [light](desktop/light/workout.jpg) |
| Workout complete | Stats, PRs, comparison with last time and muscles trained | [dark](tablet/dark/workout-summary.jpg) · [light](tablet/light/workout-summary.jpg) | [dark](desktop/dark/workout-summary.jpg) · [light](desktop/light/workout-summary.jpg) |
| Workout builder | Exercises with movement slots, set plans and A/B variations | [dark](tablet/dark/template.jpg) · [light](tablet/light/template.jpg) | [dark](desktop/dark/template.jpg) · [light](desktop/light/template.jpg) |
| Training plan | Schedule, days, weekly volume and blocks | [dark](tablet/dark/program.jpg) · [light](tablet/light/program.jpg) | [dark](desktop/dark/program.jpg) · [light](desktop/light/program.jpg) |
| Explore training plans | Build a training plan, then 17 premade plans with filters | [dark](tablet/dark/plans.jpg) · [light](tablet/light/plans.jpg) | [dark](desktop/dark/plans.jpg) · [light](desktop/light/plans.jpg) |
| Premade plan detail | Week, weekly sets per muscle and workouts; Customise or save | [dark](tablet/dark/plan-detail.jpg) · [light](tablet/light/plan-detail.jpg) | [dark](desktop/dark/plan-detail.jpg) · [light](desktop/light/plan-detail.jpg) |
| Guided plan builder | One question per step, with your answers so far alongside | [dark](tablet/dark/plan-build.jpg) · [light](tablet/light/plan-build.jpg) | [dark](desktop/dark/plan-build.jpg) · [light](desktop/light/plan-build.jpg) |
| Workout history | Calendar and session list | [dark](tablet/dark/history.jpg) · [light](tablet/light/history.jpg) | [dark](desktop/dark/history.jpg) · [light](desktop/light/history.jpg) |
| Exercise library | Search, filters and original illustrations | [dark](tablet/dark/exercises.jpg) · [light](tablet/light/exercises.jpg) | [dark](desktop/dark/exercises.jpg) · [light](desktop/light/exercises.jpg) |
| Exercise detail | How-to, muscles, history and records | [dark](tablet/dark/exercise-detail.jpg) · [light](tablet/light/exercise-detail.jpg) | [dark](desktop/dark/exercise-detail.jpg) · [light](desktop/light/exercise-detail.jpg) |
| Progress | Charts and records | [dark](tablet/dark/progress.jpg) · [light](tablet/light/progress.jpg) | [dark](desktop/dark/progress.jpg) · [light](desktop/light/progress.jpg) |
| Nutrition | Day log next to targets | [dark](tablet/dark/nutrition.jpg) · [light](tablet/light/nutrition.jpg) | [dark](desktop/dark/nutrition.jpg) · [light](desktop/light/nutrition.jpg) |
| Nutrition targets | Quick adjustments, maintenance breakdown and what-ifs | [dark](tablet/dark/nutrition-targets.jpg) · [light](tablet/light/nutrition-targets.jpg) | [dark](desktop/dark/nutrition-targets.jpg) · [light](desktop/light/nutrition-targets.jpg) |
| Health | Recovery, sleep, steps and habits | [dark](tablet/dark/health.jpg) · [light](tablet/light/health.jpg) | [dark](desktop/dark/health.jpg) · [light](desktop/light/health.jpg) |
| Body weight | Trend and log | [dark](tablet/dark/body-weight.jpg) · [light](tablet/light/body-weight.jpg) | [dark](desktop/dark/body-weight.jpg) · [light](desktop/light/body-weight.jpg) |
| Profile | Goals, settings and tools | [dark](tablet/dark/profile.jpg) · [light](tablet/light/profile.jpg) | [dark](desktop/dark/profile.jpg) · [light](desktop/light/profile.jpg) |
| Appearance | Look previews, Custom, layout, text, motion, navigation, widgets | [dark](tablet/dark/settings-appearance.jpg) · [light](tablet/light/settings-appearance.jpg) | [dark](desktop/dark/settings-appearance.jpg) · [light](desktop/light/settings-appearance.jpg) |
| Home widgets | Add, remove, move and resize widgets | [dark](tablet/dark/settings-dashboard.jpg) · [light](tablet/light/settings-dashboard.jpg) | [dark](desktop/dark/settings-dashboard.jpg) · [light](desktop/light/settings-dashboard.jpg) |

## Before and after: 1.4.0 → 1.5.0

Each image shows 1.4.0 on the left and 1.5.0 on the right at iPhone 13 size, dark (Chromium emulation, demo backup; 1.4.0 from the released commit `f5ad8a4`, 1.5.0 from build `20261215.012020-1fc7a14`). Single images are `phase11/before-*` and `phase11/after-*`; `-full` files show the whole scrolled screen. Length is in iPhone 13 screens.

| Screen | Before and after | Length, 1.4.0 → 1.5.0 |
| --- | --- | --- |
| Training | [compare](phase11/compare/01-training.jpg) | 2.0 → 2.3 (adds the missed-workout choices; saved workouts move to My workouts) |
| Training, no plan yet | [compare](phase11/compare/02-training-empty.jpg) | 1.4 → 1.7 |
| Explore plans | [compare](phase11/compare/03-plans.jpg) | 7.0 → 3.5 (25 plans and 84 workouts as compact rows) |
| Plan builder, first step | [compare](phase11/compare/04-plan-builder.jpg) | 1 → 1 (now starts with the three ways to build) |
| My workouts | [compare](phase11/compare/05-my-workouts.jpg) | 1.5 → 1.5 |
| Exercise library | [compare](phase11/compare/06-exercises.jpg) | 5.7 → 5.7 |
| An exercise | [compare](phase11/compare/07-exercise-detail.jpg) | 4.6 → 5.9 (adds breathing and safety, your notes, the progression method, alternatives in two tiers with reasons, and Hide exercise) |
| Progress | [compare](phase11/compare/08-progress.jpg) | 5.4 → 6.5 (the new analytics in section 2 of the [Phase 11 report](../qa/phase11.md)) |
| Onboarding, first screen | [compare](phase11/compare/09-onboarding.jpg) | 1 → 1 |

## Before and after: 1.2.0 → 1.3.0

Each image shows 1.2.0 on the left and 1.3.0 on the right at iPhone 13 size (Chromium emulation). Single images are in `phase9.1/before/` and `phase9.1/after/`.

| Screen | Before and after |
| --- | --- |
| Home | [compare](phase9.1/compare/01-home.jpg) |
| Home widgets | [compare](phase9.1/compare/01a-home-customize.jpg) |
| Training | [compare](phase9.1/compare/02-training.jpg) |
| Nutrition | [compare](phase9.1/compare/20-nutrition-day.jpg) |
| Nutrition targets | [compare](phase9.1/compare/29a-nutrition-targets.jpg) |
| Health | [compare](phase9.1/compare/30-health.jpg) |
| Profile | [compare](phase9.1/compare/50-profile.jpg) |
| Appearance | [compare](phase9.1/compare/52-settings-appearance.jpg) |
| Onboarding, first screen | [compare](phase9.1/compare/59-onboarding.jpg) |
| Home, light mode | [compare](phase9.1/compare/01-home-light.jpg) |

## Before and after: 1.1.0 → 1.2.0

Each image shows 1.1.0 on the left and 1.2.0 on the right, in dark mode. All of them are Chromium emulation.

| Screen | Phone | Tablet | Desktop |
| --- | --- | --- | --- |
| Home | [phone](phase9/phone-home.jpg) | [tablet](phase9/tablet-home.jpg) | [desktop](phase9/desktop-home.jpg) |
| Training | [phone](phase9/phone-training.jpg) | [tablet](phase9/tablet-training.jpg) | [desktop](phase9/desktop-training.jpg) |
| Active workout | [phone](phase9/phone-workout.jpg) | [tablet](phase9/tablet-workout.jpg) | [desktop](phase9/desktop-workout.jpg) |
| Workout complete | [phone](phase9/phone-workout-summary.jpg) | — | — |
| Workout builder (was the template editor) | [phone](phase9/phone-template.jpg) | [tablet](phase9/tablet-template.jpg) | [desktop](phase9/desktop-template.jpg) |
| Training plan (was Program) | [phone](phase9/phone-program.jpg) | [tablet](phase9/tablet-program.jpg) | [desktop](phase9/desktop-program.jpg) |
| Workout history | [phone](phase9/phone-history.jpg) | [tablet](phase9/tablet-history.jpg) | [desktop](phase9/desktop-history.jpg) |
| Exercise library | [phone](phase9/phone-exercises.jpg) | [tablet](phase9/tablet-exercises.jpg) | [desktop](phase9/desktop-exercises.jpg) |
| Exercise detail | [phone](phase9/phone-exercise-detail.jpg) | — | — |
| Create exercise | [phone](phase9/phone-exercise-edit.jpg) | — | — |
| Progress | [phone](phase9/phone-progress.jpg) | [tablet](phase9/tablet-progress.jpg) | [desktop](phase9/desktop-progress.jpg) |
| Nutrition targets | [phone](phase9/phone-nutrition-targets.jpg) | — | — |
| Setup | [phone](phase9/phone-onboarding.jpg) | — | — |
| Appearance | [phone](phase9/phone-settings-appearance.jpg) | [tablet](phase9/tablet-settings-appearance.jpg) | [desktop](phase9/desktop-settings-appearance.jpg) |
| Customize Home | [phone](phase9/phone-settings-dashboard.jpg) | — | — |
| Goals | [phone](phase9/phone-settings-goals.jpg) | — | — |
| Home, new user | [phone](phase9/phone-empty-home.jpg) | — | — |
| Training, new user | [phone](phase9/phone-empty-training.jpg) | — | — |
