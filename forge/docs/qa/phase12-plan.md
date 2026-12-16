# Phase 12 (1.6.0): audit, issue register, plan and checklist

Phase 12 ("The Complete Fitness Experience") starts from Forge 1.5.1, build
`20261215.194239-f7699ed`. This page has five parts:

1. how the audit was done;
2. the prioritized issue register;
3. how the work is split up;
4. which test requirements change and why;
5. the checklist, which is kept up to date while the work happens.

The final report is [phase12.md](phase12.md). The six full audit reports are in
[phase12-audit/](phase12-audit/).

## 1. How the audit was done

Six read-only audits ran in parallel against an unchanged checkout. Each one ran the real code
through vitest probes and/or drove a local production build in Playwright Chromium with seeded
profiles. Nothing in the repository was changed during the audit.

| Audit | Method | Report |
|---|---|---|
| Training generator, logging and analytics | Ran `generatePlan` for 20 profiles: beginner, intermediate bodybuilder, advanced low-volume high-effort, home gym, strength athlete, casual 2×/week, single, multiple and overlapping priorities. Counted the taps for the main tasks. Read the U3/J5/J8 failures. | [training.md](phase12-audit/training.md) |
| Nutrition calculations | Ran the energy, target, macro and adaptive modules against an independent reference model written inside the probes, never imported from Forge. Ran a 25-seed adaptive simulation. Checked 18 references. | [nutrition-calc.md](phase12-audit/nutrition-calc.md) |
| Nutrition logging and UI | Drove the dashboard, search, barcode, recipes, saved meals, planner and grocery with a mature profile. Counted taps. | [nutrition-ui.md](phase12-audit/nutrition-ui.md) |
| Health, Home, profile and progression | Drove water, sleep, steps, measurements, readiness, Home editing, onboarding, avatar, photos, rest games and XP. | [health-home-profile.md](phase12-audit/health-home-profile.md) |
| App-wide | Backup and restore (incl. malicious files), security, performance (4× CPU), History, search, accessibility, 150% text, tablet and desktop. | [app-wide.md](phase12-audit/app-wide.md) |
| Demonstrations | Licences of legitimate image and video sources, coverage of the top 200 exercises, an oEmbed existence check. | [demos.md](phase12-audit/demos.md) |

The profiles cover the nine named in the brief: beginner, intermediate bodybuilder, advanced
low-volume high-effort, weight loss, muscle gain, home gym, strength athlete, casual
2×/week, and a long-term user with years of data (the seeded mature backup).

## 2. Issue register

**Priorities** follow the brief:

- **P0:** a test failure, data preservation, schedule reliability, nutrition accuracy, backup integrity, security, or a critical bug.
- **P1:** a core experience that is broken or missing.
- **P2:** a planned addition.
- **P3:** polish.

**IDs** point to the audit reports, by prefix:

| Prefix | Report |
|---|---|
| TR | training |
| NC | nutrition calculations |
| NU | nutrition UI |
| HH | health, Home and profile |
| AW | app-wide |
| DM | demonstrations |

### P0

| ID | Problem | Owner |
|---|---|---|
| U3, J5 | The ul_ppl plan test expects ≥ 4 direct sets for every area. The plan has 74 sets, and the real gap is triceps (3 direct, 11.5 combined). Traps, lower back, forearms, abs and obliques get no direct work by design. The requirement is outdated (§4). | W1 |
| J8, TR-1 | A priority can be a no-op. Side delts go 4 → 4 sets and are moved last, because `arrange` orders emphasis isolation first and `focusSplit.test.ts:37` only checks `>=`. The test is right; the generator is wrong. | W1 |
| TR-12 | Secondary muscle data is misleading. For example, abs are secondary on 132 compounds and calves are secondary on leg curls. Combined volume needs graded contributions: 1 direct, 0.5 meaningful, 0 incidental. | W1 |
| NC-1 | The default maintenance method is miscalibrated. It is 12–23% low for desk workers and walkers. Each training point adds a whole tier, and it has +330 kcal cliffs. | W3 |
| NC-2 | Planned training is counted as current training in three code paths. This is the owner's 3,270. | W3 |
| NC-6 | The check-in reads early water loss as fat. At day 14 it told a dieter to eat 150 kcal more. | W3 |
| AW-1 | A restored backup with a wrong-typed `health_priority_json` blanks Home, Progress, Body weight and Report. Restore does no shape validation, and there is no error boundary. | W8 |
| AW-3 | A restored `javascript:` video link is rendered as a tappable button. | W8 |
| HH-1 | The water goal can't be changed after onboarding. | W6 |
| HH-2 | XP is recomputed from the *current* sleep and step goals. Lowering a goal raises past XP, and a 4 h sleep goal earns more. | W7 |
| HH-3 | Reminder copy in the PWA implies reminders arrive while the app is closed. | W6 |
| NC-15/16 | Teenagers get adult deficits. Underweight users get fat-loss targets with no warning. Sub-floor targets (940 and 1,000 kcal) get through. | W3 |

