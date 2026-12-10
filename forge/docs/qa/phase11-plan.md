# Phase 11: audit, baseline, plan and checklist

Phase 11 ("Complete Training Experience & Intelligent Workout Builder") upgrades what Forge
already has for training rather than adding a second copy of it. This page records the audit of
1.4.0 (build `20261208.225618-f5ad8a4`) that came first, the baseline numbers, the plan, and
the checklist that is kept up to date while the work happens. The final report is
[phase11.md](phase11.md).

## 1. Audit of 1.4.0

Four read-only audits covered onboarding and the Training tab, the plan builder and premade
library, the exercise library and substitutions, and the active workout, progression and
analytics. File references are to the 1.4.0 code.

### Onboarding

- Nine screens: Welcome, About you, Body, Goals, Training, Right now, Food & sleep (optional),
  Appearance (optional), Your plan. Nothing is written until the end, in one transaction
  (`features/onboarding/save.ts`).
- No routine is built during onboarding (no `programs` or `scheduled_workouts` rows); "Your
  plan" is the nutrition plan.
- A user is onboarded when `profile.onboarded_at` is set (`app/(tabs)/_layout.tsx`). Redoing
  setup keeps the timestamp, so updates never send anyone back through it.
- **What nutrition needs.** `computePlan` (`features/nutrition/plan.ts`) needs sex, birth date,
  height and weight, and also reads body fat, activity level, occupation, average steps,
  current sessions a week (falling back to the number of planned training days), session
  length and training intensity. Dropping the "Training" and "Right now" steps without a
  replacement would calculate first targets from database defaults (no training, light
  activity): the maths would be the same but the inputs invented. Phase 11 therefore keeps one
  short **Daily activity** step and moves the rest.
- No tutorial, coach marks or spotlight exist.

### Training tab

- Order: Today's workout (shared with Home), an action bar (Freestyle, Build a workout, Build a
  plan), This week (month calendar collapsed to the week, plan rows, next three workouts,
  totals), My workouts (4 rows), and a Library list mixing plans, exercises, history, records,
  muscle map, progress and gyms.
- Missing against the brief: a compact week strip with rescheduled days; weekly progress and
  Edit on Today's card; a recovery state on rest days; strength progress for chosen lifts;
  recent workouts; the six management links ("My training plan" has no route at all).

### Scheduling

- Tables: `programs` (status draft/active/paused/completed, `schedule_mode`, `meta_json`),
  `program_days` (day index, optional week override, kind workout/rest/cardio/active_recovery),
  `program_blocks`, `scheduled_workouts` (rows per date; status planned/completed/skipped).
- Present: weekdays or rotation, 1–104 weeks, deloads, several plans with one active, pause and
  resume, move/skip/shift with undo, rest days never counted as missed.
- Missing: archive; duplicate a plan or a day; a rotation that waits for the next workout
  (today day *i* is always start + *i*); several sessions on one day (`planFor` picks one);
  a "rescheduled" state; a missed-workout choice (do it today / skip and continue / shift).
- **Bug:** saving an active plan calls `regenerate`, which deletes every planned row from today
  and rebuilds them, losing moves, swaps and shifts.

### Plan builder and splits

- `/plans/build`: six steps (week, goal and experience, equipment, focus, schedule, review),
  prefilled from the profile. Deterministic generator (`core/training/planGenerator.ts`) with
  movement slots, an A/B/C variety rule, a weekly-volume loop and a time fit.
- Days 2–6 only. Generated splits: full body, upper/lower, PPL, upper/lower + PPL. Arnold,
  body-part and powerlifting exist only as premade plans. Missing: 1 day, 7 days (training +
  active recovery), Upper/Lower/Full, PPL + Upper, the Chest/Back–Arms/Shoulders–Legs–Upper–Lower
  split, body-part 5-day, Arnold ×2 and Upper/Lower ×3 in the generator.
- Split explanations: one sentence for the chosen split. No pros and cons, frequency per muscle,
  session length, weekly sets or recovery for each option.
- Inputs missing: muscles lacking, a second "extra emphasis" level, exercises to avoid,
  low-volume high-effort vs higher volume, cardio and mobility, 1 and 7 days. Priority areas
  are nine broad groups (no upper chest, front/rear delts, traps, forearms, lower back,
  obliques, lats vs upper back). No muscle diagram, although a tappable front/back `MuscleMap`
  exists (`ui/MuscleMap.tsx`).
- **Bug:** the hint says priority muscles "come early in a session", but priority slots are
  appended at the end.
- **Bug:** every saved plan uses the same variation group keys ("push", "pull"…), so the
  builder's Variations chips show copies from unrelated plans together.
