# Progression: experience, levels, attributes and exercise mastery

Forge 1.4 adds personal progression: an overall level, five attributes, a mastery level and
rank for every exercise, streaks, milestones and achievements. This document is the
reference for how every number is worked out. The rules live in one file,
`src/core/progression/rules.ts`, and `tests/progressionRules.test.ts` checks that this
document and that file agree.

> Levels reflect your practice and consistency in Forge. They are not a medical, fitness or
> athletic assessment, and they don't compare you with anyone else.

## 1. Principles

1. **Worked out from your data, every time.** Experience (XP) is a pure function of what
   you've saved plus today's date. Nothing is banked when you press Save. Editing a workout,
   deleting it, saving it twice, importing the same file again or changing the device clock
   only changes the inputs. Logging and deleting the same workout again and again therefore
   earns nothing.
2. **Enough is rewarded, more is not.** Daily and weekly limits stop rewards growing past
   sensible amounts. A seventh training day in a week, a 40th set or a three-hour cardio
   session earns no more than a sensible session does.
3. **Nothing rewards unhealthy behaviour.** No XP comes from:
   - eating less or a larger calorie deficit;
   - drinking more water;
   - weighing in, or any change in body weight or measurements;
   - skipping planned rest: there is no bonus for training on a rest day (a workout on one
     counts like any other, because schedules move, but it gives up that day's rest-day XP),
     and a 7th training day in a week earns no training-day or set XP;
   - training while on a recovery break (workouts logged during a break count as usual, see
     §7, but a break never adds anything: it only pauses the streak).
   Nutrition, water and body data are not inputs at all.
4. **Rest is part of training.** Planned rest days never break a streak, and taking them
   earns a little recovery XP. Recovery breaks (injury, illness, travel) pause streaks
   instead of breaking them.
5. **Deterministic and reproducible.** The same data and the same day always give the same
   result, on every device and after a backup is restored.
6. **No invented measurements.** Attributes count behaviours you logged. Recovery habits
   measure what you did (slept enough, checked in, rested as planned), not your physiology.
   Nothing is estimated from photos or appearance.

## 2. What is read

| Data | Used for |
|---|---|
| Workouts: sessions, exercises, completed working sets (warm-ups excluded) | Training days, working sets, mastery, improvements |
| Personal records (`personal_records`, recomputed on every edit and delete) | Record XP |
| Sessions started from a plan or scheduled workout | Plan XP |
| Cardio sessions | Cardio XP, training days |
| Habits done on their scheduled days | Habit XP |
| Steps and the step goal in force each day (goal history) | Step-goal XP |
| Sleep (nights; naps excluded) and the sleep goal in force each night (goal history) | Sleep-goal XP |
| Recovery check-ins | Check-in XP |
| Training days, rest days and plan | Weekly target, planned rest days |
| Recovery breaks (Settings) | Streak pauses |

Deleted rows are ignored. Anything dated after today is ignored until that day arrives.
Not read: food, calories, macros, water, body weight, measurements, photos and minigames.

## 3. Overall XP

All limits are per local calendar day unless they say "week". A week starts on your chosen
week-start day.

| Source | XP | Limit | Attribute |
|---|---|---|---|
| Training day: ≥ 3 working sets, or ≥ 20 min of cardio | 40 | once a day; at most 6 training days a week earn it | Consistency |
| Working sets, in the order done that day | 3 each for sets 1–20, 1 each for sets 21–30 | 30 sets a day; none on a 7th training day in a week | By exercise type, see §5 |
| Followed your plan: a session from a plan or a scheduled workout | 15 | once a day | Consistency |
| Personal record: each exercise with at least one record that day | 10 | 5 exercises a day | Strength, or Endurance for duration and distance records, or Mobility for mobility exercises |
| Beat last time: an exercise beat its previous session without setting a record | 4 | 5 exercises a day | By exercise type |
| Cardio: minutes from sessions of ≥ 10 min | 1 a minute | 45 a day | Endurance |
| Weekly target reached | 50 | once a week | Consistency |
| Streak bonus on a target week: +10 for every earlier week in the streak | up to +50 | once a week | Consistency |
| Habit done on a scheduled day | 5 | 15 a day | Consistency |
| Step goal reached: that day's step goal, and never fewer than 5,000 steps | 5 | once a day | Endurance |
| Sleep goal reached: a night within 30 min of that night's sleep goal or longer, the goal counting as at least 7 h | 8 | once a day | Recovery habits |
| Recovery check-in | 4 | once a day | Recovery habits |
| Planned rest day: no workout, with a training day in the 3 days before | 10 | 2 a week | Recovery habits |
| Milestone, see §8 | 50–750 | once each | overall only |

**Beat last time** compares an exercise with its previous session of the same exercise,
like with like: the same load type and, for machines, the same machine (as personal records
do). The comparison uses:
- loaded sets: the best estimated one-rep max, counting bodyweight and assistance on that
  day;
- bodyweight reps: total reps;
- timed sets: the longest set;
- distance sets: the longest distance.

A record supersedes it, so the same exercise never earns both on one day.

### Limits that stop gaming

| Attempt | Why it gains nothing |
|---|---|
| Saving, editing or re-saving a workout | XP is recalculated from what is saved now |
| Logging then deleting | Deleted workouts count for nothing |
| Splitting one workout into several | Training-day XP is once a day and set limits are per day |
| Saving or importing the same workout twice | Sessions on the same day with identical working sets count once; cardio of the same activity starting within 2 minutes with a length within a minute counts once |
| Moving the device clock forward | Anything dated after today is ignored until that day |
| Logging a huge number of sets | 30 sets a day at most, with less XP after 20 |
| Training every day | The 7th training day in a week earns no training-day or set XP |
| Typos such as 1,000 reps | Sets with more than 200 reps, more than 700 kg, or longer than 4 hours are ignored |

Records are stored per session and recomputed for the whole history after every edit and
delete, so record XP always matches the records you can see.

### Details

How the engine (`src/core/progression/engine.ts`) reads the rules above where the table is
short:

- **Working sets** are completed sets that aren't warm-ups and have reps, a time or a
  distance. Sets with nothing recorded are ignored. A typo set (see the table) is ignored, and
  a record on that exercise in that session counts for nothing, since the typo may have made it.
- **Set order:** the day's sets are taken in the order they were completed, across all of the
  day's sessions, so the cheaper sets after 20 go to whatever came later.
- **Followed your plan** needs a planned session with at least one working set.
- **Personal records** come from the records list, which starts with an exercise's second
  session (the first one has nothing to beat). Several records on one exercise in a day count
  once; the record milestones count these exercise-days.
- **Beat last time** compares the day's best on an exercise with the last earlier day it was
  trained, in the same comparison group (load type and machine). Equal is not better.
- **Cardio for a training day** uses the same minutes as cardio XP (sessions of 10 minutes or
  more, each counted up to 6 hours), before the 45-a-day limit.
- **Steps and sleep** use the same daily figures as Health: the day's steps from your chosen
  source, and the sleep ending that day (naps excluded) with duplicates from other sources removed.
  Nights longer than 24 hours are ignored.
- **Goals that change.** Each day is judged against the step or sleep goal that was in force
  that day, from the goal history (`goal_history`, kept since 1.6: every change through
  Settings is recorded from the day it was made). Lowering a goal today therefore never adds XP
  for earlier days, and raising it never takes earned XP away. "Nights of good sleep"
  achievements count the same nights. Days before the first recorded change use the goal that
  was set when the history started (or the current goal, when no change was ever recorded), so
  older histories read as they did. Removing a goal stops step or sleep XP from that day on; the
  days before keep theirs.
- **Healthy floors.** A goal under a healthy minimum can't pay out (audit HH-2):
  - **Sleep:** the goal counts as at least **7 hours**, the adult minimum in sleep guidelines
    (American Academy of Sleep Medicine and Sleep Research Society, 2015), less the usual 30-minute
    grace. Whatever the goal, a night needs 6 h 30 min or more for sleep XP, so a 4-hour goal earns
    nothing for a 4-hour night. A longer goal is the user's choice and is used as set.
  - **Steps:** step XP needs **5,000 steps** or more whatever the goal. Around 5,000 steps a day
    is the usual line below which a day counts as sedentary (Tudor-Locke and colleagues, 2013), so
    a token goal such as 1,000 steps doesn't earn XP for an ordinary day. A higher goal is used as
    set.
  The goals themselves are not changed: Health still shows progress against the user's own goal,
  and Home's daily quests say where XP starts ("XP at 5,000") when a goal is under the floor.
  The floors apply from 17 December 2026 (1.6, `XP_FLOORS_FROM`). XP is worked out from history,
  so earlier days keep the rule they were earned under, and updating never lowers a level.
- **Planned rest days** are your rest weekdays from Settings (the rest days chosen in setup,
  or else the days that aren't training days), except a day with a session from your plan.
  Rest-day XP is added once the day is over. Light mobility work and cardio under 20 minutes
  are active recovery: the day stays a rest day and keeps its rest-day XP (the mobility sets
  still earn their set XP). Any other workout on a rest day counts like any other workout,
  toward the weekly target too (schedules move), but that day earns no rest-day XP.
  A third rest day in a week still counts toward rest-day achievements but earns no XP.
- **Weekly target and streak bonus** are added on the day the target is reached, and a
  streak milestone on that day too.

## 4. Levels

The XP needed to reach a level grows with the square of the level:

```
XP to reach level L = k × (L − 1)²
overall k = 50 · attributes k = 25 · exercise mastery k = 12
```

Each level takes a little longer than the one before. Early levels come quickly; later ones
take months.

| Overall level | Total XP | Roughly, training 4 times a week |
|---:|---:|---|
| 2 | 50 | the first workout |
| 5 | 800 | about 1–2 weeks |
| 10 | 4,050 | about 2 months |
| 20 | 18,050 | about 7–8 months |
| 30 | 42,050 | about 1½ years |
| 40 | 76,050 | about 2½–3 years |
| 50 | 120,050 | about 4 years |
| 75 | 273,800 | about 9 years |
| 100 | 490,050 | well over a decade |

There is no top level. The estimates assume about 550–650 XP a week, which is four workouts
plus a reached weekly target. They vary with how you train.

## 5. Attributes

Every XP event counts toward the overall level, and most also count toward one attribute.
Each attribute has its own level on the attribute curve (k = 25). An attribute is shown only
once you have data for it.

| Attribute | Counts |
|---|---|
| Strength | Working sets, records and beat-last-time on strength exercises (strength, Olympic, strongman, calisthenics) |
| Endurance | Cardio minutes; sets of cardio and plyometric exercises; duration and distance records; reaching the step goal |
| Consistency | Training days, following your plan, reaching the weekly target, streak bonuses, habits |
| Mobility | Sets, records and beat-last-time on mobility, stretching and rehab exercises |
| Recovery habits | Nights reaching your sleep goal, recovery check-ins, planned rest days |

Each attribute screen shows:
- its level and XP, and the XP needed for the next level;
- XP in the last 28 days;
- a 26-week history;
- the day it reached its current level;
- what it counts, and how to raise it.

There is deliberately no nutrition or body-composition attribute.

## 6. Exercise mastery

Every exercise you have trained has its own mastery level on the mastery curve (k = 12).
Equipment variants are separate exercises (barbell and dumbbell bench press, for example), so
each is mastered separately. Bodyweight, assisted, timed, cardio and custom exercises all
count.

| Per exercise, per day trained | Mastery XP |
|---|---|
| Trained (at least one working set) | 8 |
| Each working set, up to 8 | 2 |
| A personal record on it | 12 |
| Beat last time (no record) | 4 |

### Ranks

| Rank | From mastery level | Mastery XP | Roughly, training the exercise twice a week |
|---|---:|---:|---|
| E | 1 | 0 | the first session |
| D | 5 | 192 | about 1 month |
| C | 10 | 972 | about 5 months |
| B | 15 | 2,352 | about 1 year |
| A | 20 | 4,332 | about 2 years |
| S | 25 | 6,912 | about 3 years |

A rank describes how long and how regularly you have practised an exercise in Forge. It is not
a strength standard.

### Strength classification

Population strength standards (for example "intermediate" bench press relative to body
weight) are **not** shown in 1.4. The brief allows them only where reliable population
standards exist. We couldn't check the published tables against their sources from this
environment, so none are shown rather than unverified ones. No standards are invented for
machines, cables or custom exercises. Exercise screens show your own numbers instead: best
estimated 1RM, the 1RM relative to your body weight on that day where it applies, records,
and progression charts.

## 7. Streaks, weekly target and breaks

- **Weekly target:** the training days a week from your plan or Settings → Goals, limited to
  1–6. With nothing set, the target is 3.
- **Training day:** at least 3 working sets, or at least 20 minutes of cardio.
- **Streak:** consecutive weeks that reach the target. The current week never breaks it while
  it is in progress. A streak shown on Home counts back from this week or, if this week isn't
  complete yet, from last week.
- **Planned rest days** are days you are not meant to train, so they can't count against the
  target and never break a streak.
- **Recovery breaks:** start one in Settings → Progression when injured, ill or travelling.
  - A week that overlaps a break and doesn't reach the target is skipped: it neither breaks
    nor extends a streak.
  - A week that reaches the target counts as usual, break or not.
  - Workouts you do log during a break still count normally.

## 8. Milestones

Milestones add XP once, on the day you reach them. They are also achievements.

| Milestone | XP |
|---|---:|
| First workout | 50 |
| 10 / 25 / 50 workouts | 100 / 150 / 200 |
| 100 / 250 / 500 / 1,000 workouts | 300 / 400 / 500 / 750 |
| 10 / 50 / 100 / 250 personal records | 100 / 200 / 300 / 400 |
| 4 / 12 / 26 / 52-week streak | 100 / 200 / 300 / 500 |

Workouts here means distinct, non-duplicate workout sessions that contain at least one
working set.

Other achievements add no XP: a first personal record; a first week on target; 1, 4, 12 and
26 weeks reaching the target with workouts from your plan; rank D, C, B, A and S on any
exercise; overall level 5, 10, 20, 30 and 50; 10, 50 and 100 hours of cardio; 10 and 50
mobility days; 10 and 50 check-ins; 30 and 100 nights reaching the sleep goal; 10 planned rest
days; every muscle group in one week; and a comeback, the first training day after 21 days or
more without one. Each is dated by the day in your data when it was first met. None rewards
weight change, food, water, body shape or training without rest. The catalogue is
`src/core/progression/achievements.ts`.

## 9. Existing users and history

Because everything is worked out from saved data, people upgrading from 1.3 get credit for
all their history immediately, with nothing counted twice. To avoid a flood of level-up
messages, the first launch of 1.4 records the current levels and ranks as already seen
(kv `progression.seen`), and stores the achievements history already meets as already seen.
Level-up messages start with the next workout. Restoring a backup or deleting all data does
the same again. Seen levels only go up, so a level lost by deleting a workout and earned
again isn't announced twice.

Achievements are the one thing stored once earned (table `achievements`). They stay in your
collection if you later edit or delete the workout that earned them, but they don't add XP.
They sync and are included in backups.

## 10. Worked example

On a Wednesday, someone with a 4-day weekly target saves a planned upper-body workout:
- 18 working sets of strength exercises;
- records on two exercises;
- one more exercise beating its last session.

| | XP |
|---|---:|
| Training day | 40 |
| 18 working sets × 3 | 54 |
| Followed the plan | 15 |
| Records: 2 exercises × 10 | 20 |
| Beat last time: 1 × 4 | 4 |
| **Workout total** | **133** |

That is 55 for Consistency and 78 for Strength. If this was the fourth training day of the
week, the weekly target adds 50 more, plus 10 for each earlier week in the streak (up to 50).
The completion screen shows exactly this breakdown. It is worked out as the difference
between history with and without that workout.

## 11. After a workout

The workout is saved first; the summary then opens on the saved session and works out what
it added after it is on screen (`features/progression/state` `getWorkoutProgress`, cached).
Everything comes from one comparison: history with and without the workout
(`engine.workoutComparison`; `workoutXp` is its XP part), so it is the same every time the
summary is opened.

- **What it earned** (`achievementsEarnedBetween`): achievements met with the workout and not
  without it. Like the XP, this is marginal: if a second workout the same day would meet an
  achievement on its own, neither workout is credited with it on its summary (it stays in the
  collection). Achievements stored before the workout's day are never shown as new.
- **Progression section** (`features/summary/progression.ts` `completionModel`, drawn by
  `ProgressionSection`): XP with its breakdown by source (a negative line for a workout on a
  planned rest day), the overall level before → after on the XP bar, the attributes it moved,
  the exercises it moved with rank-ups first (`RankBadge` before → after, at most six listed),
  the achievements it earned (or the next milestone), the level-ups not seen yet, and the
  one-line disclaimer. Each part follows its switch; with every switch off there is no
  section and the summary is as it was in 1.3.
- **Celebration**: when there are level-ups not seen yet and level-up animations are on with
  full motion, `LevelUpOverlay` plays once for the most significant one (overall level, then
  an exercise rank, then an attribute: `chooseOverlay`). It floats over the summary without
  blocking it (`blocking={false}`): scrolling and Finish and save keep working, it closes on
  its own within 1.5 s, and a tap on it closes it. With reduced motion or animations off
  there is no overlay; the section lists the level-ups either way. The levels are marked seen
  as soon as they are captured, so nothing is announced twice.
- **Sharing**: the share sheet has "Include progression" (off every time it opens): the level,
  the XP gained and rank-ups, nothing else. An earned achievement has its own share card from
  its detail. Neither ever includes health, body, food or photo data.

## 12. Achievements screen

`/progress/achievements` (from Settings → Progression and the summary): pinned (at most
three), recently earned, the next three to aim for with their real progress ("7 of 10
workouts", never rounded up), then the whole collection by category with the day each was
earned and its tier. A detail sheet says what it takes, when it was earned, pins or unpins it
and shares it. Opening the screen marks new achievements as seen. With achievements switched
off the screen says so and links to Settings → Progression. `features/achievements` also has
`RecentAchievements` and `NextMilestone` for Home.

Badges (`ui/progression/AchievementIcon`, art in `achievementArt.ts`) are original line
drawings, one per icon key, in a frame per tier (1 ring, 2 double ring, 3 hexagon, 4 notched
octagon, 5 seal), so a tier never relies on colour; locked badges keep the frame, dashed and
muted. Outlines and glyphs are at least 3:1 in every look (tested).

## 13. Live records during a workout

A ticked set that beats every earlier set of that exercise gets a small trophy by its number
(`features/workout/livePr.ts`), with one extra haptic after the tick's own when haptics are on.
It is the same detection and the same history as the records the saved workout gets
(`db/repos/records` `priorRecordSets`), limited to the kinds that need no load context:
heaviest weight, most reps at a weight, the estimated 1RM of loads typed as the total, most
reps, longest time and distance. Volume records and per-side logging are only detected when
the workout is saved. The history is read once per exercise when the app is idle, never
during a tick. Nothing modal appears.

Tested in `tests/progressionCompletion.test.ts`, `tests/achievementsUi.test.ts` and
`tests/livePr.test.ts`. `e2e/completion-shots.cjs` drives all of this in the PWA (Chromium
emulation, iPhone 13 and Pixel 7 sizes) and saves the screenshots in
`docs/screenshots/phase10/completion/` and `docs/screenshots/phase10/achievements/`; its
`perf` mode compares the time from a set's tick to the next frame between two builds.

## 14. Where it lives

| Piece | File |
|---|---|
| Rules and curves | `src/core/progression/rules.ts` |
| Engine (pure) | `src/core/progression/engine.ts` |
| Contracts | `src/core/progression/types.ts` |
| Settings (switches, breaks) | `src/core/progression/prefs.ts`, stored in `preferences.progression_json` |
| Loading data | `src/db/repos/progression.ts` |
| Achievements | `src/core/progression/achievements.ts`, table `achievements` (migration v10) |
| Workout summary | `src/features/summary/progression.ts`, `ProgressionSection.tsx`, `useWorkoutProgression.ts` |
| Achievements screen | `src/app/progress/achievements.tsx`, `src/features/achievements/` |
| Live record marker | `src/features/workout/livePr.ts`, `useLivePrs.ts` |
| Cached state for screens | `src/features/progression/useProgression.ts`, `state.ts` |
| Screen models (pure) | `src/features/progression/model.ts`, `src/features/home/progressionWidgets.ts` |
| Progression screen | `src/app/progress/level.tsx` (`/progress/level`) |
| Attribute screen | `src/app/progress/attribute/[key].tsx` |
| Mastery card | `src/features/progression/MasteryCard.tsx`, on each exercise's screen |
| Home status window and widgets | `src/features/home/widgets/StatusWidget.tsx`, `ProgressionWidgets.tsx` |

The state is computed once per data change and shared by every screen. On Home, the first
computation after start-up waits until Home has drawn, so a long history never delays it. The
status window shows a plain placeholder for that moment, and progression widgets show their
frame. A screen hidden behind another one, such as Home behind the workout screen, keeps what it
showed and recomputes when it is shown again.

Every part can be switched off in Settings → Progression: levels, mastery, attributes,
achievements and level-up animations. Switching one off hides it everywhere. Nothing is
deleted, and it comes back as it was when switched on again.

**Game features (1.5).** One switch at the top of Settings → Progression turns every game part
off at once: levels and XP, attributes, mastery and ranks, achievements, level-up animations,
games while resting and progression on Friends. It is stored as `gameFeatures` in
`preferences.progression_json` (missing means on, so older values read as before). Off, each
part reads as off everywhere (`parseProgressionPrefs`), and the choice made for each part is
kept in `chosen` and restored when game features are turned on again (`setGameFeatures`). With
it off the workout summary doesn't work out progression at all (`useWorkoutProgression` is
skipped) and has no progression section, Home hides the status window and progression widgets
and the editor says why, and the background catch-up and warm-up don't run. Nothing is
deleted: progression is worked out from the logs, so switching back on shows everything again.
The levels reached while it was off are stored as seen at that moment (`resumeGameFeatures`),
so the next summary doesn't announce them as if that workout earned them. Tested in
`tests/gameFeatures.test.ts`.

### Where it shows (1.4)

- **Home.** A new install's Home starts with the status window, then widgets for the main
  goal picked in setup (from 1.6: food and weight, training, or the everyday basics; see
  Home > Layouts). It opens compact: level, XP to the next level, the top exercise rank and the
  three highest attributes. The chevron expands it in place to show every attribute, with the
  XP it gained in the last 4 weeks, recent achievements and the next milestone. Tapping it
  opens the progression screen. A Home someone arranged in 1.3 doesn't get the status window
  by itself. It is added hidden, and one notice offers "Add to Home" or "Not now". The
  answer is kept, so the notice doesn't come back. Edit Home → Progression has the status
  window plus the avatar, one widget per attribute, exercise ranks, achievements, next
  milestone, XP this week, muscle activity and weekly challenges.
- **Progression screen.** It shows the overall level and XP by source (this week, the last 4
  weeks, all time), and each attribute with its 4-week gain. Exercise ranks are listed
  highest mastery level first, with filters by rank and by attribute. Achievements, the muscle map and how levels
  work follow.
- **Attribute screen.** It shows what counts toward the attribute, its recent XP by day,
  total XP over time and XP a week, how to raise it, and milestones.
- **Exercise screen.** The mastery card shows the rank, level, XP to the next level, days
  trained, working sets, days with a record and the rank ladder.

With nothing logged (from 1.6), the status window, the progression screen and the Profile
hero show the real start, "Level 1 · 0 / 50 XP", and what earns XP: a workout (40+ XP), the
step goal (5), the sleep goal (8), a habit (5) and a check-in (4), each a link to where it is
logged. These are the rules' own numbers, never a sample. With "Level and XP" off there is no
level or XP: the window says what starts the attributes or the exercise ranks. With all four
switches off, the status window and the progression widgets are
hidden, and Edit Home says why.
