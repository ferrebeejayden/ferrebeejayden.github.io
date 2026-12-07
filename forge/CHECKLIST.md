# Feature checklist

Each item from the PRD ([docs/01-PRD.md](docs/01-PRD.md)) and its status on this branch.

- **Done:** implemented, type-checked, covered by unit tests where the logic is testable, and
  rendered in the web build.
- **Device:** implemented, but it can only be fully verified on a physical phone (see the test
  plan in [docs/07-INTEGRATIONS.md](docs/07-INTEGRATIONS.md)).
- **Partial:** part of the requirement is missing; the gap is described.

## E1 Design & UX

| Item | Status |
|---|---|
| Dark, light, OLED true-black themes, system-follow | Done |
| 6 accent colours (lime, blue, orange, pink, violet, teal) | Done |
| Large touch targets on the workout screen; haptics on set completion, timer end, PRs | Done · haptics: Device |
| Bottom tabs Home / Training / Nutrition / Health / Profile | Done |
| Independent units for weight, distance, body length, fluid | Done |
| No ads, no tracking SDKs | Done (none in `package.json`) |

## E2 Onboarding

| Item | Status |
|---|---|
| Multi-step flow with skippable optional fields | Done |
| Produces profile, preferences, goal, nutrition targets, suggested split | Done |
| Every answer editable later (Profile → Profile & goal, Units, Training) | Done |

## E3 Home dashboard

| Item | Status |
|---|---|
| Widgets: today's workout, calories/macros ring, steps, water, sleep, weight trend, consistency, readiness, upcoming, habits, recent PRs, AI insight | Done |
| Reorder, hide, compact/full; layout saved in preferences | Done |
| Weekly and monthly summary entry points | Done (week card → Reports; Progress → Reports) |

## E4 Exercise library

| Item | Status |
|---|---|
| 800+ exercises with equipment variants | Done (962) |
| Names, aliases, muscles, equipment, instructions, cues, mistakes, difficulty, rep range, rest, alternatives | Done |
| Filters (muscle, equipment, pattern, difficulty, category) and alias search | Done |
| Favourites and unlimited custom exercises | Done |

## E5 Workout logging

| Item | Status |
|---|---|
| Per-set weight, reps, RPE, RIR, rest, duration, distance, resistance, tempo, ROM, side, notes | Done |
| Set types: warm-up, working, failure, drop, AMRAP, rest-pause, myo; supersets and giant sets | Done |
| Load types: total, per side, per dumbbell, stack, added bodyweight, assisted (volume and e1RM) | Done |
| Draft saved on every change; survives the app being killed | Done · kill test: Device |
| One tap to complete a set, one to copy previous | Done |
| Quick text logging ("70 for 8") offline, AI fallback | Done |

## E6 Equipment & gyms

| Item | Status |
|---|---|
| Gyms → equipment → per-exercise settings (standard fields, custom fields, photo, increments) | Done |
| Latest settings for the active gym load automatically; history per gym | Done |

## E7 Previous performance & progression

| Item | Status |
|---|---|
| Previous column aligned by set position, warm-ups matched to warm-ups | Done |
| Double, linear, percentage and manual progression; accept, edit or dismiss | Done |
| Increments, RIR and trend respected; weight increases never forced | Done |
| Automatic PRs: weight, reps at weight, e1RM, session volume | Done |

## E8 Rest timer

| Item | Status |
|---|---|
| Auto-start; per-exercise rest, global and warm-up defaults | Done |
| ±30 s, pause, resume, skip, restart, optional count-up | Done |
| Timestamp-based; local notification at the end | Done · background accuracy: Device |
| iOS Live Activity; Android ongoing notification | Device (configured, untested on hardware) |

## E9 Templates

| Item | Status |
|---|---|
| Unlimited templates in folders with per-set targets, ranges, rest, RIR, supersets, alternatives, warm-up notes | Done |
| Save workout as template, duplicate, empty workout, repeat past workout | Done |
| History stores snapshots; editing a template never changes past workouts | Done (tested) |

## E10 Programs & calendar

| Item | Status |
|---|---|
| Multi-week programs with blocks, mesocycles and deloads; days map to templates or rest | Done |
| Calendar of planned and completed workouts; reschedule; shift the remaining program | Done |
| Planned rest days never counted as missed | Done (tested) |

## E11 History & attendance

| Item | Status |
|---|---|
| Calendar statuses: completed, planned, missed, rest, cardio, active recovery | Done |
| Week, month and year totals, hours, averages, streaks, planned-completion %, days since each muscle | Done |
| Searchable history with edit, repeat, save as template, share and delete | Done |

