# Phase 11.1: active workout logging and strength progression

This page records an audit of logging a workout in Forge (brief sections 12 and 13): a realistic
Push workout driven end to end in the browser, every common action counted and timed on 1.5.0 and
on this build, the problems found and how they were fixed, and how Forge's strength suggestions
respond to six training situations.

**All browser results here are Chromium emulation** (Playwright, headless Chromium on Linux, iPhone
13 viewport of 390 × 844 with touch and an iPhone user agent). They are not runs on a physical phone
and not Safari/WebKit.

## 1. How it was checked

**The audit script: `e2e/workout-audit.cjs`.**

```
node scripts/build-pwa.mjs --base /forge --out <dist>
node e2e/workout-audit.cjs <dist> --out DIR --port N [--compare OTHER.json] [--shots DIR] [--baseline]
```

- **Part A, a Push workout.** The demo profile (`seed(page, server, { now })`: months of history,
  an active plan, saved workouts) plus a saved "Push" workout built from the demo's own exercises:
  Bench Press (Barbell), Incline Bench Press (Dumbbell), Seated Shoulder Press (Dumbbell), Lateral
  Raise (Dumbbell) and Rope Pushdown (Cable). The script adds warm-ups, logs sets from the dock and
  from the rows, accepts a suggestion, enters RIR both ways, uses the rest timer (automatic start,
  skip, +30 s), changes weight and reps, adds, removes and deletes sets, writes a note, sets a cable
  height, swaps one exercise for today and one for good, **reloads the page in the middle** (rest
  timer running, a note half typed in an open sheet) and **closes the tab** (a setup half typed),
  then finishes. Each step is asserted on what the screen shows.
- **Part B, progression scenarios.** Each scenario gets two logged sessions, then a workout is
  started and the suggestion on each card is read (section 4).
- **Measuring.** For each action: taps, scrolls a person would need first (the target was off the
  screen or under the dock), characters typed, the scripted time, and the longest interaction
  measured by the browser (Event Timing: input to next paint). The scripted time includes
  Playwright's own work per tap, so it is comparable between builds, not a human time.
- **Before and after.** The same script ran on the 1.5.0 build (with `--baseline`: problems fixed
  in 1.5.1 are recorded as "gap" there) and on this build.

Each build was run three times with the final script (one round after another, never at the same
time):

| Build | Passed | Gaps (1.5.0 problems) | Failed | Page errors |
|---|---|---|---|---|
| 1.5.0 (`--baseline`), 3 runs | 37 each | 6 each | 0 | 0 |
| This build, 3 runs | 43 each | 0 | 0 | 0 |

The six gaps on 1.5.0 are the problems in sections 2.1 to 2.3, 2.4 (a note half typed when the page
reloads), 2.5 (a setup half typed when the tab closes) and 2.6.

**Other suites on this build** (same Chromium emulation):

- `node e2e/training-journeys.cjs <dist> --out DIR --port 8461`: all 30 journeys on the iPhone 13
  and desktop profiles: **58 passed, 0 failed, 2 external** (journey 21, the update from 1.4, runs
  in `e2e/upgrade.cjs` and is recorded as a pointer).
- `node e2e/flows.cjs <dist> DIR --base /forge --port 8462`: **9 of 9 passed**.

