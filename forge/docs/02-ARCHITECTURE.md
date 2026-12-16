# Architecture

## 1. Stack evaluation

| Concern | Brief's preference | Decision | Why |
| --- | --- | --- | --- |
| Framework | React Native + Expo | **Expo SDK 58 / RN 0.88 / React 19.3**, development builds | Latest SDK. Development builds are required anyway for HealthKit, Health Connect, Live Activities and the camera. |
| Language | TypeScript | **TypeScript 6, `strict`** | Kept as preferred. |
| Navigation | Expo Router | **Expo Router 58** (file routes in `src/app`) | Kept. JS `Tabs` with a custom tab bar, so the bottom bar matches the design on iOS, Android and web. |
| Local DB | SQLite | **expo-sqlite synchronous API** behind a small `Db` interface | See §3. Sync queries mean no loading spinners and no interleaved transactions. |
| ORM | — | **None.** Hand-written SQL, typed row mappers and versioned migrations | Works on any driver (expo-sqlite, sql.js), has no codegen step, and migrations stay explicit and testable. |
| Cloud | Supabase + Postgres | **Supabase** (optional) | Postgres schema mirrors SQLite, with RLS per `user_id`. Last-write-wins sync with tombstones. |
| State | — | **zustand** for the active workout and timer; a **table-version bus** for DB-backed views | The active workout is a hot, frequently mutated document. Everything else reads straight from SQLite. |
| Validation | — | **zod** at the edges (imports, backups, AI actions, network responses) | Internal code is already typed. |
| Charts | "appropriate library" | **Custom `react-native-svg` charts** | Line, bar, ring and heat-map charts fit in about 400 lines, weigh about 0 kB extra, theme consistently and run on web. Skia-based libraries add about 6 MB and complicate the web build. |
| Notifications | "appropriate library" | **expo-notifications** | Local scheduling for the rest timer and reminders. Android uses an ongoing notification. |
| Live Activity | — | **expo-widgets** (`createLiveActivity`) | First-party in SDK 58. Lock Screen and Dynamic Island countdown on iOS 16.2 and later. |
| Health | HealthKit / Health Connect | **`HealthProvider` interface.** Native adapters are loaded only from `.ios.ts` / `.android.ts` files | Keeps web and tests free of native modules. See [`07-INTEGRATIONS.md`](07-INTEGRATIONS.md) for the packages and entitlements. |
| AI backend | Secure backend | **Supabase Edge Function `ai-proxy`** | Provider keys stay server-side. The function checks the user's JWT, enforces quotas and supports Anthropic and OpenAI. |
| Tests | — | **Vitest** for domain logic and the DB layer (sql.js in Node) | Fast, no React Native transform needed. Domain code has no React Native imports, so the same logic runs in tests, on web and on device. |

## 2. Layering

```
src/
  app/            Expo Router screens (UI only: compose hooks + components)
  ui/             Design system: theme tokens, primitives, charts, muscle map
  features/       Feature UI modules (workout logger, food search, …) used by screens
  state/          zustand stores (active workout, rest timer) + persistence
  hooks/          React glue (useLive queries, useSettings, useUnits, …)
  services/       Side-effects: notifications, haptics, files, health, food APIs, AI, sync
  db/             Driver interface + adapters, migrations, change bus, repositories, seeding
  core/           Pure TypeScript domain logic (no React, no RN) — 100 % unit-testable
  data/           Bundled datasets (exercise library generator, USDA foods decoder)
supabase/         Postgres migrations (RLS) + Edge Functions (ai-proxy)
tests/            Vitest suites
docs/             This documentation
```

Dependencies only point down: `app → features → hooks/state/services → db → core`.
`core` imports nothing outside itself.

## 3. Data layer

### Driver
```ts
interface Db {
  run(sql: string, params?: Param[]): { changes: number };
  all<T>(sql: string, params?: Param[]): T[];
  get<T>(sql: string, params?: Param[]): T | undefined;
  exec(sql: string): void;
  tx<T>(fn: () => T): T;
}
```
- **Native:** `openDatabaseSync('forge.db')` with WAL and `foreign_keys=ON`. The queries are small and indexed and run over JSI, so synchronous calls cost microseconds to a few milliseconds. This lets screens render real data on the first frame.
- **Web and tests:** sql.js, compiled SQLite. On web the database lives in memory and is saved to IndexedDB within ~150 ms of a write (at most 1 s) and immediately on hide/close, as atomic transactions of the changed 64 KiB chunks. Only one tab writes (Web Locks + fencing), and migrations take a safety copy first. Details: [`09-DEPLOYMENT.md`](09-DEPLOYMENT.md). The same migrations run everywhere.

### Migrations
`db/migrations.ts` holds an ordered list of `{ version, up(db) }`. `PRAGMA user_version`
tracks what has been applied, and every migration runs inside a transaction. Seeding
(the exercise library and reference foods) is versioned separately. Built-in rows are
upserted by stable id and never touch user rows.

