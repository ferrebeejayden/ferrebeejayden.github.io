# 8. Phase 7 QA report: optimisation, independent QA and $0 deployment

> **Later phases.** Phase 9 (1.2.0: training experience, personalization and redesign) has its own
> report in [`qa/phase9.md`](qa/phase9.md), with test results, screenshots, migration details and
> remaining limitations. Live-site checks for each release are in [`qa/prod-results.md`](qa/prod-results.md).

This report covers Phase 7: making Forge a polished, reliable app that the owner and a few
friends can install and use for **$0 a month**. It summarises what was checked, what was found
and fixed, how it was measured, and what the owner has to do to put it online. The detail is in
the per-area findings files under [`docs/qa/`](qa/).

**How to read the test results.** Every browser result in this report comes from **Chromium
with phone emulation** (Playwright profiles for iPhone SE/13/Pro Max, Pixel 7 and a 360 px
Android). That means phone-sized viewports, touch, user agents and safe-area insets in a
Chromium engine. It is **not** Safari, and **nothing was run on a physical iPhone or Android
phone**. Section 14 lists what still needs a real device, with exact steps.

Nothing was deployed, purchased or switched on. GitHub Pages is not enabled yet (section 9).

Contents:
1. [Summary](#1-summary)
2. [Issues found and fixed](#2-issues-found-and-fixed)
3. [Unit and database tests](#3-unit-and-database-tests)
4. [End-to-end tests](#4-end-to-end-tests)
5. [Mobile UI review and screenshots](#5-mobile-ui-review-and-screenshots)
6. [Performance](#6-performance)
7. [Security audit](#7-security-audit)
8. [Remaining known limitations](#8-remaining-known-limitations)
9. [Free hosting: exact requirements](#9-free-hosting-exact-requirements)
10. [Installing Forge on an iPhone](#10-installing-forge-on-an-iphone)
11. [Inviting friends](#11-inviting-friends)
12. [Monthly operating cost](#12-monthly-operating-cost)
13. [Accounts and credentials](#13-accounts-and-credentials)
14. [Physical-device checklist](#14-physical-device-checklist)
15. [Recommended next phase](#15-recommended-next-phase)

## 1. Summary

**Where things stand.** Forge builds as an installable web app (PWA) that runs offline and costs
**$0 a month** on GitHub Pages. It isn't online yet. Publishing takes three steps by you
(section 9), and nothing has been deployed or bought.

**What Phase 7 did.**
- **Audit.** Each area was audited independently against your brief rather than the existing
  checklist.
  - **328 issues** were found. **304 are fixed**, 11 turned out to be correct already, 7 are
    partly fixed and 6 are open (section 2).
  - Every high-severity issue is fixed.
- **No lost workouts.** In testing, a workout survived every way of losing it:
  - reload;
  - closing the tab;
  - a renderer crash;
  - the browser being killed 15 ms after a keystroke;
  - a full restart while offline.

  The draft and rest timer are mirrored to IndexedDB on every change, alongside the saved
  database and a synchronous journal.
- **Installable and offline.**
  - A service worker precaches the app and only intercepts `/forge/`, so the rest of
    your site is untouched.
  - Updates download quietly and wait for **Restart**; Restart warns you first if a workout
    is running.
  - A second tab waits instead of overwriting the first.
- **Security.**
  - A strict Content Security Policy is in place, and no secret keys are in browser code.
  - Health, nutrition, weight and photos stay private and local by default.
  - The optional Friends backend was tested against real PostgreSQL row-level security:
    219 checks, including "one user cannot read another's private data".
  - The paid assistant stays off by default.
  - Allergy checks never trust a food's name alone.
- **Measured performance.** Repeat start matches the pre-Phase 7 speed with a week of data and
  is 0.2 s behind with 3 years. Cold start is about 0.5 s slower. Search, Progress and Weight
  are 1.4–3.3× faster than before Phase 7 (section 6).
- **Testing.**
  - 1,167 unit and integration tests and 219 database security tests.
  - Browser suites in phone emulation:
    - 63 PWA checks;
    - your 14 journeys (28 runs on iPhone and Android profiles);
    - 9 key flows;
    - 28 Friends checks on each phone profile.
  - 142 screenshots.

**What wasn't possible here.**
- Nothing ran on a real iPhone or Android phone, or in Safari's engine. Section 14 is the
  checklist for doing that.
- On iPhone, a web app can't sound the rest alert while it's in the background or the phone
  is locked. The timer stays correct and shows overtime when you return.
- Apple Health and Health Connect need a native build.

All remaining limitations are in section 8.

**What you need to do to use it** (all free):
1. Merge the branch.
2. Set Pages to GitHub Actions.
3. Run the deploy workflow.
4. Install it from Safari (sections 9–10).

Friends features also need a free Supabase project (section 11). Using Forge on your own
needs no account.

## 2. Issues found and fixed

Each area was audited independently against the owner's Phase 7 brief rather than the existing
checklist. Every issue is listed, with its severity, fix and status, in its area's findings
file:

| Area | Findings file | Found | Fixed | Already correct (verified) | Partly fixed | Open |
|---|---|---|---|---|---|---|
| Workout logging and rest timer | [findings-workout.md](qa/findings-workout.md) | 33 | 32 | 0 | 0 | 1 |
| Exercise library and search | [findings-exercises.md](qa/findings-exercises.md) | 22 | 19 | 2 | 0 | 1 |
| Analytics and coach | [findings-analytics.md](qa/findings-analytics.md) | 32 | 30 | 1 | 1 | 0 |
| Nutrition | [findings-nutrition.md](qa/findings-nutrition.md) | 27 | 25 | 1 | 0 | 1 |
| Health, body and recovery | [findings-health.md](qa/findings-health.md) | 30 | 30 | 0 | 0 | 0 |
| App-wide screens | [findings-app-wide.md](qa/findings-app-wide.md) | 40 | 36 | 3 | 1 | 0 |
| PWA, hosting and web storage | [findings-pwa.md](qa/findings-pwa.md) | 20 | 18 | 0 | 2 | 0 |
| Friends, database security, security audit | [findings-social-security.md](qa/findings-social-security.md) | 45 | 36 | 4 | 3 | 2 |
| End-to-end journeys | [journeys-results.json](qa/journeys-results.json) | 9 | 8 | 0 | 0 | 1 |
| Mobile UI review | [ui-review.md](qa/ui-review.md) | 43 | 43 | 0 | 0 | 0 |
| Performance | [performance.md](qa/performance.md) | 13 | 13 | 0 | 0 | 0 |
| Found while integrating (table below) | this report | 14 | 14 | 0 | 0 | 0 |
| **Total** | | **328** | **304** | **11** | **7** | **6** |

High-severity findings included:
- changes lost on reload or tab close;
- a workout change lost when the browser was killed right after a tap;
- two tabs overwriting each other;
- a failed migration saving a half-migrated database;
- crafted backups switching on the assistant;
- restore silently keeping new-device defaults;
- text contrast below WCAG AA across the app;
- adaptive calorie expenditure underestimated on the first check-in;
- exercise search failing on everyday names;
- the app not being installable or working offline.

All of these are fixed. Partly fixed and open items are listed in section 8.

Issues fixed while integrating the areas (not in any single findings file):

| Issue | Fix |
|---|---|
| Migrations from three areas collided on version numbers, and the runner applied them in array order. | Migrations are versioned 1, 3, 5, 6, 7. The runner sorts by version, and a test enforces sorted, unique versions. |
| Per-side (left/right) sets counted volume one way in the workout and another way in analytics. | One rule in both JS and SQL: the sum over sides of one-sided load × reps per side. A "both sides" set counts ×2. A test checks that the saved session, the session detail and analytics agree. |
| PRs for pin-stack machines were compared across different machines. | Stack PRs are bucketed per machine, or per gym when no machine is set. Replaced PR rows get sync tombstones. |
| Shared exercises from a friend did not match renamed built-ins. | Imports match by id, then canonical name or alias. |
| `accessibilityState` left in 10 components: react-native-web doesn't expose it. | Converted to `aria-*`, using `aria-pressed` for toggle buttons on web. |
| Tapping a rest-timer notification did nothing. | The service worker focuses or opens Forge at the workout. |
| No Content-Security-Policy (GitHub Pages can't send headers). | The build emits a CSP meta tag: hash-pinned boot script, `wasm-unsafe-eval` for sql.js, and network limited to the app, USDA, Open Food Facts and the configured Supabase project. |
| Home and the coach card showed a different weight trend from Health and the Weight screen (60/180-day vs full history). | All use full history. |
| Chart labels in a serif font on web; sleep-stage values wrapping; duration tiles cut to "01:0…". | System font for SVG text; value column sizes to its content; long tile values step down in size on web. |
| The workout summary showed 0 volume for bodyweight exercises when no bodyweight was on the session. | The summary returns the same number History and analytics compute. |
| Percentage progression for weighted dips and similar exercises got no suggestion. | The builder passes the latest bodyweight, and the machine base weight or bar, the same as analytics. |
| The `food-search` function accepted calls from any website. | It uses the same `ALLOWED_ORIGINS` allowlist as the other functions. |
| A timing test failed only when the shared machine was overloaded. | It takes the best of 3 runs per query. |
| Renaming a template changed how past workouts were labelled: the "Compared with last time" card showed the template's current name. | It shows the name the workout was logged under. Regression test added; `e2e/flows.cjs` now passes its template-edit check. |

## 3. Unit and database tests

Run on the final branch (Linux container, Node 22):

| Suite | Command | Result |
|---|---|---|
| Type check (app, typed routes, edge functions) | `npm run typecheck` | passes |
| Unit and integration tests (Vitest, real sql.js database) | `npx vitest run` | **1,167 passed**, 3 skipped, in 68 files. The 3 skipped files are opt-in generators and benchmarks: `e2eSeed.gen`, `perfBench.gen` and the large-database benchmark. |
| Database security (real PostgreSQL 16, Supabase-style roles and RLS) | `npm run test:db` | **219 passed**, 0 failed |
| Lint | `npx expo lint` | not run: the project has no ESLint config, and Expo's installer for one is blocked in this sandbox |

Phase 6 ended with 399 unit tests; Phase 7 added 768.

They cover:
- crash-safe web storage: journal, chunked store, writer lock, safe migrations and the workout mirror;
- migration order;
- volume, per-side and PR maths;
- progression load context;
- search ranking;
- nutrition maths and diet checks;
- health dedupe and readiness gating;
- restore and sync hardening;
- Friends privacy;
- the edge functions, including origin checks;
- the service worker's precache;
- performance caches and paging;
- toast placement;
- contrast tokens.

## 4. End-to-end tests

All of these run in **Chromium with phone emulation** on Linux (see the note at the top). None
of them is a physical-device test.

| Suite | Command | What it covers | Final result |
|---|---|---|---|
| Your 14 journeys | `node e2e/journeys.cjs --out DIR` | The journeys listed in your Phase 7 brief, driven through the UI on a story clock (Mon 16 to Fri 27 Nov), once as iPhone 13 and once as Pixel 7 | **28 of 28 runs passed** (254 checks), no console errors |
| PWA and durability | `npm run e2e:pwa` | Install, offline, reload/close/crash/restart durability, updates, two tabs, deep links, a 33 MB database | **63 of 63 passed**: 18 on iPhone 13, 18 on Pixel 7, 19 on desktop Chromium, 4 deep-link, 4 large-database |
| Key flows | `node e2e/flows.cjs DIST OUT --base /forge` | Taps needed for the common tasks, and whether the result survives a reload | **9 of 9 passed**, including the template-edit check that found the history-naming bug in section 2 |
| Friends | `node e2e/friends.cjs URL OUT DEVICE` (stub backend; usage in the file) | Profile, feed, kudos, shared template import, invites, challenges, privacy defaults, deep links, touch targets | **28 of 28 on iPhone 13 and 28 of 28 on Pixel 7.** Wave 1 had 27 and 26: the touch-target failures it found (#13, #14) are fixed |
| Mobile UI audit | `node e2e/ui-audit.cjs` | Every major screen at 5 phone sizes, light and dark | Section 5 |

**Journeys, one row per requirement.** Full per-check detail is in
[qa/journeys-results.json](qa/journeys-results.json). Key screenshots are in
[qa/journeys/](qa/journeys/).

| # | Journey | Checks | iPhone 13 | Pixel 7 | What is checked |
|---|---|---|---|---|---|
| 1 | New user completes onboarding | 6 | pass (5 s) | pass (6 s) | Fresh profile opens on onboarding; calorie target on Home equals the plan; starting weight shown in lb; a default gym is created |
| 2 | Creates a gym and custom machine | 3 | pass (2 s) | pass (2 s) | "Iron Works" made the active gym; a custom selectorized chest press with its brand and 10 lb steps |
| 3 | Creates a Push workout | 3 | pass (4 s) | pass (4 s) | Template with 4 exercises saved; Training offers "Start Push" |
| 4 | Logs warm-up and working sets | 6 | pass (5 s) | pass (5 s) | Starts at the active gym with 12 sets; 3 warm-ups ramp to 135 lb; machine and seat setup saved; header counts warm-ups |
| 5 | Closes and reopens mid-workout | 42 | pass (8 s) | pass (9 s) | Every set, typed-but-unticked value and the rest timer survive: (A) reload, (B) tab closed and reopened, (C) **browser process killed with SIGKILL right after typing**, (D) browser closed, (E) offline reload |
| 6 | Finishes the workout | 7 | pass (3 s) | pass (3 s) | "Log 1 and finish" for a typed set; volume = Σ weight × reps (dumbbells ×2); 12 working sets; duration from the clock; share copies text |
| 7 | Repeats it days later | 5 | pass (3 s) | pass (3 s) | Calendar shows Monday's workout and Thursday as today; "Repeat last workout" says 3 days ago; cards say "Last: 3 days ago" |
| 8 | Previous performance and machine settings | 4 | pass (1 s) | pass (1 s) | Monday's working sets in the Previous column; the machine used last time at this gym is preselected; the seat and backrest setup is pre-filled |
| 9 | Progression recommendation | 4 | pass (5 s) | pass (5 s) | Chest press hit the top of its range: one machine step up (130 → 140 lb); bench inside its range: same weight, one more rep |
| 10 | Logs meals, water, steps, sleep, weight | 7 | pass (16 s) | pass (15 s) | Day total = Σ grams × kcal of 9 foods + a quick add; water, steps, sleep (7 h 45 min) and weight on Home |
| 11 | Weekly nutrition check-in | 10 | pass (20 s) | pass (19 s) | A week of logged meals and weigh-ins; 8 of 8 days counted; trend in lb; target changes by at most 150 kcal (2,740 → 2,590); applied and used on Home |
| 12 | Exports and restores data | 16 | pass (14 s) | pass (14 s) | Full backup downloads; a fresh device restores it from Welcome; profile, settings, foods, weights, workouts, sets, machine setup and gym all come back |
| 13 | Shares a template with a friend | 7 | pass (15 s) | pass (14 s) | Two browsers: invite, accept, share, the friend imports a copy and none of the sender's workouts come with it |
| 14 | Installs the PWA | 7 | pass (6 s) | pass (5 s) | Manifest and service worker; no installability errors; iPhone install guide; offline cold start with all data; "Installed app" in standalone mode |

**What the journeys found and fixed** (also in section 2):
- Killing the browser within about 150 ms of typing lost that change. The workout draft and
  rest timer are now mirrored to IndexedDB on every change.
- "Delete all data" brought the in-progress workout back on the next start.
- A new device restoring a backup silently kept the new device's settings. Welcome now offers
  "Restore from a backup", which brings them back.
- The weekly check-in showed weights without a unit, and explained changes in kg to a pounds
  user.
- Closing the share sheet on the summary copied the text anyway.
- The onboarding height-inches field had no accessible name.
- Workout detail didn't name the gym the workout was done at.

**Re-run on the final build** (app code as of 33c12ca; later commits change only tests and
docs). The suite was written before the mobile UI review changed three labels:
- the gym moved from the workout header into its details button;
- the rest timer's label now includes the reason;
- the summary tile became "Sets · working".

The test was updated to follow them; the app was not changed. The final run is the one above.

**Limits of these runs:**
- The SIGKILL is a Linux process kill, not iOS or Android ending a backgrounded app.
- "Installed" mode is emulated, because headless Chromium can't show the install prompt.
- The Friends journeys use an in-memory stub backend. The real Supabase path is covered by the
  219 PostgreSQL checks, not end to end.

## 5. Mobile UI review and screenshots

Full review: [qa/ui-review.md](qa/ui-review.md). Raw counts:
[qa/ui-audit-results.json](qa/ui-audit-results.json). Tool: `e2e/ui-audit.cjs`.

**Method.**
- 118 screens and sheets, at iPhone SE (375×667), iPhone 13 (390×844), iPhone Pro Max
  (430×932), Pixel 7 (412×915) and a small Android (360×800), each in dark and light: 1,180
  screen checks per build.
- Demo data is restored through the app's own import screen. Empty states use a fresh profile.
- Automatic checks: horizontal overflow, controls under 44×44 pt, WCAG AA text contrast
  against the real background, ARIA state, clipped text, safe-area bands, input zoom, wrong
  keyboards and console errors.
- The screenshots were also reviewed by eye.

| Check (hits across all screens, sizes and themes) | Before | After |
|---|---|---|
| Controls under 44 × 44 pt | 2,678 | **0** |
| Text below WCAG AA contrast | 40 | **0** |
| Clipped text | 652 | 77, all deliberate previews that open the full text |
| A toast covering a fixed control (set controls, rest panel, tab bar, footer) | 57 | **0** |
| Horizontal overflow, missing ARIA state, console errors | 0 | 0 |

**Common actions, in taps:**
- Start today's workout: 1.
- Log a set at the suggested weight: 1.
- Log effort: 1.
- Undo: 1.
- Log a recent food: 2.
- Open the scanner: 1.
- Log water: 1.

**Screenshots of all major screens** (Chromium emulation, iPhone 13 size, 2× pixel density),
indexed in [screenshots/README.md](screenshots/README.md):
- `docs/screenshots/dark/` and `docs/screenshots/light/`: 62 screens each, covering:
  - workout, rest timer, picker and summary;
  - templates, programs, history and the exercise library;
  - Progress, coach and reports;
  - nutrition day, search, food, barcode, recipes, meal plan, grocery, insights and check-in;
  - every Health and body screen;
  - Friends, assistant, gyms, Profile and settings, Install & offline and onboarding;
  - eight empty states.
- `docs/screenshots/android/`: 18 images of the tightest layouts at 360×800.
- `docs/qa/journeys/`: 28 screenshots, one per journey per device, from the end-to-end run.

## 6. Performance

Full method and every run: [qa/performance.md](qa/performance.md) and
[qa/perf-results.json](qa/perf-results.json). Re-run with `node e2e/perf.cjs`.

**Method.**
- Three builds measured side by side, with runs interleaved:
  - **before** = `7c70043`, the last commit before Phase 7;
  - **branch point** = after the first-round workstreams;
  - **after** = final.
- Data: **3 years of simulated history** (622 workouts, 9,019 sets, 3,950 food entries, 979
  weigh-ins, plus sleep, water and steps). A 1-week data set is the small case.
- Pixel 7 Chromium emulation with **4× CPU throttling**. Median of at least 5 runs per cell.
- Database timings were taken in Node with sql.js.
- **These are not physical-phone timings.** They support comparisons between builds, not
  absolute promises.

| Measurement (3 years of data unless noted) | Before | Branch point | After |
|---|---|---|---|
| Cold start → Home visible | 2,316 ms | 3,359 ms | 2,780 ms |
| Repeat start → Home visible | 1,888 ms | 3,477 ms | 2,072 ms |
| Repeat start → Home visible, 1 week of data | 1,417 ms | 2,502 ms | 1,458 ms |
| First paint, repeat start | 620 ms | 1,268 ms | 624 ms |
| Tap Training right after start → visible | 378 ms | 379 ms | 207 ms |
| First visit to the Nutrition tab | 369 ms | 381 ms | 183 ms |
| Exercise search, per keystroke ("bench") | 68 ms | 150 ms | 50 ms |
| Main-thread long tasks while typing a search | 564 ms | 310 ms | 0 ms |
| Progress open | 910 ms | 1,156 ms | 488 ms |
| Weight screen open | 713 ms | 1,219 ms | 214 ms |
| History page at offset 520 (database) | 13.4 ms | 1.3 ms | 1.1 ms |
| Rebuild all PRs (database) | 17,424 ms | 568 ms | 590 ms |
| JavaScript run before Home | 5,084 KB | 5,941 KB | 4,441 KB |
| JavaScript transferred on a cold start (gzip) | 1,501 KB | 1,688 KB | 1,400 KB |
| JS heap after start / after a tour of the screens | 12.0 / 19.8 MB | 13.1 / 23.9 MB | 16.3 / 25.6 MB |
| Storage used (`storage.estimate()`) | 4.5 MB | 13.3 MB | 24.9 MB |

**Reading the table**
- The Phase 7 features (offline service worker, crash-safe storage, coach, wider analytics)
  had made the app noticeably slower to start (branch point). The optimisations recovered
  most of it:
  - repeat starts are back to the original speed with a week of data, and 0.2 s behind with 3
    years;
  - taps, tab switches, search, Progress and Weight are faster than the original;
  - a cold start with 3 years of data is still about 0.5 s slower than before Phase 7.
- Memory and storage are higher.
  - The service worker keeps an offline copy of the app (7.6 MB).
  - Chromium keeps compiled code for it; that change alone made repeat starts 0.5 s faster
    for +5 MB of heap and +12.7 MB of quota.
  - All of this is far below browser limits.

**What changed:**
- Gesture/animation libraries and zod moved out of the start-up bundle.
- The exercise library is built on first use.
- Saves are skipped when nothing changed.
- An exclusive sql.js lock.
- Coach and weigh-in caches.
- Main screens preloaded when idle.
- Weight history paged 30 rows at a time.
- Memoised exercise rows.
- The service worker serves the verified response itself.

Behaviour is unchanged, and each change has tests.

**Not measured:** physical phones, Safari/WebKit, native builds, frame rate during real touch
scrolling, and memory over hours of use.

## 7. Security audit

The full audit, with 20 items, is Part 3 of
[`qa/findings-social-security.md`](qa/findings-social-security.md). Row-level security was tested
on real PostgreSQL 16 (`npm run test:db`). Summary:

**Keys and secrets**
- No private key, service-role key or AI key is in the repository or in the built JavaScript
  (checked by searching `dist/`).
- The AI keys, the USDA key for online search and the service role exist only as Supabase
  function secrets.
- The only values in the browser are the Supabase URL and anon/publishable key. These are
  public by design; row-level security protects the data.
- The paid AI assistant is off by default. Each person must turn it on, it has per-category
  data permissions, and the server enforces daily per-user and project-wide caps.

**Other users' data**
- Every Supabase table has row-level security.
- 219 database tests run as different users. They check that nobody can read or change
  another person's synced data, private profile fields, posts, shares or challenge entries
  without a friendship or invite, and that blocking and account deletion take effect.

**Health data**
- Nutrition, weight, measurements, sleep, health data and progress photos are private by
  default and never part of Friends: the server has no column to hold them.
- Progress photos are never uploaded or included in backups.
- Local-only use needs no account.

**Restore and sync hardening**
- A crafted backup can't turn on the assistant or sync, can't plant remote-URL photos, and
  can't delete built-ins.
- Bad rows are skipped one by one, and oversized files are refused.
- Sync trusts the server's row id and capped timestamps, survives clock changes, and reports
  rows too large to sync.

**Web**
- The CSP limits scripts to the app's own files plus one hash-pinned inline script.
- Network requests are limited to the app, USDA, Open Food Facts and the configured Supabase
  project.
- Edge functions refuse browsers from other sites (`ALLOWED_ORIGINS`) and cap request bodies.

**Accepted risks** (cannot be fixed on free static hosting, or by design):
- The web sign-in token is in `localStorage`. This needs a server to avoid; the CSP and the
  absence of HTML sinks mitigate it.
- GitHub Pages can't send anti-framing headers. Destructive actions always ask for
  confirmation.
- Anyone can create an account. They see nothing without an invite, and each account has a
  storage cap; the owner can close sign-ups.
- Sync is last-writer-wins per row.

## 8. Remaining known limitations

Everything below is also in the findings file named in brackets.

**Not verified on real hardware**
- No physical iPhone or Android phone, and no Safari/WebKit engine, was used. Section 14 is the
  checklist for doing that.

**Web platform limits (iPhone and Android web app)**
- **Rest alerts in the background.** On iPhone, nothing runs while Forge is in the background
  or the phone is locked. The rest timer keeps the right time and shows overtime on return,
  but no alert sounds. On Android, the alert normally fires while Chrome keeps the page alive,
  but not if the system freezes it. Background alerts would need Web Push from a server
  (section 15). [workout]
- **Native-only features.** Apple Health and Health Connect sync, Live Activities and widgets
  need a native build. On the web, health data is entered by hand or imported from CSV.
  [health, pwa]
- **Data lives in the browser.**
  - On iPhone, the Home Screen app and Safari keep separate data.
  - Deleting the icon deletes that phone's data.
  - Safari may clear a site that isn't installed after 7 days without a visit.
  - Export a backup regularly, or turn on Backup & sync. [pwa]
- **One tab at a time.** A second tab shows "Forge is open in another tab". [pwa]
- **A small loss window remains for non-workout changes.**
  - The in-progress workout survived a browser kill 15 ms after the last keystroke.
  - Other changes, such as a food entry, rely on the save plus a synchronous journal. A
    process kill with no hide event within about 150 ms of the change can lose that one
    change. [pwa, journeys]
- **Very large databases.** At 6 years of heavy use (33 MB), each save blocks the main
  thread for about 190 ms at 4× CPU throttling. Moving saves to a worker would remove it.
  [pwa #18]
- **Start-up.** In emulation with 3 years of data, a cold start is about 0.5 s slower than
  before Phase 7 and a repeat start about 0.2 s slower. With a week of data, a repeat start
  matches. [performance]
- **Phone keyboards.** iPhone number pads have no Return key, so moving between weight, reps
  and RIR uses the keyboard toolbar. Whether fields and sheets lift above the real keyboard
  needs a device check. [app-wide #9]
- **Installing.** Accepting Chrome's install prompt, the iOS launch images and the status bar
  look need a phone. [pwa #20]

**Friends and backend**
- Friends, sync, online USDA search on the web and the assistant need the optional free
  Supabase project.
- Friend sign-in needs custom SMTP.
- A free project pauses after about a week without activity. Restore it in one click;
  phones keep working offline.
- Invite links open the web app. Opening the native app would need a store build.
  [social #15]
- Templates can only be shared through Friends; without the backend, a workout can be shared
  as text. [journeys]

**Accepted security risks:** the web sign-in token in `localStorage`, no anti-framing header
on GitHub Pages, open sign-ups until the owner closes them, and last-writer-wins sync per row
(section 7). [social S10, S15, S17, S18]

**Small gaps**
- "Day fully logged" flags are per device and don't sync. [nutrition #25]
- There is no date-picker component; dates are typed. [analytics #23]
- Choosing training days in onboarding doesn't create planned calendar entries, so finished
  workouts show as "Workout" instead of a planned day. [journeys]
- History and charts don't yet combine a hidden duplicate exercise with its main entry.
  There is no duplicate-merge feature yet. [exercises #22]
- The grocery list shows an estimated cost with no currency symbol. [ui-review]
- Lint wasn't run (no ESLint config); type-checking and tests cover the code. [workout #33]

## 9. Free hosting: exact requirements

Forge is a static web app (HTML, JavaScript, WebAssembly, fonts, icons: about 9 MB) with all
data on the device. The full decision and comparison is in
[09-DEPLOYMENT.md](09-DEPLOYMENT.md).

**Required (everything already exists):**

| Requirement | Provided by |
|---|---|
| Static HTTPS hosting, a stable URL, service workers allowed | GitHub Pages on the existing site: `https://ferrebeejayden.github.io/forge/` |
| A build machine | GitHub Actions, free for public repositories. The workflow `.github/workflows/deploy-forge-pages.yml` (manual run only) type-checks, runs the unit tests, builds and publishes. |
| Storage for each user's data | Each phone's browser (IndexedDB). No database server. |

**One-time owner steps** (none has been done, by rule):
1. Merge branch `claude/fitness-health-app-dev-6ei7av` into `main`.
2. GitHub → repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
   - This publishes the whole site through the workflow.
   - The portfolio's root files are republished unchanged.
   - After this, pushes to `main` don't publish by themselves; run the workflow (step 3).
3. **Actions → "Deploy site + Forge to GitHub Pages" → Run workflow** on `main`. It takes
   about 3–5 minutes.
4. Open `https://ferrebeejayden.github.io/forge/`.

**Optional** (only for Backup & sync, Friends, online USDA search on the web, and the
assistant): a free Supabase project. Setup is in
[10-FRIENDS-AND-BACKEND.md](10-FRIENDS-AND-BACKEND.md), and the credentials are in section 13.

**Supported browsers**
- iPhone/iPad: Safari, or another iOS browser on iOS 16.4+ for Add to Home Screen.
- Android: Chrome or Samsung Internet.
- Desktop: Chrome, Edge, Safari or Firefox (Firefox can't install).
- IndexedDB, service workers and WebAssembly are required. All current browsers have them.

## 10. Installing Forge on an iPhone

Do this once the site is live (section 9). The in-app screen **Profile → Install & offline**
shows the same steps.

1. On the iPhone, open **Safari** and go to `https://ferrebeejayden.github.io/forge/`.
   - If the link opened in another app's built-in browser (for example Instagram or
     Facebook), use that app's menu to choose **Open in Safari** first.
2. Wait for Forge's first screen to appear. The first load downloads the app for offline use.
3. Tap the **Share** button (a square with an arrow pointing up).
   - On iOS 26 it's in the **···** menu next to the address bar.
   - On earlier versions it's in the toolbar at the bottom.
4. Scroll down and tap **Add to Home Screen**. If it isn't listed, tap **Edit Actions…** and
   add it.
5. Leave **Open as Web App** switched on if it appears, then tap **Add**.
6. Close Safari and open **Forge from the new Home Screen icon**. Do the onboarding there,
   not in the Safari tab: the Home Screen app and Safari keep separate data.
7. Optional but recommended: Profile → **Export & import → Full backup (JSON)** now and then,
   and save the file to Files or iCloud Drive.
   - Deleting the Home Screen icon deletes Forge's data on that phone.
   - Backup & sync (optional, needs the Supabase project) keeps a cloud copy.

**Updates:** when a new version is published, Forge shows **Update ready · Restart** after it
next opens. Tap it, or swipe Forge away and reopen it. Workouts in progress are kept.

**What works differently from a native app on iPhone:**
- No rest-timer alert while the phone is locked or Forge is in the background. The timer
  stays correct and shows overtime when you come back.
- No Apple Health sync: enter or import health data manually.
- No widgets or Live Activities.

## 11. Inviting friends

Friends need the optional Supabase project, including custom SMTP so sign-in codes reach
people outside your Supabase organisation. Owner setup is in
[10-FRIENDS-AND-BACKEND.md](10-FRIENDS-AND-BACKEND.md), steps 1–7.

**You:**
1. Forge → **Profile → Friends**. Sign in with the code emailed to you and create your
   profile (handle and name).
2. **Friends** tab → **Invite a friend**. Choose how many people may use the link (1, 3, 5 or
   10) and for how long (1, 7 or 30 days), then **Create invite link**.
3. **Share** the link, e.g. `https://ferrebeejayden.github.io/forge/invite/ABCD-EFGH-JKMN`, or
   read out the 12-character code. Unused links can be revoked on the same screen.

**Your friend:**
1. Opens the link on their phone. It opens Forge in the browser; they then install it as in
   section 10 (on Android: **Install app**). Or, in Forge: **Profile → Friends → Invite
   code**, type the code, then **Open**.
2. Enters their email, then the code from the email (check spam the first time).
3. Picks a handle and display name. Forge shows "[your name] invited you"; they tap **Accept**.
4. Nothing is shared until each person switches it on under **Friends → settings**: Share
   workouts, Share PRs, automatic posting, and Appear in challenges.

Friends can see only what each person posts or shares: workout summaries, PRs, shared
templates and programs, and challenge totals. Body weight, measurements, nutrition, sleep,
health data, photos, notes and gyms are never shared.

**Optional:** after everyone has signed in once, turn off **Allow new users to sign up** in
Supabase so strangers can't create accounts.

## 12. Monthly operating cost

| Item | Cost | Notes |
|---|---|---|
| Hosting (GitHub Pages) and builds (GitHub Actions) | **$0** | Public repository. Forge is about 9 MB; Pages allows a 1 GB site and about 100 GB a month of bandwidth. |
| Local-only use (no account) | **$0** | All data is on the phone. |
| Supabase free plan: sync, Friends, food-search function | **$0** | 500 MB database, 5 GB egress and 500,000 function calls a month. Forge caps each account at 50 MB. The project pauses after about a week with no activity (restore it in one click; phones keep working offline). |
| Email for sign-in codes (custom SMTP) | **$0** | A free transactional-email tier, or a personal mailbox's SMTP with an app password. |
| USDA FoodData Central key | **$0** | A free api.data.gov key, about 1,000 requests an hour. Optional. |
| Open Food Facts barcode lookups | **$0** | No key. |
| Apple Developer Program, app stores, domain | **$0** | Not needed for the web app. |
| AI assistant | **$0 while off (the default)** | It costs money only if the owner adds an AI provider key and people turn it on. Then the provider bills per use, capped by `AI_GLOBAL_DAILY_LIMIT` and a provider spending limit. |
| **Total** | **$0 / month** | Nothing paid is required for any feature except the optional AI assistant. |

Free-plan terms change, so check the providers' pricing pages if in doubt. The figures above
are from their documentation as of December 2026.

## 13. Accounts and credentials

**For local-only use: none.** People install Forge and use it without any account.

**To publish the site:** only the existing GitHub account. No secret is needed: the workflow
uses GitHub's built-in Pages permissions.

**Optional, for sync, Friends, web food search and the assistant:**

| What | Where it goes | Secret? |
|---|---|---|
| Supabase account and free project | supabase.com | Keep the database password in a password manager. |
| Project URL `https://<ref>.supabase.co` | GitHub → Settings → Secrets and variables → Actions → **Variables**: `EXPO_PUBLIC_SUPABASE_URL` | No: public by design |
| anon / publishable key | GitHub **Variable** `EXPO_PUBLIC_SUPABASE_ANON_KEY` | No: public by design; protected by row-level security |
| `service_role` / secret key | **Nowhere.** Never leaves Supabase. | Yes |
| SMTP host, user and password | Supabase → Authentication → Emails → SMTP Settings | Yes |
| `ALLOWED_ORIGINS=https://ferrebeejayden.github.io` | Supabase → Edge Functions → Secrets | No |
| `FDC_API_KEY` (free, api.data.gov) | Supabase function secret, for `food-search` | Yes |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | Supabase function secrets, **only if** you want the paid assistant | Yes (paid) |

Users who want online food search without the server can enter their own free USDA key in
**Nutrition → Settings**. It's stored on their device only.

## 14. Physical-device checklist

Emulation can't prove these. Use an iPhone on iOS 16.4 or later (Safari) and an Android phone
with current Chrome. Each step lists what should happen.

**iPhone (Safari)**
1. **Install.** Open the site in Safari, then Profile → Install & offline. It should say
   "Running in your browser". Install as in section 10. The icon is named Forge.
2. **First open.** From the icon, there should be no Safari bars. The header clears the
   notch or Dynamic Island, and the tab bar clears the home indicator. Install & offline
   says "Installed app" and "Works offline".
3. **Move data into the installed app** (it starts empty). In Safari: Export & import → Full
   backup (JSON). In the installed app: Welcome → **Restore from a backup**. Workouts, foods,
   weights and settings should all appear.
4. **Workout survives a swipe-away.** Start a workout and tick 2 sets. Type into the next
   set without ticking it, and let the rest timer run. Within a second, swipe Forge away in
   the app switcher, then reopen it. Everything should be back. Repeat:
   - with the phone locked for 5 minutes mid-rest;
   - after restarting the phone.
5. **Rest timer while locked.** Expect no alert while locked. On unlock, the timer shows the
   correct overtime.
6. **Offline.** Turn on Airplane Mode, swipe Forge away and open it. Home and history work,
   and a set logged offline is still there after reopening.
7. **Keyboard.** Type weights and reps:
   - the number pad appears;
   - the field being typed in stays above the keyboard;
   - sheets (food amount, weight) are not hidden behind it.
8. **Sharing.** Export a backup to Files and restore it. Workout summary → Share opens the
   share sheet; cancelling copies nothing.
9. **Camera.** Use the barcode scanner (Nutrition → Scan), then add a progress photo.
10. **Accessibility.** With VoiceOver, check the set rows, the rest panel and the tab bar.
11. **Updates.** After a new version is published, the "Update ready · Restart" pill appears.
    Restart keeps a running workout.

**Android (Chrome)**
1. **Install.** Use Chrome's banner, Install & offline → **Install app**, or ⋮ → Add to
   Home screen → Install. Accept the prompt.
2. **Launch.** From the launcher, Forge opens in its own window with a splash screen. Data
   entered in the Chrome tab is present.
3. **Workout survives being killed.** Mid-workout, swipe Forge away from Recents within a
   second of typing. Repeat with Settings → Apps → Chrome → Force stop, and with Developer
   options → "Don't keep activities". Everything is restored each time.
4. **Rest alert in the background.** Lock the phone mid-rest. The notification or vibration
   normally arrives; note whether it does.
5. **Offline.** Turn on Airplane mode, swipe Forge away and relaunch.
6. **Backup.** Export to Downloads. Clear site data or reinstall, then Welcome → Restore from
   a backup.
7. **Other checks.** Keyboard Next between weight, reps and RIR. Barcode camera. TalkBack on
   set rows. The gesture bar doesn't overlap the tab bar.

Record anything that fails in `docs/qa/` with the phone model, OS version and browser.

## 15. Recommended next phase

Recommended next phase, in this order:

1. **Go live for yourself first.** Merge, switch Pages to GitHub Actions, run the workflow
   (section 9), and install on your iPhone (section 10). Use it for a week of real training
   and eating.
2. **Physical-device pass.** Work through section 14 on your iPhone and one friend's Android
   phone. Fix what it finds. This is the biggest remaining unknown.
3. **Backend for friends (optional, $0).** Create the Supabase project, set up custom SMTP
   and deploy the functions ([10-FRIENDS-AND-BACKEND.md](10-FRIENDS-AND-BACKEND.md)). Invite
   2–3 friends (section 11), then close sign-ups.
4. **Background rest alerts (optional, $0).** Add Web Push: a Supabase Edge Function sends
   the "rest over" push, with keys you generate yourself. It's supported for Home Screen web
   apps on iOS 16.4+ and on Android. This is the main thing the web app can't do today.
5. **Smaller items from section 8:**
   - planned calendar entries from onboarding's training days;
   - syncing the "day fully logged" flags;
   - a date picker;
   - worker-based saves for very large databases;
   - a checked-in ESLint config.
6. **Native builds, only if needed.** If HealthKit/Health Connect, widgets or reliable
   background alerts become important:
   - Android can be built with EAS's free tier and installed directly, for $0.
   - iPhone distribution needs the paid Apple Developer Program. Don't start it without
     deciding to pay.

   Nothing in the web setup blocks native builds later.
