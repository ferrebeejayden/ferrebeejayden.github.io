# Training volume

How Forge counts weekly sets per muscle (1.6), and how generated plans use the count: coverage,
priority muscles, and what the plan preview shows. Code: `src/core/training/contribution.ts`
(the model), `src/data/exercises/muscleRoles.ts` (muscle roles of built-in exercises),
`src/core/training/planGenerator.ts` (targets, checks, priorities) and
`src/features/plans/VolumeSummary.tsx` (the breakdown).

## 1. The model

One working set counts for each muscle by the role the muscle plays in the exercise:

| Role | Meaning | Counts |
| --- | --- | --- |
| Direct | A main mover (the exercise's primary muscles) | 1 set |
| Secondary | A synergist that moves under load through a real range | ½ set |
| Stabiliser | Bracing, grip or an isometric hold | 0 |
| Warm-up set | Any muscle | 0 |

The half set is an **estimate**. How hard an assisting muscle works depends on the exercise and
the lifter, so screens keep direct sets apart from the help from other lifts and call the sum an
estimated total. Every volume figure uses this one model: the plan preview and generator, the
workout editor, Progress, the muscle map and the coach.

Exercises the user made keep their own lists: their secondary muscles count half, as before 1.6.

## 2. Muscle roles of the built-in exercises

The exercise families list every muscle that does something. For volume that is too generous,
so rules run when the library is built and move muscles that only hold still to stabiliser:

- **Bracing:** abs, obliques and hip flexors outside trunk exercises and carries.
- **Grip:** forearms, except in curls, wrist work and carries.
- **Spine:** lower back, except in back and hip extensions.
- **Holding:** upper back and traps in squats and hinges (front squat, goblet squat, deadlift).
- **Two-joint hamstrings:** hamstrings in squats, leg presses and lunges (their length barely
  changes).
- **Ankle:** calves in squats, lunges and leg curls.
- **Overhead hold:** shoulders in an overhead squat.

Two rules raise a muscle instead: glutes are secondary (not primary) in quad-dominant squats and
leg presses (sumo, low-bar and box squats keep them primary), and front delts are a main mover in
incline presses. The rules are conservative: a muscle is only demoted when its job is to hold
still. The authored lists are untouched; `exercise_muscles` (a derived index) stores the result
with the role `stabiliser`.

Examples, per working set:

| Exercise | 1 set | ½ set | 0 |
| --- | --- | --- | --- |
| Bench Press (Barbell) | chest | front delts, triceps | |
| Incline Bench Press (Dumbbell) | chest, front delts | triceps | |
| Pull-Up | lats | biceps, upper back, rear delts | forearms |
| Bent-Over Row (Barbell) | lats, upper back | rear delts, biceps | lower back |
| Back Squat (Barbell) | quads | glutes, adductors | lower back, hamstrings |
| Romanian Deadlift (Barbell) | hamstrings, glutes | adductors | forearms, lower back |
| Lying Leg Curl (Machine) | hamstrings | | calves |

A week with 8 sets of bench press and 4 sets of pushdowns gives the triceps 4 direct sets plus
about 4 from the bench (8 × ½): about 8 in total.

## 3. Targets

Weekly hard sets per area for muscle building: beginner 6 to 14, intermediate 10 to 20, advanced
12 to 24 (general fitness: 4 to 12 for beginners, 6 to 14 otherwise). Low volume aims at about
60% of the low end; higher volume starts halfway up the range. Smaller areas that compound lifts
also train (the three delts, biceps, triceps, glutes, calves) have a lower minimum: 60% of the
low end. The generator works to a time and set budget per session and per week, so a short or
infrequent plan can fall under these targets. When it does, the plan says so.

## 4. Coverage

Every generated plan is checked on the estimated total of each major area: chest, lats, upper
back, the three delts, biceps, triceps, quads, hamstrings, glutes and calves.

- An area under its minimum is **named** in the plan's reasons ("Side delts get fewer than 6 sets
  a week, counting half sets from lifts where they help. Longer sessions or another training day
  would add more."), never left silent.
- Muscle-building plans of four or more days give side delts, biceps and triceps a direct
  exercise, or say that no session had room.
- At most two exercises per muscle in a session (three for chest and back muscles and quads and
  hamstrings above beginner level), focus areas apart. Compound lifts come before the isolation
  work they share muscles with.
- A session much shorter than the time chosen is explained.

`tests/planQuality.test.ts` runs 135 plans (three levels, two to six days, 45/60/75 minutes,
three volume styles) and holds each to: a total of at least 4 sets for beginners and 6 otherwise
(×0.7 on low volume, rounded), or the shortfall named; and at least 60% of the weekly budget
used, or the limit named.

Smaller areas (upper chest, traps, forearms, lower back, abs, obliques) have no minimum. The
breakdown lists them only when they are a focus or get direct work; the help they get from other
lifts is shown in one line under the list.

## 5. Priority muscles

A focus area is marked **priority** or **priority with extra emphasis**. The generator compares
the plan with the same plan built without focus areas and gives each focus area at least two of:

1. two or more sets a week (estimated total, or direct sets);
2. one more training day;
3. an earlier place in its sessions;
4. one more exercise.

It is never trained later in a session than without the focus. Extra emphasis aims about 6 sets
above the plan without focus (priority about 3) and can take one more session a week, so it gets
more than priority. Room comes from other areas: the reasons name the areas that get fewer sets,
and say when the focus changed the split. `tests/focusGain.test.ts` checks this with its own
counting in `tests/helpers/priority.ts`.

## 6. The breakdown on screen

The plan preview shows each area with three numbers: direct sets, sets from other lifts (already
halved) and the estimated total, then a bar (direct solid, help lighter) with the typical range as
a thin line underneath. Focus areas carry a star. Each row has one accessibility label: "Side
delts: 6 sets a week, priority, direct work, plus about 1.5 from exercises where it helps, about
7.5 in total. Typical range 10 to 20".