### P1

| ID | Problem | Owner |
|---|---|---|
| TR-2 | One upper-body priority turns a 4-day U/L plan into PPL+Upper, and leg volume halves. | W1 |
| TR-3 | The reason text claims "every other major muscle stays at or above its minimum" when that is not true. | W1 |
| TR-4 | Arm isolation is placed before presses. A chest-dip slot can lead a session ahead of loaded presses. | W1 |
| TR-5, TR-6 | Home setup ticks a pull-up bar by default, and there is no vertical-pull fallback without one. | W1 |
| TR-7, TR-20 | Low-volume and strength plans get no direct arm or rear-delt work while under budget. Short and casual plans lack arms, calves and abs. | W1 |
| TR-8, TR-9, TR-10 | Bodyweight-only rep ranges widen to 15. Warm-ups are added only to the first lift. Double progression is the default for every exercise. | W1 |
| TR-11 | The volume breakdown lists all 18 areas in one column. It needs Direct / From other lifts / Estimated total, with major areas shown first. | W1 |
| TR-13 | On a fresh Training tab the primary button is "Choose a saved workout", not building or starting a plan. | W2a |
| TR-14 | Changing one weekday's variation takes 7–8 taps. `switchPlanVersion(…, {dayIds})` exists but has no UI. | W2a |
| TR-15 | Strength charts draw one series across different machines and gyms. Points can't be tapped. A trend is drawn from 2 points. | W2b |
| TR-17 | Going back in the plan builder keeps the old split. | W2a |
| TR-18, TR-19 | Timed sets have no hold timer, and drop chains are manual. "Add set" is below the fold. | W2a |
| NC-3, NC-4, NC-5 | Intensity is defined by rest length. There is no exercise type, so running is costed as lifting. The detailed method counts heavy jobs and steps twice. | W3 |
| NC-7 | Partially logged days bias the adaptive estimate by up to −507 kcal. | W3 |
| NC-10 | The training/rest split uses planned days, not the actual schedule. The weekly total drifts by −3,570 to +1,050 kcal. | W3 |
| NU-1, NU-2 | Food search has no typo tolerance, synonyms, abbreviations or quantity parsing. | W4 |
| NU-3 | Recent + logs the default serving, not the last amount. | W4 |
| NU-4 | Insights include today's partial day. | W3 |
| NU-5 | No provenance badges on foods. | W4 |
| HH-4 | An overlapping sleep entry is saved but never shown. | W6 |
| HH-5 | Every goal gets the same Home layout. | W7 |
| HH-6 | Onboarding requires body fields, and Welcome doesn't explain what makes Forge different. | W7 |
| HH-7 | Health metrics can't be hidden. | W6 |
| HH-8, AW-19 | Photos can't be exported or backed up. | W8 |
| AW-2 | Restore is merge-only, with no undo, replace or selective import. | W8 |
| AW-4 | Absurd numbers are accepted. | W8 |
| AW-5/6/7 | The Training tab takes 668–787 ms to open the first time. The closed switch-version sheet costs 74–98 ms. StrengthProgress costs 73–122 ms. Preferences are queried 9 times. | W2b |
| AW-8 | Scrolling History is slow (8.7–11.4 s in the harness) because of render and layout. | W2b |

### P2

