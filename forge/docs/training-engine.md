# Training engine

How Forge builds a training plan (1.7): what it did before, how it chooses exercises, sets,
reps, rest, order and muscles now, the evidence behind each rule, and where the evidence stops.

Code: `src/core/training/planGenerator.ts` (the plan), `src/core/training/selection.ts`
(exercise scoring and "Why this exercise?"), `src/core/training/slots.ts` (movement slots),
`src/core/training/planResolve.ts` (equipment, time estimates, volume ranges). Weekly volume
counting is described in [training-volume.md](training-volume.md).

## 1. Audit: how plans were built before 1.7

**Method.** Deterministic templates with filtering. There was no randomness and no scoring.

- **Split.** Picked from the number of days, the experience level and the muscle focus, with a
  written reason (`chooseSplit`).
- **Sessions.** Each session kind (Upper, Lower, Push, Pull, Legs, Full Body…) had fixed
  blueprints, lists of movement slots (a chest press, a row, a lateral raise…) marked main,
  secondary or accessory, some optional.
- **Exercises.** Each slot took the first exercise from its hand-ranked list that the session
  hadn't used. Exercises that didn't fit the equipment, the avoid list or (for beginners) hard
  body-weight lifts were filtered out. Exercises used for the slot elsewhere in the week were
  avoided where possible.
- **Sets, reps, rest.** A table by goal, level and role (main 6–10 reps with 3 minutes rest for
  hypertrophy, and so on). This was already sound and is unchanged (section 3).
- **Volume.** Weekly sets per muscle were counted (direct 1, assisting ½) and raised or trimmed
  toward a range for the level, inside a budget of sets per session and per week.
- **Order.** Main lifts first, then focus work, then compounds before isolation.
- **Time.** Sessions were filled or trimmed to the minutes chosen, using a per-set time estimate.

**What it ignored.** Starred exercises, workout history, the user's current plan, locks and any
reason for a choice. Rebuilding a plan after one changed answer could replace exercises the user
had picked by hand.

**What it got wrong.**

- **The five-day Upper/Lower + Push/Pull/Legs week was five separate sessions.** Every session
  kind used its first blueprint, so Upper and Push both led with the flat bench press, and Lower
  and Legs both led with a squat and then a hinge. Each muscle was trained twice a week the
  same way twice.
- The header showed the minutes asked for rather than the plan's own estimate.
- A few smaller faults turned up during the rebuild and were fixed:
  - beginner leg days with three glute exercises;
  - a chest-supported rear-delt fly treated as a row;
  - "the week's only direct upper back exercise" shown when a seated row also trained it;
  - two versions of one movement in a session (a cable curl and a dumbbell curl; a seated and a
    single-leg seated leg curl).

**Session size.** The original complaint (3–4 exercises and 20–35 minutes for an hour) no
longer reproduced in 1.6. An intermediate 60-minute plan holds 5–7 exercises and 14–16 working
sets, estimated at 45–65 minutes. 1.7 keeps those sizes; it changes which exercises fill them.

## 2. How a plan is built now

The generator is still deterministic: the same answers and the same history always give the
same plan. It runs these steps:

1. **Split and schedule.** As before, with the reason shown.
2. **Sessions from blueprints.** For the five-day Upper/Lower + Push/Pull/Legs week, Push and
   Legs use their second blueprint, so the week is one program:

   | Day | Leads with | Then |
   | --- | --- | --- |
   | Upper | Flat press | Supported row, incline dumbbell press, pulldown, arms or delts |
   | Lower | Squat pattern (hack squat in a full gym) | Romanian deadlift, leg curl, leg extension, calves |
   | Push | Incline press | Shoulder press, a second chest press, lateral raise, triceps |
   | Pull | Vertical pull | Chest-supported row, rear delts, biceps, lat isolation |
   | Legs | Hinge | A squat, a split squat, leg curl, calves |

   Chest, back, quads and hamstrings are each trained directly on two days, and no exercise
   repeats in the week (tested for a full gym at 45–75 minutes and every level).
3. **Exercise choice by score** (`rankExercises`). Each exercise that fits the slot gets points:

   | Part | Points | When |
   | --- | --- | --- |
   | Coach's order | 6 down to 0 | The slot's hand-ranked list, by position |
   | Kept | +30 (+15 in another slot) | It is in the user's current plan for this workout |
   | Starred | +6 | The user starred it |
   | History | up to +6 | Logged often, recently, and still improving |
   | Stalled | no history credit, −2 | It stopped improving, and a new plan or block is being built |
   | Long-length work | +2 / +1 | Hypertrophy plans; +2 where trials found more growth |
   | Stable setup | +1 | Machines and cables in isolation slots (and beginners' accessories) |
   | Variety | −8 | Already used for this slot on another day this week |
   | Redundancy | −3 | Another version of a movement already filling this slot in the workout |
   | Lower back | +2 / −3 | Rows only, next to a heavy squat or hinge day: supported rows up, bent-over rows down |

   The user's own choices (kept +30, starred +6) outweigh every default. The evidence-based
   parts are deliberately small tie-breakers.
4. **Locks.** A locked exercise is placed before anything else, in the workout it was locked
   to, or else the workout with its movement slot. Time trims never remove it. A lock that
   can't be honoured (on the avoid list, or needing equipment the plan doesn't use) is left out
   with a note saying so.