## E12 Analytics

| Item | Status |
|---|---|
| e1RM, top set, volume, sets, hard sets, weekly sets per muscle, frequency, RIR/RPE, duration, consistency, plateaus | Done |
| Front and back muscle heat map | Done |
| Filters | Done: period presets and custom dates, gym, program, equipment, exercise family or single variant; combined and saved on the device (records too) |
| Estimated values labelled "est." | Done |
| Direct vs secondary sets per muscle (10–20 guide band) | Done |
| Session comparison (previous same-template session, last time per exercise, machine-aware) | Done |
| Offline rule-based coach (Coach screen + Home widget, reasoning and inputs shown) | Done |

## E13–E14 Nutrition targets & adaptive coaching

| Item | Status |
|---|---|
| Mifflin-St Jeor; Katch-McArdle with body fat | Done |
| TDEE from activity, training and steps, each counted once | Done (tested) |
| Goals: maintenance, mild and moderate deficit, lean bulk, recomposition, custom | Done |
| Safety floors (1,200 / 1,500 kcal, 25% deficit, 1% body weight per week) | Done (tested; also enforced on AI proposals) |
| Training-day and rest-day targets | Done (training day = workout logged, else the schedule, else profile weekdays; rest days never below the floor) |
| Adaptive TDEE from EWMA trend and intake, confidence-weighted, explained weekly, capped changes | Done (tested with hand-computed cases; targets and onboarding show the arithmetic) |

## E15 Food logging

| Item | Status |
|---|---|
| Meals plus custom; search over bundled USDA foods, custom foods and recipes | Done |
| Barcode lookup (Open Food Facts); optional USDA FoodData Central search | Done · web camera scanning via the built-in detector or Forge's self-hosted zxing-wasm (Chromium fake camera verified; real phones: Device) · USDA search on web through the optional `food-search` function or the user's own key (network mocked in tests) |
| Quick add, copy meal/day, favourites, recents, serving units, raw vs. cooked | Done |
| Calories, protein, carbs, fat, fiber, sugar, sodium, saturated fat | Done |
| AI photo estimates, labelled as estimates | Done (assistant; needs a deployed backend) |

## E16 Meal planning

| Item | Status |
|---|---|
| Weekly plans, plan templates, recipes, serving scaling | Done |
| Grocery list generated from a plan | Done |
| Budget: per-item prices against a plan budget | Done |
| Dietary and allergy checks: verified (product data, your tags) vs guessed from names; search can hide likely conflicts; warnings on foods, scans, recipes and plan items | Done (warnings only; never says a food is safe; the UI says to check labels) |

## E17 Body metrics

| Item | Status |
|---|---|
| Weight, body fat (with method), 10 circumference sites | Done |
| Weekly average, trend, goal progress, projected completion range | Done |
| Progress photos in the app sandbox, side-by-side comparison, never uploaded | Done (photos are excluded from sync and backups; on web they are Blobs in a separate IndexedDB store, not base64 in the database) |

## E18–E22 Health

| Item | Status |
|---|---|
| Steps, cardio, sleep, hydration, recovery with manual entry | Done |
| Apple Health and Health Connect import and write-back | Device |
| Duplicate removal by source priority | Done (tested) |
| Readiness from check-in and objective signals, explained, "not medical advice" | Done |
| Readiness withheld ("Not enough data yet") until there is enough input; inputs used, sources and confidence shown | Done (tested) |
| Source label (Manual, Assistant, File import, Apple Health, Health Connect) on health and body values | Done |
| Manual entry, edit and delete for every metric the web app can't sync; CSV import (offline) | Done (tested) |

## E23 Supplements & habits

| Item | Status |
|---|---|
| Custom schedules, reminders, streaks, adherence; no dosage recommendations | Done · reminders: Device |

## E24 AI assistant

| Item | Status |
|---|---|
| Optional; Supabase Edge Function holds Anthropic and OpenAI keys | Done · needs deployment |
| Per-category data permissions, re-checked on the device | Done (tested) |
| Local parser first, AI fallback | Done |
| Every AI write needs confirmation and can be undone | Done (tested) |
| Never invents history: no write tools, validated proposals, at most one week back-dated | Done (tested) |

## E25 Notifications

| Item | Status |
|---|---|
| Independent categories, quiet hours, deep links to the right screen | Done · delivery: Device |

## E26 Reports

| Item | Status |
|---|---|
| Weekly and monthly reports, shared as text or CSV | Done (tested) |

## E27 Data & privacy