### Reactivity
Each repository write calls `bus.emit(['sets', 'exercise_logs'])`. `useLive(fn, deps, tables)`
subscribes to those table names through `useSyncExternalStore` and re-runs `fn` when one of
them changes. That gives live UI without a query cache.

### History integrity
- Exercise logs snapshot `exercise_name`, `load_type`, `equipment` settings and targets.
- Food entries snapshot their nutrients and serving. Editing a food or exercise definition never rewrites history.
- Templates are copied into a session when it starts. Editing a template later leaves past sessions alone.

### Identity and sync metadata
Every user-owned table has `id TEXT PRIMARY KEY` (UUID v4), `created_at`, `updated_at` and
`deleted_at` (a tombstone). Deletes are soft deletes whenever sync matters. Built-in rows
(`is_builtin=1`) are never synced.

## 4. Active workout and rest timer

- `state/workout.ts` is a zustand store holding the `WorkoutDraft`: exercises, sets, superset groups, gym, notes, `startedAt` and an undo stack. Every mutation is followed by a synchronous write of the draft JSON to `kv('active_workout')`. A crash or kill loses at most the keystroke in progress.
- When the workout is finished, one transaction writes `workout_sessions`, `exercise_logs` and `sets`. It also detects PRs and updates `equipment_settings` with the latest per-gym settings. Then the draft is cleared.
- `state/timer.ts` stores `{ endsAt, duration, pausedRemaining }` and nothing else. The display computes `endsAt - Date.now()` on each animation tick. A timer built this way cannot drift and survives backgrounding. Starting or adjusting the timer reschedules the end notification and updates the Live Activity.

## 5. Domain modules (`src/core`)

| Module | Responsibility |
| --- | --- |
| `units` | kg/lb, cm/in, m/mi/km, ml/oz/L, rounding to plate increments, formatting |
| `dates` | Local-date keys, week math, ranges, streaks |
| `training/load` | Effective load per load type, volume, hard-set classification |
| `training/e1rm` | Epley, Brzycki and RIR-adjusted e1RM (reps + RIR) |
| `training/progression` | Double, linear, percentage and manual suggestions with reasoning |
| `training/prs` | PR detection against prior bests |
| `training/previous` | Aligning previous sets to current sets by type and position |
| `training/rest` | Rule-based rest recommendations |
| `training/stats` | Streaks, consistency, frequency, days since a muscle was trained, plateaus |
| `training/contribution` | How much a set counts per muscle: direct 1, secondary ½, stabiliser and warm-up 0 (one model for every volume figure; see `docs/training-volume.md`) |
| `training/planGenerator` | Generated plans: split, exercises, sets and order within a time and set budget; coverage minimums and priority muscles checked against the same plan without them; plain reasons for every trade-off |
| `training/planResolve` | Plan figures and exercise choice: weekly sets per area (direct, from other lifts, estimated total), session minutes, the exercises that fit the equipment |
| `nutrition/energy` | BMR (Mifflin-St Jeor, Katch-McArdle), NEAT factors, step and exercise energy |
| `nutrition/targets` | Goal calories with safety limits, macros, training- and rest-day split |
| `nutrition/adaptive` | Trend weight (EWMA), energy-balance TDEE, confidence, weekly check-in |
| `nutrition/foodSearch` | Ranking over the 7k-food reference set |
| `health/readiness` | Readiness score and recommendation with reasons |
| `health/dedupe` | Collapsing samples from several sources by priority |
| `ai/parser` | Deterministic natural-language set parser (offline) |
| `io/*` | CSV and JSON export, Strong/Hevy CSV import, backup schema |

## 6. Security and privacy

- There are no secrets in the bundle. The Supabase anon key is public by design and protected by RLS. AI keys live only in Edge Function secrets.
- The auth session token is kept in `expo-secure-store`.
- Progress photos are copied into the app's private document directory and are never written to the camera roll.
- Health permissions are requested per category. The app explains how each one is used and lets the user revoke it from Profile → Data & privacy.
- AI context is built only from the categories the user has enabled, and the user can see which data was sent.

## 7. Error handling

- DB writes go through repository functions that validate inputs (zod for external data) and run in transactions.
- The root error boundary (`ErrorBoundary` in `app/_layout.tsx`, screen in `features/app/CrashScreen.tsx`) offers Try again, Reload, Export my data, Undo last restore (when there is one) and Report the problem, so data is never trapped. The report text has emails and ids removed and is only sent if the user opens the GitHub issue themselves. The active workout is saved as it changes (`state/workout.ts`), so a crash or reload does not lose it.
- Stored JSON is read by shape (`db/jsonShape.ts`): a malformed value falls back to its default instead of crashing a screen.
- Network services return `Result` objects and never throw into the UI. Offline is a normal state.
