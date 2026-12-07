# Screenshots

**Chromium mobile emulation, not physical devices.** Taken with Playwright 1.63 by `e2e/ui-audit.cjs` from the exported web build (`scripts/build-pwa.mjs --base /forge`, built with `EXPO_PUBLIC_SOCIAL_STUB=1` so Friends shows its demo world), with the demo backup restored through Settings › Export & import. Real iPhone and Android rendering (fonts, keyboard, notch, home indicator, blur) can differ; see [`../qa/ui-review.md`](../qa/ui-review.md) for what still needs a device.

- `dark/` and `light/`: iPhone 13 / 14 size, 390 × 844 CSS px at 2× (780 × 1688 JPEG), dark and light mode (`prefers-color-scheme`).
- `android/`: the tightest layouts at 360 × 800 CSS px at 2× (small Android phones), `-dark` and `-light`.
- iPhone 13 shots emulate the status bar and home indicator as 47 / 34 px safe-area insets (the bands themselves are not drawn); the 360 × 800 shots have none, as in Android Chrome.

Refresh:

```sh
EXPO_PUBLIC_SOCIAL_STUB=1 node scripts/build-pwa.mjs --base /forge --out dist
# Playwright is not a project dependency: this uses a global install
NODE_PATH=$(npm root -g) node e2e/ui-audit.cjs dist /tmp/forge-shots --base /forge/ --viewports iphone13,small --dpr 2 --jpeg 80 --shots docs/screenshots --shots-only
```

Build `20261204.220741-e255784`.

## iPhone 13 (390 × 844)

| #   | Screen              | Shows                                                                  | Dark                                    | Light                                     |
| --- | ------------------- | ---------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------- |
| 01 | Home | Next workout with Start, Preview and Change; nutrition, recovery and widgets | [dark](dark/01-home.jpg) | [light](light/01-home.jpg) |
| 01a | Customize Home | Reorder, hide, compact or expanded widgets; restore defaults | [dark](dark/01a-home-customize.jpg) | [light](light/01a-home-customize.jpg) |
| 02 | Training | Today's workout, quick actions, plan week, My workouts | [dark](dark/02-training.jpg) | [light](light/02-training.jpg) |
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
| 20  | Nutrition           | Day ring, macros and meals                                             | [dark](dark/20-nutrition-day.jpg)       | [light](light/20-nutrition-day.jpg)       |
| 21  | Food search         | Search results with serving and macros                                 | [dark](dark/21-food-search.jpg)         | [light](light/21-food-search.jpg)         |
| 22  | Food detail         | Serving chips and nutrients                                            | [dark](dark/22-food-detail.jpg)         | [light](light/22-food-detail.jpg)         |
| 23  | Barcode             | Camera permission prompt and typed barcode (no camera in emulation)    | [dark](dark/23-barcode.jpg)             | [light](light/23-barcode.jpg)             |
| 24  | Recipes             | Recipe list                                                            | [dark](dark/24-recipes.jpg)             | [light](light/24-recipes.jpg)             |
| 25  | Recipe              | Recipe with ingredients                                                | [dark](dark/25-recipe.jpg)              | [light](light/25-recipe.jpg)              |
| 26  | Meal plan           | Week plan                                                              | [dark](dark/26-meal-plan.jpg)           | [light](light/26-meal-plan.jpg)           |
| 27  | Grocery list        | From the meal plan                                                     | [dark](dark/27-grocery.jpg)             | [light](light/27-grocery.jpg)             |
| 28  | Nutrition insights  | Trends and averages                                                    | [dark](dark/28-nutrition-insights.jpg)  | [light](light/28-nutrition-insights.jpg)  |
| 29  | Weekly check-in     | Intake vs weight trend                                                 | [dark](dark/29-weekly-checkin.jpg)      | [light](light/29-weekly-checkin.jpg)      |
| 29a | Nutrition targets | Maintenance range, quick adjustments, macros, safety notes | [dark](dark/29a-nutrition-targets.jpg) | [light](light/29a-nutrition-targets.jpg) |
| 30  | Health              | Readiness and daily metrics                                            | [dark](dark/30-health.jpg)              | [light](light/30-health.jpg)              |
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
| 50  | Profile             | Profile tab                                                            | [dark](dark/50-profile.jpg)             | [light](light/50-profile.jpg)             |
| 51 | Goals | Up to three goals with one primary, target weight, date and pace | [dark](dark/51-settings-goals.jpg) | [light](light/51-settings-goals.jpg) |
| 51a | Training preferences | Style, experience, sets, reps, days, equipment, priorities | [dark](dark/51a-settings-training-prefs.jpg) | [light](light/51a-settings-training-prefs.jpg) |
| 52 | Appearance | Eight themes, custom accent, text size | [dark](dark/52-settings-appearance.jpg) | [light](light/52-settings-appearance.jpg) |
| 53  | Training settings   | Units, rest timer, progression                                         | [dark](dark/53-settings-training.jpg)   | [light](light/53-settings-training.jpg)   |
| 54  | Install & offline   | PWA install and offline status                                         | [dark](dark/54-install-offline.jpg)     | [light](light/54-install-offline.jpg)     |
| 59  | Onboarding          | First run                                                              | [dark](dark/59-onboarding.jpg)          | [light](light/59-onboarding.jpg)          |
| 60  | Home (empty)        | Fresh profile                                                          | [dark](dark/60-empty-home.jpg)          | [light](light/60-empty-home.jpg)          |
| 61 | Training (empty) | Fresh profile: premade plans and Build a workout | [dark](dark/61-empty-training.jpg) | [light](light/61-empty-training.jpg) |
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