| ID | Problem | Owner |
|---|---|---|
| NC-8, NC-9 | Adaptive statistics are weak (a confidence count, overlapping windows). The coach card shows a new suggestion every day. | W3 |
| NC-11, NC-12, NC-13 | "Athletic" is treated as endurance. The fat check uses a different reference weight from the fat generator. Fiber can exceed carbs. | W3 |
| NC-14 | Missing target formats and modes: g/kg, g/lb, %, simple and advanced modes, weekday targets, sodium and sugar. | W3 (engine), W4 (editor) |
| NC-17, NC-18 | No input plausibility checks, and a fixed ±10% range. | W3 |
| TR-16 | No premade favorites or collections. | W2a |
| NU-6 | The diary is below the fold. | W4 |
| NU-7, NU-8 | The Home and Nutrition rings disagree, and the two screens give conflicting suggestions. | W4 |
| NU-9 | Saved meals can't be scaled as a whole. | W4 |
| NU-10 | No Frequent list. | W4 |
| NU-11 | Dates are arrows only. | W4 |
| NU-16, NU-17 | Undo has gaps, and toasts cover buttons. | W4 |
| NU-18 | No recipe favorites or categories. | W4 |
| NU-12 | The grocery list uses cooked weights. | W5 |
| NU-13 | No meal-plan generator, pantry or package sizes. | W5 |
| NU-15 | No meal distribution analysis. | W5 |
| NU-14 | No subjective check-in questions. | W3 |
| HH-9 | No Level 1 state. | W7 |
| HH-10 | No water containers. | W6 |
| HH-11 | No custom measurements. | W6 |
| HH-12 | No step averages or walking time. | W6 |
| HH-13 | Readiness silently holds back progression. | W6 |
| HH-14 | No 12/24 h choice. | W6 |
| HH-15 | Missing reminders. | W6 |
| HH-16 | No Apple Health export.xml import. | W6 |
| HH-17 | No mobility log. | W6 |
| AW-9 | No search debounce. | W2b |
| AW-10 | Missing History filters. | W2b |
| AW-11 | No backend-free sharing. | W8 |
| AW-12 | 150% text breaks the Progress period selector. | W10 |
| AW-13 | A rest-day label has 4.34:1 contrast. | W10 |
| AW-14 | Every heading is H1, with no main landmark or skip link. | W10 |
| AW-15 | CSV export allows formula injection. | W8 |
| AW-16, AW-17 | Tablet truncations. | W10 |
| DM | Demonstrations: new Everkinetic matches, a manifest with verification status, a two-frame cross-fade, honestly labelled video links. | W9 |

### P3

| ID | Problem | Owner |
|---|---|---|
| NC-19, NC-20, NC-21 | Wording on the "Not sure" path, projections, and the docs' worked example. | W3 |
| NU-19 to NU-23 | Fiber toggle, "40 g = 40 g", quick-add display, GS1 prefixes, grams-only custom foods. | W4 |
| HH-18 to HH-24 | Sleep and readiness wording, a single-reading trend, a truncated game "Next", developer copy, presets preview, a pale soreness map. | W6 / W7 |
| AW-18 | Overhead in the performance harness. | W2b |

### What works and is kept

The audits found these working, and they are not rebuilt:

- **Training:**
  - 1-tap start;
  - the set logger;
  - 3-tap swap;
  - the workout editor;
  - premade compare;
  - PPL A/B;
  - 1.5.1 activation and scheduling.
- **Nutrition:**
  - Mifflin and Katch;
  - macro arithmetic (within 2 kcal);
  - recipe edits that leave history alone (logs store a snapshot);
  - the Estimate / Check-ins / Your number switch;
  - rate warnings.
- **Health, Home and profile:**
  - sleep maths across midnight;
  - water units and undo;
  - Home editing;
  - the gamification switch;
  - the avatar;
  - all four rest games.
- **App-wide:**
  - no secrets in the client;
  - a strict CSP;
  - keyboard focus;
  - database indexes.

## 3. Plan

### Foundation (done before the workstreams start)

1. **Migration v12** (additive only; 1.5.1 ignores it). It adds the tables and columns the workstreams need. New synced tables are added to `SYNCED_TABLES`, to the backup, and to a Supabase migration.
2. **Goal history.** A `goal_history` table, seeded on upgrade with each current goal from the start of time. Each goal change adds a new row from that day on. Past days are then scored with the goal that applied to them (HH-2).
3. **One muscle-contribution model.** A shared contribution function (1 direct, 0.5 meaningful, 0 incidental, warm-ups 0) is used by plan resolution, analytics, muscle activity and the coach.

### Workstreams

Each workstream runs in its own git worktree and owns a disjoint set of files.

**Wave 1**

| Workstream | Scope |
|---|---|
| **W1 Training engine** | Contribution data. Generator fixes TR-1 to TR-10, TR-17 (engine side) and TR-20. Revised U3/J5/J8 checks and priority regressions. The three-column breakdown. |
| **W3 Nutrition engine** | NC-1 to NC-21: the factorial model, current vs planned activity, uncertainty, the Kalman adaptive estimator with calibration, complete days, goals, macros, split by actual schedule, safety, an optional bounded auto-adjust, check-in questions, and reference tests. |
| **W6 Health** | HH-1, 3, 4, 7, 10–17, 18–20: water goal and containers, sleep overlaps, metric visibility, custom measurements, steps, 12/24 h, readiness opt-in, mobility, honest reminders, Apple Health export.xml import. |
| **W8 Data safety** | AW-1/2/3/4/15/19, HH-8: validation, an error boundary, replace/merge/selective restore with a snapshot and undo, the CSV guard, photo export, backend-free share files, malicious-import tests, the backend-off audit. |
| **W9 Demonstrations** | New Everkinetic matches, a manifest with verification status, a two-frame cross-fade, honestly labelled oEmbed-checked links, corrections to exercise steps. |

