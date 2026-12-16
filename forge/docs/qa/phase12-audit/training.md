# Forge 1.5.1 training audit

**Scope:** plan generation, Training tab, My workouts, editing, the logger, swaps, equipment and machines, progression, premade discovery and strength charts.

**Method**
- Ran the real generator (`generatePlan`) for 20 profiles through vitest probes. Scripts and outputs are in `$OUT` = `<scratch>/p12/audit/training/`:
  - `plans.probe.ts` → `plans.json` and `plans-summary.txt`;
  - `prio.probe.ts` → `prio.json` and `library-muscles.json`;
  - `matrix.cjs` → `m1–m3.md`.
- Ran the shipped `e2e/usability-journeys.cjs` (U3, U8) and `e2e/training-journeys.cjs` (J5, J8) against dist 1.5.1, saving output to `$OUT/journeys-u` and `$OUT/journeys-p11`.
- Walked the app with Playwright (scripts `walk1–6.cjs`, logs `walk*.log`, screenshots `$OUT/shots/`):
  - iPhone 13 and desktop 1280×800;
  - a fresh profile and a seeded mature profile, with the clock frozen at 14 Dec 2026.
- Nothing in the repository was changed.

---

## 1. Prioritised issues

| ID | Sev | Screen / module | Evidence | Root cause (file:line) | Fix | Effort |
|---|---|---|---|---|---|---|
| TR-1 | P1 | Plan generator: focus areas | **Priority can be a no-op.** J8 focus (side, rear and front delts as priority; biceps and triceps as emphasis), with U/L kept as the browser does: side delts **4 → 4** direct sets, and the side-delt lift moves from #5/6 to **last (#6/6, #6/7)** although the reason text says "trained earlier in the session". Multi-priority (U8) also gives side delts **4 → 4**. `prio.json` cases 6, 9, 10. | Ordering in `arrange` (`src/core/training/planGenerator.ts:1373-1382`) places `emph` isolation **before** `prio` compounds and **before** plain secondary lifts; priority isolation goes after the plain secondaries. The guarding unit test only asserts `>=` (`tests/focusSplit.test.ts:37-48`). | Require a real gain for each focus area (see §3 spec): either +2 combined sets, an extra day, or an earlier slot, and never a later one. Order priority isolation before plain secondaries. Change the test to strict improvement. | M |
| TR-2 | P1 | Plan generator: split | **One upper-body priority turns a 4-day U/L into PPL+Upper.** The legs drop to one day a week: hamstrings **12 → 6**, glutes **12 → 7**, calves **6 → 2**, quads 9 → 8 (single side-delt priority, `prio.json` case 1). Same for the chest/upper-chest/front-delt overlap (case 7). The user asked for "a bit more side delts" and silently lost half of their leg training. | `chooseSplit`: `if (upperFocus && !legFocus) return pick('ppl_upper', …)` at `planGenerator.ts:287`. The test `focusSplit.test.ts:24` enshrines this behaviour. | Keep U/L unless at least 2 upper areas are a focus or the user opts in. When the split changes, state the leg cost in sets ("legs go from 2 days to 1: hamstrings 12 → 6"). | S |
| TR-3 | P1 | Plan reasons (trade-offs) | **The reason text is false.** J8 (U/L kept): "Focus areas get their extra sets by moving them … Every other major muscle stays at or above its minimum." Meanwhile chest goes **7 → 5**, lats **10 → 6** and upper chest **2 → 0** (min 10/10/6). Overlap (U/L): triceps 2 → 0 and side delts 4 → 2, but the text names only explicit shifts. Single side delts (auto): only "1 to quads from calves" is named, although hamstrings lose 6. | `planGenerator.ts:1910-1924`: the text is built only from the `moved` list. Changes caused by the split switch, re-arrangement or fit-to-time are never diffed against a no-focus baseline. The sentence about minimums is hard-coded. | Generate a no-focus baseline (it is cheap: same input, `focus: {}`) and list every area that drops by 2 or more sets, and every area that falls below its minimum. Delete the hard-coded claim. | S–M |
| TR-4 | P1 | Plan generator: session order | **Arm isolation is placed before compound pressing.** J8 U/L Upper B: Biceps Curl and Overhead Triceps Ext come **before** Bench Press (Dumbbell). J8 auto Push: **Chest Dip (bodyweight) leads as the main lift**, Rope Pushdown is 2nd, and Bench Press (Barbell) is **4th with 0 warm-ups**. | (a) `arrange` ordering, `planGenerator.ts:1374-1376`. (b) `focusOfItem` (`:1228`) inherits slot-level areas: the dip slot is `primary: ['chest','triceps']` (`src/core/training/slots.ts:84`), so a triceps emphasis promotes a chest dip to lead (`:1345-1366`). | Order emphasis compounds first and isolation after all compounds, unless the user picks "pre-exhaust". Use the exercise's own primary muscles for focus, not the slot's. Never promote a bodyweight or reps-only movement to `main` ahead of a loaded press. | M |
| TR-5 | P1 | Builder: home equipment | **A pull-up bar is assumed at home.** The home-dumbbells default ticks the pull-up bar, and the plan then includes Pull-Up 2×8-15 and Chin-Up 3×6-15. The home beginner plan gets Eccentric Pull-Up. | `SPECIFIC_FOR_PLACE.home_dumbbell = ['adjustable_bench','pullup_bar']`, all pre-ticked (`src/features/plans/builder/Questions.tsx:161-163`). | Leave the bar unticked by default for `home_dumbbell`; ask "Do you have a pull-up bar?" as an explicit yes/no. | S |
| TR-6 | P2 | Generator: no-bar home | **No vertical-pull replacement.** Home dumbbells without a bar: lats get **6 direct** (only 2 rows), and the reason says "back gets fewer than 10 sets … longer sessions would add more". The weekly budget is 61 of 90, so time is not the real limit. DB pullover and band pulldown are never picked. | The vertical-pull slot is blocked by `blocks('pullup_bar')` (`src/core/training/equipmentItems.ts`), with no fallback to the `pullover` pattern or an extra row. | When `vertical_pull` is unavailable, fill the slot from `pullover` or a second row variant (e.g. DB pullover, kneeling single-arm row) and say so. | M |
| TR-7 | P2 | Generator: volume distribution | **Small muscles get 0 direct work in advanced LVHE and strength plans, while the budget is under-used.** Advanced LVHE 4d: biceps, triceps and rear delts **0** direct (46 of 72 sets used). Strength int 4d: side delts, biceps and triceps **0** (51 of 90). Strength adv: triceps and rear delts 0 (60 of 110). Int 5d: three lat exercises on Pull (Pull-Up, CS Row, Straight-Arm Pulldown) but triceps only **3** direct a week, and the Upper day has no triceps. | The exercises-per-session cap and `movementsPerMuscle` fill big-muscle slots first (BLUEPRINTS `planGenerator.ts:329-387`). LVHE `STYLE_FACTOR 0.7` scales sets, not exercise slots. There is no per-area floor for arms or delts in strength or LVHE. | Add a minimum of 1 direct exercise a week for side delts, rear delts, biceps and triceps on ≥4-day hypertrophy and strength plans (1–2 hard sets is enough for LVHE). Cap a session at 2 exercises per muscle before adding a 3rd lat movement. | M |
| TR-8 | P2 | Generator: prescriptions | **Rep ranges are wrong for bodyweight lifts.** Strength main lifts show "Pull-Up **4×3-15**". Eccentric Pull-Up 3×6-15 RIR 3. Nordic Curl **3×10-15 RIR 1** for an intermediate at home (unrealistic, and it needs an anchor). Bodyweight Standing Calf Raise 3×10-15 RIR 1 (too easy). | `planGenerator.ts:1150-1152` raises `repMax` to at least 15 for every `reps_only` exercise, which overrides `prescribe` (`:571-572`, strength main 3–5). | Apply the widening only for hypertrophy accessories. Cap eccentrics and nordics at 3–6 reps. Prefer single-leg calf raises when only bodyweight is available. | S |
| TR-9 | P2 | Generator: warm-ups | **Only the first lift gets warm-up sets.** Beginner 3d: Bench Press (Barbell) 2nd with **wu 0**. J8: Bench Press (Barbell) 4th with wu 0. A bodyweight lead lift gives the whole session 0 warm-ups. | `planGenerator.ts:1773-1775`: only `first` (when main and loaded) gets warm-ups. Other lifts get one only when the "compounds" preference is chosen. | Default to 1–2 ramp sets for the first heavy loaded lift of each new movement pattern (press after squat, etc.). | S |
| TR-10 | P2 | Generator: progression method | **Every generated exercise uses double progression**, including strength main lifts. The method only changes if the user edits each exercise. | No `progression` is set in `planGenerator.ts`. The default is `'double'` (`src/core/training/builder.ts:232`). The UI selector exists in `src/features/builder/ExerciseEditor.tsx:308-318`. | Set `linear` (or `percentage`) for strength and powerlifting main lifts, and `double` for accessories. | S |
| TR-11 | P2 | Volume breakdown and QA checks | **The breakdown lists all 18 focus areas**, including traps, forearms, lower back, abs and obliques with 0 direct sets. This reads as gaps, and is exactly what U3 and J5 trip on (§3). Abs get 0 direct sets in every hypertrophy plan unless core is requested. | `weeklyAreaSets` in `src/core/training/planResolve.ts` (around 365) returns every `FOCUS_AREA_INFO` key (`planTypes.ts:182`). The e2e checks iterate over all of them. | Show "major" areas (chest, back, delts, arms, quads, hams, glutes, calves) by default. Show minor areas only when chosen or above 0. Show "Direct · From other lifts · Estimated total" as three columns. | S |
| TR-12 | P2 | Exercise data: secondary muscles | **The 0.5 credit is applied to stabilisers.** `abs` is secondary on 132 non-core compounds, forearms on 114 (grip), calves on 16 of 17 leg curls, hamstrings on squats, traps on 11 of 21 lateral raises. Home DB plan: abs 0 direct but "**7**" combined. Front delts are primary on **0 of 12** incline presses, while glutes are primary on **41 of 49** squats (inflating direct glute sets). | `src/data` exercise library has a single undifferentiated `secondary: string[]`; there is no graded contribution field (`library-muscles.json`). | Add `contribution: { [muscle]: 1 \| 0.5 \| 0.25 \| 0 }` (or a `stabilisers` list), and count only synergists at 0.5. Re-label glutes on quad-dominant squats as secondary. | L |
| TR-13 | P2 | Training tab, fresh | **The primary button for a new user is "Choose a saved workout"**, although they have none. "Build a plan" is only a secondary tile. The tab shows "0 of 4 this week" with no plan. | `src/features/training/TodayWorkoutCard.tsx:568`: `variant={last \|\| waiting ? 'secondary' : 'primary'}`. | When there are no templates and no plan, make "Build a training plan" primary and "Browse premade" secondary. Hide the weekly goal ring until there is a plan or a log. | S |
| TR-14 | P2 | Plan editing: one weekday | **Permanently changing one weekday takes about 7–8 taps through the plan editor.** "Change" on the Today card affects today only. Switching a version for some days is implemented but not offered. | Today only: `TodayWorkoutCard.tsx:347,469`. The days option exists in `switchPlanVersion(…, {dayIds})` (`src/db/repos/planVersions.ts:141`), but `SwitchVersionSheet.tsx:109` only counts days and does not let the user pick them. | Add "Every <weekday> from now on" to the Change sheet, and a weekday picker in SwitchVersionSheet. | M |
| TR-15 | P2 | Strength charts / history | **Machines at different gyms share one line.** Charts show a warning plus "All gyms / gym" chips, with no line per machine, and exercise History omits the gym and machine. Tapping a point shows a tooltip only and does not open the workout. A sparkline is drawn from **2** sessions. | `src/features/analytics/ExerciseCharts.tsx:130-142`: gym filter chips, single series. `src/ui/charts.tsx:98-140`: hover state, no `onPointPress`, and it draws once there are 2 or more points. `src/features/training/StrengthProgress.tsx:168`: `trend.length > 1`. | Add a series per `equipment_id` (named by machine and gym), and a point press that opens `/history/[id]`. Require 3 or more points (and at least 14 days) before drawing a trend or sparkline. | M |
| TR-16 | P2 | Premade discovery | **Premade plans and sessions cannot be favourited or collected** until they are saved to My workouts. Discovery has filters, compare and preview/customise, but no "saved" shelf. | There are no favourite references in `src/app/plans/*` or `src/features/plans/*`. Favourites exist only on `workout_templates.favorite` (`src/db/migrations.ts:815`) and `exercise_favorites`. | Add a premade favourite (by id) and show "Saved" as a filter chip on /plans. | M |
| TR-17 | P3 | Builder flow | **Going back after the split step keeps the old split**, so changing focus no longer re-suggests one. This is why J8 runs U/L in the browser but PPL+Upper in the probe. | `src/app/plans/build.tsx:243` stores the suggested split as the answer. | Store "auto" unless the user picks a split explicitly, and re-suggest when days or focus change. | S |
| TR-18 | P3 | Logger: timed and drop sets | **Timed sets (plank) have no hold timer.** The user can only set the time with ±5 s steps and tick it. A drop set is a single row tagged "D", and a chained drop needs extra rows. | No timer in `src/features/workout/CurrentSetDock.tsx` or `SetRow.tsx` (the only timer is `RestTimerPanel.tsx`). | Add a start/stop hold timer that fills the time, and "Add drop" on a drop row. | M |
| TR-19 | P3 | Logger, iPhone 13 | **"Add set" is below the fold** on a 3-set card once the plan box and suggestion are shown, so it needs a scroll and then a tap. | `src/features/workout/ExerciseCard.tsx:406` puts the button at the end of the card. | Add a "+ set" action to the dock or the card header. | S |
| TR-20 | P3 | Generator: short and casual plans | Beginner 3d/45: Full Body C plans 30–40 min with 4 lifts, and there is no arm, calf or ab work. Hamstrings get 3 direct sets. Casual 2d/45: 20 sets a week; arms, calves and abs all 0. | Exercises-per-session cap for beginners (5) combined with time fitting. | Allow a 5th short accessory (curl/pushdown superset or calves) when the estimate is below the chosen minutes. | S |

