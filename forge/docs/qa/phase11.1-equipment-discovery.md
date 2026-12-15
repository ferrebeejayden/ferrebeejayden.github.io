# Phase 11.1 (stream C): equipment, workout versions and substitutions

Forge 1.5.1, stream C. This page covers three parts of the 1.5.1 brief:

- **Equipment personalisation (section 9):** specific equipment at a gym, and a different place for a single workout.
- **Premade workout discovery (section 10):** comparing versions of a workout, saving one, and switching versions on an active plan.
- **Substitutions (the substitution half of section 11):** an audit of the swap engine, what it found and what was fixed.

All browser checks ran in **headless Chromium emulation** (desktop 1280×800, and the iPhone 13
viewport with touch). They are not runs on physical devices or Safari.

## 1. Substitution audit

The audit read the substitute ranking (`src/core/training/substitutes.ts`), how it is called
(`substitutesFor` in `src/db/repos/exercises.ts`), the exercise picker, the plan and
saved-workout swap sheets, and the two swap tiers in the active workout. Each finding was
reproduced in a unit test before it was fixed. The tests are in `tests/substitutesAudit.test.ts`,
under a `describe` named after the finding.

| # | Finding | Root cause | Fix | Test |
|---|---|---|---|---|
| 1 | Some "close match" substitutes were not equivalent. For example, Foam Roll (Quads) was offered as a close match for Foam Roll (Lats). Across the library, 200 of 23,740 close pairs shared no main muscle. | The close tier accepted a shared exercise family on its own. Some families, such as foam rolling, group exercises by tool, not by muscle. | A close match now also needs a shared primary muscle, or no primary muscles listed on either side (`muscleMatch`). Exercises that fail this check drop to the "same muscles" tier or out of the list. | `finding 1`: the foam-roll pair, plus a check over the whole library that every close pair shares a pattern group or family and a main muscle. |
| 2 | With no gym set up, swaps ignored the equipment from onboarding (for example, a user who only has dumbbells was offered Smith machine and machine presses when swapping a barbell bench press). | `substitutesFor` only looked for a gym's "not available" list. The profile's equipment answers were never read. | New `substituteEquipment()` works out the limits in this order: the workout's own place, then the gym, then a deleted gym's snapshot, then the profile's equipment answers. The banner reads "Not in your equipment". | `finding 2`: uses the profile when there is no gym, and a gym, when given, wins over the profile. |
| 3 | Experience level was barely used. A beginner swapping a barbell deadlift was offered deficit, paused and snatch-grip deadlifts (advanced lifts). | Being harder than the user's level was only a −15 ranking penalty, with no limit. | Exercises two levels above the user (advanced for a beginner) are left out unless the user asks for them, and then carry a `too_hard` flag. Exercises above the user's level rank lower (−25, was −15) and keep the `harder` flag. An exercise is never left out for being as hard as the one it replaces (`tooHardFor`). | `finding 3`: two tests (a beginner versus an intermediate, and the "as hard as the original" rule). |
| 4 | The "Exercises to avoid" list from the plan builder was ignored by swaps. | The avoid list (`training_prefs.avoidExercises`) was only passed to the plan generator. | Avoided exercises are left out of substitutes (or shown with the flag "On your avoid list" and −40 when the caller asks for all of them). They are also filtered in `blockedSwaps`, the plan session swap list and the saved-workout swap sheet. | `finding 4` |
| 5 | A gym could not say "no leg press" or "no hack squat". Removing a kind such as plate-loaded machines removed every machine of that kind. | Equipment was modelled only as broad kinds. | Specific items (adjustable bench, leg press, hack squat, pec deck, leg curl and leg extension machines, plate-loaded chest press) are stored in the gym's existing `unavailable_json` list next to the kinds. Exercises needing a missing item are left out (`exercisesNeedingItems`). | `finding 5`, plus `tests/equipmentPersonalisation.test.ts` ("specific equipment items", "gym profiles with specific equipment"). |
| 6 | Swapping an exercise in a workout saved for home offered gym-only exercises (cables, machines) whenever the active gym had them. | The picker never knew which saved workout it was swapping in, so it used the active gym's equipment. | The picker carries `templateId` (URL `tpl`) and the place. The pick route falls back to the active workout's saved workout. `substituteEquipment` uses that workout's place first. | `finding 6` |
| 7 | "Also change the saved workout" kept a press's planned weights when the press was swapped for a fly with the same equipment. The fly then started at press weights. | The weights were kept when the equipment kind matched, whatever the movement. | `loadsComparable()` keeps weights only for the same equipment and either the same family or the same pattern, mechanic and unilateral setting. It is used by `swapInSavedWorkout` and the saved-workout editor's replace. | `finding 7` (two tests, including undo). The existing `tests/workoutSwap.test.ts` "same equipment keeps the planned weights" still passes unchanged. |
| 8 | Checked and found correct: the two tiers ("Only today" and "Also change the saved workout") and separate performance histories. | Not applicable. Sets are stored against the exercise actually done (`exercise_id`), and the replaced exercise is kept as "in place of". | No change needed. | Existing tests: `tests/workoutSwap.test.ts` ("swap for today", "also change the saved workout") and `tests/activeWorkout.test.ts` (`replaceExercise` keep or move). |
| 9 | In plan planning, swaps were below the sets, reps and order controls of each exercise's sheet, and the list could include avoided or too-hard exercises. | The session block opened the full exercise sheet, and its swap list filtered only hidden exercises and the plan's equipment. | Each exercise row in a plan session now has a swap button that opens a swap-only sheet. The list is filtered by `blockedSwaps` for the session's own place (equipment, hidden, avoided, too hard). | The `blockedSwaps` tests above, and the browser check below (swap for a home workout lists only home equipment). |

