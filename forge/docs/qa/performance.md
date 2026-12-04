# Performance: measurements before and after

Every number here was measured, either in Chromium with phone emulation or in Node with sql.js.
Raw results, including every individual run, are in [`perf-results.json`](perf-results.json).
Each table cell is the **median [min–max]** of 5 interleaved runs, unless the table says otherwise.

**These are Chromium-emulation and Node measurements in a shared container, not measurements on
physical phones.** Absolute times on a real phone will differ, and Safari/WebKit was not measured
at all. What these numbers support is the difference between builds measured side by side.

## Method

**Versions.** Three web builds of the same app, measured side by side in the same runs:

| Column       | Commit      | What it is                                                                                                                                                                   |
| ------------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| before       | `7c70043`   | The baseline named in the brief. Built with `npx expo export --platform web` (it has no PWA build script, so no service worker) and served at `/`.                           |
| branch point | `3780fde`   | Where this branch started: `7c70043` plus the wave-1 workstreams (PWA, history paging, analytics, exercise library v2, …). Built with `scripts/build-pwa.mjs --base /forge`. |
| after        | this branch | Branch point plus the changes listed below. Same build command.                                                                                                              |

Intermediate commits were also built and measured ("attribution" runs, same method), to put a number on each change.

The branch-point column separates what this work changed from what the other workstreams
changed between `7c70043` and the start of this branch.

**Data.** `node e2e/perf.cjs data` generates one Forge backup with `e2e/seed.cjs`
(156 weeks, fixed seed): 622 workouts, 2,799 exercise logs, 9,019 sets, 1,673 personal records,
3,950 food entries, 979 body measurements (daily weigh-ins), 1,092 sleep records, 1,092 activity
days and 5,816 water logs: 9.9 MB of JSON. A 1-week backup (2 workouts) is the "small" case.
Each build restores the backup through its own Profile → Export & import screen, so every
version reads the same rows through its own code.

**Browser (`e2e/perf.cjs browser`).**

- Chromium from Playwright 1.63, headless.
- Pixel 7 emulation: 412×915, DPR 2.625, touch, Android Chrome user agent.
- CDP CPU throttling 4× (`Emulation.setCPUThrottlingRate`), a rough stand-in for a mid-range
  phone.
- Each build is served by a local server that behaves like GitHub Pages where it matters for
  timing: gzip, `Cache-Control: max-age=600`, ETag revalidation.
- Every run starts a fresh browser from a copy of a prepared profile. Builds are interleaved
  (A, B, C, then C, B, A, …).
- 5 runs per build and scenario; tables show the median and [min–max].
- Startup scenarios:
  - **cold**: empty HTTP cache, no service worker, local network;
  - **cold4g**: the same over emulated slow 4G (150 ms RTT, 1.6 Mbps);
  - **warm**: repeat visit with the HTTP cache primed and, for the PWA builds, the service worker
    installed.
- "Home shown" is the time from navigation until Home's content is visible (checked every
  animation frame). "Tap → Training" is a tap on the Training tab issued as soon as Home is
  shown, until Training's content is visible. Long tasks come from PerformanceObserver; "blocking" is the sum of each long task's excess
  over 50 ms.
- The UI tour (large data, warm) records:
  - each tab, first and second visit;
  - History: open, scroll to the end (paging in all 622 workouts), open a workout;
  - the exercise library, then search typed one key at a time ("bench", "db row", and the typo
    "squaat"), timed from each keydown to the last DOM change it caused (no change for 250 ms
    afterwards);
  - an exercise's detail screen;
  - Progress (default period, 1Y, All);
  - the weight screen;
  - the JS heap (`Performance.getMetrics`, after a forced GC) after load and after the tour;
  - storage: `navigator.storage.estimate()`, IndexedDB and Cache Storage byte counts.

**Database (`tests/perfBench.gen.test.ts`).**

- Node 22 with sql.js: the same SQLite WebAssembly build the web app uses, without a browser and
  without CPU throttling.
