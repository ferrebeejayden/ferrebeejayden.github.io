# Forge — Product Requirements Document

> Working name: **Forge**. Rename it by changing `expo.name`, `expo.slug` and
> `expo.scheme` in `app.json`.

## 1. Vision

Forge is one app for training, nutrition, recovery and general health. It works
offline, keeps your data local, and runs without a subscription. The heavy
logging people do every day (sets, food, weight) has to be as fast as Strong
and Hevy. Coaching has to be as careful as MacroFactor. Health data comes in
cleanly, the way it does in WHOOP or Apple Health.

## 2. Target users

| Persona | Needs |
| --- | --- |
| **Serious lifter** (primary) | Lightning-fast set logging, accurate previous performance, per-machine settings across multiple gyms, progressive-overload guidance, program planning. |
| **Body-composition dieter** | Calorie/macro targets that adapt to real weight trend, fast food logging, barcode scanning, weekly check-ins that explain changes. |
| **Generalist** | One place for steps, sleep, water, habits, supplements and readiness instead of five apps. |

## 3. Competitive analysis

| App | Best ideas to adopt | Shortcomings to fix |
| --- | --- | --- |
| **Hevy** | Clean logging UI, "previous" column, supersets, social-free routines, muscle heat map | Limited per-machine settings; weak program periodisation; no nutrition |
| **Strong** | Fastest set entry, plate calculator, warm-up calculator, reliable rest timer, CSV export | Dated analytics; paywalled routines; no planning calendar |
| **Fitbod** | Recovery-aware muscle freshness, auto-generated workouts | Opaque recommendations, poor manual control, hard to follow a fixed program |
| **MacroFactor** | Adaptive TDEE from intake + weight trend, weekly check-ins with explanations, trend weight | Training absent; check-in logic is a black box to users |
| **MyFitnessPal** | Huge food database, barcode scanning, meal copy | Ads, unreliable crowd-sourced entries, paywalled basics |
| **Cronometer** | Micronutrient depth, verified data sources | Cluttered UI, slow logging |
| **WHOOP** | Readiness/strain model, sleep-performance correlation | Requires hardware + subscription; opaque scores |
| **Apple Health** | Single source of truth for device data | Little interpretation or coaching |

**Forge's differentiators**

1. Every machine at every gym keeps its own settings and history: seat height, pad positions, increments and photos.
2. Progression is suggested, never forced, and each suggestion shows its reasoning (rep range, RIR, increments).
3. Adaptive nutrition uses trend-weight energy balance. It is careful about missing data and never makes a big change from one weigh-in.
4. Everything works offline. Data is stored locally and syncs to the cloud only if you choose. AI is optional and never required.
5. A conversational and voice logger turns "60 for 11" into a logged set. A fast local parser handles this, so it works without AI or internet.

## 4. Scope (feature list)

Each numbered area of the original brief maps to an epic. Acceptance criteria
follow; implementation status is tracked in [`CHECKLIST.md`](../CHECKLIST.md).

### E1 Design & UX
- Dark, light and OLED true-black themes; 6 accent colours; system-follow option.
- Large touch targets (≥ 48 pt) on the workout screen; haptics on set completion, timer end, PRs.
- Bottom navigation: Home, Training, Nutrition, Health, Profile.
- Imperial/metric for weight, distance, body length and fluid, set independently.
- No ads, no tracking SDKs.

### E2 Onboarding
- Multi-step flow collecting every field in the brief. Optional fields are clearly skippable.
- Body and daily activity can be skipped with "Set up nutrition later" (1.6): no targets are
  saved or invented then, and Nutrition, its Home widget and the targets screen offer "Set up
  your targets" until there are some.
- Produces: user profile, preferences, initial goal, initial nutrition targets (unless set up
  later), suggested training split, and a Home laid out for the main goal (only while Home is
  untouched).
- Every answer is editable later from Profile.

### E3 Home dashboard
- Widgets: today's workout + start, calories/macros ring, steps, water, sleep, weight + weekly trend, consistency, readiness, upcoming workouts, habits, recent PRs, AI insight.
- Users can reorder, hide and resize (compact/full) widgets. The layout is saved in preferences.
- Ready-made layouts (Home > Layouts, with a preview): Balanced (default), one per goal group
  (Food & weight, Build muscle, Get stronger, Endurance, Everyday health) and Detailed.
- Weekly and monthly summary entry points.

### E4 Exercise library
- 800+ built-in exercises with equipment variants as separate entries.
- Each entry: names and aliases, primary and secondary muscles, equipment, instructions, cues, mistakes, difficulty, rep range, rest and alternatives.
- Filter by muscle, equipment, pattern, difficulty and category. Full-text search over names and aliases.
- Favourites, plus unlimited custom exercises with the same fields.

### E5 Workout logging (highest priority)
- Per-set fields: weight, reps, RPE, RIR, rest, duration, distance, resistance level, tempo, range of motion, side, notes, completed.
- Set types: warm-up, working, failure, drop, AMRAP, rest-pause and myo-reps. Supersets and giant sets use superset groups.
- Load types: total, per side, per dumbbell, machine stack, added bodyweight, assistance. Each is handled correctly in volume and e1RM.
- The draft is saved after every change, so an active workout survives the app being killed.
- No more than one tap to complete a set and one to copy the previous values.

### E6 Equipment settings & gym profiles
- Gyms → equipment → per-exercise settings: seat, backrest, bench angle, pads, safety, cable height, attachment, grip, foot placement, start position, brand, model, increments, notes, photos and custom fields.
- The most recent settings for an exercise at the active gym load automatically. History is kept separately per gym and machine.