- Before saving, a plan can be renamed, swapped like-for-like, have working sets changed,
  reordered, removed, re-dayed. Reps, RIR, rest and warm-ups can only be edited after saving.
  There is no per-slot "choose a version" or "fill every day for me".

### Premade library

- 17 plans and 43 sessions; 13 sessions are browsable, the rest only inside plans.
- Push 2 (balanced, incline-first), Pull 2 (vertical-first, row-first), Legs 5 (squat-led,
  machine squat, quad, hamstring, body-part), Upper 4, Lower 4, Full body 8, Strength/PL 7,
  pairings 5, single-muscle 4, core 1, conditioning 1.
- Missing variations: Push triceps, shoulder, machine, free-weight, beginner, low-volume
  high-effort, home; Pull width, rear-delt, biceps, machine, free-weight, beginner, LVHE, home;
  Legs glute, machine, free-weight, beginner, LVHE, home; athletic, short, mobility.
- Sessions carry order, sets, reps, RIR, rest, optional warm-ups and alternatives. Muscles and
  duration are computed. No tags (machine, free weight, beginner…), no structured emphasis.
- Tests check ids, slots, ranges, time, volume by goal; not redundancy between variations,
  per-session muscle caps, compound-before-isolation order or tag consistency.

### Exercise library, guides and substitution

- 978 built-ins in 277 families, all with 4–5 steps, 3–5 cues, 2–4 mistakes and 3–6
  alternatives; 21 muscle ids (front/side/rear delts, lats vs upper back, traps, lower back,
  abs vs obliques…; upper chest only as the `incline_push` pattern).
- Detail page: name, muscles map, equipment, level, demonstration, setup, steps, cues,
  mistakes, alternatives, history, charts, records, rank, machine settings. Missing: also-called
  names, category, **breathing**, **safety**, personal **notes** (the column exists, unused),
  progression settings.
- Demonstrations: Forge's own animated drawings for 310 exercises, still pictograms for 668.
  Verified videos: 0 of 978; every exercise has a clearly labelled YouTube search link; users
  can attach their own link. No autoplay; on the web nothing loads until "Load video".
- Filters: muscle, equipment, category, level, favourites, recent, custom, my gym. The backend
  supports movement pattern but the screen doesn't offer it. No hidden/disliked exercises; no
  way to mark equipment unavailable.
- Substitution: five separate mechanisms (library alternatives, `alternativesFor`, slot picks,
  the coach, per-workout alternatives). None returns a tier or a reason, none separates a close
  equivalent from a same-muscle different movement, none considers hidden exercises or
  favourites. In a workout, "Replace exercise" is today-only; there is no "also change it in my
  workout". History, PRs and ranks stay with each exercise id.

### Active workout

- Each exercise shows machine and setup chips, a progression banner with its reason, a plan box
  (only when the saved workout carried per-set targets), notes, a per-set Previous column that
  lines warm-ups up with warm-ups, an optional RIR column, a rest timer that starts on the tick,
  a warm-up ramp and a plate calculator. The guide is one tap away (the exercise name).
- Set types: warm-up, working, failure, drop, AMRAP, rest-pause, myo; supersets; load types
  total, per side, per dumbbell, stack, added bodyweight, assisted, bodyweight; metrics for
  weight × reps, reps, time, distance; left/right sides.
- Every change writes the draft (SQLite plus a synchronous web mirror); a newer copy always
  wins on restore. Games and the guide open over the workout and never touch the draft.
- One tap per set when the suggested numbers are right.
- Missing: rep range, target RIR and rest on the card when there is no plan; a visible swap
  button; a choice between "only today" and "also in my workout" when swapping (the routine's
  own alternatives aren't offered during the workout, and "Update a saved workout" treats a swap
  as an added exercise plus a skipped one).
- **Against the brief:** the progression suggestion is written into the set targets, so a
  one-tap tick records the heavier weight without the user accepting it.

### Progressive overload

- Double progression (top of range at the target RIR → one increment; grinding → hold; big
  jumps → reps first; below range → hold, twice → drop), linear, percentage, manual; deload
  weeks; low readiness holds progression. Every suggestion carries a reason; the coach is
  read-only.
- Only weight × reps exercises progress; reps-only, timed and distance exercises get nothing.
- Missing coach rules: repeated struggle → substitution, excess volume → recovery review tied
  to readiness and load, a weekday that keeps being missed → a realistic schedule.
- Progression history doesn't filter by load type, so a suggestion can follow an incompatible
  top weight after a load-type change.

### Analytics

- Progress has date ranges (4W–All, custom), gym/plan/equipment/exercise filters, totals with
  period comparison, weekly trends, an estimated-1RM/top-set/volume chart with an "est." caption
  and a mixed-machine warning, weekly sets per muscle (direct and secondary kept apart), a heat
  map, plateau and neglected-muscle checks; Records, Reports, CSV; muscle map (this week / 4
  weeks).
