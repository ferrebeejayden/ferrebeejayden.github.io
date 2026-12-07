# Phase 9 report: training experience, personalization and redesign (1.2.0)

What changed in Forge 1.2.0, how it was tested, and what is still open.

**How to read the test results.** Every browser result here comes from **Chromium with device
emulation** (Playwright profiles for iPhone 13, a 360 px Android phone, an 820 × 1180 tablet and
a 1280 × 800 desktop window) on Linux. That is not Safari, and **nothing in this phase was run on
a physical iPhone, Android phone, tablet or computer**. The physical-device checks are in
[../11-DEVICE-TESTING.md](../11-DEVICE-TESTING.md) and in the app (Profile › Check this device).

Contents:
1. [Summary](#1-summary)
2. [Existing features improved](#2-existing-features-improved)
3. [New features](#3-new-features)
4. [Screenshots](#4-screenshots)
5. [Premade workouts and training plans](#5-premade-workouts-and-training-plans)
6. [Nutrition calculation changes](#6-nutrition-calculation-changes)
7. [Test results](#7-test-results)
8. [Migration and data safety](#8-migration-and-data-safety)
9. [Remaining limitations](#9-remaining-limitations)
10. [Deployment](#10-deployment)
11. [Recommended next phase](#11-recommended-next-phase)

## 1. Summary

1.2.0 is the training and personalization release:

- **A redesign** with eight themes and a custom accent, secondary colours that carry meaning
  (muscle groups, macros, records, status), and separate layouts for phones (bottom tabs),
  tablets (icon rail, two columns) and computers (labelled sidebar, up to three columns).
- **Training plans**: 17 premade plans and 43 premade workouts, a guided plan builder, fixed
  weekdays or rotations, A/B variations, and movement slots that swap exercises like for like.
- **An advanced workout builder** where every set can have its own weight, rep range and effort,
  and where that plan is shown during the workout.
- **Multi-goal setup** (up to three goals, one primary, with conflict warnings) that existing
  users never have to repeat.
- **A nutrition target editor** with quick adjustments, safety limits that explain themselves,
  macros that always add up, and an audited maintenance estimate shown as a range.
- **A customisable Home**, a **training dashboard**, a richer **exercise library** with original
  drawings, and a new **workout summary** with a rating, records, a muscle map, a fair comparison
  and a privacy-first share image.

Everything stays free: no new services, no paid APIs, no subscriptions. The assistant remains
optional; every recommendation has a plain-language explanation that works offline.

## 2. Existing features improved

| Area | Before (1.1.0) | Now (1.2.0) |
|---|---|---|
| Look and feel | Dark and light, one accent | 8 themes, custom accent (adjusted until it passes contrast), meaningful secondary colours, shared components |
| Bigger screens | Phone layout stretched | Rail on tablets, sidebar on desktop, two- and three-column dashboards; forms stay at a readable width |
| Names | Templates, Programs, Empty workout, History… | My workouts, Training plans, Freestyle workout, Workout history, Build a workout, Workout collections, Save workout for later (database names unchanged) |
| Setup and goals | One goal | Up to three goals, one primary; trade-off warnings; optional target weight, date, pace; training preferences; all editable in Settings |
| Nutrition targets | Fixed target from setup | Target editor: quick adjustments, own maintenance number, macro editor that keeps calories consistent, reasons when a choice is unsuitable |
| Maintenance estimate | Single number; digestion and the first 3,500 steps omitted | Range; every component counted once; current vs target steps and current vs planned training as what-ifs |
| Home | Fixed widget list (show/hide only) | Reorder, hide, restore defaults, compact or expanded; new widgets; next workout with Start, Preview, Change; empty states with one action |
| Templates → My workouts | List of templates | Training dashboard with today's workout, this week, collections, favourites, card actions (Start, Edit, Duplicate, Favourite, Share) |
| Template editor → workout builder | Sets × reps per exercise | Exercise-first builder: per-set weight, rep range, RIR or RPE; warm-ups; rest; tempo; per side; chosen machine; defaults; bulk edit; A/B variations; live time and volume |
| Active workout | Last time's numbers | Also the planned sets ("Warm-up: 40 lb per side × 10 · Sets 1–2: 70 lb × 6–8 · 1 RIR"), the planned machine at the gym where it exists |
| Programs → Training plans | Build from scratch | Premade plans, guided builder, rotations, plan week strip, shift and pause |
| Exercise library | Text list, muscle map | Original pictograms for 27 movement patterns, equipment icons, Favourites / Recent / Most used / My gym scopes, own photo for custom exercises, more search abbreviations |
| Workout summary | Totals, PRs, last time | Very poor–Excellent rating, records with what they beat, muscle heat map, comparison that treats deloads as planned, save options that never change history, share image |
| Health, Progress, Body, Profile, Settings | Phone-first lists | Redesigned per size class; "i" explanations next to numbers |

## 3. New features

- **Themes**: Forge Original, Midnight Blue, Ember, Monochrome, Royal Purple, Crimson, Light,
  True OLED black, plus a custom accent (Settings › Appearance).
- **Goals**: up to three, one primary; conflicts (for example fat loss with strength gain while
  eating in a deficit) are explained, never blocked.
- **Nutrition target editor** (Nutrition › Targets): maintenance, −100, −200, −300, −500, +150,
  +200, +300 or custom; your own maintenance number; macro editor; what-ifs.
- **Home widgets editor** (Home › Customize).
- **Training plans** (Training › Training plans): 17 premade plans plus Custom, filters by split,
  days, level, equipment and goal; plan detail with the week; premade workout preview; copy into
  your own editable plan and workouts.
- **Guided plan builder** (Build a training plan): your week, goal and experience, equipment,
  focus muscles, schedule, then a generated plan you can change before saving.
- **Movement slots**: each exercise in a premade workout fills a slot (for example
  `chest_press`) using the existing exercise ids, so a swap or an equipment change picks a like-
  for-like exercise without creating duplicates.
- **A/B variations and rotations**: variations of a workout are grouped; a plan can run on fixed
  weekdays or as a rotation that repeats whatever the weekday.
- **Training preferences** (Settings › Training preferences): style, experience, sets, reps,
  days, session length, equipment, priority muscles.
- **Workout summary save options**: save as a new workout for later, or update the saved
  workout it came from (only the saved workout changes; history never does).
- **Share image**: date, duration, volume, records, exercises and muscle map by default; start
  time, body weight, notes and gym name only if switched on, every time.
- **Explanations**: "i" buttons for maintenance, targets, progression, plans, volume, records and
  more, written as plain text in the app.

## 4. Screenshots

All screenshots: Chromium emulation, demo data restored through the app's own import screen.

- **Before and after** (1.1.0 vs 1.2.0, iPhone 13, tablet and desktop sizes):
  [`../screenshots/phase9/`](../screenshots/phase9/).
- **Every major screen** in dark and light at iPhone 13 size and 360 px Android:
  [`../screenshots/`](../screenshots/README.md), including the new Training plans (10a–10d),
  Nutrition targets (29a) and Training preferences (51a).

## 5. Premade workouts and training plans

### Training plans (17 plus Custom)

| Plan | Days | Level | Equipment | Weeks | Schedule |
|---|---:|---|---|---:|---|
| Push Pull Legs · 3 days | 3 | Beginner | Gym | 8 | Push A, Pull A, Legs A on Mon, Wed, Fri |
| Push Pull Legs · 6 days | 6 | Intermediate | Gym | 7 | Push A, Pull A, Legs A, Push B, Pull B, Legs B |
| Upper / Lower · 4 days | 4 | Intermediate | Gym | 7 | Upper A, Lower A, rest, Upper B, Lower B |
| Full Body · 2 days | 2 | Beginner | Gym | 8 | Full Body A (Mon), Full Body B (Thu) |
| Full Body · 3 days | 3 | Beginner | Gym | 8 | Full Body A, B, C on Mon, Wed, Fri |
| Arnold split | 6 | Advanced | Gym | 6 | Chest & back, Shoulders & arms, Legs, twice a week |
| Body-part split | 5 | Intermediate | Gym | 7 | Chest, Back, Shoulders, Arms, Legs |
| Upper / Lower + PPL | 5 | Intermediate | Gym | 7 | Upper A, Lower A, rest, Push B, Pull B, Legs B |
| Beginner hypertrophy | 3 | Beginner | Gym | 8 | Rotation: Foundation A, rest, Foundation B, rest |
| Intermediate hypertrophy | 5 | Intermediate | Gym | 7 | Rotation: Push A, Pull A, Legs A, rest, Push B, Pull B, Legs B, rest |
| Advanced hypertrophy | 6 | Advanced | Gym | 6 | Push, Pull, Legs A and B |
| Strength foundations | 3 | Intermediate | Gym | 7 | Strength A, B, C on Mon, Wed, Fri |
| Powerlifting | 4 | Advanced | Gym | 7 | Squat day, Bench day, rest, Deadlift day, Bench volume |
| Home dumbbell | 3 | Beginner | Dumbbells | 8 | Dumbbell A, B, C |
| Machine-only Upper / Lower | 4 | Intermediate | Machines | 7 | Upper A, Lower A, rest, Upper B, Lower B |
| Minimal equipment | 4 | Beginner | Minimal | 8 | Upper (minimal), Lower (minimal), twice a week |
| Bodyweight | 4 | Beginner | Bodyweight | 8 | Bodyweight upper, Bodyweight lower, twice a week |
| Custom | any | any | any | any | Starts empty, or from the guided builder |

Every plan has a deload note for its last week. Weekly hard sets per muscle are checked by
`tests/premadePlans.test.ts` against evidence-informed ranges (about 10–20 a week for growth,
fewer for beginners).

### Premade workouts (43)

- **Push / Pull / Legs**: Push A, Push B, Pull A, Pull B, Legs A, Legs B.
- **Upper / Lower**: Upper A, Upper B, Lower A, Lower B.
- **Full body**: Full Body A, B, C; Foundation A, B (beginner).
- **Focus sessions**: Chest & triceps, Back & biceps, Shoulders & arms, Quad-focused legs,
  Hamstring-focused legs, Core, Cardio & conditioning.
- **Arnold split**: Chest & back, Shoulders & arms.
- **Body-part split**: Chest day, Back day, Shoulder day, Arm day, Leg day.
- **Strength**: Strength A, B, C.
- **Powerlifting**: Squat day, Bench day, Deadlift day, Bench volume.
- **Home and minimal**: Dumbbell A, B, C; Upper (minimal), Lower (minimal); Bodyweight upper,
  Bodyweight lower.

None of them is rigid: copying a plan or a workout creates the user's own saved workouts and a
draft plan, and every exercise, set, rep range, rest time and day can then be changed. Exercises
come from the existing library by canonical id; movement slots pick an equivalent when the gym
lacks the equipment.

## 6. Nutrition calculation changes

Full derivation: [../nutrition-calculations.md](../nutrition-calculations.md);
`tests/nutritionAudit.test.ts` reproduces every number.

**What was wrong.** The old maintenance formula was
`BMR × activity factor + (steps − 3,500) × 0.00035 × kg + training`. The 1.2 "sedentary" factor
had to cover digestion **and** the first 3,500 steps **and** all other daily movement. Digestion
alone is about 10 % of intake, so the estimate came out too low (PAL ≈ 1.3, below the 1.40–1.69
range FAO/WHO/UNU give for sedentary to lightly active people), and it disagreed with Health,
which counts every step.

**What it is now.**

```
maintenance = (BMR × activity factor + every step × 0.00035 × kg + training) ÷ 0.9
```

Each part is counted once: resting (BMR), everyday movement (the activity factor, now describing
only non-walking, non-workout movement), walking from the first step, training (net MET energy),
and digestion (≈ 10 %, solved rather than added). The result is shown as a range of about ±10 %.

**The example you gave** (21 years, 178 cm, 195 lb / 88.3 kg, about 4,000 steps a day, six
60-minute sessions a week, recomposition):

| | Before | After |
|---|---:|---:|
| BMR (Mifflin–St Jeor) | 1,896 | 1,896 |
| Walking | 16 (only steps above 3,500) | 124 (all 4,000 steps) |
| Training (6 × 60 min ÷ 7) | 199 | 199 |
| Digestion | not counted | 289 |
| **Maintenance** | **2,489** | **2,885** (likely 2,600–3,170) |
| Recomposition target (−100) | 2,390 | 2,790 |

For comparison, the IOM (2005) estimated energy requirement for this person is 2,827–3,087 kcal;
the old estimate sat below every common method, the new one inside that band. The 3,500-step
baseline was removed because it hid real walking energy, not because steps were double counted:
they never were.

**What does not change automatically.** Saved targets stay exactly as they are until the user
chooses "Update targets", redoes setup or accepts a weekly check-in. The adaptive estimate from
check-ins still takes over once there is enough logged data, and still starts from the stored
number, so nobody's check-in jumps.

**Target editor rules.** Quick adjustments: maintenance, −100, −200, −300, −500, +150, +200,
+300, custom. Not suitable (with the reason shown): below the higher of BMR and 1,200 / 1,500
kcal, losing more than 1 % of body weight a week, a deficit over 25 % of maintenance, a surplus
over 500 kcal. Caution: within 10 % of BMR, a surplus over 300, or a direction that works against
the primary goal. Macros keep 4 × protein + 4 × carbs + 9 × fat equal to the calories.

**Steps and training.** Maintenance uses what the person does now (average steps, sessions done
now). The step goal and the planned training days appear only as what-ifs (for example
8,000 steps: +137 kcal; 4 sessions instead of 6: −74 kcal) and never change the target.

## 7. Test results

All browser suites ran in **Chromium with device emulation** on Linux, against release-candidate
builds of version 1.2.0. The journeys ran on build `20261207.210636-78f7527` and the full screen
audit on `bdcffcd`; the fixes they led to were then re-checked on the final build
`20261207.214528-902e710` (the screens they touch, in both themes and all three sizes), where the
PWA and flow suites also ran. None of them is a physical-device test.

| Suite | What it covers | Result |
|---|---|---|
| Type check | `npx tsc --noEmit` | 0 errors |
| Unit and database tests | `npx vitest run`: calculations, migrations, repositories, premade plans, generator, slots, builder, summary, share, targets, goals, Home layout, contrast of every theme | **1,484 passed**, 3 skipped (90 files) |
| Your 14 journeys | `node e2e/journeys.cjs`: onboarding to install, driven through the UI on a story clock, as iPhone 13 and as Pixel 7 | **28 of 28 runs passed** (256 checks), no console errors |
| PWA and durability | `node e2e/pwa.spec.cjs`: install, offline, reload/crash/restart durability, update prompt between two builds, two tabs, deep links, large database | **63 of 63 passed** (update from `20261207.214452` to `20261207.214528`: downloaded in the background, no automatic reload, running workout and food log kept; large database of 1,500 workouts and 30,000 food entries reopens in under 1 s) |
| Key flows | `node e2e/flows.cjs`: taps for common tasks and whether results survive a reload | **9 of 9 passed** (including: editing a saved workout leaves history identical; a write right before a reload is kept) |
| Screen audit | `node e2e/ui-audit.cjs`: every major screen at phone (390 × 844), tablet (820 × 1180) and desktop (1280 × 800), dark and light, with demo data and on a fresh profile | **744 screen checks** (124 screens × 3 sizes × 2 themes). After the fixes below: no horizontal overflow, no touch target under 44 pt, no text or icon under WCAG AA contrast, no missing ARIA state, no console or navigation errors. Reviewed and left: one-line previews that open the full text, and toasts over scrolling content (never over a fixed control) |
| Production site | `node e2e/prod.cjs` against the live URL after deployment | Section 10 |

**What the tests found and what was fixed in this phase's final pass**

- Training plan week strip: day tiles were 41 pt wide in the tablet layout (under the 44 pt
  minimum). Tiles now wrap into two rows whenever seven wouldn't fit, and the plan page on
  tablets gives the week strip the full width.
- New workouts gave every exercise the same rep range from training preferences (a bench press
  at 8–12 like a lateral raise). Each exercise now starts from its own range (journey 13 caught
  it: the shared workout showed 3 × 8–12 for everything).
- Planned per-set targets from the builder (rep range, RIR, RPE, tempo, machine) weren't shown
  during the workout. The workout screen now shows a "Plan" box and uses the planned machine at
  the gym where it exists (`tests/workoutFromPlan.test.ts`).
- Info buttons and sidebar shortcuts had touch targets under 44 pt on the web; fixed.
- Light theme: teal, pink and orange icons on their own pale tint were 2.3–2.6:1 (50 hits on
  Home, Customize Home, Training plans and Goals). Icon tiles now adjust the icon colour until
  it reaches 3:1, tested for every muscle, category, status and accent colour in every theme.
- Workout history's info button reached 3 px past the right edge of a phone screen; it now sits
  in a 44 pt header slot.
- Habit status lines were cut off in narrow Home columns; they now wrap to two lines. Exercise
  shelf tiles show up to three lines so long names fit.
- Test updates for the new wording and screens (Freestyle workout, Create workout, Save
  changes, Finish and save, share-as-text format) and one race in the journeys' weight-logging
  helper during a screen transition.

**Journeys, one row per requirement** (full detail in
[journeys-results.json](journeys-results.json), key screenshots in [journeys/](journeys/)):

| # | Journey | Checks | iPhone 13 | Pixel 7 |
|---|---|---:|---|---|
| 1 | New user completes onboarding | 6 | pass | pass |
| 2 | Creates a gym and custom machine | 3 | pass | pass |
| 3 | Creates a Push workout (Build a workout › Create workout) | 3 | pass | pass |
| 4 | Logs warm-up and working sets | 6 | pass | pass |
| 5 | Closes and reopens mid-workout (reload, tab closed, process killed, browser closed, offline) | 42 | pass | pass |
| 6 | Finishes the workout (summary totals, share as text without private details) | 8 | pass | pass |
| 7 | Repeats it days later | 5 | pass | pass |
| 8 | Previous performance and machine settings | 4 | pass | pass |
| 9 | Progression recommendation | 4 | pass | pass |
| 10 | Logs meals, water, steps, sleep, weight | 7 | pass | pass |
| 11 | Weekly nutrition check-in | 10 | pass | pass |
| 12 | Exports and restores data | 16 | pass | pass |
| 13 | Shares a workout with a friend | 7 | pass | pass |
| 14 | Installs the PWA, offline cold start | 7 | pass | pass |

## 8. Migration and data safety

- **Migration v8** adds columns only (full list in [../03-DATABASE.md](../03-DATABASE.md)):
  custom accent; secondary goals, training preferences and current sessions on the profile;
  target date, pace and maintenance override on goals; favourites, defaults, source, variation
  group and label on saved workouts; slot, RPE, tempo, per side and machine on exercises in a
  saved workout; per-set rep range and RPE; schedule mode, source and details on plans.
- Every new column is nullable or has a default, so existing rows read the same. No table or
  column was renamed or removed (`tests/migrationsAdditive.test.ts`). 1.1.0 can still open a
  database that 1.2.0 has upgraded.
- Before migrating, Forge keeps a safety copy of the database and restores it if the migration
  fails (unchanged from 1.1.0).
- Existing users are not sent back through setup: the "onboarded" flag and every saved goal,
  target and preference are kept; new fields are optional and filled from Settings when wanted.
- Home's saved widget layout is merged on read: order and visibility are kept; new widgets are
  added at the end.
- Workout history tables are not touched. Updating a saved workout from a summary changes only
  the saved workout, never past sessions (`tests/summaryDb.test.ts`).
- Backups read each table's columns, so 1.2.0 backups include the new fields; restoring a
  1.1.0 backup leaves them at their defaults, and columns a backup doesn't know are ignored.

## 9. Remaining limitations

**Testing**
- Nothing in 1.2.0 has been tried on a physical iPhone, Android phone, tablet or computer.
  Every browser result is Chromium emulation; Safari/WebKit was not run. The device checklist
  now has 27 checks, including six for 1.2.0 (training plan, set-by-set plan, share image,
  nutrition targets, themes, tablet or computer).
- Tablets were audited in portrait (820 × 1180) only, desktops at 1280 × 800. Landscape
  tablets, very wide monitors and browser zoom were not audited.

**Design and content**
- Exercise drawings are one original pictogram per movement pattern (27), not a drawing or
  video for every exercise. Custom exercises can use the user's own photo.
- A toast can briefly sit over scrolling content at the bottom of the screen (7 cases in the
  audit: a list row or a widget button, never a fixed control such as the set dock, rest panel,
  tab bar or a footer). It disappears after a few seconds, and the content can be scrolled.
- Some long names are cut to one line with "…" in previews (exercise lists on workout cards,
  long machine names in narrow columns); the full text is one tap away.
- Meal-plan templates in Nutrition keep the word "template": they are a different thing from
  saved workouts. Internal database names (`workout_templates`, `programs`) are unchanged.

**Training**
- The plan builder and premade plans are rule-based and deterministic. They don't adapt the
  plan from recovery, missed sessions or stalled lifts; progression suggestions still work set
  by set as before. A deload week is planned in each plan and treated fairly in comparisons, but
  it is not triggered automatically by fatigue.
- Volume ranges are general guidance (about 10–20 hard sets per muscle a week); they are not
  tailored to individual recovery.

**Nutrition**
- Maintenance is still an equation until weekly check-ins have enough logged data. The new
  estimate is usually higher than 1.1.0's (2,885 vs 2,489 kcal in your example); saved targets
  are not changed until the user taps "Update targets", so someone on an old target keeps it.
- Steps from Health are averaged from the last two weeks only when the user chooses to use them.

**Platform (unchanged from 1.1.0)**
- Rest alerts can't sound while an iPhone is locked (web apps need Web Push for that).
- Sharing an image uses the phone's share sheet where the browser supports sharing files;
  elsewhere it downloads the PNG.
- Friends features need the owner's free Supabase project, which has not been set up; they were
  tested against an in-memory stand-in.
- The assistant needs the owner's own proxy and key; everything else works without it.

## 10. Deployment

**Live: Forge 1.2.0, build `20261207.220221-2832c84`**, at
https://ferrebeejayden.github.io/forge/ since 7 December 2026, 22:03 UTC. Still free: GitHub
Pages and the built-in Actions token, no secrets, nothing paid. The portfolio page at the site
root is byte-identical.

How it went out:

1. The release commit `2832c84` was fast-forwarded onto `main` (no other branches or history
   changed). Outside `forge/`, the only differences were the two workflows and `_config.yml`
   described below.
2. GitHub started its automatic "pages build and deployment" run for that push. The new **Pages
   guard** workflow cancelled it 3 seconds later, before it built or published anything (run
   47929227778, conclusion "cancelled").
3. "Deploy site + Forge to GitHub Pages" was started by hand on `main` (run 47929298681): build,
   deploy and the post-deploy **verify** job all succeeded.
4. The production checks ran against the live URL (Chromium emulation, not physical phones):

| Run | Result |
|---|---|
| Two phone profiles saved on the live 1.1.0 site (a workout with 2 sets, a food entry, 16 oz of water), reopened after the deploy: update offered without reloading, Restart, then data checked | **18 of 18 passed.** Data moved from v7 to v8 and nothing was lost: 1 workout, 2 sets, 1 food entry and 16 oz of water in both profiles. "What's new in Forge 1.2.0" shown once |
| Fresh visitor on 1.2.0: static checks, then setup, workout, rest timer, food, water, relaunch, offline, finish, backup and restore on each profile | **42 of 42 passed**; no console errors or failed requests |

Details: [prod-results.md](prod-results.md).

**The earlier deployment issue and what now prevents it.** Before 1.1.0, a push to `main` let
GitHub's automatic branch build publish the repository as it is, so the raw source of `forge/`
could replace the built app at `/forge/`. Three independent safeguards now stop that:

- `_config.yml` excludes `forge/`, `README.md`, `node_modules`, `_site` and `.github`, so even a
  branch build that does publish can't put source files at `/forge/`.
- The Pages guard cancels the automatic branch build on every push to `main` (it did so for this
  release), and after any `page_build` it checks that the live app's service worker and manifest
  still exist. If they don't, it redeploys the app from `main` with the deploy workflow.
- The deploy workflow's verify job checks the live site after every deploy. `e2e/prod.cjs` also
  checks that 8 source and config paths return 404 and that no source maps or development URLs
  ship.

Roll back: run the deploy workflow with **ref** `cda779b` (1.1.0). 1.1.0 is built to open data
from a newer version without migrating it (it says so under Profile › App), and v8 only added
fields, so nothing is removed; a rollback was not rehearsed on the live site in this phase
([12-RELEASES-AND-ROLLBACK.md](../12-RELEASES-AND-ROLLBACK.md)). The release tag `forge-v1.2.0`
still has to be created by you (commands in that document); GitHub refused tag pushes from this
session.

## 11. Recommended next phase

**Phase 10: real-world use and device verification**, in this order:

1. **Physical-device pass on 1.2.0.** Run the in-app checklist (Profile › Check this device) on your iPhone and an Android phone, plus the "Tablet or computer" check on an iPad or
   laptop. Send problems with the in-app report button. This is still the biggest unknown.
2. **Two weeks of real training on a premade or generated plan.** Note anything that takes too
   many taps during a set, and anything the plan gets wrong for your gym (missing machines,
   swaps that aren't like for like).
3. **Adaptive plans (free, offline).** Use the data Forge already has: suggest a deload after
   stalled lifts or poor ratings, move a missed session instead of skipping it, and nudge weekly
   sets up or down per muscle from performance and session ratings.
4. **Nutrition follow-through.** After two or three weekly check-ins, compare the adaptive
   estimate with the new equation for a few people and tune the activity guidance if they
   differ consistently.
5. **Optional, still $0:** the friends backend (docs/10), Web Push for rest alerts when the
   phone is locked, and a landscape-tablet layout pass.