- The same test file runs unchanged in each checkout. It finds each version's modules with
  `import.meta.glob` and calls what that version's screens call.
- Every operation runs 2 warm-up calls, then up to 15 samples within about 4 s. Before each sample
  every table is marked changed, so in-memory caches start cold (except the `.unchanged` /
  `progress.coachSummary` rows, which measure the cached path).
- Median [min–max] in ms.

**Machine.** A shared Linux container: 4 vCPUs (Intel Xeon @ 2.10 GHz), 15 GB RAM, Node 22.23.
Other jobs ran on the same host, so single runs can be noisy; that is why everything is
interleaved and reported as medians with ranges.

## Results: before → after

Columns: **before** = `7c70043`, **branch point** = `3780fde` (the wave-1 workstreams, where this
work started), **after** = this branch at `1c5c912` (all code changes; later commits only add
these docs). Times in ms; large = 3 years of data.

### Bundle (from the exported builds)

|                                                            | before           | branch point       | after              |
| ---------------------------------------------------------- | ---------------- | ------------------ | ------------------ |
| JS run before Home is shown (raw, measured in the browser) | 5,084 KB         | 5,941 KB           | 4,441 KB           |
| JS transferred before Home, cold (gzip)                    | 1,501 KB         | 1,688 KB           | 1,400 KB           |
| Scripts in `index.html` (raw / gzip) ¹                     | 3,117 / 857 KB   | 4,912 / 1,482 KB   | 4,384 / 1,388 KB   |
| All JS (raw / gzip)                                        | 5,691 / 1,739 KB | 6,751 / 2,012 KB   | 5,782 / 1,819 KB   |
| JS chunks (of which lazy)                                  | 67 (64)          | 78 (75)            | 78 (75)            |
| Whole build: files / bytes                                 | 89 / 6.0 MB      | 125 / 10.2 MB      | 125 / 9.2 MB       |
| Precached by the service worker                            | no worker        | 111 files, 8.56 MB | 111 files, 7.61 MB |

¹ `index.html` loads 3 scripts, but every start also loads the root layout chunk. In the before
build that chunk was 1.98 MB; on this branch it is 17 KB. The first row counts everything that
actually ran before Home.

### Startup

