# QA findings: analytics and coach (workstream D)

Scope: the Progress screen and its filters, how volume, strength and est. 1RM are calculated,
personal records, comparing a session with earlier ones, direct vs secondary muscle work, chart
speed on long histories, and the offline rule-based coach (`src/core/coach/*`, Coach screen,
Home widget). Migration **5** (indexes only).

## Findings

| # | Issue found | Severity | Fix | Status |
|---|---|---|---|---|
| 1 | Body weight was never saved on workouts (`workout_sessions.bodyweight_kg` stays null because the draft's `bodyweightKg` is never set). As a result, weighted dips, assisted pull-ups and bodyweight sets had no load: they dropped out of volume and est. 1RM. | high | Analytics and PR detection now look up body weight for each session from the latest weigh-in on or before that day (indexed lookup, migration 5). Progress warns when sets are left out because no body weight is known. | fixed. Analytics and PRs fill it from the weigh-ins around the session date. At integration, `saveWorkout` returns that same volume, and the workout builder now gives percentage progression the latest bodyweight and the bar/sled base weight (`tests/buildProgressionLoad.test.ts`). The session row itself stays empty on purpose, so a weigh-in corrected later still applies. |
| 2 | `bodyweight_added` with no known body weight used only the added weight as the load, so a dip with +10 kg counted as 10 kg. | high | Load is now unknown (null): no volume or est. 1RM from a guess. These sets are counted and flagged. | fixed (`core/training/load.ts`, tests) |
| 3 | Unilateral sets done on both sides only counted one side's volume. A one-side set counted as a full set. | med | "Both sides" volume ×2. One-side sets count ½ toward set totals. Per-side base weight (sled/carriage) is included once. | fixed (tests per load type) |
| 4 | Session volume differed between `saveWorkout` and `getSession`, and warm-up sets were counted in some places. | med | One shared calculation with working sets only (`setRowsSql`). The history view, summary, weekly totals and comparisons use it. | fixed |
| 5 | PRs were judged using today's body weight, not the body weight on the day of the set. | med | Each set carries its own load context (body weight at that session). | fixed |
| 6 | Hard sets per muscle ignored RPE (only RIR counted), counted cardio and timed sets, and hid secondary muscles or silently counted them as ½. | med | Hard set = RIR ≤ 4, or RPE ≥ 6, or neither logged (labelled est.). Strength metrics only. Direct and secondary sets are shown separately and the bar shows secondary at ×0.5, with a caption saying so. | fixed |
| 7 | The "top set" for assisted exercises picked the set with the most assistance (the easiest set). | med | Least assistance = top set. Comparisons treat less assistance as progress, even when body weight is unknown. | fixed |
| 8 | Progression on assisted exercises suggested *more* assistance after a good session. | high | It now suggests reducing assistance. | fixed (tests) |
| 9 | Percentage-based progression was worked out on the entered number (per side or per dumbbell) instead of the real load. | med | It uses the real load and rounds back to the entry convention. | fixed |
| 10 | Exercises with no load (`none`) got weight suggestions. | low | They get rep advice only. | fixed |
| 11 | est. 1RM had no rep cap: a 30-rep set gave a huge "1RM". | med | Epley on reps + RIR (RIR capped at 5). 1–10 reps normal, 11–15 marked low confidence, over 15 reps no estimate. Always labelled "est.". | fixed (table tests) |
| 12 | Rebuilding all PRs took 26 s on a 4-year history, which freezes the web app. | high | Rebuilt in one chronological pass: 1.2–1.3 s for all exercises, about 47 ms for one exercise (edits only rebuild the exercises involved). | fixed |
| 13 | PR ids were random on every rebuild (duplicates after sync) and removed PRs were hard-deleted. | med | Ids are deterministic and removed PRs are soft-deleted (tombstones), so sync and backup stay consistent. | fixed |
| 14 | Progress and records ran O(logs × sets) loops in JS. | med | SQL aggregation: counts at log level, per-exercise aggregation before fanning out to muscles, range totals taken from the weekly series. See Measurements. | fixed |
| 15 | Progress could only filter by period. There was no gym, program, equipment, exercise family or variant filter and no custom date range. Muscle volume covered only the last 7 days, used a single 10-set marker, and the heat map and charts weren't marked as estimates. | high | A filter bar with gym, program, equipment, exercise (whole family or one variant) and 4W/12W/6M/1Y/All/custom dates. Filters combine and are saved on the device. There are empty states, "Clear filters" and "Show all time". Muscle sets can show average per week or the last 7 days, with a 10–20 guide band. Every estimate is labelled. | fixed |
| 16 | Personal records couldn't be filtered. | med | Records use the saved Progress filters, with a "Show all" / "Apply filters" toggle and an empty state. | fixed |
| 17 | Finished workouts weren't compared with earlier ones. | med | "Compared with last time" on the workout summary and in history: compared with the previous session of the same template and with the last time for each exercise. It shows top set, est. 1RM, reps, volume, sets and duration with up/down/same, a "First time" badge, and a "Different machine" badge with a same-machine comparison. | fixed |
| 18 | There was no free offline coaching. | med | Deterministic rule engine in `src/core/coach/*` (pure, 45 tests). It covers next-session load/rep targets, rest, weekly summary and plan adherence, sets per muscle vs a 10–20 guide, equipment-aware swaps, recovery (or "not enough data"), plateaus with options, goal progress and the nutrition check-in result (taken from E's code, not recalculated). There's a Coach screen with "Why?", reasoning and the inputs used, plus a Home widget. No AI and no network. | fixed |
| 19 | The plateau check mixed different gyms' stack machines, where the weights aren't comparable. | med | For stack and machine exercises the coach only compares sessions at the same gym. The Progress strength chart warns when it includes several gyms or machines. | fixed |
| 20 | Workout builder (`features/workout/build.ts`) didn't pass the load type to `suggestProgression`. | med | One-line fix (`loadType`). | fixed (B's file, one line) |
| 21 | Workout builder ignores an equipment item's `increment_kg`. | low | The coach uses exercise prefs, then the equipment's increment, then the default. | verified fixed at merge: `features/workout/build.ts` now takes the machine's `increment_kg` first (workstream B) |
| 22 | Library data: `leg-curl-dumbbell`, `hip-thrust-dumbbell` and `deadlift-kettlebell` are `total` load type, which may not match how people enter them. | low | none | verified, no change: each of these is done holding one dumbbell or kettlebell, so its weight is the total load |
| 23 | No date-picker component exists in the UI kit. | low | Custom range uses typed YYYY-MM-DD fields with validation plus quick chips (last 30 days, this year, last year, since first workout). | partial: works, but typing a date isn't ideal on a phone |
| 24 | (UI check) The sets-per-muscle columns wrapped at 390 px ("Direc/t", "29./3"). | low | Wider fixed columns on a single line. | fixed, verified in Chromium phone emulation |
| 25 | (UI check) The Time tile showed totals as a clock ("46:35:00"). | low | Shown as "46h 35m", average "1h 05m". | fixed, verified |
| 26 | (UI check) Custom ranges in another year had no year ("Wed, Jan 1 – Wed, Dec 31" for 2025). The chart caption and tooltips had the same problem. | med | The year is shown whenever it isn't the current year. | fixed (test), verified |
| 27 | (UI check) Line charts clipped values above the top tick: the tick generator stopped below the maximum, so strength lines ran off the top of the chart. | med | The last tick is now always ≥ the max (`niceTicks` in `src/ui/charts.tsx`). | fixed (H's file, one function), verified |
| 28 | (UI check) The "neglected muscles" list said "Not trained yet" for muscles with only secondary work, and under a gym filter. | low | "No direct sets yet", with a caption explaining the list (and that filters apply). | fixed |
| 29 | (UI check) The coach plateau text said "pick one change below" on the Home widget, which shows no options, and gave no time frame. | low | Now names the window ("over your last 9 sessions since Thu, Oct 8") and says "pick one option". | fixed |
| 30 | (UI check) In comparisons, est. 1RM for dumbbell pairs and bodyweight exercises didn't say what it covered. | low | Adds "(both dumbbells)" / "(incl. body weight)". Text helpers moved to a tested module. | fixed (tests) |
| 31 | (UI check) Chart SVG labels (axis numbers, "Front"/"Back" on the heat map) fall back to a serif font on web because `SvgText` has no `fontFamily`. | low | none | fixed at integration: `charts.tsx` and `MuscleMap.tsx` pass a system `fontFamily` to `SvgText` on web |
| 32 | (UI check) History and summary stat tiles truncate duration and volume at phone width ("01:0…", "14,2…"). | low | none | fixed at integration: `StatTile` steps long values down to 22/18 pt on web (react-native-web ignores `adjustsFontSizeToFit`) |

## Measurements

Synthetic 4-year history (`tests/helpers/bigDataset.ts`): 780 sessions, 19,500 sets, 640
weigh-ins, two gyms, four templates. Timed in Node with sql.js, the same SQLite/WASM engine as the
web build, median of repeated runs. The temporary timing harness is not committed.

| Query | Before | After |
|---|---|---|
| Progress data, 12 weeks | 55–69 ms | 34.8 ms |
| Progress data, 1 year | 145–187 ms | 63.5 ms |
| Progress data, all time | (not available) | 135.4 ms |
| 1 year + gym + exercise family | (not available) | 18.5 ms |
| Muscle last-trained, all time | 42.6 ms | 19.9 ms |
| Muscle sets (direct/secondary), all time | 80 ms | 40.5 ms |
| Trained-exercise list, all time | 53 ms | 17.2 ms |
| Strength series, bench, all time | 15.3 ms | 12.6 ms (1 year: 4.4 ms) |
| Session comparison (one workout) | — | 13.6 ms |
| Filter options | — | 6.3 ms |
| Coach (gather + rules) | — | 52.6 ms |
| PR rebuild, all exercises | 26.4 s | 1.19–1.30 s |
| PR rebuild, one exercise | — | 47 ms |
| PRs for one finished session | 54–73 ms | 53–81 ms (same within noise) |
| `getSession` | 0.8 ms | 1.8 ms (now includes the shared volume calculation) |

Migration 5 adds `idx_measurements_kind_date_at` (body weight at session) and
`idx_sessions_template` (previous session of a template). It only adds indexes and
`tests/migrationAnalytics.test.ts` shows existing data survives.

## Verification

- Unit tests: 25 files / 513 tests pass (`npx vitest run`), `npm run typecheck` passes.
  New or extended: `analytics.test.ts` (load and volume per load type, est. 1RM table, PRs,
  filters, bodyweight lookup), `compare.test.ts` (15), `coach.test.ts` (45),
  `progressFilters.test.ts` (16), `migrationAnalytics.test.ts`.
- **Verified in Chromium phone emulation** (Playwright, `devices['iPhone 13']` and
  `devices['Pixel 7']`; this is Chromium, not real Safari). I used the exported web build with a
  seeded 0.6-year history written into IndexedDB, and checked Home (Coach widget), Progress
  (default, gym sheet, exercise search → family → "all variations", date sheet and quick
  ranges, custom range, empty state, clear filters), Personal records (filtered and "Show all"),
  Coach (with "Why?" expanded), history detail for two sessions, and the workout summary. The
  console showed no errors; the only warnings came from `expo-notifications`, outside this
  area. Screenshots are in the workstream's scratch folder (`scratchpad/analytics/shots/`).
- **Needs a physical device**: real iOS Safari and Android Chrome rendering and touch, the
  speed of the all-time Progress view on a mid-range phone (Node numbers above; a phone may be
  2–4× slower), and how long the filters saved on the device survive in an installed PWA.

## Remaining limitations

- Body weight for bodyweight exercises comes from the nearest earlier weigh-in. With no
  weigh-in those sets have no load: they're excluded from volume and est. 1RM and the app says so.
- Hard sets assume a set is hard when no RIR or RPE was logged (labelled est.). Muscle work comes
  from the library's primary and secondary muscles, with secondary counted ×0.5, a common
  convention but still an estimate.
- Weekly bars include partial weeks at the start and end of a range.
- Without a linked equipment item, "same machine" falls back to "same gym" for stack and machine
  exercises.
- Comparisons use the most recent earlier session, not the best one.
- Coach rules and thresholds are general guidelines (e.g. 10–20 hard sets per muscle a week,
  RIR targets). Recovery uses the readiness score from Health and, when there isn't enough
  data, says so instead of guessing. It isn't medical advice and the screen says so.
- Progress filters are saved on the device (kv), not synced.
- The optional paid AI assistant is separate and unchanged (`ai_enabled` stays 0 by default).