---

## 2. Per-profile plan evaluations

**How the tables were made**
- Every plan comes from `generatePlan()` with the builder's own `toGeneratorInput`.
- Each cell shows **direct sets / combined sets**:
  - direct = working sets where the muscle is primary, worth 1.0;
  - combined = direct + 0.5 × sets where the muscle is listed as secondary;
  - warm-up sets count 0.
- **Bold** marks fewer than 4 direct sets.
- Full exercise lists are in `$OUT/plans-summary.txt`.

### 2a. Gym profiles

| Muscle (direct / combined) | Beg 3d/45 | Int BB 5d/60 | Adv LVHE 4d | Str int 4d/60 | Str adv 4d/75 | PPL6 int | PPL6 adv |
|---|---|---|---|---|---|---|---|
| split · week sets | full_body · 29 | ul_ppl · 74 | upper_lower · 46 | upper_lower · 51 | upper_lower · 60 | ppl · 87 | ppl · 99 |
| chest | 7 / 7 | 11 / 11 | 7 / 7 | 8 / 8 | 8 / 8 | 12 / 12 | 16 / 16 |
| upper_chest | **2** / 2 | 5 / 5 | **2** / 2 | **2** / 2 | **2** / 2 | 6 / 6 | 7 / 7 |
| lats | 7 / 7 | 14 / 14 | 10 / 10 | 12 / 12 | 12 / 12 | 15 / 15 | 17 / 17 |
| upper_back | 4 / 5.5 | 6 / 10 | 5 / 7.5 | 6 / 9 | 6 / 9 | 6 / 12 | 7 / 13.5 |
| front_delts | **2** / 6.5 | **3** / 11 | **3** / 8.5 | 4 / 8 | 4 / 10 | 6 / 15 | 6 / 17 |
| side_delts | **2** / 3 | 5 / 6.5 | 4 / 5.5 | **0** / 2 | 4 / 6 | 6 / 9 | 6 / 9 |
| rear_delts | **0** / 3.5 | **3** / 10 | **0** / 5 | **0** / 6 | **0** / 6 | 6 / 13.5 | 6 / 14.5 |
| biceps | **0** / 3.5 | 5 / 10.5 | **0** / 5 | **0** / 6 | 4 / 10 | 6 / 12 | 6 / 13 |
| triceps | **0** / 3.5 | **3** / 11.5 | **0** / 5 | **0** / 6 | **0** / 6 | 6 / 16.5 | 6 / 17.5 |
| quads | 8 / 8 | 12 / 12 | 7 / 8 | 9 / 10 | 9 / 10 | 12 / 12 | 17 / 17 |
| hamstrings | **3** / 5.5 | 12 / 13.5 | 9 / 11.5 | 10 / 13 | 11 / 14 | 12 / 15 | 13 / 17.5 |
| glutes | 8 / 9.5 | 9 / 10.5 | 10 / 11 | 12 / 13.5 | 13 / 14.5 | 12 / 13.5 | 16 / 17.5 |
| calves | **0** / 0 | 6 / 9 | 4 / 6 | 4 / 6 | 4 / 6 | 6 / 9 | 6 / 10 |
| abs | **0** / 0 | **0** / 0 | **0** / 0 | **2** / 2 | **2** / 2 | **0** / 0 | **0** / 0 |
| traps | **0** / 3 | **0** / 7 | **0** / 5 | **0** / 3 | **0** / 5 | **0** / 10.5 | **0** / 10.5 |
| lower_back | **0** / 3 | **0** / 4.5 | **0** / 4 | **0** / 7 | **0** / 7.5 | **0** / 4.5 | **0** / 5.5 |
| forearms | **0** / 1.5 | **0** / 7 | **0** / 4 | **0** / 5 | **0** / 7.5 | **0** / 7.5 | **0** / 8 |

