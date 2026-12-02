# Navigation map

Expo Router, file-based (`src/app`). Five bottom tabs; everything else is a stack screen pushed
on top. The active workout and its summary are full-screen modals that cannot be swiped away,
so a workout is never lost by accident. A floating "workout in progress" bar sits above the tab
bar whenever a draft exists.

```
/onboarding                     9-step setup (units, body, goal, training, lifestyle, food, sleep, plan)
(tabs)
├── /                Home       dashboard widgets (configurable in /settings/dashboard)
├── /training        Training   today card, calendar, programs, templates, recent workouts
├── /nutrition       Nutrition  day view: ring, macros, meals, quick actions
├── /health          Health     readiness, steps, sleep, water, weight, habits
└── /profile         Profile    stats and all settings

Training
  /workout              active workout (modal)      /workout/summary   post-workout summary (modal)
  /exercises            library browser (?muscle=)  /exercises/[id]    detail, history, PRs, settings
  /exercises/edit       create/edit custom          /exercises/pick    multi-select picker (modal)
  /templates/[id]       template editor             /programs/[id]     program detail
  /programs/edit        program builder             /history, /history/[id]
  /progress             analytics                   /progress/records  personal records
  /gyms, /gyms/[id]     gyms, equipment, saved machine settings

Nutrition
  /nutrition/search     food search (?date, meal, mode=pick)
  /nutrition/food/[id]  food detail and amount      /nutrition/custom     create/edit food
  /nutrition/scan       barcode scanner (modal)     /nutrition/quick-add  calories/macros only (modal)
  /nutrition/recipes, /nutrition/recipe/[id]        /nutrition/saved-meals
  /nutrition/plans, /nutrition/plan/[id]            /nutrition/grocery
  /nutrition/targets    targets and day split       /nutrition/checkin    adaptive weekly check-in
  /nutrition/insights   adherence and trends        /nutrition/settings   meals, sources, USDA key

Health and body
  /health/sleep  /health/water  /health/activity  /health/cardio  /health/cardio/[id]
  /health/recovery  /health/habits  /health/supplements  /health/connections
  /body  /body/weight  /body/measurements (?kind)  /body/photos

Assistant and settings
  /assistant (modal; ?text, task=log from the workout quick-log bar)
  /settings/goals  /settings/units  /settings/appearance  /settings/training
  /settings/notifications  /settings/dashboard  /settings/ai  /settings/sync
  /settings/data  /settings/about
```

## Deep links

The URL scheme is `forge://`, so for example `forge://nutrition/scan` or `forge://workout`.
Notifications open the relevant screen: rest timer → `/workout`, water → `/health/water`,
weigh-in → `/body/weight`, meal → `/nutrition`.

## Typed routes

`npm run typecheck` regenerates `.expo/types/router.d.ts` (`scripts/typed-routes.cjs`) before
running tsc, so links to screens that don't exist fail the build.
