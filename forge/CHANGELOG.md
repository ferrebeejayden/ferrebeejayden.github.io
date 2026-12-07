# Forge release notes

The same notes appear in the app under Profile › Release notes, and once on Home after an
update. Every release gets an entry here and in `src/data/releases.ts` (tests/release.test.ts
checks that both match `package.json`). How to cut a release and how to roll one back:
[docs/12-RELEASES-AND-ROLLBACK.md](docs/12-RELEASES-AND-ROLLBACK.md).

## 1.2.0 (2026-12-07)

Redesign, training plans and a smarter setup.

- A new look: eight themes (Forge Original, Midnight Blue, Ember, Monochrome, Royal Purple,
  Crimson, Light and True Black) plus your own accent colour, all kept readable. Colours now
  mean something: muscle groups, macros and records each have their own.
- Bigger screens get real layouts: a sidebar on computers, an icon rail on tablets, and
  dashboards in two or three columns instead of a stretched phone screen.
- Plainer words: My workouts, Freestyle workout, Training plans, Workout collections, Workout
  history and Save workout for later.
- Home is yours to arrange: move, hide, resize or restore widgets, with new ones for goal
  progress, plan progress, supplements, yesterday and more. Today's workout shows its muscles,
  sets and time, with Start, Preview and Change.
- Training has today's workout, quick actions, your plan's week at a glance and workout cards
  with Start, Edit, Duplicate, Favourite and Share.
- Training plans: 17 ready-made plans and over 40 ready-made workouts that pick exercises for
  your equipment, a guided builder that makes a plan from your days, time and goal, and plans
  that follow fixed weekdays or a rotation.
- The workout builder puts exercises first and lets every set have its own weight, reps and
  effort (for example 70 lb × 6–8 at 1 RIR, then at 0 RIR), with workout-wide defaults, drag to
  reorder, bulk edit, A/B variations and live time and volume estimates. The plan shows during
  the workout, apart from last time's numbers.
- Set-up and Goals: choose up to three goals with one main goal, see trade-offs when goals pull
  against each other, and add a target weight, date, pace and training preferences. Everything
  stays editable; nobody has to redo set-up.
- Nutrition targets: a new editor with quick adjustments (−500 to +300 or your own), your own
  maintenance number if you know it, macros that always add up, and clear warnings when a
  choice is too aggressive. Maintenance is shown as a range, with what-ifs for more steps or a
  different training week that never change your targets.
- Fairer maintenance estimate: digestion and all of your steps are now counted, so estimates
  are usually higher than before (for example 2,885 instead of 2,489 kcal). Your saved targets
  don't change until you choose "Update targets"; weekly check-ins keep refining it from your
  logging.
- Workout summary: records with what they beat, a muscle map, a fair comparison with last time
  (deloads aren't called worse), a Very poor to Excellent rating, ways to save the workout for
  later or update a saved one without touching history, and a share image that leaves private
  details out unless you add them.
- Exercise library: drawings for every movement, equipment icons, favourites, recent and most-
  used lists, a My gym filter, more abbreviations in search (bp, ohs, lpd…) and photos for your
  own exercises.
- Health, Progress, Body, Profile and Settings are redesigned, and "i" buttons explain numbers
  and recommendations in plain language, without needing AI.

Data: adds a few optional fields for goals, preferences, favourites and plan schedules.
Existing workouts, history and targets are kept exactly as they are.

Under the hood: database migration v8 (additive only), shared layout and theme system
(src/ui/responsive.ts, components.tsx, tokens.ts), offline explanations
(src/core/explanations/), deterministic plan generator, and GitHub Pages safeguards so a branch
build can never publish source files at /forge/.

## 1.1.0 (2026-12-05)

Ready for everyday testing.

- The version number and build are shown under Profile, and the update notice says which
  version is waiting.
- After an update, Home shows what changed once. All release notes are under Profile ›
  Install & offline.
- Backup reminders: if you have never exported a backup, or the last one is more than two
  weeks old, Home offers to make one. "Not now" waits a week.
- Device testing checklist (Profile › Test Forge on this phone): tick off each check on your
  own phone and export the results.
- Report a problem (Profile): copies the version, build and device details with your
  description, ready to send.
- Safer rollbacks: if an earlier version of Forge is ever put back, it opens your data
  without changing it.

Data: no change to how data is stored. Updating keeps everything.

Under the hood: on iPhone, exports open the share sheet ("Save to Files"), which works more
reliably in the installed app than a download. `e2e/prod.cjs` checks the deployed site.

## 1.0.0 (2026-12-04)

First version on the web (build 20261205.155323-ebd5cb6 at
https://ferrebeejayden.github.io/forge/).

- Workouts with warm-up and working sets, rest timer, templates, programs, gyms and machine
  settings.
- Food logging with a built-in food database and barcode lookup, water, sleep, steps and body
  weight.
- Works offline and installs to the home screen on iPhone and Android.
- Full backup and restore; everything stays on your device unless you turn on an account.