**Coach's read: gym profiles**

- **Beginner 3d/45** is sensible for a first plan: three distinct full-body days with a squat or hinge, press and row each day.
  - It is thin: 29 of 60 sets, and Full Body C fills only 30–40 of 45 minutes.
  - Hamstrings get 3 direct sets, and there is no arm or calf work.
  - The second barbell lift (Bench Press, 2nd) has 0 warm-ups.
  - Fractional counting rescues the arms (3.5 each, from presses and rows), which is accurate for a beginner.
- **Intermediate bodybuilder 5d/60** (U/L + PPL) is mostly good.
  - Legs 12/12/9 and calves 6 are well covered.
  - The Upper day has **no triceps**, and Pull has **3 lat movements**, so triceps get only 3 direct sets. The 11.5 combined is real (pressing), so the 0.5 model is fair here.
  - Upper chest 5 and front delts 3 direct are fine for most people.
- **Advanced LVHE 4d** is the wrong shape for an advanced lifter: 46 sets and **no arm isolation, no rear-delt work**.
  - The combined 5 sets for arms and rear delts comes from rows and presses, which is weak stimulus at LVHE effort.
- **Strength int 4d / adv 4d** keep the main lifts, which is right.
  - "Pull-Up 4×3-15" is nonsensical for a strength main lift (TR-8).
  - Side delts get 0 direct in the intermediate plan.
  - Using 51 of 90 (int) and 60 of 110 (adv) sets leaves room for 1–2 accessory slots.