### E7 Previous performance & progression
- A "Previous" column lines up with set positions. Warm-ups are matched to warm-ups.
- Progression engines: double progression, rep progression, linear (weight), percentage-based (strength), bodyweight, time, distance and manual. Suggestions respect equipment increments, RIR and recent trend, always show their reason, and can be accepted, edited or dismissed; nothing changes a routine or a target weight without the user's say-so (1.5.0).
- PRs detected automatically: weight, reps at weight, estimated 1RM and session volume.

### E8 Rest timer
- Starts automatically when a set is completed. Rest is set per exercise, with a global default and a separate warm-up default.
- ±30 s, pause, resume, skip and restart. An optional count-up starts after zero.
- Timestamp-based, so it stays accurate through backgrounding, phone lock or the app being killed. A local notification fires at the end.
- iOS Live Activity (Lock Screen and Dynamic Island) through `expo-widgets`. On Android, an ongoing notification.

### E9 Templates
- Unlimited routines with folders. Each has: order, per-set targets, rep ranges, target weight, rest, RIR, supersets, alternatives, warm-up instructions and notes.
- Save a finished workout as a template, duplicate a template, start an empty workout or repeat a past one.
- History stores snapshots, so editing a template never changes past workouts.

### E10 Programs & calendar
- Multi-week programs made of training blocks and mesocycles, including deloads. Each day maps to a template or a rest day.
- The calendar shows planned and completed workouts. Workouts can be rescheduled or the whole remaining program shifted forward. Planned rest days are never counted as missed.

### E11 History & attendance
- Calendar of completed, planned, missed, rest, cardio and active-recovery days.
- Stats: totals for the week, month and year, hours, average duration, current and longest streaks, planned-completion %, and days since each muscle was trained.
- Searchable history with edit, duplicate, export and delete.

### E12 Analytics
- Charts: e1RM and top-set progression, volume, reps, sets, hard sets, weekly sets per muscle, frequency, average RIR and RPE, duration, consistency, plateau detection.
- Front and back muscle heat map.
- Filters: exercise, muscle, gym, date range and program. Estimated values are labelled "est."

### E13–E14 Nutrition targets & adaptive coaching
- BMR from Mifflin-St Jeor. Katch-McArdle is used when body fat is known.
- TDEE = BMR × non-exercise activity factor, plus training energy, plus step energy. Each source is counted once.
- Goals: maintenance, mild deficit (−200), moderate deficit (−500), lean bulk (+150–300), recomposition and custom.
- Safety floors: never below 1,200 kcal (female) or 1,500 kcal (male), a deficit of no more than 25% of TDEE, and weight loss of no more than 1% of body weight per week.
- Different targets for training days and rest days.
- Adaptive TDEE from the EWMA trend weight and logged intake. Low-confidence weeks are down-weighted. Each weekly check-in explains its recommendation, and changes are capped per week.

### E15 Food logging
- Meals: breakfast, lunch, dinner, snacks and custom. Search covers the bundled USDA foods, custom foods and recipes. Barcode lookup uses Open Food Facts; USDA FoodData Central search is optional and needs an API key.
- Quick add, copy a meal or a whole day, favourites, recents, serving units (g, oz, cups and household portions), and raw vs. cooked entries.
- Tracks calories, protein, carbs, fat, fiber, sugar, sodium and saturated fat.
- AI photo estimates are optional and always labelled as estimates.

### E16 Meal planning
- Weekly plans that can be saved as templates, a grocery list generated from them, recipes, budget, dietary filters and serving scaling.

### E17 Body metrics
- Weight, body fat and 10 circumference sites. Daily weigh-ins, weekly average, trend, goal progress and projected completion range.
- Progress photos stay in the app sandbox and are never uploaded unless sync is on. Includes side-by-side comparison.
- Body fat is labelled with its method (estimate, BIA, calipers, DEXA).

### E18–E22 Health
- Steps, cardio, sleep, hydration and recovery, with manual entry and a HealthKit / Health Connect import abstraction.
- Duplicates are removed using source priority.
- Readiness comes from a daily check-in plus objective signals, with an explanation and a "not medical advice" note.

### E23 Supplements & habits
- Custom schedules, reminders, streaks and adherence reports. No dosage recommendations.

### E24 AI assistant
- Optional. Requests go through a secure backend (Supabase Edge Function) that holds the provider keys for Anthropic or OpenAI.
- The user grants data access per category.
- The conversational logger runs locally first and falls back to AI. Every AI write can be undone, and ambiguous or destructive actions need confirmation.
- The AI never creates historical data from nothing.

### E25 Notifications
- Categories toggle independently, with quiet hours.

### E26 Reports
- Weekly and monthly reports covering every metric in the brief, shareable as text or CSV.

### E27 Data & privacy
- Local-only mode is the default. Cloud sync through Supabase is optional and resolves conflicts by last write wins, with tombstones.
- CSV and JSON export, JSON backup and restore, and import from Strong or Hevy CSV.
- Account deletion. No selling or advertising use of health data.

## 5. Non-functional requirements

- **Performance:** cold start under 2 s on a mid-range phone after first-run seeding. Completing a set updates the UI in under 16 ms.
- **Reliability:** an active workout is never lost (durable draft plus crash recovery). The rest timer drifts by no more than one second over 10 minutes.
- **Accessibility:** Dynamic Type support, WCAG AA contrast, labelled controls and a reduced-motion option.
- **Privacy:** no API keys in the client, local-first storage, explicit health permissions.
- **Correctness:** unit tests cover calculations, parsing, progression, PRs, units and dedupe.

## 6. Out of scope (v1)

Social feeds, coaching marketplaces, wearable firmware, and medical diagnosis of any kind.