5. **Order.** Main lifts first, while fresh. Focus work comes early. Compounds come before
   isolation, and an isolation exercise never comes before a compound that still needs its
   muscle (triceps after the presses, curls after the pulls).
6. **Weekly volume.** Weekly sets per muscle (direct 1, assisting ½) are raised toward the
   level's range and trimmed above it, within the budget (below). Muscles with no direct work
   get some ("cover"), kept even when time is short.
7. **Priorities.** A focus area marked priority comes earlier and gets more sets. One marked
   emphasis also gets more frequency (a second weekly session where needed). Areas include
   upper chest, chest, front, side and rear delts, biceps, triceps, forearms, lats, upper back,
   traps, lower back, abs, obliques, quads, hamstrings, glutes and calves.
8. **Time.** Warm-up sets and rests are estimated per exercise. Sessions are trimmed to fit
   (lowest-priority accessory sets first, never a lock or the only direct work for a muscle).
   Spare time is filled with useful work from the same scoring, never padding. The header shows
   the estimated range the plan screens show.
9. **Why.** Each lift gets up to four plain lines: its job in the session, why it won its slot,
   how it fits the week ("Chest work is spread over 2 days a week: here and on Push (Incline
   Bench Press (Barbell))"), and any focus or lock.

### Budgets (standard volume)

| Level | Weekly hard sets per muscle | Working sets a session at 60 min | A week | Sets per muscle per session |
| --- | --- | --- | --- | --- |
| Beginner | 6–14 | 12 | 60 | 8 |
| Intermediate | 10–20 | 16 | 90 | 10 |
| Advanced | 12–24 | 17 | 110 | 11 |

Low volume keeps about two thirds of this; high volume adds a fifth to a quarter. At most three
exercises lead with one muscle in a session (two for beginners).

### Prescriptions (hypertrophy)

| Role | Reps | Reps in reserve (beginner / intermediate / advanced) | Rest |
| --- | --- | --- | --- |
| Main lift | 6–10 | 3 / 2 / 2 | 3 min |
| Secondary | 8–12 | 2 / 2 / 1 | 2.5 min |
| Accessory compound | 8–12 | 2 / 1 / 1 | 2 min |
| Isolation | 10–15 or the slot's range (lateral raises 10–20) | 2 / 1 / 1 | up to 90 s |

Strength and powerlifting plans use 3–5 reps for main lifts with 4 minutes rest.

**Progression.** Double progression by default: add reps within the range, then add weight and
return to the bottom of the range. Beginners' heavy barbell main lifts (and strength plans) add
weight each session (linear). Suggestions come from the user's own logged sets, per exercise and
per piece of equipment.

### Consistency through a training block

Rebuilding the plan (changing an answer in the builder) keeps the current plan's exercises
wherever they still fit. Workouts are matched by name: "Upper", then "Upper A/B", then the whole
plan when the split changes. The plan's reasons say how many stayed. Exercises change only when:

- the answers need it (new equipment, a new split, an avoided exercise);
- the user taps **Pick fresh exercises**;
- the user starts a **new block** from the current plan and a kept lift has stopped improving:
  six or more workouts over at least four weeks, with the last three beating nothing before
  them. A related exercise takes its place, and the reasons name it.

Locks override all of these.

## 3. Evidence

Sources were checked against PubMed and Europe PMC; numbers come from abstracts unless marked
full text. Two retracted papers (Barbalho et al. 2020, PMIDs 31188644 and 31072272) are
excluded.

