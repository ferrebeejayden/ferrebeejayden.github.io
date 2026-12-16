# Database

The source of truth is a local SQLite database (`expo-sqlite` on iOS and Android, sql.js
persisted to IndexedDB on web and in tests). The full schema is in `src/db/migrations.ts`.
This page explains its conventions and how the tables fit together.

## Conventions

| Rule | Why |
|---|---|
| Canonical units: kg, cm, ml, kcal, seconds, metres, epoch milliseconds | Units are converted only at the edges (`core/units.ts`), so switching lb/kg never rewrites history |
| Calendar days are local `YYYY-MM-DD` strings from `dayKey()` | A late-night workout belongs to the day the user lived it, not to a UTC date |
| Every user table has `id TEXT`, `created_at`, `updated_at`, `deleted_at` | Uniform sync, backup and soft delete |
| Deletes are soft (`deleted_at`); queries filter with `ALIVE` | Undo, sync propagation, and history that never silently disappears |
| Hard deletes record a row in `tombstones` | So sync can propagate them |
| JSON columns end in `_json` | Small lists (aliases, servings, settings) without join tables |
| Writes go through repositories, which `emit()` the table name | Screens subscribe with `useLive(fn, deps, tables)` and re-query |

## Table groups

**System:** `kv` (small settings and state: active workout draft, rest timer, assistant
conversation, sync cursor), `tombstones`, `sync_state`.

**User and settings:** `profile` and `preferences` (singletons with id `me`), `goals`
(one active, history kept).

**Training**
- `exercises` (978 built-in, `is_builtin = 1`, plus custom ones), `exercise_muscles` (derived
  index, rebuilt from the JSON columns; role `primary`, `secondary` or, for built-ins since 1.6,
  `stabiliser`, which counts 0 for volume: see `docs/training-volume.md`), `exercise_favorites`, `exercise_prefs` (per-user
  overrides: rep range, rest, progression method and step, notes, a video link, hidden).
- `gyms` (with equipment marked "Not available here"), `equipment`, `equipment_settings`
  (seat, pin, handle per exercise × gym).
- `template_folders`, `workout_templates`, `template_exercises`, `template_sets`.
- `programs` (status draft, active, paused or completed; archived separately),
  `program_blocks`, `program_days` (kind `workout`, `rest`, `cardio` or `active_recovery`),
  `scheduled_workouts` (one row per planned day and session, same kinds; status `planned`,
  `completed` or `skipped`; `original_date` when the user moved it). Missed is worked out, not
  stored: a planned workout row in the past with no workout logged. Rest, cardio and active
  recovery rows are never missed.
- `workout_sessions` → `exercise_logs` → `sets`; `personal_records`.

**Nutrition:** `foods` (custom, scanned and used reference foods), `meal_slots`,
`food_entries` (nutrients are snapshotted at log time), `saved_meals` and items, `recipes`
and ingredients, `meal_plans` and items, `grocery_items`, `nutrition_targets` (effective-dated,
optional training/rest day split), `nutrition_checkins`.

**Body and health:** `body_measurements` (weight, body fat, tape measurements; `source` and
`source_id` for imports), `progress_photos` (local file URIs), `sleep_records`,
`hydration_logs`, `activity_days`, `cardio_sessions`, `recovery_checkins`, `supplements` and
logs, `habits` and logs.

**Progression (1.4):** `achievements` (one row per earned achievement: `earned_on`, `earned_at`,
optional `detail`, `seen_at`, `pinned_at`). Levels, XP, attributes and mastery are not stored:
they are computed from the tables above every time (see `13-PROGRESSION.md`), so editing or
deleting a workout changes them and nothing can be banked twice. The levels already shown are
kept in `kv` (`progression.seen`) so a level-up is celebrated once.

**AI (reserved):** `ai_conversations`, `ai_messages`. The current assistant keeps its single
conversation in `kv` (`assistant.conversation`) so it is never synced.

## History integrity

- A finished workout copies exercise names, load type, rep range and equipment settings into
  `exercise_logs`. Editing or deleting a template or exercise later never changes history.
- Food entries copy their nutrients when logged. Editing a food or recipe changes future
  logs only.
- Nutrition targets are effective-dated rows. Past days are judged against the targets in force
  on that day.