- Missing: adherence and session-duration trends; ranges on the muscle map; the exercise Charts
  tab is all-time only, says "Best e1RM" without "est." and has no machine warning; a top-set
  series doesn't flag a load-type change.

### Completion

- Summary: name, date, time, gym, tiles (duration, volume, sets, reps, exercises, warm-ups), PRs
  with the previous best, muscle heat map, per-exercise comparison with last time, rating and
  notes, save options (save for later, create workout, update a saved workout), set log, share;
  progression section (XP by source, level bar, attributes, rank-ups, achievements); a level-up
  overlay that plays once and respects reduced motion. XP is recomputed from data, so it can't
  be earned twice.
- Missing: one switch that turns all game features off (there are seven separate ones), and
  progression is still computed when everything is off.

### Performance notes

- The active workout re-renders every exercise every second (an inline clock and handler break
  the card memo); the whole draft is serialised on each keystroke; starting a saved workout runs
  several queries per exercise. Phase 11 doesn't make these worse and fixes the first two.

## 2. Baseline (1.4.0)

| Measure | Value |
|---|---|
| Unit tests | 2,195 passed, 4 skipped (126 files) |
| SQL tests | 323 passed |
| e2e | journeys 28/28, flows 9/9, status 76/76, completion 81/81, system look 38/38, games 45/45 |
| Start-up (long history, 620 workouts) | cold 1,914 ms, warm 1,236 ms |
| Set tick (median) | 85 ms |
| Initial JS (gzip) | 1,695 KB |
| Screens (iPhone 13, demo data) | Training 2.0 screens long, explore plans 7.0, exercise library 5.7 |

Before screenshots: [`docs/screenshots/phase11/before-*`](../screenshots/phase11/).

## 3. Plan

The principle is to extend what exists. No second builder, plan model, substitution system or
calendar. Training stays offline and deterministic; nothing needs a paid service. The nutrition
calculation is not touched.

### Foundation (done first, on the branch)

- **Migration v11**, columns only (1.4 ignores them): `exercise_prefs.hidden`,
  `gyms.unavailable_json`, `scheduled_workouts.original_date`, `programs.archived_at`,
  `preferences.training_json`. Tested by `tests/trainingMigration.test.ts` (upgrade with values
  unchanged, idempotent, backups carry the columns, 1.4 backups still restore).
- **Shared types**: `FocusArea` (18 diagram areas, including upper chest), `FocusLevel`
  (priority / emphasis), `VolumeStyle`, the 1.5 `TrainingPrefs` fields (focus, lagging, exercises
  to avoid, volume style, extras); `PlanSplit` gains `ulf`, `ppl_upper`, `pairs_ul`, `custom`;
  `SessionKind`, `SessionTag`, `SplitRecommendation`, `FOCUS_AREA_INFO`; premade sessions gain
  `kind`, `tags`, `emphasis`.

### Wave 1 (parallel, separate files)

| Stream | Scope |
|---|---|
| A. Plan engine | 1–7 days; every split in the brief, including 7 days as training plus active recovery; `recommendSplits` with why, frequency, session length, weekly sets, recovery, advantages and trade-offs; focus areas at two levels; muscles lagging; exercises to avoid; low-volume high-effort / standard / higher volume; cardio, mobility and conditioning extras; priority work placed earlier (fixes the ordering bug) |
| B. Premade library | Every Push, Pull and Legs variation in the brief and the other categories (upper, lower, full body, chest/back, arms/shoulders, single muscle, strength, hypertrophy, athletic, bodyweight, dumbbell only, limited equipment, short, core, mobility and conditioning), tagged; audit tests (redundancy between variations, per-session muscle caps, compound before isolation, tag consistency, level suitability); browsing by kind and tag; unique variation groups per saved plan (fixes the group-key bug); 7-day plans save active-recovery days |
| C. Exercises and substitution | One substitution engine (`core/training/substitutes.ts`) with close equivalents vs same muscle / different movement, a reason for each, equipment, unilateral/bilateral, machine/free weight, level, favourites, hidden exercises and unavailable equipment; used by the picker, the guide, the coach and the builder; guide pages gain also-called names, category, breathing, safety, personal notes, progression settings; movement-pattern filter, hide/unhide, mark equipment unavailable; demonstration coverage report and licensing review |
| D. Schedule | Rescheduling that survives plan edits (`original_date`), a rescheduled state, missed workouts (do it today / skip and continue / shift the plan), a rotation that waits for the next workout, several sessions on a day, archive and duplicate plans, duplicate/rename/replace a day, a "My training plans" list |
| E. Onboarding and tutorial | Setup cut to Welcome, About you, Body, Goals, Daily activity, Appearance; training answers move to the Training tab; an in-app tutorial (dimmed screen, highlighted element, explanation, Next / Back / Skip, progress, real tab changes) that ends by inviting the user to create a plan; replay from Profile; existing users are not shown it after updating |
| F. Workout, progression, analytics, completion | Rep range, RIR and rest on each card; a visible swap with "only today" or "also in my workout"; the routine's own alternatives offered; progression suggestions become opt-in (previous numbers stay until the user taps Use); reps, time and distance progression; coach rules for repeated struggle, recovery review and a weekday that keeps being missed; analytics additions (adherence, duration, ranges on the muscle map and exercise charts, "est." labels, load-type changes flagged); one switch for all game features; the per-second re-render and per-keystroke save fixed |