"Home" = navigation start until Home's content is visible. "Tap → Training" = a tap on the
Training tab issued as soon as Home is shown, until Training is visible. "Blocking" = total
blocking time before Home (each long task's time beyond 50 ms).

| Scenario               | Metric         | before             | branch point        | after              |
| ---------------------- | -------------- | ------------------ | ------------------- | ------------------ |
| cold, 1 week of data   | FCP            | 1108 [992–1184]    | 1268 [1176–1388]    | 964 [776–1080]     |
|                        | Home           | 2039 [1849–2253]   | 2775 [2721–2831]    | 2299 [2050–2429]   |
|                        | Tap → Training | 372 [357–420]      | 379 [367–398]       | 253 [201–311]      |
|                        | Blocking       | 816 [687–885]      | 1313 [1301–1416]    | 887 [660–891]      |
| cold, 3 years          | FCP            | 996 [844–1048]     | 1208 [1132–1332]    | 1040 [804–1124]    |
|                        | Home           | 2316 [1978–2391]   | 3359 [3229–3671]    | 2780 [2729–3026]   |
|                        | Tap → Training | 371 [351–383]      | 386 [379–395]       | 239 [185–281]      |
|                        | Blocking       | 931 [705–1052]     | 1731 [1697–2003]    | 1206 [1133–1385]   |
| warm, 1 week           | FCP            | 624 [584–760]      | 1184 [1124–1232]    | 608 [600–652]      |
|                        | Home           | 1417 [1398–1488]   | 2502 [2385–2528]    | 1458 [1402–1783]   |
|                        | Tap → Training | 381 [358–413]      | 406 [373–462]       | 235 [177–271]      |
|                        | Blocking       | 318 [303–463]      | 1181 [1120–1218]    | 298 [273–488]      |
| warm, 3 years          | FCP            | 620 [604–664]      | 1268 [1192–1412]    | 624 [612–660]      |
|                        | Home           | 1888 [1784–2046]   | 3477 [3261–3528]    | 2072 [2006–2140]   |
|                        | Tap → Training | 378 [366–402]      | 379 [365–423]       | 207 [187–256]      |
|                        | Blocking       | 621 [554–761]      | 1894 [1738–1967]    | 647 [608–718]      |
| cold, slow 4G, 3 years | FCP            | 8716 [8616–8744]   | 9616 [9564–9700]    | 8072 [7992–8248]   |
|                        | Home           | 10097 [9952–10171] | 11861 [11805–12070] | 10248 [9775–10823] |
|                        | Tap → Training | 425 [384–453]      | 389 [380–441]       | 225 [209–305]      |

The workstreams between `7c70043` and the branch point made every start slower: a larger start-up
bundle, a bigger database and schema, and for warm starts the new service worker (see below). This
branch recovers most of that.

- **Warm starts** are level with the baseline with 1 week of data (1458 vs 1417 ms). With 3 years
  they are 0.2 s behind (2072 vs 1888 ms).
- **Cold starts** are 0.26 s (1 week) and 0.46 s (3 years) behind the baseline in this run. In an
  earlier full run of the same scenarios they were 0.16 s and 0.08 s behind
  (`attribution.previousFinal`).
- **First paint** is earlier than the baseline in four scenarios, and 44 ms later (overlapping
  ranges) with 3 years of data on a cold start.
- **Taps right after start** are 32–47% faster than in either older build.

### Screens (3 years of data, warm start, then a scripted tour)

|                                                       | before              | branch point     | after             |
| ----------------------------------------------------- | ------------------- | ---------------- | ----------------- |
| First visit: Training tab                             | 412 [368–510]       | 384 [378–433]    | 252 [235–346]     |
| First visit: Nutrition tab                            | 369 [366–377]       | 381 [362–387]    | 183 [147–189]     |
| First visit: Health tab                               | 368 [355–410]       | 464 [397–576]    | 210 [171–215]     |
| First visit: Profile tab                              | 367 [343–393]       | 360 [352–371]    | 126 [120–173]     |
| Second visit to a tab (range of the 5 tabs' medians)  | 49–77               | 52–64            | 49–68             |
| History: open                                         | 372 [370–393]       | 375 [356–424]    | 171 [150–216]     |
| History: scroll to the end of 622 workouts            | 13428 [10495–15076] | 7251 [6284–8761] | 8557 [6607–15199] |
| History: long tasks during that scroll                | 7538 [6842–8554]    | 1893 [1463–3102] | 2525 [1766–4057]  |
| History: open a workout                               | 376 [367–381]       | 422 [380–524]    | 430 [384–510]     |
| Exercise library: open, until settled                 | 1102 [1081–1385]    | 1218 [1148–1363] | 1002 [939–1154]   |
| Search "bench", per keystroke ²                       | 68 [62–120]         | 150 [126–202]    | 50 [46–82]        |
| Search "db row", per keystroke ²                      | 78 [46–90]          | 109 [85–156]     | 60 [60–65]        |
| Search "squaat" (typo), per keystroke ²               | 37 [27–85]          | 77 [58–127]      | 58 [47–58]        |
| Long tasks while typing "bench" / "db row" / "squaat" | 564 / 571 / 194     | 310 / 388 / 168  | 0 / 0 / 0         |
| Exercise detail: open                                 | 494 [449–591]       | 496 [415–576]    | 538 [394–579]     |
| Progress: open (charts, default period)               | 910 [551–1114]      | 1156 [1107–1346] | 488 [453–852]     |
| Progress: switch to 1Y                                | 1010 [894–1269]     | 473 [423–634]    | 438 [390–608]     |
| Progress: switch to All                               | (no All)            | 847 [736–983]    | 674 [658–784]     |
| Weight screen: open (chart + history)                 | 713 [599–1072]      | 1219 [1077–1539] | 214 [211–279]     |

² Per run: the median over the keystrokes of the time from keydown to the last DOM change it
caused. The table shows the median [min–max] of those per-run medians.

History scrolling was fixed by the branch point's paging work. This branch did not change it:
its runs overlap with the branch point's in every full run. The search with a typo is slower than
before only because the library grew (v2) and typos now find matches. The library-v2 rows, the
exercise detail and the workout detail are the same speed as at the branch point.

### Memory and offline storage (3 years of data)

|                                                   | before      | branch point        | after               |
| ------------------------------------------------- | ----------- | ------------------- | ------------------- |
| JS heap after start (after GC)                    | 12.0 MB     | 13.1 MB             | 16.3 MB             |
| JS heap after the whole tour                      | 19.8 MB     | 23.9 MB             | 25.6 MB             |
| ArrayBuffers (sql.js memory incl. the database)   | 16.0 MB     | 28.0 MB             | 26.7 MB             |
| IndexedDB (the database, stored in 64 KiB chunks) | 10.3 MB     | 10.7 MB             | 10.7 MB             |
| Cache Storage: stored responses                   | (no worker) | 8.6 MB, 111 entries | 7.6 MB, 111 entries |
| `navigator.storage.estimate()` usage              | 4.5 MB      | 13.3 MB             | 24.9 MB             |
| …of which Cache Storage                           | –           | 8.6 MB              | 20.3 MB             |

The ranges are 0 to 0.2 MB, as these numbers barely vary between runs.

- **JS heap and storage went up on purpose.** It is the cost of the service-worker change
  (`1c5c912`, below). When the worker stores the original responses, Chromium keeps compiled code
  for the scripts. That adds about 5 MB of JS heap at start (13 → 18 MB in the same run, see
  `attribution.serviceWorker`) and 12.7 MB of Cache Storage quota. In return a repeat start is
  about 0.5 s faster at 4× throttling. Without that change the heap was 11.4 MB after start,
  21.5 MB after the tour, and the estimate was 12.4 MB (`attribution.previousFinal`). If memory
  or quota matters more than repeat-start time, revert `1c5c912` alone.
- **ArrayBuffers.** The +12 MB from before to the branch point is the web persister's copy of the
  last saved database. It diffs against that copy to write only changed 64 KiB chunks, and the
  crash-safety journal depends on it. It was left as is.
- IndexedDB holds the database once. `estimate()` reports what Chromium stores on disk
  (compressed), which is why it shows 4.7 MB for 10.7 MB of chunks.

### Database (Node 22 + sql.js, no throttling, ms)

|                                                | before              | branch point        | after              |
| ---------------------------------------------- | ------------------- | ------------------- | ------------------ |
| History: first page (40) + count               | 1.52 [1.34–2.00]    | 2.28 [1.88–2.76]    | 1.28 [1.15–1.38]   |
| History: page at offset 520                    | 13.38 [12.13–15.83] | 1.31 [1.22–3.09]    | 1.14 [1.04–1.64]   |
| History: every page to the end                 | 106.0 [100.2–107.4] | 19.9 [19.4–20.4]    | 18.7 [17.2–25.3]   |
| Workout detail                                 | 0.56 [0.47–2.77]    | 2.14 [1.72–3.42]    | 1.57 [1.39–1.82]   |
| Progress screen, 12W                           | 58.8 [55.2–61.9]    | 30.8 [29.7–32.9]    | 32.0 [30.2–46.8]   |
| Progress screen, 1Y                            | 149.2 [130.4–191.4] | 52.4 [50.0–54.6]    | 58.3 [52.6–79.3]   |
| Progress screen, All                           | n/a                 | 86.4 [81.8–100.7]   | 88.1 [82.0–100.5]  |
| Exercise detail                                | 16.5 [15.1–25.1]    | 13.7 [12.2–22.6]    | 13.8 [13.1–14.6]   |
| Weight screen                                  | 6.5 [5.5–8.5]       | 5.3 [5.0–6.2]       | 6.1 [5.4–7.1]      |
| Nutrition: adaptive TDEE                       | 1.59 [1.45–1.87]    | 1.79 [1.50–2.19]    | 1.73 [1.48–2.81]   |
| Home: all widgets, cold                        | 27.2 [26.1–32.9]    | 123.5 [112.1–166.5] | 102.6 [95.4–134.1] |
| Home: all widgets, no change since last render | 27.4 [26.3–29.8]    | 123.1 [110.3–156.0] | 20.7 [18.7–23.3]   |
| Home: weight card                              | 0.24 [0.23–0.29]    | 3.19 [2.82–7.63]    | 3.09 [2.72–3.83]   |
| Home: coach                                    | n/a                 | 71.3 [68.4–73.4]    | 71.0 [65.9–80.6]   |
| Progress coach summary right after Home        | n/a                 | 70.24 [68.98–83.79] | 0.00 [0.00–0.00]   |
| Training tab                                   | 3.02 [2.79–4.56]    | 2.91 [2.74–3.93]    | 2.36 [2.17–4.53]   |
| Exercise search index (after a write)          | 10.5 [8.6–11.4]     | 12.4 [9.5–16.4]     | 11.9 [9.3–16.6]    |
| Rebuild all PRs                                | 17424 [17362–17799] | 568 [552–766]       | 590 [582–672]      |
| Save a workout                                 | 47.9 [46.8–51.3]    | 58.4 [55.7–62.0]    | 62.0 [61.1–84.6]   |
| Search per keystroke: "bench"                  | 0.28 [0.09–1.96]    | 0.79 [0.44–2.39]    | 0.68 [0.44–1.33]   |
| Search per keystroke: "db row"                 | 0.13 [0.08–0.59]    | 0.62 [0.40–0.95]    | 0.47 [0.40–0.77]   |
| Search per keystroke: "squaat" (typo)          | 0.14 [0.10–0.62]    | 0.95 [0.04–2.67]    | 0.68 [0.02–2.63]   |
| Export the database: time, size                | 17 ms, 10.3 MB      | 16 ms, 10.7 MB      | 11 ms, 10.7 MB     |

Before each sample every table is marked changed, so caches start cold. That is the worst case,
for example the first render after logging something. `.unchanged` rows and
`progress.coachSummary` measure the cached path: a re-render with no new data, or opening Progress
right after Home.

Database numbers are from the second of two full rounds. The first round ran before `9df7b73`;
both rounds are in the raw data, with the second as `database`. Notes on reading the table:

- **The before column runs that version's own, smaller feature set.** Its Home had no coach and
  fewer widgets, its search had no typo handling ("squaat" found nothing), and its workout
  detail did less. History paging, analytics in SQL and the linear PR rebuild came with the
  branch point.
- **Cold numbers drop a little, warm ones a lot.** This branch's caches help most when nothing
  changed: Home again 123 → 21 ms, and the coach on Progress 70 → 0 ms. The first render after a
  write gains less: Home 123 → 103 ms. The other screens' first render is level with the branch
  point. (`9df7b73` removed an extra cost that the first round showed for short weigh-in
  ranges.)
- **Saving a workout:** 58.4 [55.7–62.0] → 62.0 [61.1–84.6] ms here, but 63.1 vs 64.6 with
  overlapping ranges in the first round. That is within noise or slightly slower (the
  write-tracking check on each statement); not investigated further.

The full table, with every operation, comes from `node e2e/perf.cjs report --in
docs/qa/perf-results.json`.

## What changed on this branch

Behaviour is the same unless a row says otherwise. Every change has unit tests, and each problem
was found with a CPU profile (Chromium, source-mapped) or the database bench before it was changed.

| Commit    | Problem found                                                                                                                                        | Change                                                                                                                                                   | Measured effect                                                                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `2ba0b84` | The root layout chunk every start loads carried react-native-gesture-handler and react-native-reanimated (≈0.9 MB raw). On web the app uses neither. | `GestureRoot.web.tsx` renders the same View on web; native keeps `GestureHandlerRootView`.                                                               | With `9e65b0c`: JS run before Home 5,941 → 4,436 KB, JS heap at start 16 → 14 MB. Cold start (3 years) 3826 → 3680 ms. Warm start unchanged within noise. ³       |
| `9e65b0c` | zod (≈0.5 MB) was in the common chunk because `share.ts` is used by two screens.                                                                     | Schema and `parseSnapshot` moved to `shareSchema.ts`, imported only by the "Shared with you" screen.                                                     | (measured together with `2ba0b84`)                                                                                                                                |
| `4f467d2` | Importing the exercise library ran `buildLibrary` at module load: about 200 ms of a 4× start, though a normal start only checks the seeded version.  | Library built on first use. Start-up lookups (pattern, canonical entry) read the family specs.                                                           | Home, cold 3680 → 3338 ms, warm 3605 → 3127 ms. FCP 1340 → 1004 ms (cold). ³                                                                                      |
| `5550412` | A start with no changes still exported and diffed the whole 11 MB database, because every statement marked it dirty.                                 | Only statements that changed rows (or DDL, PRAGMA, `exec`) schedule a save.                                                                              | With `5f09369`: Home, cold 3338 → 3068 ms, warm 3127 → 2966 ms. Long tasks before Home (warm) 2271 → 1938 ms. ³                                                   |
| `5f09369` | SQLite checked for a hot journal through sql.js's emulated file system before every statement.                                                       | `PRAGMA locking_mode = EXCLUSIVE` on the single in-memory connection.                                                                                    | Per statement ~14 → ~4 µs in Node; startup measured together with `5550412`.                                                                                      |
| `007fa05` | Home, Progress and the coach screen each ran `gatherCoachData` (~130 queries over all history).                                                      | One cached result keyed on the day, the database and the coach tables' versions.                                                                         | Progress after Home: coach 74.9 ms → 0 (Node). Home re-render with no new data: see `home.allWidgets.unchanged`.                                                  |
| `930e762` | Multi-year trends call `addDays` → `parseDay` once per day.                                                                                          | Fixed-position fast path for `YYYY-MM-DD`; a test compares it with the old parser.                                                                       | Part of the `dcf3650` step.                                                                                                                                       |
| `dcf3650` | With 3 years of data, Home re-read every weigh-in and re-ran the trend up to 10 times per render.                                                    | One cached full read; the trend is computed once and served per day (it is causal).                                                                      | Startup step with `007fa05` and `930e762`: Home, warm 2966 → 2717 ms, cold 3068 → 2981 ms. ³                                                                      |
| `9df7b73` | The bench showed the cache made a cold, short-range read (adaptive TDEE, 4 weeks) slower: it fetched all history to fill the cache.                  | A bounded range with nothing cached reads just that range.                                                                                               | See `nutrition.adaptiveTdee` and the weight rows above.                                                                                                           |
| `145005f` | First visit to each tab took ~0.4 s: its route chunk suspended and React holds the fallback for at least 300 ms.                                     | Main screens' chunks load one per idle period after start-up (skipped with Save-Data; native unchanged).                                                 | First tab visits 360–460 → 126–252 ms, tap → Training 380 → 207–253 ms (table above). Longer single long tasks on first visit (the screen now renders in one go). |
| `c84db8d` | The weight screen rendered up to 365 history rows on open.                                                                                           | **Visible change:** the newest 30 rows, then "Show N more" adds 30 per tap, up to the same 365.                                                          | Weight screen open 870 → 247 ms (3 runs, `attribution.pagingMemo`); 1219 → 214 ms in the final run.                                                               |
| `b5948bf` | Each keystroke in exercise search re-rendered every visible row; the search itself takes ~1 ms.                                                      | Rows are a memoised component; the empty selection is a shared constant.                                                                                 | Per keystroke "bench" 170 → 45 ms, long tasks while typing 544 → 0 ms (3 runs, `attribution.pagingMemo`).                                                         |
| `1c5c912` | Repeat starts served by the service worker spent ~0.5 s more on the main thread than the same build from the HTTP cache.                             | The worker stores the verified network response instead of a copy rebuilt from its bytes. Hash checks unchanged; redirected responses are still rebuilt. | Warm start (3 years), Home 2435 → 1916 ms, without a worker 1985 ms (`attribution.serviceWorker`). Cost: +5 MB JS heap and +12.7 MB storage quota (see Memory).   |

³ `attribution.startupSteps`: one build per commit, warm and cold starts with 3 years of data,
5 interleaved runs each. Steps whose ranges overlap are within noise.

Supporting tooling (`a01c018`, `5705a19` and the docs commit):

- `e2e/perf.cjs`: `data`, `bundle`, `browser` and `report` commands.
- `tests/perfBench.gen.test.ts`: opt-in; it runs unchanged in older checkouts.

## Behaviour checks

- `npm run typecheck` and the full `npx vitest run` pass: 1,135 tests, including the new ones
  for each change.
- `node e2e/flows.cjs` on the final build passes 8 of its 9 flows. The ninth,
  `template-edit-keeps-history`, fails the same way on the branch-point build, so this branch
  didn't cause it.
- The browser runs logged no page errors for any build. The branch point and after drew the same
  number of SVG elements on Progress (253) and the weight chart (94).

## Not measured, or not changed

- **Physical phones, iOS Safari and Firefox.** These are Chromium-emulation numbers only.
  WebKit uses a different JavaScript engine, so the service-worker compiled-code effect above may
  not apply there at all.
- **Native (iOS/Android) builds.** Nothing here ran natively. Some changes also run on native:
  the library built on first use, the coach and weigh-in caches, `parseDay`, weight paging and the
  memoised rows. They were only measured on web and in Node. The sql.js, save, gesture-root,
  preloading and service-worker changes are web-only.
- **Frame rate during real touch scrolling and chart rendering on the GPU.** The history scroll
  is scripted: it jumps to the bottom repeatedly. Chart cost is included in the screen-open times
  and the SVG element counts (Progress 253, weight chart 94, unchanged), but no separate paint
  timing was taken.
- **Network requests other than scripts.** Only script requests before Home were counted: 6–7
  in every build, and 0–2 KB transferred on a warm start once the service worker (or, for the
  before build, the HTTP cache) holds them. Fonts, images and cross-origin calls were not
  counted. No backend was configured, so sync and online food search were not exercised.
- **Memory over long sessions** (leaks over hours) and the persister's 11 MB database copy, which
  was left unchanged (see above).
- **Lint.** The project has no ESLint configuration, and `expo lint` tries to install one
  (blocked offline). Type-checking and the full test suite pass.

## Re-running

```bash
cd forge
node e2e/perf.cjs data --work /tmp/perf                  # 3-year and 1-week backups
# builds: this branch, and any other commit checked out elsewhere
node scripts/build-pwa.mjs --base /forge --out /tmp/perf/after
node e2e/perf.cjs bundle  --build before=<dist>@/ --build after=/tmp/perf/after@/forge --out /tmp/perf/bundle.json
node e2e/perf.cjs browser --build before=<dist>@/ --build after=/tmp/perf/after@/forge \
  --work /tmp/perf --runs 5 --cpu 4 --out /tmp/perf/browser.json   # ~10 min per build
FORGE_PERF_BACKUP=/tmp/perf/perf-large.json FORGE_PERF_OUT=/tmp/perf/db-after.json \
  npx vitest run tests/perfBench.gen.test.ts                        # in each checkout
node e2e/perf.cjs report --in /tmp/perf/browser.json --in /tmp/perf/bundle.json \
  --bench after=/tmp/perf/db-after.json
node e2e/perf.cjs report --in docs/qa/perf-results.json              # the tables above, in full
```

Options:

- `--only startup|ui` and `--scenarios warm-large,cold-small,…` narrow a browser run.
- `--port` sets the first local port. IndexedDB is per origin, so prepared profiles are kept per
  build name and port.
- Use a separate `TMPDIR` per checkout when building several commits: Metro's cache in `/tmp` is
  shared between checkouts that share `node_modules`.