**Left as is (documented):** about 14 close pairs share a family but not a movement pattern
(for example, plank variants that differ in pattern). They do share muscles and are genuine
alternatives, so the close tier keeps them.

## 2. What was built

### Equipment personalisation (section 9)

- **Specific equipment on top of the broad categories.** The categories stay: Full gym, Machines
  only, Home dumbbells, Minimal equipment and Bodyweight. After choosing one, the builder's
  equipment step lists the specific kit for that place:
  - Barbells, dumbbells and an adjustable bench.
  - Cable station, Smith machine, leg press and hack squat.
  - Leg curl and leg extension machines, pec deck and plate-loaded chest press.
  - Assisted pull-up machine.

  Every item is ticked until the user unticks it.
- **One equipment system.** The list starts from the active gym's profile. "Save to {gym}" writes
  it back to the gym's existing "not available" list. The gym page has a matching "Specific
  machines and benches" row. Older versions read the kinds in that list and ignore the new item keys.
- **A different place for one workout.** On "Your workouts", each workout has a pin button. It
  opens "Where do you train {workout}?", which offers:
  - "With the rest of the plan".
  - Each saved gym.
  - Home dumbbells, Minimal equipment, Bodyweight and Machines only.

  That workout's exercises are then chosen again for the new place. The place is saved with
  the workout (`workout_templates.defaults_json.equipment`), so swaps later respect it.
- **The engines respect it.** Missing items become an exclusion set for the plan generator
  (`GeneratorInput.unavailableExercises` → `EquipmentContext.exclude`). Substitutes use
  `substituteEquipment` (see finding 6).

### Premade workout discovery (section 10)

- **Compare versions** (`/plans/compare?kind=push`): every version of a Push, Pull, Legs, Upper,
  Lower or Full body day appears side by side. Each card shows:
  - Focus and main muscles.
  - Estimated time, working sets and level.
  - Equipment required.
  - The first five exercises.
  - Why it may suit the user.

  Focus filters (Balanced, Chest, Shoulders, Triceps and so on) show how many versions match.
  On phones the cards scroll sideways inside their row.
- **Save as my workout** saves a personal copy (the existing `saveSessionCopy`). The card then
  shows "In My workouts". "Preview and customise" opens the existing workout page.
- **Entry points:** a "Compare" button next to the version chips on a workout page, and a
  "Compare {kind} versions" row in the Training plans workouts tab.