- **PPL 6d** is the best-shaped plan.
  - Push A and Push B, Pull A/B and Legs A/B are distinct, so the A/B ask works.
  - Every major muscle gets 6 or more direct sets twice a week.
  - Abs are 0 everywhere.
  - Pull B (int) is short: 4 lifts, 12 sets, 40–45 min.

### 2b. Home and casual profiles

| Muscle (direct / combined) | Home DB (bar ticked) | Home DB no bar | Home beg 3d | Casual 2d/45 | Casual int 2d/60 | Baseline U/L 4d (gym) |
|---|---|---|---|---|---|---|
| split · week sets | upper_lower · 60 | upper_lower · 61 | full_body · 29 | full_body · 20 | full_body · 28 | upper_lower · 60 |
| chest | 7 / 7 | 10 / 10 | 7 / 7 | 5 / 5 | 7 / 7 | 7 / 7 |
| upper_chest | **2** / 2 | 4 / 4 | **2** / 2 | **2** / 2 | 4 / 4 | **2** / 2 |
| lats | 10 / 10 | 6 / 6 | 7 / 7 | 5 / 5 | 7 / 7 | 10 / 10 |
| upper_back | 5 / 10.5 | 6 / 9 | 4 / 8.5 | **2** / 3.5 | 4 / 5.5 | 5 / 7.5 |
| front_delts | **3** / 8.5 | **3** / 10 | **2** / 6.5 | **0** / 3.5 | **0** / 4.5 | **3** / 8.5 |
| side_delts | 4 / 5.5 | 4 / 5.5 | **2** / 3 | **2** / 2 | **2** / 2 | 4 / 5.5 |
| rear_delts | **0** / 3.5 | **0** / 3 | **0** / 3.5 | **0** / 2.5 | **0** / 3.5 | **0** / 5 |
| biceps | 7 / 10.5 | 4 / 7 | **0** / 3.5 | **0** / 2.5 | **2** / 5.5 | 4 / 9 |
| triceps | **2** / 7 | 4 / 10.5 | **0** / 3.5 | **0** / 2.5 | **0** / 3.5 | **2** / 7 |
| quads | 9 / 10.5 | 9 / 10.5 | 8 / 8 | 5 / 5 | 5 / 5 | 9 / 10.5 |
| hamstrings | 12 / 13.5 | 12 / 13.5 | **3** / 4 | **3** / 5.5 | 5 / 7.5 | 12 / 15 |
| glutes | 15 / 16.5 | 15 / 16.5 | 11 / 11 | 8 / 8 | 8 / 8 | 12 / 13.5 |
| calves | 6 / 9 | 6 / 9 | **0** / 0 | **0** / 0 | **0** / 1 | 6 / 9 |
| abs | **0** / 7 | **0** / 7.5 | **0** / 3 | **0** / 0 | **0** / 0 | **0** / 0 |
| traps | **0** / 3.5 | **0** / 3.5 | **0** / 2 | **0** / 2 | **0** / 3 | **0** / 5 |
| lower_back | **0** / 3 | **0** / 3 | **0** / 1.5 | **0** / 3 | **0** / 3 | **0** / 4.5 |
| forearms | **0** / 6 | **0** / 3.5 | **0** / 3 | **0** / 1.5 | **0** / 2.5 | **0** / 6.5 |