- Imported rows (Apple Health, Health Connect, Strong, Hevy) carry their source. Re-importing
  is idempotent, and rows the user deleted are not brought back.

## Migrations

`MIGRATIONS` is an ordered, append-only list. `PRAGMA user_version` records the applied
version and each migration runs in a transaction. Never edit a released migration; add a new
one. Built-in data (exercise library, reference foods) is seeded by version keys in `kv`, so
library updates upsert built-in rows without touching user data.

Version 7 (health) is additive only: `hydration_logs.source` (default `'manual'`) and
`source_id`, `sleep_records.is_nap` (0/1; naps are kept out of nightly totals and readiness),
and weigh-ins the assistant logged before v7 (notes "Logged via assistant") are relabelled
`source = 'assistant'`. Health and body rows use one source vocabulary: `manual`, `assistant`,
`file` (CSV import), `apple_health`, `health_connect`. Only the two device sources are
read-only in the app; when several sources cover a day, the user's source priority picks one
(assistant entries rank with manual ones).

Version 8 (personalization, 1.2.0) is additive only. Every column is new and either nullable
or has a default, so data saved by 1.1 reads the same and 1.1 still opens a database that has
been through v8 (it ignores the extra columns):

| Table | New columns | Used for |
|---|---|---|
| `preferences` | `custom_accent` | Custom accent colour (Appearance) |
| `profile` | `secondary_goals_json` (`'[]'`), `training_prefs_json` (`'{}'`), `current_sessions_per_week` | Up to two extra goals; style, experience, sets, reps, days, equipment, priority muscles; training done now (vs planned days) for maintenance |
| `goals` | `target_date`, `rate_pct_per_week`, `maintenance_override_kcal` | Target date and pace; the user's own maintenance number |
| `workout_templates` | `favorite` (0), `defaults_json` (`'{}'`), `source_id`, `variant_group`, `variant_label` | Favourites; workout-wide defaults; which premade workout it was copied from; A/B variations |
| `template_exercises` | `target_rpe`, `tempo`, `unilateral`, `slot`, `equipment_id` | Builder targets, movement slot for like-for-like swaps, chosen machine |
| `template_sets` | `rep_min`, `rep_max`, `target_rpe` | Per-set rep ranges and effort (`target_rir` already existed) |
| `programs` | `schedule_mode` (`'calendar'`), `source_id`, `meta_json` (`'{}'`) | Fixed weekdays or rotation; premade origin; split, days, level, equipment, focus |

Existing rows get the defaults: no favourites, no variations, every training plan on fixed
weekdays, no maintenance override. Home's widget layout (stored as JSON in preferences) is
merged on read, so a saved 1.1 layout keeps its order and visibility and the new widgets are
added at the end (only Goal progress visible). Workout history tables are not touched.
`tests/personalization.test.ts` upgrades a v7 database to v8 and checks the round trips;
`tests/migrationsAdditive.test.ts` checks that no migration renames or drops anything.

Version 9 (appearance, profile picture and maintenance method, 1.3.0) adds nullable columns
only, so 1.2 opens a database that has been through v9 and ignores them:

| Table | New columns | Used for |
|---|---|---|
| `preferences` | `appearance_json` | The look: preset or custom colours, corners, borders, density, text size, motion, navigation, widget and icon style |
| `profile` | `avatar_json` | Profile picture: initials and colour, a photo (a data URL on the web, a file in the app folder on phones), a custom avatar (`figure`: option ids, from 1.4) or none. See `15-AVATAR.md` |
| `profile` | `tdee_method`, `standard_activity`, `training_intensity` | Standard (multiplier) or detailed maintenance method, the chosen activity level, and training effort |

The same step keeps existing settings looking as they did (`src/db/legacy.ts`): Light, True
Black and Match device keep their lime accent, Match device keeps Forge Original for dark, and
a Home layout identical to a past default moves to the 1.3 default (any other layout is kept).
`updated_at` is not touched, so a newer copy elsewhere still wins a sync. Saved nutrition
targets are never changed; the app compares them with the new calculation and asks. Restoring
a 1.2 backup applies the same rules. `tests/appearance.test.ts` upgrades a real v8 database to
v9; `tests/safeMigrate.test.ts` covers opening data saved by a newer version.

Version 10 (progression, 1.4.0) adds one table and nullable columns only, so 1.3 opens a
database that has been through v10 and ignores them:

| Table | New columns | Used for |
|---|---|---|
| `achievements` (new, synced, in backups) | `id`, `earned_on`, `earned_at`, `detail`, `seen_at`, `pinned_at` | The permanent collection; pinned ones show on Home and to friends who may see them |
| `preferences` | `progression_json` | Progression switches (levels, attributes, mastery, achievements, level-up animations, games while resting, progression with friends), status window style, avatar on the status window, recovery breaks |
| `exercise_prefs` | `video_url` | A video link the user attached to an exercise |
| `equipment` | `video_url` | A video link for one machine at one gym |

The same step moves a Home that is still exactly the 1.3 default to the 1.4 default (status
window first, then steps, sleep, water and weight; `V10_DEFAULT_HOME`). Any other layout is
kept as it is, and the new widgets are added hidden. Restoring a 1.3 backup applies the same
rule. Achievements that existing history already meets are stored as seen on first launch, and
the current levels are stored as seen, so an upgrade shows no burst of celebrations.
`tests/progressionMigration.test.ts` upgrades a v9 database to v10.

Version 11 (training, 1.5.0) adds nullable columns only, so 1.4 opens a database that has been
through v11 and ignores them:

| Table | New columns | Used for |
|---|---|---|
| `exercise_prefs` | `hidden` | Exercises the user hid: left out of search, pickers, substitutes, plan suggestions and the builder's movement suggestions. History, records and ranks are untouched, and the exercise page can unhide it |
| `gyms` | `unavailable_json` | Equipment marked "Not available here" at that gym: left out of pickers, substitutes and the coach's swaps for that gym |
| `scheduled_workouts` | `original_date` | The day the plan put a row on before the user moved it. Moved rows show as rescheduled and survive edits to the plan (1.4 rebuilt every planned row from today when an active plan was saved) |
| `programs` | `archived_at` | Archived plans: out of the plans list (shown in a collapsed group) but kept with their history |
| `preferences` | `training_json` | Training tab settings, such as the lifts shown under Strength progress |

Other 1.5 data needs no new column: the plan builder's answers (muscles to prioritise or
emphasise, muscles lagging, exercises to avoid, low-volume or higher-volume training, cardio and
mobility extras) are new keys in `profile.training_prefs_json`; the single switch for game
features is a key in `preferences.progression_json` that remembers the separate switches; the
app tour's state is `kv` `tutorial.v1`; a rotation plan's "wait for the next workout" setting is
in `programs.meta_json`. Existing users are marked as having seen the tour, so an update never
starts it. `tests/trainingMigration.test.ts` upgrades a v10 database to v11, checks it is
idempotent, and that 1.4 and 1.5 backups restore.

Version 12 (1.6.0) adds six synced tables and nullable columns. 1.5 opens a database that has
been through v12 and ignores all of it.

| Table | Used for |
|---|---|
| `goal_history` | Step, sleep and water goals over time (`metric`, `value`, `effective_from`). A past day is judged against the goal in force then, so changing a goal never rewrites earlier days (experience, streaks, adherence). Each current goal is seeded from `0000-01-01` with `updated_at` 0. `updatePreferences` records every later change from that day on (`src/db/repos/goalHistory.ts`) |
| `routine_blocks` | Reusable warm-up routines, cool-downs and exercise combinations |
| `bookmarks` | Favorites and collections of built-in content (premade plans and sessions), which has no row of its own |
| `nutrition_days` | A day's logging state (`complete`, `incomplete`, `fasting`); the id is the date. The adaptive estimate counts complete days only |
| `food_prices` | Prices the user entered per package (never fetched) |
| `pantry_items` | Food the user already has, taken off grocery lists |

New columns:

- `profile.current_activity_json`: current training, kept apart from planned training.
- No new column for reminders: `preferences.notifications_json` gains two keys, `readiness_checkin` (`{ enabled, time }`) and `backup` (`{ enabled, everyWeeks, weekday, time }`), both off by default. Older versions keep and ignore them.
- No new column for mobility either: stretching, yoga and mobility sessions are `cardio_sessions` rows with those activities, kept out of cardio lists, totals, calories and endurance progression. An Apple Health export import writes `source = 'apple_health'` rows whose `source_id` starts with `ahx:` (sleep uses the iPhone sync's `sleep:<day>` ids).
- `preferences`:
  - `nutrition_json`: mode, display and a bounded auto-adjust that is off unless turned on;
  - `water_containers_json`: the water quick-add buttons, `[{ id, name, ml }]` (up to 8; NULL means the default glass and bottle);
  - `health_visible_json`: what the Health tab shows, `{ order: [...], hidden: [...], readinessHoldsProgression }` (independent of Home; `readinessHoldsProgression` is off unless the user turns it on);
  - `time_format`: `'12h'`, `'24h'`, or NULL to follow the device;
  - `measurement_kinds_json`: the user's own measurements, `[{ id, name, unit, unitLabel, sided, archived }]`; readings are `body_measurements` rows with `kind = 'custom:<id>'`, and removing a kind archives it and keeps its readings;
  - `meal_planner_json`.
- `nutrition_targets`:
  - `weekday`;
  - `basis_json`: how each macro was entered (g, g/kg, g/lb or %);
  - `extras_json`: optional sodium, sugar and micronutrient targets.
- `nutrition_checkins`: `answers_json` and `details_json`.
- `recipes`: `category`, `favorite` and `photo_uri`.
- `saved_meals.favorite`.
- `meal_plans.prefs_json`.
- `grocery_items`: `package_json` and `pantry_qty`.
- `scheduled_workouts.gym_id` and `program_days.gym_id`: where a workout happens, and so its equipment.
- `workout_templates.warmup_block_id`.

`tests/migrationV12.test.ts` upgrades a v11 database to v12 and checks four things:

- it is idempotent;
- nothing saved changes, including `updated_at`;
- goals apply from the day they change;
- the new tables are in backups and sync, and a 1.5 backup still restores.

## Backup, export and sync

- **JSON backup** (`db/repos/backup.ts`): every portable table, including soft-deleted rows
  and tombstones, built-in exercises excluded. Progress photos are added only when the user
  turns on "Include progress photos" (base64 images in a `photos` array).
- **Restore** always shows a preview first (`previewRestore`): per category, how many items
  are new, updated, kept because this device's copy is the same or newer, already here under
  another id (skipped as duplicates), deleted in the file, or damaged (skipped).
  - **Merge** (default) adds new items and updates older ones by last-writer-wins on
    `updated_at`; nothing else on the device is removed. The user can pick categories.
  - **Replace everything** removes the portable data, then writes the file, in one
    transaction. It needs the word REPLACE typed, and it never runs without a saved copy.
  - Before either mode, the current data is saved as one JSON copy (IndexedDB on web, a file
    in the app's documents on native; `features/settings/restoreSafety.ts`) after a space
    check. "Undo restore" puts that copy back with the same replace path; it is kept until the
    next restore or "Delete all data".
  - Every column of every row is checked (`db/repos/backupRules.ts`): type, length, range,
    JSON shape, links (https only). A bad row is counted as damaged and skipped; the rest
    restores. Device consent settings, the assistant and sync settings, are never taken from
    a file.
- **CSV:** workouts (Strong-style columns), food log, body measurements. Cells that a
  spreadsheet would run as a formula are prefixed with `'` (and the prefix is removed on
  import).
- **Progress photos (ZIP):** the images plus `photos.json` and `photos.csv` (date, pose,
  weight, notes). Never synced or shared.
- **Import:** Forge backup; Strong and Hevy CSV (exercise names matched to the library, unknown
  ones created as custom exercises, deterministic session ids prevent duplicates).
- **Cloud sync** (`services/sync.ts`, `supabase/migrations/*_sync.sql`): one Postgres row per
  local row (`sync_rows`, JSON payload) with row-level security. Writes go only through
  `sync_push`, which applies last-writer-wins and assigns a server sequence used as the pull
  cursor. Progress photos and assistant conversations are not synced.
- **Progress photos on web** are Blobs in a separate IndexedDB database (`forge-photos`); the
  `progress_photos.uri` holds `idb:<key>`. Older rows that stored a base64 `data:` URI are
  moved there the first time the Body or Photos screen opens: the blob is written and read
  back before the row is updated (conditionally), so a failure leaves the row as it was.
  Deleting a photo deletes its blob; "Delete all data" clears the store.
- The `profile` and `preferences` singletons are created with `updated_at = 0`, so defaults
  on a new device never win against a restored or synced copy.