| Rule in Forge | Evidence | Strength |
| --- | --- | --- |
| More weekly sets, more growth, diminishing returns; about 10–20 per muscle | Schoenfeld, Ogborn & Krieger 2017, *J Sports Sci* (PMID 27433992); Pelland et al. 2026, *Sports Med* 56:481 (PMID 41343037); Baz-Valle et al. 2022, *J Hum Kinet* (PMID 35291645); Schoenfeld et al. 2019, *MSSE* (PMID 30153194, full text) | Strong for the dose-response; the upper limit is disputed |
| Assisting muscles count half a set | Pelland et al. 2026 (fractional counting fit best) | A modelling choice, not measured |
| Each muscle about twice a week, to spread the volume | Schoenfeld, Ogborn & Krieger 2016, *Sports Med* (PMID 27102172); Schoenfeld, Grgic & Krieger 2019, *J Sports Sci* (PMID 30558493) | Frequency matters little once volume is equal; it is a way to fit volume |
| About 10–11 sets per muscle per session, then move sets to another day | Remmert et al. 2026, *Sports Med* (PMID 43155272) | One meta-regression, sparse at high volumes |
| Any rep range from about 5 to 30 grows muscle near failure | Schoenfeld et al. 2017, *JSCR* (PMID 28834797); Lasevicius et al. 2018, *Eur J Sport Sci* (PMID 29564973) | Strong; Forge's ranges are convention for time and comfort |
| 0–3 reps in reserve; heavy compounds not to failure | Refalo et al. 2023, *Sports Med* (PMID 36334240); Robinson et al. 2024, *Sports Med* (PMID 38970765); Morán-Navarro et al. 2017, *Eur J Appl Physiol* (PMID 28965198) | Moderate |
| At least about 90 s rest; longer for compounds | Schoenfeld et al. 2016, *JSCR* (PMID 26605807); Singer et al. 2024, *Front Sports Act Living* (PMID 39205815) | Weak; the split by exercise type is convention |
| Main and priority lifts first | Nunes et al. 2021, *Eur J Sport Sci* (PMID 32077380); ACSM 2026 position stand, Currier et al., *MSSE* 58:851 (PMID 41843416, full text) | Order affects performance on the lift, not measured growth |
| Keep exercises through a block; vary complementary movements; rotate at the block's end | Kassiano et al. 2022, *JSCR* (PMID 35438660); Fonseca et al. 2014, *JSCR* (PMID 24832974); Baz-Valle et al. 2019, *PLoS One* (PMID 31881066); Kassiano et al. 2025, *Res Q Exerc Sport* (PMID 39388663) | Mixed, short trials; block length is convention |
| Different exercises for one muscle grow it in different places | Costa et al. 2021, *Int J Sports Med* (PMID 33440446); Zabaleta-Korta et al. 2021, *J Sports Sci* (PMID 34743671) | Moderate |
| Long-length work as a small preference | Maeo et al. 2021, *MSSE* (PMID 33009197, seated vs lying leg curls); Maeo et al. 2023, *Eur J Sport Sci* (PMID 35819335, overhead triceps); Kinoshita et al. 2023, *Front Physiol* (PMID 38156065, standing calf raises); Kassiano et al. 2023, *JSCR* (PMID 37015016); tempered by Varovic et al. 2025, *Int J Sports Med* (PMID 40570881, trivial average effects) and Zabaleta-Korta et al. 2023, *J Hum Kinet* (PMID 37559762, curls) | Strong single trials, small average effect |
| Upper chest: incline pressing | Chaves et al. 2020, *Int J Exerc Sci* (PMID 32922646) | One trial, untrained men |
| Quads: leg extensions alongside squats | Zabaleta-Korta et al. 2021; Ema et al. 2013, *Eur J Appl Physiol* (PMID 23949789) | Moderate |
| Side delts: lateral raises, any implement | Larsen et al. 2025, *Front Physiol* (PMID 40692697) | One trial |
| Arms: direct isolation work | Mannarino et al. 2021, *JSCR* (PMID 31268995) | Moderate |
| Reps or load can carry progression | Plotkin et al. 2022, *PeerJ* (PMID 36199287) | Moderate |
| Fill time with prioritised work, not filler | Iversen et al. 2021, *Sports Med* (PMID 34125411); Zhang et al. 2025, *Sports Med* (PMID 39903375, supersets) | Review evidence; per-set timing is derived, not tested |

## 4. Where the evidence is weak

- **Experience tiers.** No trial shows different best volumes for beginners, intermediates and
  advanced lifters. Forge's tiers are convention.
- **The top of the volume range.** Trials disagree above about 12–20 weekly sets. The "18–20
  sets" plateau comes from the ACSM stand's reading of Pelland et al.
- **Half sets for assisting muscles** are a modelling choice. Real stimulus varies by exercise.
- **Rest by exercise type, order and block length** are convention.
- **Upper-chest and side-delt guidance** rest on one trial each.
- **Long-length bonuses** come from single trials in two-joint muscles; the 2025 meta-analysis
  found trivial average effects, so they only break ties.
- **Session timing** is an estimate (about 1.9 minutes per set with transitions in one trial's
  protocol), not a tested number.
- **Population.** Most trials used young adults for 6–12 weeks, several men only.

## 5. Limitations

- **"Why this exercise?" is shown while building and editing a plan.** It isn't saved with the
  workouts, so it isn't shown during a logged workout.
- **Keeping exercises matches workouts by name.** A renamed workout falls back to the plan as a
  whole.
- **Stall detection needs history.** It uses the best estimated one-rep max per workout; reps-only
  and timed exercises have no trend.
- **Supersets are not planned.** They save time with similar growth (Zhang et al. 2025), but
  rest-timer and logging support for them would come first.
- **Premade plans are written by hand.** The scoring, keeping and locks apply to plans the
  builder generates.

## 6. Tests

- `tests/engineMatrix.test.ts` builds every split offered for 1–7 days at 30, 45, 60, 75 and
  90 minutes, for each level and equipment place, plus strength, powerlifting and general plans.
  For each plan it checks content, redundancy, order, the weekly budget, time against the
  header, coverage, every lift's "why", the truth of "only direct" claims, and determinism.
- `tests/engine.test.ts` covers the coordinated five-day week, locks, keeping exercises,
  new-block rotation, stars, history, redundancy and priorities.
- `tests/selection.test.ts` covers each scoring part, the history trend and lock edits.
- `tests/engineData.test.ts` covers history from logged workouts, stars, reading the active plan
  back, and saving locks without touching other preferences.