**Wave 2** (after wave 1 is merged)

| Workstream | Scope |
|---|---|
| **W2a Training UX** | Per-weekday variation, premade favorites and collections, warm-up routines and combinations, the fresh-tab CTA, hold timer and drop chains, add-set placement, rest-screen alternatives, per-workout equipment. |
| **W2b Analytics and performance** | Per-machine series, point tap, a minimum of 3 points for trends, History virtualization, filters and debounce, unified search, Training first-open performance. |
| **W4 Nutrition daily use** | Dashboard order, search quality, provenance, recent amounts, frequent, date picker, units, saved-meal scaling, recipe categories and favorites, the target editor (formats and modes), undo. |
| **W5 Meal planning** | The preference-driven deterministic generator, allergies as exclusions, prices and package sizes, pantry, purchase amounts, meal distribution. |
| **W7 Home and progression** | Goal-based defaults and presets, onboarding (Welcome, optional body fields, guided setup), the Level 1 state, XP from goal history with healthy clamps, photo comparison. |

**Wave 3**

| Workstream | Scope |
|---|---|
| **W10 Design and responsive** | Theme presets (Minimal, Classic fitness alongside the existing set), headings and landmarks, contrast, 150% text, truncations, tablet and desktop layouts, toasts. |

**Then:** integration, the full regression, the §31 journeys, the §32 reference tests, performance against 1.5.1, the report, and the release.

Wave 1 contains the engines and the areas that share no files. Wave 2 builds the screens on top of those engines, so W1 and W2a never edit the same generator files at the same time, and neither do W3 and W4.

## 4. Test requirements that change

These U3, J5 and J8 checks change. The brief authorizes revising requirements with inappropriate assumptions, not weakening tests in general. Each replacement is documented in the test file and in the report.

| Old requirement | Why it is wrong | Replacement |
|---|---|---|
| U3 / J5: every one of 18 areas gets ≥ 4 direct sets a week | It requires direct isolation work for areas that compounds train well (front delts, triceps) or that need none by default (forearms, traps, lower back). It also ignores volume from other lifts. A 74-set plan already over budget would need about 40 more sets. | Fractional coverage over the major areas, counting direct sets + 0.5 × meaningful secondary sets: beginner ≥ 4, intermediate/advanced ≥ 6, LVHE × 0.7. Plus ≥ 1 direct exercise a week for side delts, biceps and triceps on hypertrophy plans with ≥ 4 days. Areas without reliable contribution data are reported, not required. |
| J8 (kept, made stricter) | `>=` lets an unchanged plan pass. | A priority must beat the no-priority baseline in at least two of: +2 combined sets, +1 training day, an earlier position, a new direct exercise. It must never move the area later. The areas that lose sets must be named. Covered by single, multiple and overlapping priority fixtures. |

These stay independent checks:

- workload (≤ budget, ≥ 60% or a stated reason);
- session order;
- exercise selection;
- duration (±10 min);
- equipment;
- experience.

## 5. Checklist

Updated as work lands. ☐ = to do, ◐ = in progress, ☑ = done, ✗ = blocked (with the reason).

### Foundation
- ☐ Migration v12, sync, backup and Supabase lists
- ☐ Goal history (table, seed, writes)
- ☐ Shared muscle-contribution model

### Wave 1
- ☐ W1 Training engine
- ☐ W3 Nutrition engine
- ☐ W6 Health
- ☐ W8 Data safety
- ☐ W9 Demonstrations

### Wave 2
- ☐ W2a Training UX
- ☐ W2b Analytics and performance
- ☐ W4 Nutrition daily use
- ☐ W5 Meal planning
- ☐ W7 Home and progression

### Wave 3
- ☐ W10 Design and responsive

### Release
- ☐ Integration and full regression
- ☐ §31 journeys
- ☐ §32 reference tests
- ☐ Performance vs 1.5.1
- ☐ UI audit
- ☐ Docs and report
- ☐ 1.6.0 release
- ☐ Live upgrade checks