**Unit tests:** `tests/loggingProgression.test.ts` (20 tests) covers the six scenarios, the
comparability rules, the rest timer's "Next" line, the Setup fields and the note and setup autosave.
Two of its tests (another gym's machine, another machine at the same gym) fail on the 1.5.0 code and
pass now. The whole suite: 2,592 passed, 4 skipped (1.5.0: 2,572 passed, 4 skipped).

## 2. Findings and fixes

### 2.1 The next set hid under the rest timer after a tick

- **What.** After ticking a set, the rest timer opens in the dock at the bottom. The next set's row
  was left under it (1.5.0: row top at 655 px, dock top at 604 px), so the next numbers could not be
  seen or changed without scrolling.
- **Why it slowed things down.** Every set ended with a scroll before the next one could be checked.
- **Cause.** The screen kept the current set in view using each row's `onLayout` position. On the
  web, react-native-web only reports a view's layout if `onLayout` was set when the view mounted, so
  a row that becomes the current set later never reported, and a row that moves (warm-ups added
  above it) never reported its new place. The list also shrinks a moment later when the timer opens.
- **Fix.** The current row is now measured on screen when needed (`measureInWindow`), and again
  whenever the list gets shorter (`src/app/workout/index.tsx`, `ExerciseCard.tsx`).
- **Evidence.** Audit check "After a tick, the next set stays in view above the rest timer and dock":
  gap on 1.5.0, passes now. The typed-RIR action no longer needs a scroll (table, section 3).

### 2.2 While resting, last time's numbers for the next set were not shown

- **What.** The rest timer said "Next: Bench Press (Barbell) · Set 2" and nothing more; the dock
  shrinks to make room for the timer, so last time's numbers for that set were out of sight.
- **Fix.** The line now reads "Next: Bench Press (Barbell) · Set 2 · last 75 × 6", with "(other gym)"
  or "(other machine)" when last time was somewhere else. It can wrap to two lines so the numbers
  are never cut off. The same text goes to the lock-screen rest notification. The dock's own
  "· last 75 × 7" line also says "(other gym)" / "(other machine)" now.
  (`nextSetLabel` in `src/state/workout.ts`, `RestTimerPanel.tsx`, `CurrentSetDock.tsx`.)

### 2.3 Typing could stop after one letter (web)

- **What.** On 1.5.0 a field could lose focus while being typed in. In 4 of 5 audit runs on 1.5.0
  the RIR typed into a row (just after scrolling to it) was lost: the field was no longer focused
  right after typing. And once notes were saved as they are typed (2.4), only the first letter of a
  note reached the field before this was fixed.
- **Cause.** react-native-web's `keyboardDismissMode="on-drag"` blurs the focused field on every
  scroll event of the list, including scrolls the browser makes itself: scroll anchoring when a card
  above grows, the list resizing as the rest timer opens or closes, or a momentum scroll still
  running when the field is tapped. A trace in the browser showed `_handleScroll → dismissKeyboard →
  blur` on the note field.
- **Fix.** On the web the keyboard is now put away only when a finger drags the list itself
  (`onTouchMove`, touches inside sheets excluded); native builds keep "on-drag".
- **Evidence.** Audit checks "Typed RIR is kept on the set" (gap on 1.5.0: "still focused after
  typing: false") and "Every letter of the note reaches the note field" pass now.

### 2.4 Exercise notes were buried and could be lost

- **What.** The note was a text field at the bottom of the exercise options sheet, under the rest
  and rep-range steppers and the load-type chips (1.5.0: 3 taps and 2 scrolls, field at about 960 px
  in an 844 px screen). It was only saved by "Apply": closing the sheet, a reload or a closed tab
  lost it.
- **Fix.** A "Note" button on each card (bottom right, next to "N of M sets done") opens a small
  "Exercise note" sheet with the field already focused and "Done" always visible. The note is saved
  into the workout as it is typed (the same batched autosave as set values), so a reload, a closed
  tab or dismissing the sheet keeps it. The note shown on the card opens it for editing, and the
  options sheet has an "Add a note" / "Edit note" row instead of the field.
- **Evidence.** 2 taps (was 3 taps and 2 scrolls; a page scroll is still needed when the bottom of
  the card is under the dock). Check "Reload: a note still being typed when the page went away is
  back": gap on 1.5.0, passes now.

### 2.5 Machine setup showed the wrong fields and was lost unless saved

- **What.** The Setup sheet always showed the same six fields first (seat, backrest, bench angle,
  chest pad, leg pad, safety stops). For a cable pushdown, cable height and handle were behind
  "+ Cable height" chips, and "Save setup" sat below the fold (1.5.0: 4 taps and 2 scrolls). Values
  typed but not saved were lost when the sheet was closed, the page reloaded or the tab closed.
- **Fix.** The fields follow the equipment (`setupFields` in `src/features/workout/setup.ts`): cable
  height, handle, grip and start position for cables; seat, backrest, chest pad, pad and start
  position for machines; bench angle, safety stops and grip for a barbell, and so on. Fields with a
  value always come first; the rest stay one tap away. When there is no setup yet, the first field
  is ready to type in. Every change is saved as it is typed, and "Done" sits in the sheet's footer,
  always visible (it replaces "Save setup"; `e2e/journeys.cjs` was updated for the new name).
- **Evidence.** 2 taps and 1 page scroll to reach the card (was 4 taps and 2 scrolls). Check
  "Closed tab: a machine setting typed but not yet saved is back": gap on 1.5.0, passes now.

### 2.6 A machine at another gym took its suggestion from the first gym's machine

- **What.** With leg extension history only at City Gym, switching the workout to Riverside Gym
  still suggested "Try 45 kg × 16" from City Gym's stack, while the same card said last time was "at
  another gym". Machine stacks and cable pulleys differ between machines, so that number is not
  comparable. The same happened with a second machine at the same gym when the first one had history.
- **Fix.** Suggestions for machine and cable loads (`isMachineLoad`, the rule records already use)
  only read history from the same machine, else unnamed machines at the same gym, never another gym
  or another named machine (`exerciseHistory(…, { machineLoad: true })` in `src/db/repos/sessions.ts`,
  used by `buildDraftExercise`). Free weights still compare everywhere. Last time is still shown for
  reference, marked "at another gym" or "from another machine".
- **Evidence.** Scenario 5b in section 4; unit tests for another gym, another machine, no gym, and
  free weights at another gym.

### 2.7 Checked and fine on 1.5.0

- **Logging a set** is one tap on the dock's tick with the numbers shown, and a tick records exactly
  those numbers. The rest timer starts by itself; skip and +30 s are one tap; RIR is one tap in the
  timer. Weight and reps are one tap per step on the dock.
- **Previous performance** is in every row ("Previous" column, tap to copy), in the dock ("· last 75
  × 7") and now in the rest timer's "Next" line.
- **Suggestions are applied in place and only with approval:** the sets show last time's numbers
  until "Use" is tapped; "Use" fills the remaining sets' targets (still not logged until ticked) and
  can be undone; "Not today" hides it. A unit test checks that a suggestion never becomes a set's
  value without "Use" and a tick.
- **Reload and closed tab** restore every ticked set, typed value, RIR, the swap and the running
  rest timer (it keeps counting from where it was).
- **Swaps** keep their entry points (the swap icon on each card, "Replace exercise" in options).
  "Only today" leaves the saved workout alone; "Also change Push" changes it. The substitute's sets
  stay with the substitute.
- **Speed.** No interaction was slow: the longest input-to-paint time in either build was under
  150 ms, most under 50 ms (table, section 3).

## 3. Taps and time, 1.5.0 and this build

Taps as a person would make them; "↕" is a scroll needed first, "⌨" characters typed. Times are the
scripted time per action in headless Chromium (Playwright's own work per tap included) and the
longest interaction measured by the browser (Event Timing). Chromium emulation, not a phone.

Three runs of each build; times and longest interactions are medians over every measurement of that
action (the dock tick is measured twice per run), with the maximum after the slash.

| Action | Taps 1.5.0 | Taps this build | Time 1.5.0 (ms) | Time this build (ms) | Longest interaction 1.5.0 → this build (ms, median / max) |
|---|---|---|---|---|---|
| Log a set (dock ✓, numbers as shown) | 1 | 1 | 203 | 171 | 44 / 112 → 40 / 120 |
| Log a set with typed weight and reps | 3 +3⌨ | 3 +3⌨ | 1100 | 909 | 48 / 56 → 48 / 56 |
| Adjust weight (one step, dock +) | 1 | 1 | 190 | 153 | 16 / 16 → 16 / 16 |
| Adjust reps (one rep, dock −) | 1 | 1 | 172 | 165 | 16 / 16 → 16 / 16 |
| Enter RIR (one tap in the rest timer) | 1 | 1 | 240 | 241 | 24 / 24 → 16 / 32 |
| Enter RIR (typed in the RIR column) | 1 +1↕ +1⌨ | 1 +1⌨ | 433 | 406 | 16 / 64 → 24 / 48 |
| Start rest (automatic after a tick) | 0 | 0 | 12 | 12 | <16 / <16 → <16 / <16 |
| Skip rest | 1 | 1 | 109 | 69 | 24 / 24 → <16 / <16 |
| Add 30 s to the rest | 1 | 1 | 241 | 228 | 16 / 16 → 16 / 16 |
| Add warm-up sets | 1 | 1 | 361 | 286 | 40 / 48 → 32 / 40 |
| Accept the suggestion (in place) | 1 | 1 | 353 | 236 | 36 / 40 → 24 / 24 |
| Add a set | 1 +1↕ | 1 (2/3), 1 +1↕ (1/3) | 163 | 222 | 40 / 64 → 56 / 64 |
| Remove a set (the last unticked one) | 1 | 1 +1↕ (2/3), 1 (1/3) | 169 | 127 | 40 / 40 → 32 / 40 |
| Delete a particular set (from its set options) | 2 | 2 | 668 | 582 | 40 / 72 → 24 / 32 |
| Write an exercise note | 3 +2↕ +18⌨ | 2 +1↕ +18⌨ (2/3), 2 +18⌨ (1/3) | 1215 | 1087 | 40 / 56 → 24 / 40 |
| Set a machine setting (cable height) | 4 +2↕ +1⌨ | 2 +1↕ +1⌨ | 853 | 585 | 32 / 48 → 24 / 32 |
| Swap an exercise for today | 3 +1↕ | 3 +1↕ | 1119 | 948 | 56 / 64 → 32 / 40 |
| Swap an exercise permanently (also in the saved workout) | 3 +1↕ | 3 +1↕ | 1240 | 962 | 104 / 136 → 48 / 48 |
| Finish the workout (to saved and closed) | 3 | 3 | 1317 | 1274 | 80 / 112 → 72 / 88 |

What changed: a typed RIR no longer needs a scroll first (the next set stays in view) and is no
longer lost; a note takes 2 taps instead of 3 taps and 2 scrolls; a machine setting takes 2 taps
instead of 4 taps and 2 scrolls. The other actions were already at one tap (or zero) and keep their
taps. Whether "Add a set", "Remove a set" or the Note button needs a page scroll first depends on
where the card sits when the step starts, so it varies between runs (shown as n/3). Time differences
under about 100 ms between the builds are within run-to-run noise; the slowest single interaction
on this build was 120 ms (a dock tick that also starts the rest timer), and none was slow.

## 4. Progression scenarios

Double progression, as set for these lifts. Each scenario logs two sessions of three working sets,
then starts a workout and reads the card. "Right?" is judged against the method's own rule (stay at
a weight and add reps inside the range; add one increment and go back to the bottom of the range
once every set reaches the top at the target effort).

| # | Situation | Lift and history | Forge's suggestion | Right? |
|---|---|---|---|---|
| 1 | More reps at the same weight | Bench Press (Barbell), 6–8: 80 kg × 6, then × 7 | Try 80 kg × 8 (both builds) | Yes: same weight, one more rep |
| 2 | More weight at the same reps | Incline Bench Press (Dumbbell), 8–10: 24 kg × 8, then 26 kg × 8 | Try 26 kg each × 9 (both builds) | Yes: stay at the new weight and build reps |
| 3 | Top of the rep range | Back Squat (Barbell), 6–8: 100 kg × 7, then × 8 at RIR 2 | Try 102.5 kg × 6 (both builds) | Yes: one increment, back to the bottom of the range |
| 4 | Missed the rep range | Overhead Press (Barbell), 8–10: 50 kg × 8, then × 6 at RIR 0 | Try 50 kg × 8 (both builds) | Yes: hold the weight, aim for the bottom of the range (no automatic drop) |
| 5a | Equipment change at the same gym | Leg Extension (Machine), City Gym, 10–15: 45 kg × 14, then × 15 | Try 45 kg × 16 (both builds) | Yes: the next 5 kg stack step is an 11% jump, so Forge builds reps above the range first (it says "build to 17 reps first") |
| 5b | Another gym's machine | Same, gym switched to Riverside Gym | 1.5.0: Try 45 kg × 16. **Now: no suggestion**, "Last: 4 days ago · at another gym" | 1.5.0 wrong (another machine's numbers); right now |
| 5c | Machine instead of barbell (unit test) | Bench Press (Barbell) history, then Chest Press (Machine) | No suggestion, no previous | Yes: a different exercise has its own history |
| 6 | Temporary substitution | Bench swapped for Bench Press (Dumbbell) only today, 3 × 34 kg × 12 logged | Substitute: no suggestion. Bench next time: Try 80 kg × 8, unchanged; bench history has no entry for that day | Yes: nothing mixed in either direction |

The unit tests add: another named machine at the same gym gives no suggestion from the first one;
free weights at another gym still use their history; machine work logged without any gym still
progresses; and a used suggestion only fills targets, never logged values.

## 5. Strength graphs and exercise history (not changed here)

These screens belong to other work in this phase, so they are described, not changed.

- **Training › Strength progress** (`src/features/training/StrengthProgress.tsx`, data in
  `strength.ts`) and the exercise charts (`features/analytics/exerciseChart.ts`) only compare sets
  with the same load type and per exercise id, so a substitute's numbers never reach the original
  lift. For machine and cable lifts done at more than one gym or on more than one machine, they
  draw one line and add a note that the machines may not compare. Suggestion for the integrator: for
  machine loads, draw the line from the machine (else gym) of the latest session, the same rule the
  suggestions now use, and keep the note for what was left out.
- **Exercise › History** (`src/app/exercises/[id].tsx`, `exerciseHistory(id, 30)`) lists sessions
  without the gym, machine or load type, so for a machine lift two gyms' numbers look alike.
  Suggestion: show the gym and machine under each entry (the data is on `exercise_logs`).

## 6. Notes for the swap sheet (stream C)

The swap entry points were kept as they are (swap icon on the card, "Replace exercise" in options,
the "Keep them / They were … move them" and "Only today / Also change …" sheets). Seen in passing:
when logged sets are moved to the substitute ("They were … move them"), the substitute keeps the
original's load type; if the two are entered differently (per dumbbell vs total) the moved numbers
mean something else. Worth checking in the substitution engine.

## 7. What remains

- **Another gym's machine, set values** (decided at integration, changed): a machine or cable lift
  last done on another machine or at another gym still shows last time's numbers for reference,
  marked, but a tick no longer records that weight (`PreviousSnapshot.otherLoad`, used by
  `setDefaults`). Reps still fill in; the weight is typed, or copied deliberately by tapping
  "Previous". A tick with no weight is refused with "Enter weight and reps to complete this set".
  Free weights at another gym keep last time's weight. Two unit tests in
  `tests/loggingProgression.test.ts` cover it.
- **Warm-up "Previous"**: warm-ups line up with last time's warm-ups by position, so a new ramp can
  show a heavier warm-up from last time next to the empty bar (for example 37.5 × 8 beside W1).
  Harmless but a little confusing; not changed.
- **Toasts** ("Added 3 warm-up sets", "Set deleted") sit above the dock for a few seconds and can
  cover a row; they can be dismissed by their own Undo or by waiting.
- **"Add set"** still needs a scroll when the card's bottom is under the dock; it is one tap once
  in view.
- **Other screens** using `keyboardDismissMode="on-drag"` (`src/ui/layout.tsx`, history, exercise
  browser) can blur a field when the page scrolls by itself on the web; the active workout was the
  place where this hurt, so only it was changed.
- **Not checked:** physical phones, Safari/WebKit, Android Chrome, screen readers. Times are from
  headless Chromium.

## 8. Screenshots

Under `docs/screenshots/phase11.1/E/` (JPEG quality 80, iPhone 13 viewport, Chromium emulation; 1.5.0
served with base `/forge/`). Each pair is the same moment of the same script on 1.5.0 and on this build.

| 1.5.0 | This build | What it shows |
|---|---|---|
| `before-a03-resting.jpg` | `after-a03-resting.jpg` | Right after ticking Set 1: on 1.5.0 the next set is under the timer and "Next … Set 2" has no numbers; now Set 2 is in view (highlighted) and the line ends "· last 75 × 6" |
| `before-a03b-setup.jpg` | `after-a03b-setup.jpg` | Setup on the cable pushdown: on 1.5.0 seat, backrest, pads and safeties first, cable height added from a chip, "Save setup" at the bottom; now cable height, handle, grip and start position first and "Done" in the footer |
| `before-a04-before-reload.jpg` | `after-a04-before-reload.jpg` | A note being typed just before the reload: on 1.5.0 in the options sheet, below the steppers and load-type chips; now in its own sheet, saved as typed |
| `before-a05-after-reload.jpg` | `after-a05-after-reload.jpg` | After the reload: on 1.5.0 Set 2's typed RIR is missing (2.3) and the "Next" line is cut off; now RIR 1 is there and the line wraps |
| `before-b02-other-gym.jpg` | `after-b02-other-gym.jpg` | Leg extension after switching to Riverside Gym: on 1.5.0 "Try 45 kg × 16" from City Gym's stack; now no suggestion, last time marked "at another gym"; the dock says "(other gym)" |
