# Phase 11.1, stream B: workout generator quality

Scope: how the plan builder sizes workouts, how muscle priorities work, training preferences (volume apart from effort), and duration estimates. Plan length (8/7/6 weeks), session order and the existing guarantees were left alone. Those guarantees are: every big muscle trained, A/B variety, avoided exercises never used, equipment respected, rotations, and 7-day plans with active recovery.

## How this was measured

- **Routines.** Routines come from the generator with the same answers as the 1.5.0 baseline (`qa/p111/baseline.json`, taken from 1.5.0's code). The default is intermediate, 4 days, 60 minutes, full gym, hypertrophy, fixed weekdays, unless the case name says otherwise. The 1.5.0 numbers are that baseline. The "after" numbers come from this branch, after merging the integration branch.
- **1.5.0 estimates.** The "real estimate" column for 1.5.0 is 1.5.0's own routines measured with the new estimator. It shows how long those sessions would actually take, next to the single number 1.5.0 showed.
- **Browser checks.** These ran in headless Chromium through Playwright with an iPhone 13 viewport, touch and user agent, plus a 1280×800 desktop. They are emulation only: not physical devices, and not Safari or WebKit.

## Before and after

Sets are working sets. Chest movements counts the most exercises that train the chest directly in one session; incline pressing counts as chest. Minutes are the range the app now shows, covering every session in the plan.

| Case | Sets a week, 1.5.0 → after | Sets a session | Exercises a session | Chest movements (max) | Minutes: 1.5.0 label (real estimate) → after |
|---|---|---|---|---|---|
| Beginner, 3 days, 60 min | 52 → 36 | 17–18 → 12 | 7 → 5 | 1 → 1 | "~60" (55–75) → 40–55 |
| Beginner, 5 days, 60 min | 76 → 58 | 14–17 → 10–12 | 6–7 → 4–5 | 3 → 2 | "~45–60" (45–70) → 35–55 |
| Beginner, 5 days, chest + upper chest + side delts + arms | 82 → 59 | 14–19 → 11–12 | 6–7 → 4–5 | 4 → 2 | "~45–60" (45–75) → 35–55 |
| Intermediate, 4 days, 60 min | (not in baseline) → 60 | 14–16 | 5–7 | 2 | 50–65 |
| Intermediate, 5 days, 60 min | 89 → 74 | 17–18 → 14–15 | 6–7 → 5–6 | 3 → 2 | "~55–60" (50–75) → 45–65 |
| Advanced, 6 days PPL, 75 min, standard | (not in baseline) → 99 | 13–18 | 4–6 | 3 | 40–75 |
| Advanced, 6 days PPL, 75 min, high volume | 124 → 112 (117 before the integration fix below) | 19–22 → 18–19 | 6–7 → 6 | 4 → 3 | "~60–70" (60–90) → 55–80 |
| Intermediate, 4 days, 45 min, low volume | 42 → 32 | 10–11 → 8 | 4–5 → 4 | 2 → 2 | "~40–45" (40–50) → 30–40 |
| Intermediate, 4 days, 60 min, machines | 70 → 62 | 17–18 → 15–16 | 6–7 → 5–7 | 2 → 2 | "~60" (55–75) → 45–65 |
| Beginner, 3 days, 45 min, home dumbbells | 37 → 29 | 12–13 → 9–10 | 5 → 4 | 1 → 1 | "~45" (40–55) → 35–45 |
| Intermediate, 4 days, 60 min, ten focus areas | 78 → 64 | 16–22 → 16 | 6–7 → 5–7 | 4 → 3 | "~60" (55–75) → 50–65 |
| **Low volume, high effort** (intermediate, 4 days, 60 min; compounds 1 RIR, isolation 0) | (new) → 40 | 10 | 5 | 2 | 35–50 |
| **Fully custom preferences** (advanced, 4 days, 75 min, the two-hard-sets example) | (new) → 56 | 12–16 | 6–8 | 3 | 45–75 |

Advanced high volume still lands at 112 sets a week, and the test matrix checks it stays at 110 or more and more than 1.1 times standard. Experienced lifters who choose high volume still get it; it just fits the time they gave.

**Changed at integration (usability journey U4).** This stream fitted each session's point estimate to the time chosen, so the 75-minute high-volume plan showed Push A and Legs B as "70–85 min". Sessions are now fitted so the top of the range the app shows stays within 5 minutes of the time chosen (`planGenerator.ts`, `budget`). At 60 minutes or less nothing changes. At 75 minutes the advanced high-volume plan above went from 117 to 112 sets a week and from 55–85 to 55–80 minutes; the other rows in the table are unchanged. The test matrix now checks the top of the range too.

### Beginner, 3 days, 60 minutes

1.5.0 showed "~1 h" for each session; with the new estimator those sessions take 55–75 minutes.

| 1.5.0, Full Body A (18 sets, "~1 h") | After, Full Body A (12 sets, 45–55 min) |
|---|---|
| Back Squat (Barbell) 3 × 6–10, 3 RIR | Back Squat (Barbell) 3 × 6–10, 3 RIR, 1 warm-up |
| Bench Press (Barbell) 3 × 6–10, 3 RIR | Bench Press (Barbell) 3 × 6–10, 3 RIR |
| Seated Row (Cable) 3 × 8–12 | Seated Row (Cable) 2 × 8–12 |
| Seated Leg Curl (Machine) 2 × 10–15 | Seated Leg Curl (Machine) 2 × 10–15 |
| Single-Arm Lateral Raise (Cable) 3 × 10–20 | Single-Arm Lateral Raise (Cable) 2 × 10–20 |
| Rope Pushdown (Cable) 2 × 10–15 | (biceps and calves are on other days) |
| Standing Calf Raise (Machine) 2 × 10–15 | |

Full Body B and C follow the same pattern: 17 sets and 7 exercises become 12 sets and 5 exercises. B keeps the lat pulldown; a beginner never gets an unassisted pull-up.

### Advanced, 6 days, push/pull/legs, high volume, 75 minutes: Push A

| 1.5.0 (22 sets, 4 chest movements, "~70 min", really 75–90) | After (20 sets, 3 chest movements, 70–85 min) |
|---|---|
| Bench Press (Barbell) 4 × 6–10 | Bench Press (Barbell) 4 × 6–10, 2 warm-ups |
| Incline Bench Press (Dumbbell) 3 × 8–12 | Incline Bench Press (Dumbbell) 3 × 8–12 |
| Seated Shoulder Press (Dumbbell) 3 × 8–12 | Seated Shoulder Press (Dumbbell) 3 × 8–12 |
| Single-Arm Lateral Raise (Cable) 4 × 10–20 | Single-Arm Lateral Raise (Cable) 4 × 10–20 |
| Rope Pushdown (Cable) 3 × 10–15 | Rope Pushdown (Cable) 3 × 10–15 |
| Pec Deck (Machine) 2 × 10–15 | Pec Deck (Machine) 3 × 10–15 |
| Chest Dip 3 × 8–15 | (a fourth chest movement in one session is now over the limit) |

### Intermediate, 4 days, 45 minutes, low volume

| 1.5.0, Upper A (10 sets, "~45 min") | After, Upper A (8 sets, 35–40 min) |
|---|---|
| Bench Press (Barbell) 3 × 6–10, 2 RIR | Bench Press (Barbell) 2 × 6–10, 2 RIR, 2 warm-ups |
| Seated Row (Cable) 3 × 6–10, 1 RIR | Seated Row (Cable) 2 × 6–10, 1 RIR |
| Incline Bench Press (Dumbbell) 2 × 8–12, 1 RIR | Incline Bench Press (Dumbbell) 2 × 8–12, 1 RIR |
| Wide-Grip Lat Pulldown (Cable) 2 × 8–12, 1 RIR | Wide-Grip Lat Pulldown (Cable) 2 × 8–12, 1 RIR |

Low volume now means about 2 hard sets per exercise and fewer exercises. When the user has not chosen an effort, isolation work goes to 0–1 RIR. That is the "Low volume, high effort by default" line in the plan's reasons.

### Low volume, high effort (preferences chosen separately)

Volume: Low. Effort: compounds 1 RIR, isolation 0 RIR. Intermediate, 4 days, 60 minutes. The plan uses less time than the user gave and says why ("40 hard sets a week is plenty to grow on at your experience…").

| Upper A (10 sets, 40–50 min) | Lower A (10 sets, 35–45 min) |
|---|---|
| Bench Press (Barbell) 2 × 6–10, 1 RIR, 2 warm-ups | Back Squat (Barbell) 2 × 6–10, 1 RIR, 2 warm-ups |
| Seated Row (Cable) 2 × 6–10, 1 RIR | Romanian Deadlift (Barbell) 2 × 8–12, 1 RIR |
| Incline Bench Press (Dumbbell) 2 × 8–12, 1 RIR | Seated Leg Curl (Machine) 2 × 10–15, 0 RIR |
| Wide-Grip Lat Pulldown (Cable) 2 × 8–12, 1 RIR | Leg Extension (Machine) 2 × 10–15, 0 RIR |
| Single-Arm Lateral Raise (Cable) 2 × 10–20, 0 RIR | Standing Calf Raise (Machine) 2 × 10–15, 0 RIR |

### Fully custom preferences: the user's example

This is an experienced lifter using the "Two hard sets per exercise" preset. It is one tap in the builder's Style step and in Settings › Training preferences, and it is never a default:

- 2 working sets per exercise;
- compounds 6–8 reps, isolation 8–15 reps;
- about 1 rep in reserve, with the last set one rep closer;
- 3-minute rests on compounds and 2-minute rests on isolation;
- a warm-up set before every loaded compound.

It was run as advanced, 4 days, 75 minutes. The recommended split for long sessions is the body-part split.

| Chest & Back (14 sets, 55–70 min) | Effort per set |
|---|---|
| Bench Press (Barbell) 2 × 6–8, 2 warm-ups | 1 RIR on both sets: a heavy free-weight compound never goes below 1 for experienced lifters, so the last set stays at 1 |
| Seated Row (Cable) 2 × 6–8, 1 warm-up | 1 RIR, then 0 on the last set |
| Incline Bench Press (Dumbbell) 2 × 6–8, 1 warm-up | 1 RIR on both sets (heavy free weight) |
| Wide-Grip Lat Pulldown (Cable) 2 × 6–8, 1 warm-up | 1, then 0 |
| Pec Deck (Machine) 2 × 8–15 | 1, then 0 |
| Straight-Arm Pulldown (Cable) 2 × 8–15 | 1, then 0 |
| Kneeling Crunch (Cable) 2 × 8–15 | 1, then 0 |

The plan's reasons list the preferences and say what they cost: "With 2 sets per exercise, back, quads and hamstrings get fewer than 12 sets a week. More sets per exercise, longer sessions or another training day would add more."

## Root causes in 1.5.0

1. **Spare time filled every muscle to its cap.** After the minimums were met, any time left over added sets until each muscle reached the top of its range. A 60-minute beginner session ended up with 17–18 sets.
2. **There was no overall workload budget.** The only limit was 25 sets per session (`SESSION_SET_CAP`) and 12 per muscle per session (`SESSION_MUSCLE_CAP`), whatever the user's experience or available time.
3. **The duration estimate was optimistic.** It counted a flat 40 seconds per set plus the rest. Reps, one-sided work, set-up, warm-up sets and timed sets were not counted, so a session shown as "~60 min" really took 55–75 minutes, and the generator filled sessions against that low estimate.
4. **Upper days required seven lifts**, which forced three or four exercises onto small muscles.
5. **There was no limit on exercises per muscle.** A push day could have four chest movements: bench, incline, pec deck and dips.
6. **Priorities added sets** instead of moving them, so every extra focus area made the week longer. Upper chest also counted on top of chest, so choosing both counted the incline work twice.
7. **There was no beginner filter.** A beginner could get unassisted pull-ups or dips, and 0–1 RIR on heavy barbell lifts.
8. **Effort was tied to volume.** "Low volume, high effort" was the only way to get sets close to failure. Rep ranges were one choice for everything, and there was no choice for warm-ups or rest.

## Budget rules (implemented)

`workloadBudget({ level, sessionMinutes, volumeStyle, hardDays })` in `src/core/training/planGenerator.ts` returns these limits:

| Limit | Beginner | Intermediate | Advanced |
|---|---|---|---|
| Working sets per session at 30 / 45 / 60 / 75 / 90 / 120 min (standard volume; interpolated between) | 7 / 10 / 12 / 14 / 16 / 18 | 8 / 12 / 16 / 19 / 21 / 23 | 9 / 13 / 17 / 20 / 23 / 25 |
| Working sets per week (standard) | 60 | 90 | 110 |
| Lifting exercises per session | up to 6 | up to 7 | up to 8 |
| Exercises training one muscle directly in one session (upper chest counts as chest) | 2 | 3 | 3 |
| Direct sets for one muscle in one session | 8 | 10 | 11 (12 on high volume) |
| Effort floor on heavy free-weight compounds (squat, deadlift, barbell and dumbbell presses) | 2 RIR | 1 RIR | 1 RIR |

More rules:

- **Volume style.** Low volume keeps 70% of the session budget and 65% of the weekly budget. High volume allows 120% and 125%. Sets per exercise are at most 3 for main lifts and 2 otherwise on low volume, and up to 5 on high volume (4 for beginners).
- **Many training days.** The weekly budget is shared between the days, but a session never drops below 6 sets. The session limit is also never above 25.
- **Time.** Every session is fitted to the user's minutes with the same estimator the app shows, so its point estimate is at most the minutes plus about 5 and (since integration) the top of the range it shows is at most the minutes plus 5. The test matrix checks both for every level × 2–6 days × 30–90 minutes × three styles.
- **Spare time.** On standard volume, spare time takes a muscle only about a third of the way into its usual range, and on low volume only to its target. Only high volume goes up to the cap.
- **Order of balancing.** Main-muscle minimums come first, then focus areas. Sessions are first kept within their limits for sets per muscle, total sets and exercises. When the user chose their own sets per exercise, an exercise is dropped before its sets are cut.
- **Beginners** never get the hard bodyweight patterns: strict pull-ups, chin-ups, dips, pistols, nordics, handstand work or one-arm variations. They get a pulldown, an assisted or band version, or failing that the lowering-only version. The reasons name what was held back.
- **Effort clamps.** The effort the user chooses is clamped on heavy free-weight compounds to the floor above, and the plan says which lifts were clamped and why. Machines, cables and isolation work take the chosen effort as is.

## Muscle priorities (implemented)

- **The workload is shared, not added to.** A focus area aims about 3 sets a week above where it starts (priority) or about 6 above (extra emphasis). It aims for at least its level's target and never past its cap. Sets move to it from areas that are above their own minimum, a spare slot is used only if 2 donor sets pay for it, and on focus checks an accessory can be dropped and its sets transferred. The week stays within the budget. The test matrix checks that focus plans stay within the budget and within 1.1 × the same plan without focus, even with everything chosen.
- **Priority work comes earlier.** Focus work comes before other small-muscle work on the days that train it. Session order and the split's order are otherwise unchanged.
- **Upper chest is part of the chest.** Its incline work aims at about half a focus area's sets. When chest is also a focus, only the chest target counts, so the two are never counted twice. Upper chest is then about which presses are used and in what order.
- **The plan explains the trade-off.** It says which areas gave sets: "Focus areas get their extra sets by moving them, not by making the week longer: …". It describes each focus area with the same numbers as the breakdown, for example "side delts 4 direct sets a week (about 8 counting exercises where it helps) over 2 sessions".
- **It warns about dilution but still allows it.** With five or more distinct focus areas, the plan says "You chose N focus areas … prioritising everything is close to prioritising nothing". It still builds the plan, and it names any focus area that ends up with no more direct sets than the same answers without focus areas.
- **The breakdown lists every area.** The plan preview's "Weekly sets per muscle" now shows every focus area, grouped Chest, Back, Shoulders, Arms, Legs, Core. Direct sets show as the number and a solid bar. The estimated extra from exercises where the muscle only helps (half a set each) shows as "+n" and a lighter bar. A ★ marks focus areas, and the typical range is shaded for the main muscles.

## Training preferences (implemented)

These are stored in `profile.training_prefs.prescription`, inside the existing JSON column; there is no migration. Old profiles read as "everything automatic", and the legacy `repRange` is kept as the compound range when there is no `compoundReps`.

| Setting | Choices | Automatic |
|---|---|---|
| Volume (separate from effort) | Low, Standard, High | Standard |
| Working sets per exercise | 2–5 | 2–4 by experience and exercise; fewer on low volume |
| Compound reps | 3–5, 4–6, 5–8, 6–8, 6–10, 8–12 | By goal and slot |
| Isolation reps | 8–12, 8–15, 10–15, 12–20, 15–25 | By goal and slot |
| Effort on compounds / isolation | 0, 1, 2, 3 RIR | About 2 on big lifts and 1 on isolation; beginners 2–3 |
| Last set one rep closer to failure | on / off | off |
| Rest on compounds | 1½, 2, 3, 4, 5 min | By slot |
| Rest on isolation | 45 s, 1, 1½, 2, 3 min | By slot |
| Warm-up sets | Auto, Every compound, None | Auto |

- **Where.** The builder's Style step has "Sets, reps and effort", built with `PrescriptionFields`. Settings › Training preferences has the same fields in a new section. Short explanations are behind the info buttons: RIR, working sets, warm-ups, progressive overload and the effort topic.
- **Beginners** keep automatic settings unless they choose otherwise. Their effort floor on heavy free weights is 2 RIR, and the field says so.
- **Per-set targets.** A plan exercise has one RIR for every set, plus an optional harder last set (`lastSetRir`). The saved workout gets that last set's own target, so the user's "first set about 1, second 0–1" is kept as 1, then 0. Fully separate targets for every set are not supported in a plan, and the builder says so. The hint under "Last set one rep closer to failure" says "otherwise every set of an exercise has the same target". The Effort explanation says "A plan gives each exercise one effort for all its sets… For a different target on every set, edit the saved workout after you save the plan", and saved workouts do support a target per set. Hand-editing an exercise's RIR clears the harder last set, so the edit applies to every set.

## Duration estimate (implemented)

There is one estimator, `estimateDuration(exercises, defaultRestSec = 120)` in `src/core/training/templateStats.ts`. It returns `{ seconds, minutes, low, high }`. The point estimate is rounded to 5 minutes, and the range is 0.92× to 1.12× of it, rounded to 5. It adds up:

- for each exercise, set-up by equipment: barbell 2 min, machines and cables about 1 min, dumbbells 45 s, bodyweight and bands 30 s;
- for each warm-up set, 30 s plus 60 s rest;
- for each working set, 15 s to start plus 3.5 s a rep (the set's target or the middle of its range, else 10). One-sided work counts both sides and 10 s to switch. A timed set counts its planned length;
- the rest after each working set, taken once per round in a superset.

Every screen uses it, through `estimateLabel` ("50–60 min", or "~45 min" when the range is one value) and `estimateSpoken` ("50 to 60 minutes"):

- builder split cards ("About 45 to 55 minutes a session");
- slot rows and the version sheet;
- the review's "Session length" fact (the range across the plan's sessions);
- each session's header (SessionBlock: "5 exercises · 12 sets · 45–55 min");
- plan cards and the plans list;
- premade session pages;
- saved workouts, the workout preview and Training's today card;
- the new version comparison and switch-version sheet.

The generator fits sessions with the same estimate. A database test checks that a session in the review and the saved workout made from it give the same minutes and range.

## Browser checks (Chromium emulation)

`node e2e/training-journeys.cjs <dist> --only 4,5,6,7,8,9,10,11,12` was run on a PWA built from this branch after merging the integration branch (build f38a075), on the iPhone 13 and desktop profiles. 14 of 18 runs passed: journeys 4, 6, 7, 9, 10, 11 and 12 passed on both profiles. Journeys 5 and 8 failed on both, at the assertions below. Those assertions check 1.5.0's volume numbers, so they were left unchanged rather than loosened:

- **Journey 5** (intermediate, 5 days) expects every row of the weekly breakdown to have at least 4 sets. The breakdown now lists every focus area, and the number is direct sets only. The rows under 4 are:
  - front delts 3 (+8 from presses);
  - rear delts 3 (+7 from rows);
  - triceps 3 (+8.5 from presses);
  - traps, lower back, forearms, abs and obliques at 0 direct sets, since nobody chose them.

  The 1.5.0 list's eight main muscles (chest, back, side delts, biceps, triceps, quads, hamstrings, glutes) still have at least 4 when counted as in 1.5.0, as direct sets plus half sets from exercises where the muscle helps.
- **Journey 8** expects side delts, biceps and triceps each to gain sets when front, side and rear delts get priority and biceps and triceps get extra emphasis, on 4 × 60 minutes. Biceps (4 → 8 direct) and triceps (2 → 8) gain. Side delts keep 4 direct sets, because the five focus areas share four full 16-set sessions. Counted as in 1.5.0, side delts go from 5.5 to 7.5. The plan now says so: "Side delts gets no more direct sets than without focus areas: the other focus areas and every main muscle's minimum take the room first…".

Screenshots, iPhone 13 viewport in Chromium, dark theme, are in `docs/screenshots/phase11.1/B/`:

- `before-style.jpg`, `after-style.jpg`: the volume question (Low, Standard, High) before and after.
- `after-style-two-hard-sets.jpg`: the new effort, rest and warm-up fields with the two-hard-sets preset, intermediate level.
- `before-review-beginner-3d-facts.jpg`, `after-review-beginner-3d-facts.jpg`: the review's facts, "~60 min" before and "40–55 min" after.
- `before-review-beginner-3d-workout.jpg`, `after-review-beginner-3d-workout.jpg`: Full Body A before (7 exercises, 18 sets, "~1 h") and after (5 exercises, 12 sets, "45–55 min").
- `before-muscles-intermediate-4d-focus.jpg`, `after-muscles-intermediate-4d-focus.jpg`: the weekly sets per muscle with upper chest and side delts as priorities; before, eight rows; after, every area with direct and estimated sets.
- `after-settings-training-prefs.jpg`: Settings › Training preferences, "Sets, reps and effort".

## Future work (not done here)

- Separate targets for every set (for example 2, 1, 0 RIR across three sets). Today there is one target per exercise plus an optional harder last set.
- Learning the user's own pace for the estimate, from logged durations. The estimate is still a model; the range makes that visible.
- Letting a priority area prefer direct work over pressing that helps it (side delts from lateral raises rather than shoulder presses) when several focus areas compete for full sessions.
- Per-exercise rest and rep choices beyond the compound and isolation split, for example a separate choice for the main lift.
