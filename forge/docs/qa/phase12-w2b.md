# Phase 12 · W2b: Analytics, history and performance

Branch `worktree-agent-ad8e3bbad299c83e2`, based on the lead branch at 9e184b7, merged with it again at 5293dad. No migration and no schema change.

**Shipped.**
- **Strength charts, one line per machine (TR-15).** Sessions split the way records are (`prBucket`): free weights stay one line; machines get one line per recorded machine, or per gym when none was recorded. Colours stay with a machine by first use. A line and a "+X since" change need 3 sessions; with fewer the sessions show as dots and the chart says how many more it needs. A tap (or drag) picks a point: the readout shows the day, workout, set, est. 1RM and machine and gym, steps with ‹ ›, and opens the workout. Used on the exercise Charts tab and Progress → Strength progression. Estimates are shown to the whole unit.
- **Exercise History tab.** Each workout shows the day, workout, time, machine and gym, every set with effort, est. 1RM, volume and records. Two columns on wide screens, 20 at a time.
- **Strength progress (Training).** The trend follows the latest session's machine only, and there is no sparkline below 3 sessions.
- **Workout history (AW-8/9/10).** Rows have fixed heights, so the list never measures a row. Search waits for a pause while typing; a key after a pause searches at once. Search suggests a matching exercise or saved workout to filter on exactly. Filters: dates (presets or a custom range), exercise, saved workout and records. With an exercise chosen, each card shows that exercise's sets, top set and est. 1RM. Month headings show how many workouts match.
- **Training first open (AW-5/6/7).** The switch-version sheet mounts only once it is opened. useLive shares a read between components in one render pass. The rolling plan is not re-rolled when nothing changed, and the week views share one calendar read. Strength progress loads when the browser is idle after the first paint, and is kept while nothing changed. SQL on first open (dev build): 67 statements before, 38 after (preferences 9 → 3).
- **Harness (AW-18).** History scroll finds its scroller once (about 1 s of overhead before). New: per-key input delay while typing in History and the exercise library. The Health marker and restore wait were fixed.

**Performance.** Simulated browser: Pixel 7 emulation, 4× CPU, large dataset (~620 workouts), on a shared machine. These are not physical-device numbers. Three interleaved before/after comparisons, 3 runs each, medians per comparison. Before is 9e184b7; after is my branch before the merge.

| | before | after |
|---|---|---|
| History: scroll to the end | 16.8 / 12.0 / 14.6 s | 3.9 / 4.5 / 4.3 s |
| History: long tasks while scrolling | 13.1 / 8.4 / 10.9 s | 2.7 / 3.0 / 3.2 s |
| History: DOM nodes at the end | 4,205 | 2,655 |
| History search, key → frame (median / max) | 96 / 276, 106 / 218, 83 / 189 ms | 37 / 48, 45 / 76, 41 / 72 ms |
| Training first open, to content | 774 / 710 / 917 ms | 535 / 526 / 370 ms |

- **History.** Open went from 524 / 367 / 411 ms to 333 / 377 / 396 ms, which is about the same.
- **Exercise library search.** The code is unchanged. A debounce was tried, measured slower (typing 24 → 45 ms per key) and removed. Per-key numbers swing a lot between runs for both builds. A 23-key probe gave before 292 / 463 ms and after 521 / 408 ms to the last DOM change, which is noise.
- **No clear change** in Progress open (−9%, +41%, +7%) or exercise detail (+22%, +28%, −3%). The run-to-run spread on this machine is about ±30%.
- **Training settle time** can come later, while content shows sooner: the strength lifts now render on idle after the first paint.

**Tests.**
- Full `npx vitest run` after the merge: 200 files passed and 4 skipped; 3,626 tests passed and 4 skipped.
- One earlier full run, while builds ran alongside, failed only the exercise-search timing test (p95 22.9 ms against a 16 ms bound). It passed when run alone.
- `npx tsc --noEmit -p .` is clean. `npm run test:db`: 323 passed.
- New: `tests/strengthHistory.test.ts` (8). It covers the per-machine split, the 3-session rule, Strength progress trends and notes, exercise history rows, the history exercise filter and month counts, and the fixed row heights.

**Visual checks.**
- Phone, tall and desktop in dark and light: Training, History (search, suggestions, filters, exercise mode, end of list), Progress, and the exercise Charts and History tabs.
- Fixes from the review:
  - Truncated machine names on history cards.
  - Progress exercise chips took 8 wrapped rows; they are now one scrolling row.
  - "249.3 kg" estimates are now whole numbers.
  - A wasted desktop width on exercise history now uses two columns.
  - The "Latest ·" wording.

**Known gaps.**
- The History exercise picker lists the 40 most-trained exercises; search finds the rest.
- History rows are fixed height, so long workout names cut off at one line and exercise lists at two lines.
- Compare still shows estimates to one decimal; that screen is outside W2b.
- The other Progress cards (weekly trend, muscles, consistency) were not redesigned.
- Not compared with the 1.5.1 build: 9e184b7 is the before.