**Coach's read: home and casual profiles**

- **Home DB (default)** reaches lats 10 only because a pull-up bar is assumed: Pull-Up 2×8-15 and Chin-Up 3×6-15 (TR-5).
  - It also prescribes Nordic Curl 3×10-15 RIR 1, Reverse Nordic 3×10-15 and bodyweight calf raises 3×10-15 RIR 1 (TR-8).
  - "Abs 7 combined" comes from goblet squats and standing presses listing abs as secondary. That is misleading (TR-12).
- **Home DB without a bar:** lats **6**, rows only, no pullover (TR-6). Glutes 15 is inflated by glutes being primary on squats.
- **Home beginner 3d:** Eccentric Pull-Up 3×6-15 RIR 3 (needs a bar; wrong reps for negatives); hamstrings 3.
- **Casual 2d/45:** acceptable for "general fitness" (20 sets).
- **Casual intermediate 2d/60:** chest, back, quads and hams are all under 10. The app says so honestly, but triceps are 0 direct and there are no calves.

### 2c. Priority regression cases

Same gym intermediate 4d/60 base. `prio.json` holds every case, with positions and losers.

| Muscle (direct / combined) | Baseline U/L 4d | Prio side delts (auto) | Emph side delts | Multi prio (5) | Overlap chest/upper/front (auto) | J8 base | J8 focus (auto) |
|---|---|---|---|---|---|---|---|
| split · week sets | upper_lower · 60 | ppl_upper · 62 | ppl_upper · 63 | upper_lower · 61 | ppl_upper · 61 | upper_lower · 60 | ppl_upper · 64 |
| chest | 7 / 7 | 11 / 11 | 11 / 11 | 8 / 8 | 18 / 18 | 7 / 7 | 10 / 10 |
| upper_chest | **2** / 2 | 5 / 5 | 5 / 5 | **2** / 2 | 6 / 6 | **2** / 2 | **2** / 2 |
| lats | 10 / 10 | 14 / 14 | 11 / 11 | 10 / 10 | 14 / 14 | 10 / 10 | 8 / 8 |
| front_delts | **3** / 8.5 | **3** / 12.5 | **3** / 14.5 | **3** / 9 | 5 / 15 | **3** / 8.5 | 6 / 13 |
| side_delts | 4 / 5.5 | 8 / 9.5 | 12 / 13.5 | 4 / 5.5 | **2** / 4.5 | 4 / 5.5 | 4 / 7 |
| rear_delts | **0** / 5 | **3** / 10 | **3** / 8.5 | **0** / 5 | **3** / 10 | **0** / 5 | 4 / 8 |
| biceps | 4 / 9 | 5 / 10.5 | 5 / 10.5 | 5 / 10 | **3** / 8.5 | 4 / 9 | 7 / 11 |
| triceps | **2** / 7 | **2** / 10.5 | **2** / 9 | **0** / 5.5 | **0** / 10 | **2** / 7 | 9 / 17 |
| quads | 9 / 10.5 | 8 / 8 | 8 / 8 | 9 / 11 | 8 / 8 | 9 / 10.5 | 8 / 8 |
| hamstrings | 12 / 15 | 6 / 8 | 6 / 8 | 10 / 15.5 | 6 / 8 | 12 / 15 | 6 / 8 |
| glutes | 12 / 13.5 | 7 / 7 | 7 / 7 | 19 / 20 | 7 / 7 | 12 / 13.5 | 7 / 7 |
| calves | 6 / 9 | **2** / 3.5 | **2** / 3.5 | 8 / 9 | **2** / 3.5 | 6 / 9 | **2** / 3.5 |

**Cases where the split is kept** (U/L, as the browser keeps it; from `prio.json`)

