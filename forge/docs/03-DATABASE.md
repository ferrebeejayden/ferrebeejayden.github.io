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
- `exercises` (962 built-in, `is_builtin = 1`, plus custom ones), `exercise_muscles` (derived
  index, rebuilt from the JSON columns), `exercise_favorites`, `exercise_prefs` (per-user
  overrides: rep range, rest, notes).
- `gyms`, `equipment`, `equipment_settings` (seat, pin, handle per exercise × gym).
- `template_folders`, `workout_templates`, `template_exercises`, `template_sets`.
- `programs`, `program_blocks`, `program_days`, `scheduled_workouts` (kind `workout` or
  `rest`; status `planned`, `completed`, `skipped`, `missed`).
- `workout_sessions` → `exercise_logs` → `sets`; `personal_records`.

**Nutrition:** `foods` (custom, scanned and used reference foods), `meal_slots`,
`food_entries` (nutrients are snapshotted at log time), `saved_meals` and items, `recipes`
and ingredients, `meal_plans` and items, `grocery_items`, `nutrition_targets` (effective-dated,
optional training/rest day split), `nutrition_checkins`.

**Body and health:** `body_measurements` (weight, body fat, tape measurements; `source` and
`source_id` for imports), `progress_photos` (local file URIs), `sleep_records`,
`hydration_logs`, `activity_days`, `cardio_sessions`, `recovery_checkins`, `supplements` and
logs, `habits` and logs.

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

## Backup, export and sync

- **JSON backup** (`db/repos/backup.ts`): every portable table, including soft-deleted rows
  and tombstones, built-in exercises excluded. Restore merges by last-writer-wins on
  `updated_at`, so restoring an old backup never overwrites newer edits.
- **CSV:** workouts (Strong-style columns), food log, body measurements.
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
