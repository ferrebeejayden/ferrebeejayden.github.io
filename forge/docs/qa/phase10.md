# Phase 10 report: personal progression, the System look, avatars and exercise guides (1.4.0)

What Forge 1.4.0 adds, how each part was checked, and what is still open.

**How to read the test results.** Every browser result here comes from **Chromium with device
emulation** (Playwright profiles for iPhone SE, iPhone 13, a 360 px Android phone and Pixel 7)
on Linux, including an emulated "installed app" display mode and emulated safe-area insets. That
is not Safari or WebKit, and **nothing in this phase was run on a physical iPhone, Android phone,
tablet or computer**. The checks that need a real phone are in section 10 and in the app
(Profile › Check this device).

Contents:
1. [Summary](#1-summary)
2. [What was built, milestone by milestone](#2-what-was-built-milestone-by-milestone)
3. [Progression rules at a glance](#3-progression-rules-at-a-glance)
4. [Privacy and safety](#4-privacy-and-safety)
5. [Data preservation and migration](#5-data-preservation-and-migration)
6. [Test results](#6-test-results)
7. [Performance](#7-performance)
8. [Screenshots](#8-screenshots)
9. [Remaining limitations](#9-remaining-limitations)
10. [On a physical phone](#10-on-a-physical-phone)
11. [Deployment](#11-deployment)

## 1. Summary

Forge 1.4.0 adds personal progression on top of 1.3.0 without changing how logging works:

- An overall **level** and five **attributes** (Strength, Endurance, Consistency, Mobility,
  Recovery habits) earned from real training and recovery habits, with existing history counted.
- **Exercise mastery** with ranks E → D → C → B → A → S per exercise.
- An original **achievement** collection with tiers, pinning and upcoming milestones.
- A **completion experience** on the workout summary: XP by source, level, attribute and mastery
  changes, achievements, and a short level-up card that appears only after the save.
- The **System look**: a separate visual style (midnight glass panels, icy blue accents, a display
  font for numbers, optional effects), alongside every existing look.
- A **status window** on Home, a progression screen, attribute screens and nine optional
  progression widgets.
- A free, on-device **custom avatar**, a **progress photo** schedule, timeline and comparison.
- **Exercise guides** for all 978 built-in exercises, discovery filters, and an interactive
  **muscle map**.
- Four offline **games while resting** that never earn XP.
- Opt-in **progression on Friends** (profiles, compare, leaderboards, progress challenges).

Nothing costs money: everything runs on the device, the Friends backend stays on its free tier,
and no AI or paid API is used. Nutrition calculations are untouched: `git diff 64c3751..HEAD`
shows no change under `src/core/nutrition`, `src/features/nutrition`, `src/db/repos/nutrition*`
or `src/app/nutrition`, so the corrected 1.3.0 maintenance estimate and every saved target are
exactly as they were.

## 2. What was built, milestone by milestone

| Milestone | What | Where it is described | Verified by |
|---|---|---|---|
| A. Audit and architecture | Progression computed from data (nothing banked), migration v10, contracts | `docs/13-PROGRESSION.md`, `docs/03-DATABASE.md` | `progressionMigration` (9), `progressionRules` (15) |
| B. System look and UI kit | System preset; panels, glow, type and effects options for every look; `SystemPanel`, `XpBar`, `LevelBadge`, `RankBadge`, `AttributeMeter`, `StatTile`, `ProgressRing`, `LevelUpOverlay` | `docs/05-DESIGN-SYSTEM.md` | `systemLook`, `progressionUi`, `contrast`; `e2e/system-look.cjs` 38/38; existing looks give identical tokens to 1.3 |
| C. XP, levels, attributes, mastery | Deterministic engine with anti-exploit rules, recovery breaks, Settings › Progression | `docs/13-PROGRESSION.md` | `progressionEngine` (58+), `progressionDb` (18), `progressionBreaks` (3) |
| D. Achievements and completion | Collection, badge art, pinning, share card, summary progression section, level-up after save, live record marker | `docs/13-PROGRESSION.md` "Where it shows" | `progressionCompletion` (18), `achievementsUi` (18), `livePr` (9); `e2e/completion-shots.cjs` 81/81 |
| S. Status window and widgets | Status window (compact/expanded), progression and attribute screens, mastery card, 13 widget ids, notice for arranged Homes | `docs/13-PROGRESSION.md` | `homeStatus` (13), `progressionScreens` (14); `e2e/status-shots.cjs` 76/76 |
| E. Avatar and photos | 15-part avatar catalogue drawn as SVG; photo schedule, pose guides, timeline, comparison | `docs/15-AVATAR.md` | `avatarFigure` (19), `photoSchedule` (17), `photoCompare` (10) |
| F. Education and muscle map | Written guides for 978 exercises, 24 animations covering 310 exercises, video links, filters, muscle map | `docs/14-EXERCISE-EDUCATION.md` | `movements` (129), `videoLinks` (67), `exerciseFilters` (14), `muscleActivity` (9) |
| G. Games while resting | Snake, Plate Merge, Memory match, Reaction; timer always visible | `docs/16-MINIGAMES.md` | `games` (40); `e2e/games.cjs` 45/45 |
| H. Social progression | Six opt-in sharing switches, server-side validation and scoring, friend profile, compare, leaderboards, progress challenges | `docs/10-FRIENDS-AND-BACKEND.md` | `socialProgression` (34), `socialProgressionSource` (3); SQL 104 checks |
| I. Integration and QA | This report, release notes, device checks, screenshots, deploy | `CHANGELOG.md`, `docs/11-DEVICE-TESTING.md` | Section 6 |

## 3. Progression rules at a glance

The full, reproducible rules are in `docs/13-PROGRESSION.md`. In short:

- **Computed, not stored.** Levels, XP, attributes and mastery are recalculated from the
  database each time (about 75 ms for four years of training, section 7). Editing or deleting a
  workout changes them; nothing can be banked twice. Only earned achievements and the levels
  already celebrated are stored.
- **Curves.** XP to reach level L is k·(L−1)²: k = 50 overall, 25 per attribute, 12 per
  exercise. Level 10 overall is 4,050 XP (about two months at four sessions a week).
- **XP sources.** Training day 40; working sets 3 each for sets 1–20 and 1 each for 21–30;
  following the plan 15; a record 10 per exercise (5 a day); beating last time 4 (5 a day);
  cardio 1 a minute (sessions of 10 minutes or more, 45 a day); weekly target 50 plus a streak
  bonus of 10 per earlier week (up to 50); habits 5 (15 a day); step goal 5; sleep goal 8;
  recovery check-in 4; planned rest day 10 (2 a week); milestones 50–750 once each.
- **Ranks** (mastery level → total mastery XP): E 1 → 0, D 5 → 192, C 10 → 972, B 15 → 2,352,
  A 20 → 4,332, S 25 → 6,912. Ranks describe practice in Forge, not strength. No strength
  classification is shown, because no reliable standard covers machines, cables or custom
  exercises.
- **No unsafe rewards.** A seventh training day in a week earns no training-day or set XP; at
  most 30 sets a day count, with less XP after 20; nothing rewards calorie restriction or water;
  planned rest days never break a streak; a recovery break (injury, illness, travel) pauses the
  streak. Workouts on a planned rest day count like any other and only give up the rest-day XP.
- **Exploits closed.** Re-saving, editing, splitting, log-then-delete, duplicate saves and
  imports, a clock moved forward and typo values (over 200 reps, 700 kg or 4 hours) gain nothing
  (table in §3 of the spec, each with a test).
- **Games never earn anything.** The game code has no reference to XP, levels or achievements,
  and the picker says so.

## 4. Privacy and safety

- **Progress photos stay on the device.** They are not in backups or sync (unchanged), and no
  code under `src/features/body`, `src/app/body` or `src/features/avatar` makes a network call.
  Photos are never analysed: no body-fat, muscle or health estimate exists anywhere in Forge.
- **No AI avatar ships.** `docs/15-AVATAR.md` section 3 lists free on-device and self-hosted
  options and the rules any future version must follow (consent first, preview, accept or
  reject, no body estimates). Nothing is sent anywhere.
- **Friends** see only what each person switches on (level, attributes, streak, mastery, pinned
  achievements, appearing on leaderboards), all off by default. The server drops any field whose
  switch is off and computes leaderboard scores itself. Body weight, measurements, nutrition,
  health data and photos have no columns on the server at all; a SQL test asserts that. Without a
  configured server, Friends shows an honest set-up screen and never sample people.
- **Videos.** Forge ships no video link it has not verified, and none could be verified from this
  environment (automated checks of YouTube were refused here), so every exercise offers a clearly
  labelled YouTube search ("Results come from YouTube and aren't reviewed by Forge") and lets you
  attach your own link per exercise or per machine. In-app playback (web only) is limited to
  youtube-nocookie.com and player.vimeo.com by the page's frame policy.
- **Demonstrations** are labelled "A simplified drawing of the movement, not a technique video.
  Follow the written steps." None is AI-generated.

## 5. Data preservation and migration

Migration v10 adds one table (`achievements`) and nullable columns only (details in
`docs/03-DATABASE.md`). Home layouts follow the same rule as in 1.3: a Home that is still exactly
the 1.3 default gets the status window first; any Home you arranged is kept and offers the status
window once in a dismissible notice. Achievements already met by your history are stored as seen
and the current levels are stored as seen, so updating shows no burst of celebrations.

Checks:

| Check | Result |
|---|---|
| `tests/progressionMigration.test.ts`: a real v9 database upgraded to v10; arranged Home kept; idempotent; 1.3 backup restore rule | 9 of 9 passed |
| `tests/migrationsAdditive.test.ts`: no migration renames or drops anything | passed |
| Rehearsal on a copy of the 1.3.0 test user saved on the live site (`e2e/upgrade.cjs --verify COPY --local DIST`: the local 1.4 build answered the site's address, service worker blocked) | **5 of 5 passed**: Light theme and lime accent unchanged; Habits-first Home kept; 20 workouts, 290 sets, 142 food entries, 223 water logs, 40 weigh-ins and 4 workouts saved, all still there. Home showed one line, "Level 9 · Consistency 9 · Strength 8 · Recovery habits 4", from the existing history |
| Rehearsal repeated on a fresh copy with the final build `20261208.222010-c700923` | **5 of 5 passed**, same rows and settings |
| Rollback: that migrated copy opened in the 1.3.0 build (`20261208.210142-64c3751`, the released commit) | **5 of 5 passed**: 1.3.0 opens the version 10 data; every row, the Light theme, the lime accent and the Habits-first Home are as before. 1.3.0 simply has no progression, so it shows the 1.3 Home |
| Forward again: the rolled-back copy reopened in 1.4.0 | **5 of 5 passed** |

The rehearsal tests the database migration only, not the "Update ready" prompt (Playwright
cannot route a service worker's update fetch). The prompt is checked after the deploy against
the untouched original profiles (section 11).

## 6. Test results

The browser suites marked "final" ran on the release code (commit `c700923`): build
`20261208.222010-c700923`, and `20261208.222605-c700923` built with the stand-in Friends server
(`EXPO_PUBLIC_SOCIAL_STUB=1`). The others ran on build `20261208.213036-6965f29` from earlier in
this pass; the code changed after them only in how Home waits for the first progression
computation (section 7), and the Home and progression screens were audited again on the final
build.

| Suite | Scope | Result |
|---|---|---|
| Typecheck (`npm run typecheck`) | whole app, typed routes regenerated | clean |
| Unit and integration (`npx vitest run`) | 122 files | **2,195 passed**, 4 skipped (opt-in generators). One test was flaky: "games store › writes a best score only when it improves" failed in one of five local runs and in the first deploy's build job (section 11). After the snake ate the planted food, the next food appeared at random and was sometimes in its path, so the best score became 2. The test now moves that food out of the path. The game itself was right |
| Friends server SQL (`npm run test:db`) | 7 migrations, row-level security, sharing rules | **323 passed**, 0 failed (104 new) |
| End-to-end journeys (`e2e/journeys.cjs`), final | 14 journeys × iPhone 13 and Pixel 7: onboarding, gym, build a workout, warm-ups, browser killed mid-workout, finish, previous performance, progression, daily logging, check-in, export and restore, share with a friend, install and offline | **28 of 28 passed** |
| Flows (`e2e/flows.cjs`), final | tap counts for common tasks, reload right after a write | **9 of 9 passed** |
| Phone UI audit, default looks (`e2e/ui-audit.cjs`) | every route on iPhone 13, Pixel 7 and iPhone SE, dark and light, plus an empty profile | 825 screen checks: overflow 0, targets under 44 pt 0, contrast below AA 0, missing ARIA state 0, safe area 0, inputs 0, console errors 0. 3 navigation errors were the audit's own locator (the set button's label now names a record); fixed and re-run clean. 31 toast-over-controls are the 4-second Undo toast, as in 1.3. 190 truncations reviewed: one-line exercise and muscle lists as before, plus two new ones (below) |
| Phone UI audit, System look | every route on iPhone 13 and Pixel 7 | 276 screen checks: all zero except 59 reviewed list truncations and 9 toast-over-controls |
| Re-audit after the two fixes | workout and Friends routes on iPhone SE, 360 px Android, iPhone 13, Pixel 7 | 32 screen checks, **0 truncations**, 0 navigation errors |
| Re-audit, final | Home and the other tabs, progression, progress and exercise screens on iPhone SE, iPhone 13 and Pixel 7, dark and light | 156 screen checks: every category 0 except 68 truncations, all the secondary-muscle line of exercise list rows ("+Rear delts, Biceps, Lower back"), as in 1.3 |
| Status window and widgets (`e2e/status-shots.cjs`), final | System and Graphite, 390 and 412 | **76 of 76**, 0 of 104 shots flagged |
| Completion and achievements (`e2e/completion-shots.cjs`), final | System and Graphite, 390 and 412 | **81 of 81**: level-up card closed itself after 1,403 and 1,415 ms; the summary scrolled and "Finish and save" worked while it showed; it did not replay; no animation with reduced motion; "Include progression" off by default; no console errors |
| System look (`e2e/system-look.cjs`), final | System, Graphite and Light | **38 of 38** |
| Games (`e2e/games.cjs`), final | iPhone 13 and Pixel 7 | **45 of 45**: timer visible throughout, rest-over state, workout unchanged afterwards |
| Upgrade and rollback rehearsals (`e2e/upgrade.cjs --local`), final | section 5 | **5 of 5** each way |

Fixed during this QA pass:

- **Home with a long history.** With three years of training, Home appeared about 0.45 s later
  than in 1.3 (section 7), because the status window computed progression before Home's first
  frame. On Home, progression now computes just after the first paint. The status window shows
  a plain placeholder for that moment and progression widgets show their frame, so neither
  flashes "nothing yet". The catch-up after start-up waits for that computation too. Screens
  hidden behind another screen keep what they showed and recompute when shown again. Other
  screens compute at once, as before.
- **Rest timer on the narrowest phones.** "Play while resting" squeezed "Next: Bench Press
  (Barbell) · Set 3" until it was cut off on iPhone SE and 360 px Android phones. Below 380 pt
  the button now reads "Play" (its spoken label is unchanged).
- **Friends › Challenges.** The leaderboards row subtitle was cut mid-word; it now reads "Opt-in
  weekly rankings with friends".
- **Home lists** used stand-in icons for achievements; they now use the collection's badge art.
- **Two test harness breaks**: the audit's set-button pattern, and the journeys loader for the
  stand-in Friends server (it now resolves `@/` imports).

The avatar, photo, education, muscle map and Friends screenshot scripts (`avatar-shots`,
`education-shots`, `progression-social-shots`, `friends`) were run by their workstreams on their
own branch builds; their screens were covered again here by the UI audits and journeys above.

## 7. Performance

Emulation numbers on a shared Linux machine, not measurements on a phone.

**Progression engine** (`tests/progressionDb.test.ts`, Node, sql.js): four years of training,
780 workouts and 18,720 sets: load 58 ms, compute 17 ms (best of several runs). The result is
cached until a table it reads changes, so Home and widgets share one computation.

**Logging speed** (`e2e/completion-shots.cjs perf`, Pixel 7 emulation, CPU slowed 4×, three
years of history, 3 runs of 8 ticks each, the app opened on Home as in use):

| Build | Tick to the next frame showing it done, median [range] | Main-thread long tasks in the 1.5 s after a tick, median [max] | Long tasks in the 3 s after opening the workout, median count / total |
|---|---|---|---|
| 1.3.0 | 83 ms [50–202] | 177 ms [294] | 3 / 638 ms |
| 1.4.0 before the Home fix | 88 ms [56–157] | 201 ms [356] | 5 / 784 ms |
| 1.4.0 final | 85 ms [59–165] | 220 ms [417] | 5 / 714 ms |

Ticking a set is as quick as in 1.3. Opening a workout has two more long tasks: the live record
marker reads the exercise history while the workout opens.

**Bundle** (`e2e/perf.cjs bundle`, 1.3.0 build vs 1.4.0 build):

| | 1.3.0 | 1.4.0 | Change |
|---|---|---|---|
| Initial JS, gzip | 1,579 KB | 1,695 KB | +7% |
| All JS, gzip | 2,152 KB | 2,355 KB | +9% |
| Lazy chunks | 85 | 96 | |
| Files precached by the service worker | 121 (8.55 MB) | 134 (9.18 MB) | +0.63 MB |

The display font (Oxanium, OFL) is 59 KB in two weights, precached, and only loaded when the
Display type option or the System look is chosen.

**Start-up** (`e2e/perf.cjs browser --only startup`): Pixel 7 profile, CPU slowed 4×, 5 runs
each, the two builds alternating. Small is one week of data. Large is three years: 620
workouts and 8,990 sets. Cold means the browser cache is empty but the data is already there.
Warm is the usual reopen. Slow 4G is 150 ms round trips at 1.6 Mbps. Medians in ms, [range]:

| Scenario | 1.3.0 Home shown | 1.4.0 Home shown | Change | 1.3.0 first paint | 1.4.0 first paint |
|---|---|---|---|---|---|
| Cold, small | 1,765 [1,598–2,169] | 1,822 [1,438–1,968] | +3% | 972 | 884 |
| Cold, large | 1,797 [1,648–2,021] | 1,914 [1,793–2,212] | +6% | 828 | 732 |
| Warm, small | 1,141 [1,081–1,238] | 1,119 [1,084–1,181] | −2% | 572 | 588 |
| Warm, large | 1,319 [1,221–1,435] | 1,236 [1,200–1,415] | −6% | 580 | 576 |
| Cold, large, slow 4G | 10,026 [9,888–10,269] | 10,549 [10,350–10,766] | +5% | 8,936 | 9,540 |

Before the Home fix (section 6), 1.4.0 took 2,653 ms cold and 1,719 ms warm with the large
history (+34% and +36%), with a longest single task of 444 and 395 ms against 1.3's 226 and
123 ms. Now the longest task before Home is 203 ms cold and 113 ms warm, against 1.3's 190 and
130 ms. On slow 4G the extra 0.5 s is the 7% larger download: 1,731 KB of JavaScript against
1,613 KB. The JavaScript heap after start-up is 2–4 MB larger (16 against 13 MB cold, large).

**Screens** (`e2e/perf.cjs browser --only ui`, large history, warm, 5 runs; build `e03aa38`,
which differs from the release only in when the start-up catch-up runs). Medians in ms, 1.3.0 →
1.4.0:

| Step | 1.3.0 | 1.4.0 |
|---|---|---|
| First visit to Training / Nutrition / Health / Profile, to content | 261 / 163 / 181 / 126 | 256 / 145 / 167 / 123 |
| Back to Home, to content | 44 | 61 |
| History, open | 186 | 186 |
| History, scroll to the end of 3 years (very noisy: 6–30 s in both) | 7,652 | 7,334 |
| A workout in History, open | 406 | 445 |
| Exercises, open | 347 | 364 |
| Exercise search, per keystroke ("bench") | 55 | 69 |
| An exercise's screen, open | 373 | 420 |
| Progress charts, open | 702 | 718 |

An exercise's screen also took 3.3 s instead of 0.35 s to stop changing. That is the new
demonstration playing its three slow repetitions, not work that blocks the screen. Main-thread
long tasks there were 125 ms against 122 ms.

## 8. Screenshots

All JPEG, 2×, Chromium emulation, under `docs/screenshots/phase10/`:

| Folder | What |
|---|---|
| `tabs/` | All five tabs in the System look at 390 and 412 (`system-home`, `-training`, `-nutrition`, `-health`, `-profile`) |
| `system/` | System look Home, Training, Appearance, Style options, level-up (also reduced motion), onboarding look step; Graphite and Light for comparison |
| `status/` | Status window compact and expanded, the progression screen, an attribute, the mastery card, every progression widget, editor groups, empty states, the arranged-Home notice, everything switched off |
| `completion/` | Summary with progression, the level-up card, reduced motion, share with progression, the record marker during a workout, everything switched off |
| `achievements/` | Collection, pinned, detail, share card, switched off |
| `avatar/` | Builder tabs, sample avatars, the avatar on Profile and Home |
| `photos/` | Session set-up, capture with the outline, review, timeline, schedule, comparison side by side and slider (drawn mannequins, not real people) |
| `education/`, `muscles/` | Demonstrations, setup and steps, video links, filters, the muscle map and a muscle's details |
| `games/` | Each game mid-play and the rest-over state |
| `social/` | Progression on Friends from the stand-in server (fixture progression, labelled in its README), and the "no server configured" state |

## 9. Remaining limitations

- **No physical-device testing yet.** Section 10.
- **Videos:** none verified (section 4). To add verified ones later, follow the oEmbed procedure
  in `docs/14-EXERCISE-EDUCATION.md`. This environment was given access to www.youtube.com for
  that check; the owner can remove that host from the environment's allowed hosts.
- **Demonstrations** are simplified side views; 668 exercises show a static pictogram, and
  cardio, mobility, stretching and Olympic lifts are not animated.
- **Strength standards** are not shown (section 3).
- **Camera overlay:** the pose outline appears on each photo after it is taken, not live in the
  viewfinder (the system camera and the browser picker cannot draw over it).
- **Reminders:** the web app, including the iPhone home screen app, cannot notify while closed;
  photo reminders show the due date instead. Phone builds plan only the next three reminders.
- **Two workouts on one day:** an achievement met by the pair is shown in the collection but not
  on either summary.
- **Live record marker:** not shown for exercises logged per side; the same exercise twice in one
  workout does not see its other card's sets.
- **Level-up card on native with a screen reader** stays until Continue; untested.
- **Muscle map:** set counts per muscle from the library's muscle roles, which are approximate.
  It shows training activity, not growth.
- **Friends progression** has not been run against a real Supabase project; group owners must
  apply `supabase/migrations/20261208000100_progression_social.sql` first.
- **Deployment:** the Pages guard fix (section 11) has been tested once, not yet against two
  pushes in quick succession.
- **Rolling back to 1.3.0** shows initials instead of a drawn avatar and ignores achievements;
  data is not lost (section 11).
- **Desktop sidebar** is not glass-styled in the System look.

## 10. On a physical phone

Nothing here has been tested on a real phone. Profile › Check this device lists 10 new checks
for 1.4 (also in `docs/11-DEVICE-TESTING.md`, "Progression (1.4)"): the System look, the status
window, finishing a workout with progression, the record marker, achievements, building an
avatar, a progress photo session, the exercise guide and muscle map, games while resting, and
turning progression off. The existing checks still apply, especially installing from Safari,
"Edges of the installed app", the rest timer and installing an update.

## 11. Deployment

Deployed on 8 December 2026:

1. `main` fast-forwarded to `e71c58e` (from `c03396d`, the 1.3.0 report). The automatic "pages
   build and deployment" run was **cancelled** by the Pages guard. The deploy workflow's build job
   then **failed** at its unit tests: the flaky snake test (section 6). Nothing was deployed, and
   the site stayed on 1.3.0.
2. The test fixed (`f5ad8a4`, test and report only; the app code is the same as the tested
   `c700923`) and `main` fast-forwarded again 3.5 minutes after the first push. This time the
   guard **missed** the automatic branch build. Its run queued behind the first push's 4-minute
   watch and started 62 s late, and the branch build published in 49 s. That build follows the
   Jekyll exclude list, so it published only the portfolio page, with no source, docs or config.
   But `/forge/` was **missing from about 22:51 to 22:54 UTC (about 3.5 minutes)**. Installed
   copies kept working from their offline cache. Data lives in each browser and was not
   touched.
3. "Deploy site + Forge to GitHub Pages", dispatched on `main`, put the app back at 22:54 (build,
   deploy and verify succeeded). The guard's own restore step had also seen the missing app and
   started the same deploy, which finished at 22:58. A third, duplicate dispatch was cancelled.
4. Live: https://ferrebeejayden.github.io/forge/ serves **1.4.0, build
   `20261208.225618-f5ad8a4`**. `version.json`, the page's build stamp and the service worker
   agree.
5. The guard now uses one run per commit (`.github/workflows/pages-guard.yml`), so a quick second
   push can no longer wait behind the first. The push that added this report to `main`
   (`405c123`) was guarded by the new version: its branch build was cancelled, and the live
   build stayed `20261208.225618-f5ad8a4`.

Checks against the live site afterwards (`e2e/prod.cjs` and `e2e/upgrade.cjs`; Chromium with
iPhone 13 and Pixel 7 emulation through this environment's proxy, **not physical phones**):

| Run | Result |
|---|---|
| The two phone profiles saved on 1.3.0 (a workout with 2 sets, a food entry and 16 oz of water) reopened after the deploy: "Update ready" offered, Restart, data checked | **18 of 18 passed**: same workout, sets, food and water; "What's new in Forge 1.4.0" shown once; Profile shows 1.4.0; no console errors |
| The 1.3.0 profile with the Light theme and a rearranged Home (Habits first, workout card hidden) | **5 of 5 passed**: update offered and applied (`20261208.170305-64c3751` → `20261208.225618-f5ad8a4`); background and lime accent unchanged; Habits-first Home kept; 20 workouts, 290 sets, 142 food entries, 223 water logs, 40 weigh-ins and 4 workouts saved, all still there |
| Fresh visitor on the new version, both phones | **42 of 42 passed**: app shell, manifest, all 134 precached files match their hashes, no source or docs published, portfolio page byte-identical, onboarding to Home (Nutrition shows 0 of 2,700 kcal), deep links, a workout with the rest timer, bundled food search, an Open Food Facts barcode lookup, offline use of all five tabs; Welcome visible in 1,363 ms (iPhone) and 1,332 ms (Pixel) on a cold cache |

**Rollback**, if 1.4.0 has to be withdrawn: dispatch "Deploy site + Forge to GitHub Pages" with
`ref` = the 1.3.0 commit `64c3751` (docs/12-RELEASES-AND-ROLLBACK.md). Section 5 shows 1.3.0
opening data that 1.4.0 has migrated, with nothing lost; 1.3.0 simply has no progression.