- **Switch version on an active plan:** the plan's workout preview has a "Switch version" row.
  It lists the other premade versions (ranked, with time and sets) and the user's own saved
  versions. Switching is confirmed with a button and changes:
  - The plan days that use the workout.
  - Its planned calendar days from today, including days that were moved.

  It does not change workouts already done, skipped days, days given another workout, or the
  old saved workout. A premade version is saved as a new workout next to the old one ("Upper A ·
  Heavy", same folder and variation group). The toast has Undo. The plan is not rebuilt and no
  existing weights are changed.

## 3. Unit tests

| File | Tests | What they cover |
|---|---|---|
| `tests/substitutesAudit.test.ts` | 13 | Findings 1 to 7, and the blocking flags |
| `tests/equipmentPersonalisation.test.ts` | 15 | Items, the builder with specific equipment (no barbells, no leg press), prefill from the gym, per-workout places, gym storage |
| `tests/variations.test.ts` | 5 | Version facts, focus filters, ranking with reasons, differences |
| `tests/planVersions.test.ts` | 6 | Plan workouts, version choices, switching (future only, past and skipped kept, moved days follow), saved versions on chosen days, naming, undo (including after a plan edit) |

Full suite at the final commit: 150 test files passed and 4 skipped; 2,611 tests passed and 4 skipped (the 1.5.0 baseline was 2,572 passed, 4 skipped). Typecheck: 0 errors.

## 4. Browser checks

Script: `e2e/phase11.1-equipment-discovery.cjs`, run against the built PWA with the clock set to
Monday 14 Dec 2026, 09:30 Europe/London:

```
node scripts/build-pwa.mjs --base /forge --out <dist>
node e2e/phase11.1-equipment-discovery.cjs <dist> --before <1.5.0 dist> --curate docs/screenshots/phase11.1/C
```

| Check | Device (Chromium emulation) | Result | What was asserted |
|---|---|---|---|
| builder-baseline | desktop | pass | Full gym shows 12 specific equipment chips, all ticked. With barbells there, the recommended 4-day plan includes barbell lifts (bench press, back squat, Romanian deadlift, hip thrust). |
| builder-specific-equipment | desktop | pass | Unticking Barbells gives no barbell exercise in any of the 26 exercises. Lower B's pin set to "Home dumbbells" shows the place on its row, and its six exercises are all dumbbell or bodyweight. The other workouts keep cables and machines. In the review, every exercise row has a swap button; "Swap Romanian Deadlift (Dumbbell)" in Lower B lists only kettlebell, dumbbell, bodyweight and band options, while the same exercise in the gym's Lower A offers trap bar and Smith machine versions (no barbell). |
| compare-and-save | desktop | pass | Push focus filters (Balanced 1, Chest 7, Shoulders 1, Triceps 1, All 10) each show their number of cards. Every card has focus, muscles, time, working sets, level, equipment, the preview and why it may suit. "Save as my workout" shows a toast and the "In My workouts" badge, and the workout is listed in My workouts. |
| compare-phone | iPhone 13 viewport | pass | No horizontal page scroll; the cards scroll inside their row. |
| switch-version | desktop | pass | Demo history with an active plan. Upper A is switched to "Heavy" from the plan's workout preview, with the toast "Upper A → Heavy for the next 3 workouts". The plan's Workouts list shows "Upper A · Heavy". In the calendar, Mon 21 Dec and today (not started) show "Upper A · Heavy", while the completed Mon 7 Dec still shows "Upper A". History still lists the logged "Upper A" workouts. |
| before, before-plan | desktop, 1.5.0 build | pass | 1.5.0 has no specific equipment, no per-workout pin, no Compare button and no Switch version (the before screenshots). |

## 5. Screenshots

Under [`docs/screenshots/phase11.1/C/`](../screenshots/phase11.1/C/), JPEG quality 80, Chromium emulation:

| Before (1.5.0) | After (1.5.1 stream C) |
|---|---|
| `before-builder-equipment.jpg`: the equipment step, with categories only | `after-builder-no-barbells.jpg`: "What's at your gym?" with Barbells unticked |
| `before-builder-slots.jpg`: "Your workouts" without places | `after-builder-home-day.jpg`: Lower B trained at "Home dumbbells" |
| `before-session-versions.jpg`: version chips on a workout page, one version at a time | `after-compare-push-shoulders.jpg`: comparing Push versions, Shoulders focus |
| | `after-compare-legs-phone.jpg`: Legs versions on a phone viewport |
| `before-plan-preview.jpg`: a plan workout's preview without Switch version | `after-plan-preview.jpg`: the preview with "Switch version" |
| | `after-switch-sheet.jpg`: "Switch Upper A" with Heavy chosen |

## 6. Implemented and future work

**Implemented:** everything in sections 1 and 2 above.

**Not done, or left for later:**

- **Switching some days only.** The switch sheet changes every day of the plan that uses the
  workout. The repo already supports switching chosen days (`switchPlanVersion(…, { dayIds })`),
  but the sheet does not offer it yet.
- **Workouts with no library source.** A plan workout that did not come from the library (such as
  the demo's hand-made Upper A) has no premade versions to offer. Only the user's own saved
  versions can be offered for it. The browser check gives the demo workout a library source to
  show the premade list.
- **Places by slot.** A workout's place applies to every day that workout is on in the builder,
  not to a single weekday when the same workout repeats.
- **Active workout entry points (stream E).** The active workout screen is stream E's. Its swap
  sheet already gets the workout's place through the picker route's fallback to the active draft.
  Passing `templateId: draft?.templateId ?? null` to `openExercisePicker` in `ExerciseCard` would
  make that explicit; it is optional.
- **Today card.** The Today card's workout preview could pass the active plan's id
  (`programId`) to offer "Switch version" there too. It is not wired in, because that file
  belongs to the integrator.