- **Single side-delt priority, U/L kept:**
  - side delts 4 → 7; the position does not change (#5).
  - Losers: biceps 4 → 2 and triceps 2 → 0. Only "1 to side delts from triceps" is reported.
- **Side-delt emphasis, U/L kept:** 4 → 11 over 3 days, moved to #3. This works well.
- **5-day:** 5 → 7, no losers. This works.
- **Beginner 3d:** 2 → 9.
  - Hamstrings 7 → 3, biceps 2 → 0, quads 8 → 6.
- **Overlap, U/L kept:**
  - chest 7 → 9, upper chest 2 → 6, front delts 3 → 6;
  - side delts 4 → 2, triceps 2 → 0, biceps 4 → 2.
  - Overlapping areas are effectively counted three times for the same pressing.
- **J8, U/L kept:**
  - side delts **4 → 4**, moved to **last**;
  - biceps 4 → 8, triceps 2 → 9;
  - chest 7 → 5, lats 10 → 6, upper chest 2 → 0, hams 12 → 8, calves 6 → 3.
  - The reason text claims every muscle stays at its minimum.

**Verdicts**

- **Single priority:** works when it is the only focus (+3 to +7 sets), but it costs unexplained leg volume when the split flips (TR-2).
- **Multiple priorities (5 areas):**
  - glutes +7 (mostly via squats and hip thrusts), calves +2, chest +1, biceps +1, side delts **+0**;
  - losers are triceps 2 → 0 and hamstrings 12 → 10.
  - The 5-area warning text is good. Side delts getting nothing is not.
- **Overlap (chest + upper chest + front delts):** chest rockets to 18 on PPL+Upper while side delts, triceps and legs fall. Front delts were already at 8.5 combined, so prioritising them is the case where combined volume (not direct) should drive the decision.

### 2d. When the 0.5 secondary model is accurate, and when it misleads

Library: 816 strength exercises, with one `secondary` list each.

- **Accurate** (true synergists, about half the stimulus):
  - triceps in all 119 presses;
  - biceps in 83 of 84 pulls;
  - rear delts in 44 of 49 rows;
  - front delts in horizontal and incline presses;
  - side delts in 30 of 39 overhead presses;
  - adductors in squats.
- **Misleading**, where the muscle is a stabiliser or only incidental and 0 to 0.25 would be closer:
  - abs on 132 non-core compounds (push-ups, goblet squat, standing cable press);
  - forearms (114, grip);
  - lower back on rows and RDLs (an isometric load that does count for fatigue, but not for hypertrophy);
  - traps on 11 of 21 lateral raises;
  - calves on 16 of 17 leg curls;
  - hamstrings on squats;
  - upper back on goblet squats;
  - hip flexors.
- **Primary/secondary mislabels:**
  - glutes are primary on 41 of 49 squats, which inflates direct glutes; a "glutes priority" is satisfied by squats;
  - front delts are primary on 0 of 12 incline presses, so upper-chest work never counts as direct front-delt work;
  - the slot-level dip primary includes triceps (TR-4).
- **Recommendation:** add a graded contribution field (1 / 0.5 / 0.25 / 0). Until then, exclude abs, forearms, lower back and hip flexors from combined-volume coverage checks, and show them as "incidental".

---

## 3. Why U3, J5 and J8 fail, and a replacement check spec

### U3 and J5

U3 is `e2e/usability-journeys.cjs:496-508`; J5 is `e2e/training-journeys.cjs:1696-1723`. Both use the same plan: intermediate, 5 days, 60 min, full gym → `ul_ppl`, 74 sets.

- **Check:** "Every muscle listed gets at least 4 direct sets a week". The code is `Object.values(sets).every(v => v.sets >= 4)`, reading the aria-labels of the breakdown, which lists all 18 focus areas.
- **Measured:**
  - upper chest 5, chest 11, lats 14, upper back 6, side delts 5, biceps 5, quads 12, hams 12, glutes 9, calves 6;
  - **below 4:** traps 0, lower back 0, forearms 0, abs 0, obliques 0, front delts 3, rear delts 3, triceps 3.
- **Why it fails:**
  - five of the failures are areas nobody chose, which are trained indirectly (traps 7, forearms 7 and lower back 4.5 combined) or are optional core;
  - front delts 3 (11 combined) and rear delts 3 (10 combined) are well trained by fractional counting;
  - **triceps 3 direct with no Upper-day triceps** is the only coaching-relevant gap (TR-7).
- **Checks that pass:** ≤20 sets a session, 74 ≤ 100 a week, sessions 45–65 min, ≤3 chest movements, heavy barbell lifts RIR ≥ 1.

### J8

J8 is `e2e/training-journeys.cjs:1795-1830`.

- **Check:** build a base plan (intermediate U/L 4d), then set side, rear and front delts as priority and biceps and triceps as emphasis. Assert `prio[m].sets > base[m].sets` for Side delts, Biceps and Triceps.
- **Measured in the browser:** Side delts **4 → 4**, Biceps 4 → 8, Triceps 2 → 9. The check fails on side delts.
- **Why:**
  1. The browser keeps U/L, because going back to the focus step keeps the stored split (`build.tsx:243`).
  2. Under U/L, the extra slots go to emphasis arms first (`arrange` order, and the per-session muscle cap of +1/+2 at `planGenerator.ts:1073-1074`). Side delts keep their 2 × 2 sets and are pushed to the **last** position.
- **The test is right and the generator is wrong.** The unit test that should catch this uses `>=` (`tests/focusSplit.test.ts:37-48`).
- The probe with the auto split (PPL+Upper) also gives side delts **4 → 4**, at #6/7 and #6/6.

### Replacement check spec

These checks are independent. Each one names the muscles and the numbers involved.

1. **Coverage (fractional).**
   - For each *major* area (chest, lats/upper back as "back", side delts, rear delts, biceps, triceps, quads, hamstrings, glutes, calves), require *combined* weekly sets ≥ the level minimum:
     - beginner 4, intermediate 6, advanced 6; LVHE × 0.7.
   - Combined = direct + 0.5 × synergist secondary only. Abs, forearms, traps, lower back, hip flexors and adductors are excluded until contribution data exists.
   - Additionally, require **≥1 direct exercise a week** for side delts, biceps and triceps on hypertrophy plans with ≥4 days. Never require 4 direct *isolation* sets.
2. **Workload.**
   - Weekly sets ≤ budget (60/90/110 × style factor).
   - Session sets ≤ session budget.
   - Weekly sets ≥ 60% of budget, or a reason must name the limiting factor (time or days).
3. **Prioritisation.** For each focus area *A* versus the no-focus baseline of the same input:
   - (a) *A* gains via ≥1 of:
     - combined +2 sets;
     - +1 training day;
     - an earlier position (the first exercise for *A* moves up by ≥1 in some session);
     - a new direct exercise.
   - (b) *A*'s first exercise is never later than in the baseline.
   - (c) Every other area that drops ≥2 combined sets, or below its minimum, **is named in the reasons**.
   - (d) A split change is stated, with the leg-day count.
   - Overlap rule: for chest + upper chest, count them as one muscle. For a front-delt focus, compare combined sets.
4. **Session order.**
   - Loaded compounds come before isolation of their synergists (no curls or pushdowns before a press or row), unless "pre-exhaust" is chosen.
   - A bodyweight or reps-only movement never leads ahead of a loaded press of the same pattern.
   - Every loaded main or first-of-pattern barbell lift has ≥1 warm-up.
5. **Exercise selection.**
   - ≤2 exercises a session for one muscle, unless it is a focus area.
   - Reps-only movements get sensible ranges (eccentric and nordic ≤6; strength mains 3–6).
   - Equipment: nothing requires an item the user didn't tick, and the bar is unticked by default.
6. **Duration.** The estimate is within −10/+10 min of the choice. Under-filling by more than 10 min must add an accessory or explain why.
7. **Experience.** Beginners get no hard patterns. RIR floors apply. Advanced plans get arm and rear-delt isolation.
8. **Regression fixtures**, to add to `tests/focusSplit.test.ts` and as e2e cases:
   - single: side delts as priority, U/L kept, and auto;
   - single: side delts as emphasis;
   - multiple: chest, side delts, biceps, glutes, calves;
   - overlap: chest, upper chest, front delts;
   - J8: side, rear and front delts as priority, plus biceps and triceps as emphasis.

   Expected after the fixes:
   - side delts ≥ base + 2 combined, or an earlier position, in every case;
   - no unexplained loser ≥2;
   - legs keep 2 days unless the user is told.

---

## 4. What works well (keep)

- **Training tab (mature):**
  - the Today card states the workout, exercises, sets, time and "Next: Lower A · Tomorrow", and Start is above the fold (**1 tap**);
  - the missed-workout card offers 3 clear options;
  - the week list, Strength progress with "Choose lifts" (a favourites-like list), and Recent workouts.
  - Screenshots: `shots/iphone13-mature-training-top.png`, `shots/desktop-mature-training-top.png`.
- **Logger:**
  - per-set plan targets ("Sets 1–2 at 1 RIR, Set 3 at 0 RIR");
  - a suggestion with Use / Not today;
  - set types: warm-up, working, failure, drop, AMRAP, rest-pause, myo-reps;
  - RIR or RPE; Both / Left / Right; tempo, ROM, set notes, per-set rest;
  - supersets; a "Choose machine" button on machine exercises;
  - load types: total, per side, per dumbbell, stack, added weight, assistance, bodyweight;
  - a REPS L · R column for unilateral exercises.
  - The workout survives a reload, and closing the tab shows a resume bar with the rest timer. Screenshots: `shots/iphone13-w3-*`, `w4-*`, `w5-*`.
- **Swap** takes 3 taps, with a ranked picker and an honest scope choice: "Only today / Also change Upper A". Screenshot: `shots/iphone13-w4-swap-choice.png`.
- **Workout editor** (`/templates/<id>`):
  - per-set prescriptions;
  - weekly volume for this workout, split into direct and "half sets from assisting muscles";
  - collections; progression method per exercise.
- **Plan screen:** the weekly sets per muscle show direct + secondary, plus blocks and deload, Shift schedule and Pause.
- **Premade discovery:**
  - 25 plans and 84 workouts with filters for days, level, equipment and goal, plus style chips (Machines, Free weights, Home gym, Dumbbells only, LVHE, Short);
  - a compare view per kind, showing focus, muscles, time, sets and equipment;
  - Preview and customise; Save as my workout; Customise / Save to my plans;
  - the PPL 6-day plan has real A/B days.
- **Generator strengths:**
  - honest budget reasons;
  - PPL A/B variety;
  - emphasis on a single area spreads it over 3 days;
  - the 5-focus warning;
  - RIR floors for heavy barbell lifts;
  - the time-fit accuracy (U3 passes all the non-volume checks).
- **Analytics:** load-type changes split into chips; a mixed gym/machine warning with a gym filter; an e1RM caption that flags 11–15 rep estimates; a "Log twice to see a trend" empty state.

---

## 5. Owner asks

| Ask | Status | Evidence |
|---|---|---|
| Fractional volume: direct / secondary / combined shown separately | **Partial** | The plan screen and workout editor show direct and "+ from other lifts" (`planResolve.ts` around 365, `weeklyAreaSets`). There is no separate combined column, and stabilisers count at 0.5 (TR-12). |
| Don't need 4 direct isolation sets per muscle | **Missing in QA** | U3 and J5 still require ≥4 direct for all 18 areas (§3). |
| Independent checks: coverage, workload, priority, selection, duration, equipment, experience | **Partial** | `tests/planBudget.test.ts` (225-case matrix: sets, time, chest moves, beginner patterns, RIR). There is no strict priority or ordering check (`focusSplit.test.ts` uses `>=`). |
| Single, multiple and overlapping priority regression cases | **Partial** | `focusSplit.test.ts:37` has 4 cases but no overlap case and no ordering or loser checks. `planGenerator.test.ts:314` checks order for single priorities only. |
| Don't assume a pull-up bar at home | **Missing** | `Questions.tsx:161` pre-ticks it (TR-5). |
| Equipment availability per scheduled workout | **Partial** | `src/core/training/dayEquipment.ts`: the place applies to a *workout*, and therefore to every weekday it is on (phase11.1 doc). |
| Change one weekday's variation only | **Partial** | `switchPlanVersion(…, {dayIds})` exists (`planVersions.ts:141`) but is not in the UI. The plan editor's "Replace" on a day works (`src/app/programs/edit.tsx`), at about 7–8 taps. |
| Distinct machine identities and machine-specific history | **Partial** | The `equipment` table, `exercise_logs.equipment_id`/`gym_id`, `equipment_settings`, and "Choose machine" in the logger exist. History and charts don't separate machines (TR-15). |
| Exercise-specific progression methods | **Exists (UI) / missing (generator)** | `ExerciseEditor.tsx:308-318` offers Double, Linear, % 1RM and Manual. The generator always uses double (TR-10). |
| Individual per-set prescriptions | **Exists** in saved workouts | Per-set RIR and reps in the editor and logger. Plan targets are one RIR plus `lastSetRir` (`planGenerator.ts:1154`). |
| Machine- vs free-weight-focused variations | **Exists** | Premade "Machine push" and "Free-weight push", Machine-only U/L; `style` EquipmentPreference; the compare view. |
| Supersets, drop sets, unilateral, timed exercises | **Partial** | Supersets, unilateral L/R and the drop-set type work. Timed sets have no hold timer, and drop chains are manual (TR-18). |
| Edit workouts without rebuilding the plan | **Exists** | Today card → Edit opens `/templates/<id>`. The plan editor can replace or copy a day without regenerating. |
| Premade discovery: preview / compare / customise | **Exists** | `/plans`, `/plans/compare?kind=…`, Preview and customise. |
| Premade: favourite / organise / folders | **Partial** | Collections and favourites exist for *My workouts* (`src/features/training/FolderSheet.tsx`, `workout_templates.favorite`). There are none for premade items (TR-16). |
| Reusable warm-up routines and exercise combinations | **Missing** | Only per-workout "Warm-up notes" and computed ramps (`src/core/training/warmups.ts`, 21 lines). There are no saved warm-up blocks or exercise combos. |
| Dashboard with an obvious next action | **Exists (mature) / partial (fresh)** | Mature: 1-tap Start. Fresh: the wrong primary CTA (TR-13). |
| 6-day PPL with distinct A/B | **Exists** | Generator `ppl6_int_60`, and premade `/plans/ppl-6`. |
| Analytics: separate machines at different gyms | **Partial** | A gym filter and a warning; no per-machine lines (`ExerciseCharts.tsx:130-142`). |
| Analytics: per-side/total, per-dumbbell, assisted/weighted BW, unilateral, unit and equipment changes | **Mostly exists** | `src/features/analytics/exerciseChart.ts` `comparableSeries` / `mixedNote`; load-type chips; assisted shows "Assistance"; `e1rmShown` qualifiers (`src/features/training/strength.ts:70`). |
| Tap a chart point to open the workout | **Missing** | `src/ui/charts.tsx` has hover and tooltip only. |
| Favourites for the progress dashboard | **Partial** | Training tab "Choose lifts" (`StrengthProgress.tsx:84,201-243`). `/progress` uses its own exercise chips. |
| No trend lines on insufficient data | **Partial** | Charts and sparklines draw from 2 points (`charts.tsx:131`, `StrengthProgress.tsx:168`). |

### Tap counts (measured on iPhone 13 unless noted)

| Task | Taps | Notes |
|---|---|---|
| Start today's workout | **1** | Start is above the fold on the mature profile. |
| Swap an exercise | **3** | Swap icon → pick → "Only today". |
| Add a set | **1 + scroll** | The button is at the bottom of the card (TR-19). |
| Change today's workout | **2** | Change → pick (desktop sheet). |
| Change one weekday from now on | **≈7–8** (estimated from code, not clicked) | Training plans → plan → Edit training plan → day → Replace → pick → Done → Save. |

---

## 6. Relevant existing tests

**Unit tests**

| Test file | Number of tests | What it covers |
|---|---|---|
| `tests/planBudget.test.ts` | 23 | 225-case matrix: weekly and session sets, exercise counts, time, chest moves, beginner hard patterns, RIR floors. It does **not** check per-muscle coverage, priority or order. |
| `tests/planGenerator.test.ts` | 30 | Priority ordering (`:314`) and gain (`:138`, `:345`), upper-chest lead (`:332`), lagging (`:376`). |
| `tests/focusSplit.test.ts` | 3 | Enshrines PPL+Upper for an upper-body focus (`:24`). Uses the lenient `>=` check (`:37`). |
| `tests/homeEquipment.test.ts` | 3 | No-bar blocking. |
| `tests/equipmentPersonalisation.test.ts` | 15 | |
| `tests/variations.test.ts` | 5 | |
| `tests/planVersions.test.ts` | 6 | Includes `dayIds`. |
| `tests/loggingProgression.test.ts` | 23 | |
| `tests/progressionMethods.test.ts` | | |
| `tests/progressionEngine.test.ts` | | |
| `tests/substitutesAudit.test.ts` | 13 | |
| `tests/workoutSwap.test.ts` | 11 | |
| `tests/activeWorkout.test.ts` | 21 | |
| `tests/analyticsPhase11.test.ts` | 10 | |
| `tests/perSideVolume.test.ts` | | |
| `tests/premadeLibrary.test.ts`, `tests/premadePlans.test.ts`, `tests/premadeAudit.test.ts` | | Premade library and plans. |

**E2E suites**

| Suite | What it covers |
|---|---|
| `e2e/usability-journeys.cjs` | U3 fails; U8 passes. |
| `e2e/training-journeys.cjs` | J5 and J8 fail. |
| `e2e/workout-audit.cjs` | |
| `e2e/phase11.1-equipment-discovery.cjs` | |

**Gaps:**
- no test diffs focus plans against a no-focus baseline for losers or reasons;
- no overlap-priority case;
- no "compound before synergist isolation" order check;
- no warm-up coverage for later loaded lifts;
- no reps-only rep-range sanity check;
- no chart point-tap or per-machine series test.
