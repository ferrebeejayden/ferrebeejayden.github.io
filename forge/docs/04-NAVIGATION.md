# Navigation map

Expo Router, file-based (`src/app`). Five sections — Home, Training, Nutrition, Health,
Profile — shown as bottom tabs on phones, an icon rail on tablets (768–1099 px) and a sidebar
on desktop (≥ 1100 px; it also lists training shortcuts: My workouts, Training plans, Workout
history, Exercise library, Progress). Everything else is a stack screen pushed on top. The
active workout and its summary are full-screen modals that cannot be swiped away, so a workout
is never lost by accident. A "workout in progress" bar sits above the tab bar (or in the
sidebar) whenever a draft exists. Sections and icons are defined once in `src/ui/nav.ts`.

**Words used in the app.** A *workout* is one session (saved workouts live under My workouts;
"Freestyle workout" starts one with nothing planned). A *training split* is the repeating
sequence of workouts (Push / Pull / Legs). A *training plan* puts a split on a schedule for a
number of weeks, on fixed weekdays or as a rotation. Internally the tables are still called
templates and programs.

```
/onboarding                     setup: welcome + 5 steps (about you, body basics, goals, daily activity, look; body and activity skippable: nutrition later); ends on Home, where the tour starts
(tabs)
├── /                Home       greeting, picture; status window, steps, sleep, water, weight; optional widgets (Edit Home in place)
├── /training        Training   week strip; today's workout (or rest / recovery); missed workout; action bar; strength progress; recent workouts; links
├── /nutrition       Nutrition  eaten vs target and macros; action bar; Food diary; Plan & cook
├── /health          Health     Today (readiness, steps, sleep, water, weight); habits; supplements; More health
└── /profile         Profile    picture, name, logged stats; You, Preferences, Data & privacy, Help & about

Each hub tab has the same structure: title, one main block, a short action bar, then lists
(docs/qa/phase9.1.md, section 3, lists what moved where in 1.3.0).

**Training tab links (1.5.0).** My training plan (the active plan, or `/programs`), My workouts
(`/templates`), Explore plans (`/plans`), Exercise library (`/exercises`), Workout history
(`/history`) and Training analytics (`/progress`), then Records, Muscle map and Gyms. On a tablet
the tab has two columns; on a computer today's workout and progress sit in the main column and
the action bar, missed workout and month in the side column.

**App tour.** A first run ends on Home and starts a seven-step tour over Home, Home editing,
Training, Nutrition, Health and Profile that ends on "Create your first plan" (`/plans/build`).
It moves between the real tabs. Skip it at any point; replay it from Profile › Help & about › Show the app tour.
People updating from 1.4 are not shown it.

Training
  /workout              active workout (modal)      /workout/summary   post-workout summary (modal)
  /workout/games        rest-time games, pushed over the open workout (modal; docs/16-MINIGAMES.md)
  /exercises            library browser (?muscle=)  /exercises/[id]    detail, history, PRs, settings
  /exercises/edit       create/edit custom          /exercises/pick    multi-select picker (modal)
  /templates            My workouts (collections, favourites, duplicate, move, share)
  /templates/[id]       workout builder (id "new")  /history, /history/[id]  workout history
  /plans                explore training plans (?category=push-pull-legs, upper-lower, full-body, home-dumbbell, …)
  /plans/[id]           premade plan preview, customise, save; "Choose versions" opens it in the builder
  /plans/session/[id]   premade workout preview, save or start
  /plans/build          guided plan builder: three paths (built for your answers, premade then adjust ?plan=<id>, from scratch),
                        questionnaire, muscle focus map, split cards, slots with versions, review and save
  /programs             My training plans: active, paused, drafts, archived
  /programs/[id]        my training plan            /programs/edit      edit a training plan (weekdays or rotation)
  /progress             analytics                   /progress/records  personal records
  /progress/level       progression: level, XP by source, attributes, exercise ranks, achievements, how levels work
  /progress/attribute/[key]  one attribute: level, recent gains, history, how it's calculated, how to raise it
  /progress/achievements     the achievement collection: pinned, recent, next up, by category
  /progress/muscles     muscle map: front and back, weekly sets, frequency, exercises, records per muscle
  /gyms, /gyms/[id]     gyms, equipment, saved machine settings

Nutrition
  /nutrition/search     food search (?date, meal, mode=pick)
  /nutrition/food/[id]  food detail and amount      /nutrition/custom     create/edit food
  /nutrition/scan       barcode scanner (modal)     /nutrition/quick-add  calories/macros only (modal)
  /nutrition/recipes, /nutrition/recipe/[id]        /nutrition/saved-meals
  /nutrition/plans, /nutrition/plan/[id]            /nutrition/grocery
  /nutrition/targets    target editor, maintenance  /nutrition/checkin    adaptive weekly check-in
  /nutrition/insights   adherence and trends        /nutrition/settings   meals, sources, USDA key

Health and body
  /health/sleep  /health/water  /health/activity  /health/cardio  /health/cardio/[id]
  /health/recovery  /health/habits  /health/supplements  /health/connections
  /body  /body/weight  /body/measurements (?kind)  /body/photos (timeline, schedule)
  /body/photo-session   take front, side and back photos with pose outlines   /body/photo-compare  side by side or slider

Friends (needs your group's own server; an honest set-up screen without one, docs/10)
  /social               feed and challenges       /social/settings  what friends can see, progression sharing
  /social/invite  /social/post  /social/share  /social/shared/[id]  /social/challenge/[id]
  /social/friend/[id]   a friend's profile and shared progression (remove, block)
  /social/compare/[id]  compare shared progression  /social/leaderboard  opt-in weekly leaderboards

Assistant and settings
  /assistant (modal; ?text, task=log from the workout quick-log bar)
  /settings/goals  /settings/training-prefs  /settings/units  /settings/appearance  /settings/avatar  /settings/training
  /settings/notifications  /settings/dashboard (Home widgets)  /settings/ai  /settings/sync
  /settings/data  /settings/about  /settings/progression (switches, status window style, recovery breaks)
```

## Deep links

The URL scheme is `forge://`, so for example `forge://nutrition/scan` or `forge://workout`.
Notifications open the relevant screen: rest timer → `/workout`, water → `/health/water`,
weigh-in → `/body/weight`, meal → `/nutrition`.

## Typed routes

`npm run typecheck` regenerates `.expo/types/router.d.ts` (`scripts/typed-routes.cjs`) before
running tsc, so links to screens that don't exist fail the build.