| Item | Status |
|---|---|
| Local-only by default; optional Supabase sync, last-writer-wins with tombstones | Done (tested against a fake server) · needs deployment |
| CSV and JSON export, JSON backup and restore, Strong and Hevy import | Done (tested) |
| Delete all local data; delete the cloud copy | Done |
| No selling or advertising use of health data | Done (no third-party analytics or ad SDKs) |

## Phase 7: web app, reliability, security and QA

Detail and evidence: [docs/08-QA-REPORT.md](docs/08-QA-REPORT.md). "Emulated" means Chromium
with phone emulation (Playwright), not a physical phone or Safari.

| Item | Status |
|---|---|
| Installable PWA at `/forge/` on GitHub Pages: manifest, icons, service worker limited to `/forge/`, offline start | Done (63/63 PWA checks, emulated) · published 5 Dec 2026 (Phase 8) |
| Updates download in the background and wait for Restart; Restart warns about a running workout | Done (tested) |
| A workout is never lost on reload, tab close, crash or browser kill: draft and timer mirrored to IndexedDB, journal and incremental saves | Done (tested, including a SIGKILL 15 ms after typing; Linux browser, not a phone) |
| Two tabs never overwrite each other (writer lock with hand-over) | Done (tested) |
| Failed migrations never save a half-migrated database; updates never overwrite user data | Done (tested) |
| Backup restore previews what will be replaced and brings back the backup's settings; crafted backups can't switch features on | Done (tested) |
| Strict Content Security Policy; no private keys in browser code; edge functions limited to allowed origins | Done (tested) |
| One user can't read another's private data (row-level security) | Done (219 Postgres 16 checks) · needs a live Supabase project to confirm |
| Friends: profiles, invites, feed, kudos, shared templates, challenges; everything private by default | Done (emulated, stub backend) · needs deployment |
| Online food search (USDA via an edge function, Open Food Facts); allergy checks never rely on a food's name | Done (tested) · USDA needs the optional backend |
| Paid assistant optional and off by default | Done |
| All 14 owner journeys (onboarding to PWA install) | Done (emulated on iPhone 13 and Pixel 7 profiles; see docs/08 §4) |
| Screenshots of every major screen, light and dark | Done (142 in docs/screenshots) |
| Mobile UI review: touch targets, contrast, clipping, safe areas, toasts | Done (43/43 issues fixed, emulated) |
| Physical iPhone and Android checks | Device (checklist in docs/11 and in the app; Phase 8) |
| Rest alert while an iPhone web app is in the background or locked | Not possible on the web without Web Push (docs/08 §8, §15) |
| $0 a month to run for the owner and a few friends | Done (docs/08 §12) |

## Phase 8: deployment and real-world testing

Evidence: [docs/qa/prod-results.md](docs/qa/prod-results.md). "Emulated" means Chromium with
phone emulation against the live site, not a physical phone or Safari.

| Item | Status |
|---|---|
| Free hosting with a shareable URL: https://ferrebeejayden.github.io/forge/ (GitHub Pages, $0, no payment details) | Done (live since 5 Dec 2026; now 1.2.0, build 20261207.220221-2832c84, deployed 7 Dec 2026) |
| Portfolio unchanged; no source, docs, keys or private data published | Done (checked on the live site: root byte-identical, 8 source paths 404, no development URLs) |
| Production check of the live URL: loading, deep links, manifest, service worker, installability, offline, persistence, food search, barcode, workout, rest timer, nutrition, backup and restore, phone viewports | Done (live site, emulated: 39/39 on 1.0.0, 42/42 on 1.1.0) |
| Installing a new version keeps existing data | Done (live site, emulated: 1.0.0 → 1.1.0 and 1.1.0 → 1.2.0 with saved data, 18/18 each; workout, sets, food and water kept) · Device: "Install an update" check |
| Visible version and build; release notes; "What's new" once after an update; update pill names the version | Done (tested) |
| Safe migrations: safety copy, restore on failure, additive only, older builds never touch newer data | Done (tested) |
| Backup reminders | Done (tested) |
| Rollback: workflow input to redeploy a release tag or commit | Done (documented in docs/12; not exercised on the live site) |
| In-app device testing checklist (21 checks) and problem reports | Done (tested in emulation) |
| Friends backend setup on the Supabase free plan, email limits and a $0 SMTP option | Done (docs/10) · not yet set up by the owner; never run against a real project |
| Physical iPhone and Android tests | Device: not done yet (docs/11) |

## Phase 9: training experience, personalization and redesign (1.2.0)

Evidence: [docs/qa/phase9.md](docs/qa/phase9.md). Browser results are Chromium emulation of
phone, tablet and desktop sizes, not physical devices.