### Wave 2 (after wave 1 is merged)

| Stream | Scope |
|---|---|
| G. Guided builder | Three paths (recommended, premade then customise, from scratch); the questionnaire reusing saved answers; the muscle diagram (tap once for priority, twice for extra emphasis); split recommendation cards; slots (Push A, Pull A…) with "choose a version", preview and customise (replace, add, remove, reorder, sets, reps, rest, RIR, warm-ups, notes, rename); "fill every day for me"; save as the user's own copies |
| H. Training dashboard | Week strip (done, upcoming, rest, missed, rescheduled; tap for the day), Today's workout (name, emphasis, exercises, duration, weekly progress, Start / Preview / Edit; a recovery state on rest days with an optional freestyle workout), Strength progress for chosen lifts (recent, weight, reps, estimated 1RM, PRs, rank), Recent workouts, and the six management links |

### Integration

Merge, full unit suite, the 30 journeys from the brief as e2e scripts, the existing e2e suites,
the upgrade rehearsal from 1.4.0, performance against the baseline, after screenshots, the
report, version 1.5.0, and the deploy procedure from `09-DEPLOYMENT.md`.

## 4. Checklist

Status: ☐ to do · ◐ in progress · ☑ done (with tests where testable) · ◇ partial or fallback,
explained in the report.

| # | Brief section | Item | Stream | Status |
|---|---|---|---|---|
| 1 | Audit | Audit of 1.4.0 and baseline recorded | – | ☑ |
| 2 | Data | Migration v11, tested; backups carry the new columns | – | ☑ |
| 3 | Onboarding | Six screens; activity kept for nutrition; training answers moved | E | ☐ |
| 4 | Tutorial | In-app, highlighted, Next/Back/Skip, progress, real navigation, replay, existing users exempt | E | ☐ |
| 5 | Builder | Three paths; questionnaire; reuse saved answers | G | ☐ |
| 6 | Builder | Muscle diagram front/back, priority vs extra emphasis | G (A for the engine) | ☐ |
| 7 | Splits | 1–7 days, every listed split, explanations, nothing presented as best for everyone | A | ☐ |
| 8 | Premade | Every listed variation, audited, meaningfully different | B | ☐ |
| 9 | Customise | Slots, choose a version, preview, customise, own copies, auto-fill | G | ☐ |
| 10 | Substitution | Tiers, reasons, temporary vs permanent, unavailable equipment, hidden, favourites, separate histories | C, F | ☐ |
| 11 | Library | Guide sections, search and filters, custom exercises | C | ☐ |
| 12 | Demonstrations | Licensing review, verified only, labelled fallback, coverage report | C | ☐ |
| 13 | Schedule | Reorder, weekdays or rotation, rest days, duplicate, rename, replace, several a day, plans list, switch, pause, archive, missed workouts | D | ☐ |
| 14 | Dashboard | Week strip, Today, rest-day state, strength progress, recent workouts, links | H | ☐ |
| 15 | Workout | Card targets, swap scope, set types, autosave, no loss in guides or games, minimal taps | F | ☐ |
| 16 | Overload | Opt-in suggestions with reasons; all methods; coach rules | F | ☐ |
| 17 | Analytics | Ranges, adherence, duration, direct vs secondary, estimates labelled, no incompatible comparisons | F | ☐ |
| 18 | Completion | Summary, XP, attributes, ranks, achievements, level-up, save improvised workouts, game features off | F | ☐ |
| 19 | Design | Themes kept; System keeps its RPG look; responsive; accessible | all | ☐ |
| 20 | Offline and data | Everything but video works offline; nothing overwritten; backups complete | all | ☐ |
| 21 | Testing | 30 journeys, unit tests for recommendations, substitutions, scheduling, progression, DB | all | ☐ |
| 22 | Deploy | Release 1.5.0, guarded deploy, live checks, report | – | ☐ |
