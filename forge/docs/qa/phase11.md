# Phase 11 report: complete training experience and guided plan builder (1.5.0)

What Forge 1.5.0 adds to training, how each part was checked, and what is still open. The
audit, baseline and checklist that came first are in [phase11-plan.md](phase11-plan.md).

**How to read the test results.** Every browser result here comes from **Chromium with device
emulation** (Playwright profiles for iPhone SE, iPhone 13, a 360 px Android phone, Pixel 7, an
iPad-sized tablet and a desktop window) on Linux, including an emulated "installed app" display
mode and emulated safe-area insets. That is not Safari or WebKit, and **nothing in this phase was
run on a physical iPhone, Android phone, tablet or computer**. The checks that need a real phone
are in [section 12](#12-on-a-physical-phone).

**Status words.** Each feature is marked **complete** (built, tested, nothing known missing),
**partial** (works, with a gap listed in section 11), **fallback** (a deliberate substitute for
something that could not be done honestly, explained) or **future** (not built in this phase).

Contents:
1. [Summary](#1-summary)
2. [What was built](#2-what-was-built)
3. [Architecture and database](#3-architecture-and-database)
4. [How splits are recommended](#4-how-splits-are-recommended)
5. [How substitutes are chosen](#5-how-substitutes-are-chosen)
6. [Premade library](#6-premade-library)
7. [Exercise demonstrations](#7-exercise-demonstrations)
8. [Progressive overload and the coach](#8-progressive-overload-and-the-coach)
9. [Test results](#9-test-results)
10. [Performance](#10-performance)
11. [Limitations and remaining work](#11-limitations-and-remaining-work)
12. [On a physical phone](#12-on-a-physical-phone)
13. [Screenshots](#13-screenshots)
14. [Deployment](#14-deployment)

## 1. Summary

Forge 1.5.0 rebuilds the training side of the app around one flow: a short setup, a guided tour,
a plan built from your answers (or a premade one you adjust, or your own from scratch), a week
you can follow and rearrange, a workout screen that shows targets and swaps, opt-in progression
with reasons, and analytics that say what is an estimate. It extends what 1.4 had rather than
adding a second copy of it: there is still one plan model, one calendar, one exercise library,
one substitution engine and one progression engine.

- **Setup** is six short screens and ends on Home; no routine is built during setup.
- An **in-app tour** dims the screen, highlights the real control, moves between the real tabs and
  ends by inviting you to create a plan. It can be skipped and replayed; people updating from 1.4
  are not sent through it.
- The **guided plan builder** has three paths (built for your answers, premade then adjust, from
  scratch), a questionnaire that reuses answers you already gave, a front/back muscle map with
  priority and extra emphasis, split cards for 1–7 days with reasons and trade-offs, and
  slot-by-slot versions (Push A, Pull A…) you can preview, swap and edit.
- A **premade library** of 84 sessions and 25 plans, including 10 Push, 12 Pull and 12 Legs
  versions that are checked to be meaningfully different.
- A **substitution engine** that separates close equivalents from same-muscle alternatives, says
  why for each, respects gym equipment, hidden exercises and favourites, and never moves history.
- A **schedule** that keeps your moves when you edit a plan, shows rescheduled days, offers
  choices for missed workouts, supports rotations that wait for you, several sessions a day,
  and archived plans.
- A **Training dashboard** with a week strip, today's workout or a recovery state, strength
  progress, recent workouts and links to every training screen.
- The **active workout** shows rep range, RIR and rest per exercise, swaps for today only or
  for the saved workout, and keeps the draft through reloads, guides and games.
- **Progression suggestions** are opt-in and always explained; the **coach** spots repeated
  struggle, high volume with low recovery, under-trained muscles and a weekday that keeps being
  missed. Nothing changes your routine or weights unless you tap it.
- **Analytics** add date ranges, adherence, workout length, direct vs secondary sets, labelled
  estimates and load-type changes flagged rather than compared.
- One switch turns **all game features** off.

Nothing costs money: everything runs on the device, the Friends backend stays on its free tier,
and no AI or paid API is used for any of this. Nutrition calculations are untouched (see
[section 3](#nutrition-untouched)).

## 2. What was built

| Area | What | Status | Verified by |
|---|---|---|---|
| Audit and baseline | Four audits of 1.4.0, baseline numbers, plan and checklist | complete | `phase11-plan.md` |
| Data | Migration v11 (five columns), backups carry them, 1.4 backups still restore | complete | `trainingMigration`, upgrade rehearsal (section 9) |
| Onboarding | Welcome, About you (picture or avatar, name, units, week start), Body basics (sex, age, height, weight, optional body fat), Goals (a main goal and up to two more), Daily activity (kept for the energy estimate), Appearance (optional); ends on Home | complete | `onboarding*` tests, journey 1 |
| Tutorial | Seven steps over Home, Home editing, Training, Nutrition, Health, Profile and "Create your first plan"; Next, Back, Skip, progress; real tab changes; safe areas; reduced motion; replay from Profile; existing users exempt | complete | `tutorial*` tests, journeys 2–3 |
| Plan engine | 1–7 days; 10 split families; 7 days is training plus active recovery; focus areas at two levels; muscles lagging; exercises to avoid; volume style; cardio, mobility and conditioning extras; priority work placed early | complete | `planGenerator*`, `splits`, journeys 4–6, 8 |
| Guided builder | Three paths; 9-step questionnaire; muscle map with 18 areas; split cards; slots with versions, preview, "fill every day"; before saving: replace, add, remove, reorder, sets, reps, RIR, rest, warm-ups, notes, rename; after saving, each day is your own workout with supersets and machine settings too; remember answers | complete | `planBuilder` (24), `planEditBuilder`, `planBuilderSave`, journeys 4–10, 12 |
| Premade library | 84 sessions, 25 plans, browsing by kind and tag, audited variations, saved as your own copies | complete | `premadeAudit` (17), `premadeLibrary`, `premadeCopy` |
| Substitution | One engine, two tiers, reasons, gym equipment, hidden, favourites, level; while building and during a workout (today only or saved) | complete | `substitutes` (24), `coachGym`, `hiddenExercises`, journeys 11, 17–18, 25 |
| Exercise library | Guide sections for all 978 exercises, search, filters (muscle, equipment, pattern, difficulty, your gym, favourites, recent, hidden), custom exercises tracked like built-in ones | complete | `exerciseGuidance` (8), `exerciseSearch*` |
| Demonstrations | 310 animated drawings, 668 pictograms, labelled YouTube search for all 978, your own video link per exercise; **no verified third-party videos** | fallback | `phase11-demonstrations.md`, section 7 |
| Schedule | Weekdays or rotation, rest days, reorder, duplicate, rename, replace a day, several sessions a day, plans list, switch, pause, archive, moves kept through edits, missed-workout choices | complete | `schedule*`, `trainingJourneys` (8), journeys 13–15, 24 |
| Training dashboard | Week strip (done, upcoming, rest, missed, rescheduled; ×2 for two sessions), today's workout with weekly progress, Start, Preview and Edit, a rest or recovery state, the missed-workout choices, strength progress for up to six chosen lifts (est. 1RM labelled, ranks only with game features on), recent workouts, six links; one and two-column layouts | complete | `trainingTab` (24), journeys 13–14, `e2e/dashboard-shots.cjs` |
| Active workout | Targets, RIR, rest, previous, notes, machine settings, demo, swap scope, every set type, autosave and restore | complete | `workout*` tests, journeys 16, 18–19 |
| Progressive overload | Opt-in suggestions with reasons for every method; coach rules | complete | `progression*`, `coachPatterns` (43), journey 16 |
| Analytics | Ranges, adherence, workout length, direct vs secondary, estimates labelled, load-type changes flagged | complete | `analyticsPhase11` (10), `adherence` (13), journeys 26–27 |
| Completion and progression | Summary, XP, attributes, ranks, achievements, level-up after saving; save an improvised workout as new or into a routine; one switch for all game features | complete | `gameFeatures` (10), `progressionCompletion`, journey 30 |

## 3. Architecture and database

### Where things live

| Concern | Module | Notes |
|---|---|---|
| Plan generation | `src/core/training/planGenerator.ts` | Pure and deterministic. `generatePlan` takes answers and an exercise lookup and returns a plan draft; `SPLITS_BY_DAYS` lists the splits for each number of days. |
| Split comparison | `src/core/training/splits.ts` | `recommendSplits` builds every split that fits and returns numbers and reasons for each card. |
| Plan maths | `src/core/training/planResolve.ts` | Session length, weekly sets per muscle (`weeklyVolume`, `weeklyGroupSets`) and working sets counted once (`weeklyWorkingSets`). |
| Substitution | `src/core/training/substitutes.ts` | Pure ranking; `substitutesFor` in `src/db/repos/exercises.ts` supplies the library, gym and preferences. |
| Premade data | `src/data/premade/` | Sessions and plans as data, with kind, tags and emphasis. Never edited by the app; choosing one saves a copy. |
| Builder UI | `src/features/plans/builder/`, `src/app/plans/build.tsx` | Answers, slots and environment are plain modules; screens are thin. |
| Schedule | `src/db/repos/programs.ts`, `src/db/repos/schedule*.ts` | Regeneration keeps moved and swapped days (`keepChanges`). |
| Coach | `src/core/coach/` | Pure rules over a data snapshot; cards only open screens. |
| Tutorial | `src/features/tutorial/` | A small state machine, anchors registered by the real controls, an overlay that measures them. |

### Database (migration v11)

Five nullable columns, added with `ALTER TABLE … ADD COLUMN` only. Forge 1.4 ignores them, so a
rollback to 1.4 keeps working on the same data. Full details are in
[`docs/03-DATABASE.md`](../03-DATABASE.md) ("Version 11").

| Column | Used for |
|---|---|
| `exercise_prefs.hidden` | Exercises you hid from search and suggestions (history kept) |
| `gyms.unavailable_json` | Equipment marked "not available right now" at a gym |
| `scheduled_workouts.original_date` | Where a moved workout was first planned, so moves survive plan edits and show as rescheduled |
| `programs.archived_at` | Archived plans (kept with their history, out of the main list) |
| `preferences.training_json` | Builder answers you chose to remember (focus areas, lagging, exercises to avoid, volume style, extras) |

No table was dropped or rewritten, no existing value is changed by the migration, and the backup
format is column-dynamic, so backups made by 1.5 include the new columns and backups made by 1.4
restore into 1.5 with them left empty. `tests/trainingMigration.test.ts` checks upgrade,
idempotence, backups and restoring a 1.4 backup.

### Nutrition untouched

Nothing under `src/core/nutrition`, `src/features/nutrition`, `src/db/repos/nutrition*` or
`src/app/nutrition` changed in this phase. Setup still collects what the calculation needs (one
short Daily activity screen), so first targets are never calculated from invented inputs.
Saved calorie targets are never changed. The only nearby edit is in Settings › Goals, where the
"sessions a week right now" chips show 7 as "7+" so a higher count set during setup is kept.

## 4. How splits are recommended

Splits are built for 1 to 7 days a week:

| Days | Splits offered |
|---|---|
| 1 | Full body |
| 2 | Full body ×2, Upper / Lower |
| 3 | Full body ×3, Push / Pull / Legs, Upper / Lower / Full |
| 4 | Upper / Lower ×2, Push / Pull / Legs + Upper, body-part |
| 5 | Upper / Lower + Push / Pull / Legs, Chest & Back / Shoulders & Arms / Legs + Upper / Lower, body-part, a priority split |
| 6 | Push / Pull / Legs ×2, Arnold ×2, Upper / Lower ×3 |
| 7 | Training days plus active-recovery days (never seven hard sessions): Push / Pull / Legs, Upper / Lower, Arnold, Upper / Lower + Push / Pull / Legs or Full body, each with easy recovery days |

For each option, `recommendSplits` **builds the whole plan with your answers** and reports what
it would really be like: sessions a week, how often each muscle group is trained, session
length, working sets a week (each set counted once), sets per muscle, how recovery works, who it
suits, advantages and trade-offs. Exactly one option is labelled "Suggested for you because …",
with the reasons (your days, experience, session length, focus areas). The wording never says a
split is best for everyone; the builder says any of them can work if you can keep it up.

The choice is deterministic (`chooseSplit`): the same answers always give the same plan and the
same suggestion, offline, with no AI. Inside a plan, the generator fills movement slots with
exercises that fit your equipment and level, places focus areas earlier in the session, raises
weekly sets for areas you marked (to the guide's lower bound + 4 for priority, + 8 for extra
emphasis, each with a cap), drops exercises you chose to avoid or hid, and trims to fit your
session length. Volume style moves the weekly set targets within the usual range for your goal
and level: "low volume, high effort" aims low (at most 3 sets for a main lift, 2 for others) with
isolation work at RIR 0–1 and compounds at RIR 1, never planned failure on heavy barbell lifts
(RIR 2 as a main lift); "higher volume" aims toward the top of the range (up to 5 sets).

## 5. How substitutes are chosen

There is one engine (`src/core/training/substitutes.ts`), used by the exercise guide, the
exercise picker, the plan builder, the premade slot editor, the workout screen and the coach.

1. **Two tiers.** *Close equivalents* are the same movement: the same joint actions, at least one
   main muscle in common, the same kind of training and the same way of counting it (an incline
   Smith, machine or barbell press for an incline dumbbell press; a flat press too, ranked lower
   and labelled as a different angle). *Same muscle, different movement* trains a main muscle
   with another movement (a fly for a press) and is labelled as not a like-for-like replacement.
   Everything else is left out.
2. **Ranking.** Movement first (family, pattern, angle, muscles), then the person: favourites and
   recently done exercises rank a little higher; exercises above your level rank lower and are
   flagged; unilateral vs bilateral and machine vs free weight are labelled.
3. **Your gym.** Equipment the gym doesn't have, or that you marked "not available right now", is
   left out (or shown flagged where you asked to see everything).
4. **Hidden exercises** are left out of search, suggestions, the assistant's search and quick log;
   their history is kept.
5. **Reasons.** Every suggestion carries short reasons ("Same incline press on a Smith machine",
   "Different angle: flat"), shown in the picker and the swap sheets.
6. **History stays separate.** Swapping never moves logs, records or ranks between exercises.
   During a workout a swap can be for today only or saved into the workout; neither rewrites
   past sessions.

## 6. Premade library

84 sessions and 25 plans, all original, stored as data and copied when chosen (the premade data
itself is never edited).

| Kind | Sessions | | Kind | Sessions |
|---|---|---|---|---|
| Push | 10 | | Chest & back | 2 |
| Pull | 12 | | Shoulders & arms | 2 |
| Legs | 12 | | Chest, back, shoulders, arms (single muscle) | 6 |
| Upper | 7 | | Strength | 7 |
| Lower | 7 | | Core | 2 |
| Full body | 12 | | Conditioning, mobility, active recovery | 5 |

By training focus: 68 hypertrophy, 11 strength, 3 cardio or conditioning, 1 mobility,
1 active recovery. Library sections: Push, Pull, Legs, Upper, Lower, Full body, Chest & back,
Shoulders & arms, Single muscle, Strength, Athletic, Core, Mobility & conditioning, with tags for
equipment (dumbbell only, machines, minimal, bodyweight), length and level.

Plans by days a week: 1 day (1), 2 days (1), 3 days (6), 4 days (7), 5 days (4), 6 days (4),
7 days with recovery (2).

Every session lists exercise order, sets, reps, RIR, rest, warm-ups, muscles, equipment,
estimated length, difficulty, emphasis and substitutions. `tests/premadeAudit.test.ts` checks that
variations of the same kind are meaningfully different (shared exercises and muscle emphasis),
that no session overloads one muscle, that compounds come before isolation, that tags match the
equipment used and that beginner sessions avoid advanced lifts.

## 7. Exercise demonstrations

**Status: fallback.** The brief asked for verified, properly licensed demonstrations, and not to
fabricate or mislabel video links. What Forge has:

| Kind | Exercises | Source |
|---|---|---|
| Animated drawings | 310 | Drawn for Forge from the exercise's own joint motion |
| Pictograms | 668 | Drawn for Forge (muscles and equipment) |
| Labelled YouTube search | 978 | A search link, labelled "Search YouTube", never presented as a verified demo |
| Your own video link | any | Per exercise or per machine, stored on the device |
| Verified third-party videos | **0** | See below |

No third-party video was added: in this environment the open exercise datasets that publish
licensed media could not be reached, and a video can't be checked frame by frame for the exact
exercise from here. Rather than guess, every exercise keeps its written guide (setup, steps,
cues, breathing, safety, common mistakes, muscles, alternatives), which works offline, plus the
labelled search link. Nothing autoplays; media load only when opened. The coverage report and
licensing notes are in [phase11-demonstrations.md](phase11-demonstrations.md).

## 8. Progressive overload and the coach

Suggestions never change a routine or a weight on their own. The previous numbers stay in the
set until you tap **Use**, and every suggestion shows its reason.

| Situation | What Forge suggests |
|---|---|
| Top of the rep range at the target RIR on every working set | A small increase (the smallest step your equipment allows) |
| Inside the range | Hold the weight and add reps |
| Below the range | Hold; a smaller jump next time |
| Below the range in 2 of the last 3 sessions, or to failure 3 times with no gain | Hold, take a smaller step, or consider a close substitute for a while |
| A muscle well above the weekly set guide while readiness is low or load is unusually high | A recovery review: what is high, by how much, and options |
| A muscle under its weekly guide | Highlighted on Progress, the muscle map and the coach |
| The same weekday missed in 3 of the last 6 weeks | Move it or train one day fewer (rest days, moved workouts and recovery breaks never count) |
| Pain noted on a set | No increase is suggested |

Methods: double progression, rep progression, weight (linear), strength (percentage), bodyweight,
time, distance and manual. Nothing rewards training to failure, extra volume or training through
pain; planned rest days never break a streak.

## 9. Test results

Two release builds were tested. Most suites ran on build `20261215.004643-e8dc4a7` (and
`20261215.004813-5efd5d9`, the same code built with the stand-in Friends server,
`EXPO_PUBLIC_SOCIAL_STUB=1`). The UI audit then found one cut-off label (below). After that fix
(`1fc7a14`, one style value in the plan facts), the final build `20261215.012020-1fc7a14` (and
`20261215.012120-1fc7a14` with the stand-in server) was used for the training journeys, the plan
screens' audit, install, offline and update, and the upgrade rehearsal. All browser suites are
Chromium with device emulation.

| Suite | Scope | Result |
|---|---|---|
| Typecheck (`npm run typecheck`) | whole app, typed routes regenerated | clean |
| Unit and integration (`npx vitest run`) | 150 files (126 in 1.4.0) | **2,572 passed**, 4 skipped (opt-in generators); 2,195 in 1.4.0 |
| Friends server SQL (`npm run test:db`) | unchanged since 1.4.0 | **323 passed**, 0 failed |
| Phase 11 journeys (`e2e/training-journeys.cjs`) | the brief's 30 journeys × iPhone 13 and a 1280 px desktop window, on a fixed clock (Monday 14 December 2026, 09:30, Europe/London, en-GB) | build `e8dc4a7`: **58 of 58 passed**, 0 failed. Journey 21 (updating from 1.4) is the upgrade rehearsal below, on both devices. Final build `1fc7a14`: **58 of 58 passed** again |
| 1.4 journeys (`e2e/journeys.cjs`) | 14 journeys × iPhone 13 and Pixel 7: onboarding, gym, build a workout, warm-ups, browser killed mid-workout, finish, previous performance, progression, daily logging, check-in, export and restore, share with a friend, install and offline | **28 of 28 passed** |
| Flows (`e2e/flows.cjs`) | tap counts, reload right after a write | **9 of 9 passed** after one check was updated: "start a saved workout from Training" looked for a list of saved workouts that the 1.5 dashboard replaced with a My workouts link (section 11) |
| Status window and widgets (`e2e/status-shots.cjs`) | System and Graphite, 390 and 412 | **76 of 76**, 0 of 104 shots flagged |
| Completion and achievements (`e2e/completion-shots.cjs`) | System and Graphite, 390 and 412, reduced motion | **81 of 81** |
| System look (`e2e/system-look.cjs`) | System, Graphite and Light | **38 of 38** |
| Games (`e2e/games.cjs`) | iPhone 13 and Pixel 7 | **45 of 45** |
| Phone UI audit, default looks (`e2e/ui-audit.cjs`) | every route on iPhone 13, Pixel 7 and iPhone SE, dark and light, plus an empty profile | 828 screen checks: overflow 0, targets under 44 pt 0, contrast below AA 0, missing ARIA state 0, safe area 0, inputs 0, console errors 0, navigation errors 0. 36 toast-over-controls are the 4-second Undo toast, as in 1.4. 304 truncations reviewed (below) |
| Phone UI audit, System look | every route on iPhone 13 and Pixel 7 | 276 screen checks: all zero except 102 reviewed truncations and 13 toast-over-controls |
| Plan screens re-audited on the final build | the plan list, filtered list, a plan, a plan's workout and the builder; iPhone 13, Pixel 7 and iPhone SE in dark and light, and the System look | default looks: 30 screen checks, every category 0 except the 132 plan-list descriptions; "Workouts a week" shown in full. System look: 10 screen checks, the same (45 plan-list descriptions) |
| Install, offline and update (`e2e/pwa.spec.cjs`) | iPhone 13, Pixel 7 and desktop: installability, offline reload and logging, reload and renderer crash right after a write, browser restart, the update prompt (also during a workout), deep links, two tabs, large-database save cost | **63 of 63 passed**: the update downloaded 4 files (4.5 MB) and reused the rest; Restart warned about the running workout and kept it; large database (1,500 workouts, 30k food entries) reopened with Home in 1.3 s and saved a change in 53 ms (241 ms with the CPU slowed 4×) |
| Upgrade rehearsal from the live 1.4.0 (`e2e/upgrade.cjs --local`) | a copy of the 1.4.0 test user saved on the live site (Light theme, lime accent, Habits-first Home) | **5 of 5 passed** each way: 1.5.0 opens the data (19 workouts, 274 sets, 158 food entries, 219 water logs, 39 weigh-ins, 4 saved workouts; theme, accent and Home kept); the migrated copy opens in 1.4.0 (`f5ad8a4`) with the same rows and settings; and again in 1.5.0 |

**Truncations.** All were looked at on the screenshots. They are text clamped on purpose: plan
descriptions on the plan list (two lines, 132), the secondary-muscle line and the equipment and
"done 10×" line on exercise rows (128, as in 1.4), and the one-line exercise list on My workouts
and History cards (42). The one real case was **"Workouts a we…"** on a plan's facts on Pixel 7
(412 px), in every look: four fact tiles fitted three to a row there. They now need 140 pt each,
so phones show two per row, as iPhone 13 already did.

Found and fixed during this pass:

- **A rotation day started from the plan preview stayed open** (journey 15). Starting a
  rotation plan's next workout from the plan page's preview sheet logged the workout but did not
  complete that day, so the rotation did not move on. The preview's Start now finds the planned
  day and completes it, as starting from Training does.
- **Typed numbers could be lost if the browser was killed straight after typing** (journey 5 of
  the 1.4 suite). 1.5 had batched the workout draft's saves every 250 ms; the browser copy is now
  written on every change again (about 0.06 ms per keystroke on an 84-set workout) and the newer
  copy wins on restore. Only the database write stays batched.
- **Start-up saved the whole database** and **Progress waited for unneeded search work**
  (section 10).
- **UI audit:** the orange Endurance icon on Home's status window reached only 2.88:1 on white
  in light looks (now 3:1); Exercise filters' "Show 978 results" and a premade plan's "Save to my
  plans" were cut off on 360 px phones; and the plan facts label above.
- **Two readiness tests failed between midnight and 07:00** (a wake time "in the future"). The
  tests now fix the clock at noon; the app's rule is unchanged and was right.

## 10. Performance

These numbers come from emulation on a shared Linux machine; none were measured on a phone. "1.4.0" is a fresh build
of the released commit `f5ad8a4`. A first 1.4.0 build was discarded: two builds had been written into
one folder and left a duplicate chunk in its offline cache. Each table ran both builds side by
side in one session (Pixel 7 profile, CPU slowed 4×). Compare within a table, not with the
Phase 10 report, because the machine's speed varies from day to day.

**Bundle** (`e2e/perf.cjs bundle`, build `20261215.001103`, the release code):

| | 1.4.0 | 1.5.0 | Change |
|---|---|---|---|
| Initial JS, gzip | 1,696 KB | 1,770 KB | +4% |
| All JS, gzip | 2,356 KB | 2,484 KB | +5% |
| Lazy chunks | 96 | 97 | |
| Files precached by the service worker | 134 (9.18 MB) | 135 (9.58 MB) | +0.40 MB |

**Start-up** (`e2e/perf.cjs browser --only startup`, 5 runs each, the builds alternating; build
`2c24c8d`, which differs from the release only in the two Progress fixes below). Small is one
week of data; large is three years (620 workouts, 8,990 sets). Cold means the browser cache is
empty but the data is already there; warm is the usual reopen; slow 4G is 150 ms round trips at
1.6 Mbps. Medians in ms, [range]:

| Scenario | 1.4.0 Home shown | 1.5.0 Home shown | Change | First paint 1.4.0 / 1.5.0 | Tap Training to content 1.4.0 / 1.5.0 |
|---|---|---|---|---|---|
| Cold, small | 1,513 [1,230–1,619] | 1,533 [1,520–1,665] | +1% | 820 / 852 | 218 / 257 |
| Cold, large | 1,592 [1,588–1,704] | 1,678 [1,568–1,754] | +5% | 820 / 840 | 214 / 317 |
| Warm, small | 1,015 [1,003–1,028] | 1,080 [1,041–1,112] | +6% | 536 / 536 | 186 / 367 |
| Warm, large | 1,120 [1,104–1,141] | 1,343 [1,247–1,366] | +20% | 536 / 540 | 204 / 264 |
| Cold, large, slow 4G | 10,292 [10,243–10,379] | 10,712 [10,618–10,754] | +4% | 9,356 / 9,772 | 255 / 384 |

A second run of the warm cases with 9 runs each gave Home +15% (large: 1,318 → 1,521) and +11%
(small: 1,163 → 1,295). The longest single task before Home is within 11 ms of 1.4's in every
case, and the JavaScript heap is up to 2 MB larger. On slow 4G, first paint is 0.4 s later too:
that is the larger download.

**Screens** (`e2e/perf.cjs browser --only ui`, large history, warm, 5 runs; build
`20261215.001103`). Medians in ms, 1.4.0 → 1.5.0:

| Step | 1.4.0 | 1.5.0 |
|---|---|---|
| First visit to Training / Nutrition / Health / Profile, to content | 231 / 118 / 148 / 114 | 344 / 138 / 156 / 128 |
| Back to Home, to content | 51 | 69 |
| History, open | 185 | 219 |
| History, scroll to the end of 3 years | 6,611 | 8,073 (see below) |
| A workout in History, open | 382 | 393 |
| Exercises, open | 332 | 352 |
| Exercise search, per keystroke ("bench") | 63 | 69 |
| An exercise's screen, open | 442 | 450 |
| Progress, open | 669 | 838 |
| Progress, switch to 1 year | 288 | 331 |
| Weight, open | 180 | 186 |

**Logging speed** (`e2e/completion-shots.cjs perf`, three years of history, 3 runs of 8 ticks each,
the app opened on Home first as in use; build `20261215.001103`):

| Build | Tick to the next frame showing it done, median [range] | Main-thread long tasks in the 1.5 s after a tick, median [max] | Long tasks in the 3 s after opening the workout, median count / total |
|---|---|---|---|
| 1.4.0 | 129 ms [99–747] | 373 ms [1,189] | 8 / 1,251 ms |
| 1.5.0 | 88 ms [71–133] | 173 ms [242] | 6 / 958 ms |

Ticking a set is quicker than in 1.4, and the work behind it is roughly halved: 1.5 saves the
workout draft to the database at most every 250 ms rather than on every change. The draft is still
mirrored to browser storage on every change, so nothing typed is lost if the app is closed (journey
5 checks this).

**Fixed during this pass:**

- **Start-up saved the whole database.** The first measurements had Home 13–16% later on most
  starts. Logging every database write during start-up turned up exactly one: the tour's state was
  read at launch and then written back unchanged on every start. On the web, any write makes Forge export and save the
  whole database (tens of ms with three years of data) before Home is idle. Start-up now reads
  the state without writing it back; a unit test checks this, and start-up now makes no database
  writes at all, with either data set. Cold starts went from +6% and +16% to +1% and +5%. Warm
  starts did not clearly improve (+13% and +15% before; +6% to +20% across two runs after).
- **Progress opened 0.3 s later than in 1.4** (1,082 against 739 ms). The coach behind it looks
  up alternatives for your lifts. In 1.5 those come from the substitution engine, which read the
  exercise index, and the index built search data for all ~1,000 exercises up front. Search data
  is now built only when you search. The coach also ranked swaps for every exercise of the next
  planned workout, though it only suggests swaps for equipment your gym doesn't have; it now
  ranks only those. Progress now opens in 838 ms against 1.4's 669 ms in the same run. This also
  helps the coach widget, exercise pages and a plan's session pages.

**What remains slower:**

- A warm start shows Home about 0.1–0.2 s later (+6% to +20% across runs), and the first visit to
  Training takes about 0.1 s longer. Both figures are with the CPU slowed 4×; later visits are as quick as in 1.4. CPU
  profiles of both builds show no single cause. The warm-start difference is spread thinly
  across start-up, and the Training difference is spread over rendering, database reads and
  plan calculations for the larger dashboard (week strip, today's workout, strength progress,
  recent workouts).
- Progress still opens about 0.17 s later. That is the new adherence, workout length and
  under-trained sections, and the coach's per-lift alternatives.
- **History scroll to the end (not new in 1.5).** Two 1.5.0 timing runs took 73 and 88 s to
  scroll to the end, against 6–13 s otherwise. A closer look found that after a fast scroll to the
  very bottom of three years of workouts, the list sometimes keeps re-rendering on its own: it
  flips between two sets of rendered cards, keeping the main thread busy most of the time with
  the CPU slowed 4×.
  With 10 tries on each version, this happened in 3 of 10 on 1.4.0 and 2–3 of 10 on 1.5.0. The
  History screen's code did not change in this phase, so it was not introduced here. It looks like
  React Native Web's list virtualisation fighting itself at the end of a list whose rows differ in
  height. A fix is left for later: changing the list's render window brought back a blank-screen
  bug in an earlier phase.

**Long history in the journeys** (J27, `e2e/training-journeys.cjs`): restoring a backup of 495
workouts took 5.9 s on the iPhone profile and 5.4 s on the desktop profile; each training screen
then opened in 0.9–1.3 s.

## 11. Limitations and remaining work

- **No physical-device testing.** Every browser check here is Chromium with device emulation;
  Safari and WebKit were not run. Section 12 lists what to try on a real phone.
- **Demonstrations (fallback).** No verified third-party videos (section 7). 668 exercises show a
  still pictogram rather than an animation. To add verified videos later, follow the oEmbed
  procedure in `docs/14-EXERCISE-EDUCATION.md`.
- **Weekly volume on plan pages is per muscle group.** The builder's split cards and the plan
  pages show six groups (chest, back, shoulders, arms, legs, core); legs includes calves, glutes,
  adductors and so on. Per-muscle sets are on the muscle map (Training › Muscle map), not on the plan.
- **"Shift my plan" marks are kept on this device only.** They make shifted days look planned
  rather than moved. They are not in backups, so after a restore (or on another device) those
  days show the dashed "rescheduled" ring, as in 1.4. The workouts and dates themselves are in the
  backup; nothing is lost.
- **Recommendations are rules, not AI.** Split suggestions, volume targets and substitutes follow
  written rules from the training guide (sections 4–5); they are deterministic and offline, and
  they say so. They do not learn from your results beyond the progression and coach rules.
- **Rolling back to 1.4** keeps all data. 1.4 ignores the five new columns, so archived plans
  show as paused plans, hidden exercises reappear in search, gym equipment marked "not available
  right now" counts as available, and remembered builder answers are not used.
- **Some screens are a little slower than in 1.4** (section 10, emulation with the CPU slowed 4×).
  A warm start shows Home about 0.1–0.2 s later. The first visit to Training takes about 0.1 s
  longer, and Progress about 0.17 s longer; both do more than before. Logging a set is quicker
  than in 1.4. No single cause was found for the rest.
- **Starting a saved workout that isn't planned today takes one more tap.** The Training tab in
  1.4 listed saved workouts; the 1.5 dashboard has today's workout, the week and a My workouts
  link instead, so it is Training › My workouts › Start (3 taps, 2 in 1.4). Today's planned
  workout still starts with one tap, and on a day with nothing planned Today offers "Choose a
  saved workout".
- **History can keep re-rendering at the very bottom of a long list.** This is not new in 1.5:
  it happened in 3 of 10 tries on 1.4.0 and in 2–3 of 10 on 1.5.0 (section 10). It is left for a
  separate fix.
- **Linting.** The project has no ESLint configuration, and `expo lint` would create one with
  packages from a host this environment can't reach. The code checks are TypeScript (strict) and
  the unit and SQL tests.
- **Friends** was not changed in this phase and was not run against a real Supabase project.

## 12. On a physical phone

**Nothing in this phase has been tested on a real phone, tablet or computer.** Profile › Check
this device now has a **Training (1.5)** group with nine checks, also printed in
`docs/11-DEVICE-TESTING.md`:

1. Replay the app tour (highlights clear of the notch and home bar; screen reader).
2. Build a plan with the muscle map (finger-sized muscles, readable split cards).
3. Premade plan with your own versions (the library plan stays unchanged).
4. Training dashboard (week strip fits; day states; rest-day recovery).
5. Swap an exercise for today (the routine keeps the original; separate histories).
6. A missed workout ("Do it today" or "Shift my plan"; rest days never missed).
7. A progression suggestion (nothing changes until "Use suggestion").
8. Close Forge mid-set (typed numbers survive the app being swiped away).
9. One switch for game features.

The earlier checks still apply, especially installing from Safari, the rest timer with the
screen locked, offline use, and installing an update over existing data.

## 13. Screenshots

All are Chromium emulation, PNG at 2× (iPhone 13, 390 × 844 CSS px, unless the name says SE,
tablet or desktop), under [`docs/screenshots/phase11/`](../screenshots/phase11/). The full list is
in the [screenshots README](../screenshots/README.md).

| Files | What |
|---|---|
| `before-*`, `after-*`, `compare/` | The same training screens on 1.4.0 (`f5ad8a4`) and 1.5.0 (`20261215.012020-1fc7a14`), and side by side ([table with screen lengths](../screenshots/README.md#before-and-after-140--150)) |
| `onboarding-*`, `tutorial-*` | The six setup screens and the seven tour steps on iPhone SE, iPhone 13, tablet and desktop |
| `builder-rec-*`, `builder-pre-*`, `builder-scr-*` | The three builder paths: questionnaire, muscle map, split cards, versions, review and save |
| `library-*` | The premade library, a plan, a Push version and an active-recovery session |
| `exercises-*` | The guide, alternatives with reasons, the picker's tiers, hidden exercises, gym equipment, the swap sheet |
| `schedule-*`, `dashboard-*` | Plans, the week editor, two sessions on a day, a rotation, missed and rescheduled days; the Training dashboard in each state on phone, tablet, desktop and the System look |
| `workout-*` | A suggestion before and after "Use", the swap choice, timed and rep sets |
| `analytics-*` | Coach cards, exercise charts with a machine change flagged, muscles over 12 weeks, consistency, workout length, game features off |
| `journeys/` | Six moments from the Phase 11 journeys |

Screen lengths on iPhone 13 with the demo data, 1.4.0 → 1.5.0: Training 2.0 → 2.3, Explore plans
7.0 → 3.5, Exercise library 5.7 → 5.7, an exercise 4.6 → 5.9, Progress 5.4 → 6.5.

## 14. Deployment

Deployed on 15 December 2026 (times UTC):

1. `main` fast-forwarded from `d4a5d4e` (the Phase 10 report) to `75b16e7` at 01:43:53. The Pages
   guard **cancelled** the automatic "pages build and deployment" run before it published, and
   the site still served 1.4.0 at 01:44:20.
2. "Deploy site + Forge to GitHub Pages", dispatched on `main` at 01:44:24: build (with the
   typecheck and unit tests), deploy and verify all **succeeded**, finished 01:48:20.
3. Live: https://ferrebeejayden.github.io/forge/ serves **1.5.0, build
   `20261215.014631-75b16e7`** (commit `75b16e7`). `version.json`, the page's build stamp and the
   service worker agree.
4. The deployed code differs from the tested final build (`1fc7a14`) only in the release date
   in the notes (14 → 15 December) and in two tests' clean-up callbacks (a typecheck fix);
   everything else since then is documentation.

Checks against the live site afterwards (`e2e/prod.cjs` and `e2e/upgrade.cjs`; Chromium with
iPhone 13 and Pixel 7 emulation through this environment's proxy, **not physical phones**):

| Run | Result |
|---|---|
| Two phone profiles saved on the live 1.4.0 just before the deploy (a workout with 2 sets, a food entry and 16 oz of water) reopened | **18 of 18 passed**: the old version kept until "Update ready" and Restart; same workout, sets, food and water; "What's new in Forge 1.5.0" shown once; Profile shows 1.5.0; no console errors |
| The customised 1.4.0 user (journey 21): Light theme, lime accent, Habits-first Home with the workout card hidden | **5 of 5 passed**: update offered and applied (`20261208.225618-f5ad8a4` → `20261215.014631-75b16e7`); look and Home kept; 19 workouts, 274 sets, 158 food entries, 219 water logs, 39 weigh-ins and 4 saved workouts, all still there |
| Fresh visitor on the new version, both phones | **42 of 42 passed**: app shell, manifest, all 135 precached files match their hashes, no source or docs published, portfolio page byte-identical, onboarding to Home, deep links, a workout with the rest timer, bundled food search, an Open Food Facts barcode lookup, offline use of all five tabs, backup and restore; Welcome visible in 1,453 ms (iPhone) and 1,558 ms (Pixel) on a cold cache |
| The same suite on the live 1.4.0 before the deploy | 42 of 42 on the second run. The first run's iPhone profile lost one navigation (`net::ERR_ABORTED` opening Nutrition through the proxy), so its food entry was never logged and three later checks followed from that (38 of 42); the Pixel profile passed everything. The second run's profiles are the ones reopened above |

**Rollback**, if 1.5.0 has to be withdrawn: dispatch "Deploy site + Forge to GitHub Pages" with
`ref` = the 1.4.0 commit `f5ad8a4` (`docs/12-RELEASES-AND-ROLLBACK.md`). Section 9 shows 1.4.0
opening data that 1.5.0 has migrated, with nothing lost; section 11 lists what 1.4 ignores.