| Item | Status |
|---|---|
| Themes: Forge Original, Midnight Blue, Ember, Monochrome, Royal Purple, Crimson, Light, True OLED black, plus a custom accent kept readable | Done (tested: AA contrast for every theme's text tokens and adjusted custom accents) |
| Secondary colours for muscle groups, categories, records and status, always with a label or icon | Done (docs/05) |
| Responsive layouts: bottom tabs on phones, a rail on tablets, a labelled sidebar on desktop; screens composed per size, not stretched | Done (audited at 390, 820 and 1280 px) |
| New names: Build a workout, Create workout, My workouts, Save workout for later, Freestyle workout, Workout collections, Training plans, Build a training plan, Workout history; workout vs split vs plan explained | Done (database names unchanged) |
| Multi-goal setup: up to 3 goals with one primary, conflict warnings, optional fields, all editable later; existing users are not sent back through setup | Done (tested) |
| Nutrition target editor: quick adjustments (maintenance, −100 to −500, +150 to +300, custom), safety limits with reasons, macros that add up to the calories, own maintenance number | Done (tested) |
| Maintenance audit: digestion and every step now counted, shown as a range; current vs target steps and current vs planned training as what-ifs; no double counting; adaptive check-ins unchanged | Done (tested; docs/nutrition-calculations.md) · stored targets are not changed until the user updates them |
| Home widgets: reorder, hide, restore defaults, compact or expanded; next workout with Start, Preview and Change; empty states instead of made-up numbers | Done (tested) |
| Training dashboard: next workout, this week, My workouts with collections and favourites, training plans, history | Done |
| Premade training plans (17 plus Custom) and premade workouts (43), all copied into editable workouts and plans | Done (weekly volumes tested against evidence-based ranges) |
| Guided plan builder (goal, days, split, equipment, session length, priority muscles) | Done (tested) |
| Movement slots on canonical exercise ids, like-for-like swaps without duplicate exercises | Done (tested) |
| Advanced workout builder: warm-ups, per-set rep ranges, RIR or RPE, rest, tempo, per side, chosen machine; the example (40 lb per side × 10 warm-up; 70 × 6–8 at 1 RIR and 0 RIR; 180 s) works end to end | Done (tested, including the plan shown during the workout) |
| A/B variations and rotation schedules | Done (tested) |
| Exercise library: original pictograms for 27 movement patterns, muscle map, own photo for custom exercises; no external or unlicensed images | Done |
| Workout summary: Very poor to Excellent rating, records, muscle heat map, comparison that treats a deload as planned, save options that never change history, share image with private details off by default | Done (tested) |
| Free explanations for coaching and calculations; the assistant stays optional | Done |
| Backward-compatible migration (v8, additive only) and data kept on update | Done (tested: v7 → v8 upgrade; 1.1.0 → 1.2.0 update with saved data, see deployment row) |
| Release 1.2.0: version, release notes, changelog | Done |
| GitHub Pages safeguards so a branch build of the repository can't replace the app | Done (Jekyll excludes, guard workflow, post-deploy check; docs/09 §2). On the 1.2.0 deploy the guard cancelled the branch build before it published |
| Deployed 1.2.0 to GitHub Pages (build `20261207.220221-2832c84`) | Done (live checks in Chromium emulation: 1.1.0 → 1.2.0 update with saved data 18/18, data kept; fresh visitor 42/42; docs/qa/prod-results.md) |
| Physical iPhone, Android, tablet and desktop checks of 1.2.0 | Device: not done yet (docs/11) |

## Non-functional requirements

| Item | Status |
|---|---|
| Cold start under 2 s; set completion under 16 ms | Device. Emulated Pixel 7 at 4× CPU throttling: Home in 1.46 s (repeat start, 1 week of data), 2.07 s (repeat, 3 years), 2.78 s (cold, 3 years). Set completion not measured (docs/qa/performance.md) |
| Active workout never lost; rest timer drift ≤ 1 s over 10 min | Done (durable draft and timestamp timer, browser kill and reload tested) · Device to measure on a phone |
| Dynamic Type (80–150% text size), WCAG AA contrast, labelled controls, reduced motion | Done · contrast tokens meet AA and are tested; touch targets ≥ 44 pt in Chromium phone emulation (docs/qa/ui-review.md) |
| No API keys in the client; local-first; explicit health permissions | Done (security audit in docs/08 §7) |
| Unit tests for calculations, parsing, progression, PRs, units, dedupe | Done (1,186 tests, plus 219 database security checks) |
