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

## Non-functional requirements

| Item | Status |
|---|---|
| Cold start under 2 s; set completion under 16 ms | Device (not measured on hardware) |
| Active workout never lost; rest timer drift ≤ 1 s over 10 min | Done by design (durable draft, timestamp timer) · Device to measure |
| Dynamic Type (80–150% text size), WCAG AA contrast, labelled controls, reduced motion | Done · Health and Body screens and their sheets measure ≥ 44 pt in Chromium phone emulation (see docs/qa/findings-health.md) |
| No API keys in the client; local-first; explicit health permissions | Done |
| Unit tests for calculations, parsing, progression, PRs, units, dedupe | Done (399 tests) |
