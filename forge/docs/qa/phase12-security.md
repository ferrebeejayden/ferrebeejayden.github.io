# Phase 12 (1.6.0): security and privacy review

Workstream W8, section 29 of the brief. This review read the code, the Supabase migrations and
the built web bundle, and ran tests. Each part says what was checked, what was found, and what
was fixed. Fixes made by other workstreams' owners are listed at the end.

Method:

- code reading of storage, backup, restore, sync, sharing, exports, rendering and the edge
  functions;
- `npx vitest run` (the new tests are listed in [phase12-w8.md](phase12-w8.md));
- `npm run test:db`: the row-level security tests in `supabase/tests/` run against a real
  PostgreSQL 16 cluster. Result: **323 passed, 0 failed** (00_catalog 15, 10_sync 33,
  20_ai_usage 25, 30_social_profiles_invites 54, 40_social_feed_shares 46,
  50_challenges_blocking_deletion 46, 60_progression_social 104);
- a production web build (`node scripts/build-pwa.mjs --base /forge`), searched for secrets and
  driven in Playwright Chromium with every request recorded.

## 1. Storage on the device

| Where | What | Notes |
|---|---|---|
| SQLite file (native) / IndexedDB `forge` (web) | All app data | Never leaves the device unless the user exports it or turns on sync. |
| IndexedDB `forge-photos` (web), `documents/progress-photos` (native) | Progress photo images | Not in the database file, not synced, not shared. In a backup only when the user turns on "Include progress photos". |
| IndexedDB `forge-snapshots` (web), `documents/restore-snapshot.json` (native) | **New:** the "Undo restore" copy | One copy only (the latest restore), size-checked before it is written. "Delete all data" deletes it. "Keep the restored data" deletes it. |
| localStorage (web) | The in-progress workout mirror and a write journal (crash safety), the time of the last storage-persistence request, the food lookup cache | Same origin only. Cleared with the site's data. |
| localStorage (web) / secure store (native) | Supabase session token, only when the optional backend is configured and the user signs in | Native uses the platform secure store. |

Findings: none new. The undo copy holds the same data as the database, so it is deleted
whenever the user deletes everything.

## 2. Integrity: backup, restore, sync and imports

Before 1.6, a restored or synced row was written after only a type check, so one wrong-typed
value could blank whole screens (AW-1), unsafe links were stored (AW-3) and impossible numbers
were shown (AW-4). Fixed in this phase:

- **Every column of every row is checked** before it is written, for backups and for rows
  pulled by sync (`src/db/repos/backupRules.ts`, used by `applyRowsReport` in
  `src/db/repos/backup.ts`): JSON columns must be the right shape (array or object, no
  `__proto__`, `constructor` or `prototype` keys, at most 32 levels deep); dates and times must
  be well formed; timestamps must be between 1970 and 2100; text has control characters removed
  and is capped; numbers must be within the ranges in `src/core/validation.ts`. A bad value in a
  key column (an id, a weight, reps, calories…) skips the row; a bad optional value is cleared.
  Skipped rows and cleared values are counted and shown before the restore.
- **Stored JSON is read by shape** in every repository (`src/db/jsonShape.ts`), so a bad value
  that is already on a device falls back to a default instead of crashing a screen.
- **A root error boundary** (`src/app/_layout.tsx` → `src/features/app/CrashScreen.tsx`) replaces
  a blank page with: Try again, Reload, Export my data, Undo last restore (when there is one) and
  Report the problem.
- **Impossible numbers are refused at the data layer** (`insert`/`update` in
  `src/db/helpers.ts`), for example negative or 900 kg body weights.
- **Restores never silently overwrite.** The preview says per category what is added, updated,
  kept because this device is newer, skipped as a duplicate, or skipped as damaged. Replace
  everything needs typing REPLACE, saves an undo copy first, and runs in one transaction.
- **Unique-key twins** (one recovery check-in per day, one habit log per day…): before 1.6,
  `INSERT OR REPLACE` silently deleted the local row with the same day. Now the newer one wins
  and the older one is recorded as deleted, like any other row.
- **Device consent** (assistant on, assistant permissions, sync on) is never taken from a file or
  from sync.
- **Shared workouts and plans** (new, `src/features/share/shareCode.ts`) are size-limited,
  decoded without evaluation, cleaned of control and direction-override characters and checked
  by the strict `parseSnapshot` schema. Import always creates new copies.
- **Photos in backups** are checked by their bytes (JPEG, PNG or WebP magic numbers), not by the
  file's claim, and are size-capped. A photo already on the device (or deleted there) is never
  replaced or brought back.
- **CSV exports** prefix text cells that start with `=`, `+`, `-`, `@`, tab or CR with `'`
  (spreadsheet formula injection, AW-15). Forge removes the prefix when it reads its own CSV.

Tests: `tests/restoreMalicious.test.ts` (prototype keys at three levels, wrong types, huge
strings, deep nesting, NaN and Infinity, unknown tables and columns, future versions, duplicate
ids, `javascript:`, `data:`, `vbscript:`, `file:` and `http:` links, control characters,
non-object rows, consent never turned on), `tests/jsonShape.test.ts`, `tests/validation.test.ts`,
`tests/restoreModes.test.ts`, `tests/photoBackup.test.ts`, `tests/shareCode.test.ts`,
`tests/csvInjection.test.ts`, `tests/crossVersion.test.ts`.

## 3. External links and user content

- **Links are sanitised on restore and at render (AW-3).** `video_url` columns must pass
  `safeVideoUrl` (`https:` only, known video hosts, same URL after validation) or they are
  cleared on restore and sync. On the exercise page a stored link that fails the check shows
  "This link isn’t a secure web address, so it can’t be opened" and has no Open button; the
  open handler checks again before calling `Linking.openURL`. On the web, react-native-web opens
  links with `noopener`.
- **Local file references** (`*_uri` columns) must be local (`file:`, `content:`, `ph:`,
  `assets-library:`, `blob:`, `idb:` or an inline image `data:` URI); anything else is cleared.
  A profile picture that points to the internet is dropped when read.
- **Rendering**: no `dangerouslySetInnerHTML`, `innerHTML`, `eval` or `new Function` in `src/`.
  Text is rendered as text. The only `iframe` is the YouTube (no-cookie) or Vimeo player, built
  from a parsed video id (never the stored URL), loaded only after a tap, and sandboxed.
- **Content Security Policy** (web, `index.html`): scripts from the site only, `connect-src`
  limited to the site, Open Food Facts and USDA, `frame-src` limited to the two video players,
  `object-src 'none'`, `form-action 'none'`.

## 4. Accounts, sharing and row-level security

The backend is optional. With no `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` at
build time, `backendConfigured()` is false and Friends, sync and the assistant show "not
configured". Everything else works.

Policies per table (from `supabase/migrations/*.sql`, verified by `npm run test:db`):

| Table | Read | Write | Notes |
|---|---|---|---|
| `sync_rows` | owner | delete own; insert and update revoked, only through `sync_push` (security definer, size and row limits from `private.sync_limits`) | Last-writer-wins in SQL; anon has nothing. |
| `ai_usage` | owner | service role only (edge function) | Counters only, no message content. |
| `profiles` | self, friends, challenge members (`can_see_profile`) | insert, update, delete own; only handle, display name and avatar colour/initials columns are grantable | No email, no body data. |
| `social_settings` | own | update own sharing switches (column grants) | Every sharing switch starts off. |
| `friend_invites` | own | delete own; created by `create_invite` | Codes expire; redeemed by `redeem_invite`. |
| `friendships` | either member | delete own; created by `redeem_invite` | |
| `blocks` | blocker | delete own; created by `block_user` | Blocking removes friendship and hides the blocked user from challenges. |
| `feed_posts` | author, and friends when the author shares that kind | insert own when sharing is on (column grants); delete own | Workout posts carry training facts only (tests check body weight never appears). |
| `feed_kudos` | with the post | insert on friends' posts, never own; delete own | |
| `shared_items` | owner and recipients | delete own; created by `share_item` | Snapshots carry no target weights or history. |
| `shared_item_recipients` | owner and recipient | delete (unshare or dismiss) | |
| `challenges` | owner, members, owner's friends | delete own; created by `create_challenge` | |
| `challenge_members` | members (not blocked) | leave, or owner removes | |
| `progress_profiles` | owner and friends | delete own; written by `post_progress_profile` | Only what the user chose to share; shape-checked by constraints. |
| `progress_weeks` | owner; friends only when both appear on leaderboards | delete own; written by `post_progress_weeks` | |
| `private.*` (`rate_limits`, `sync_limits`) | nobody (RLS on, no policies; schema not usable by anon) | definer functions only | |

All security-definer functions set `search_path` (`''` since the hardening migration), and
`execute` is revoked from `public` and `anon` and granted only where needed.

**Account deletion** (`supabase/functions/delete-account`): needs the caller's token and the body
`{"confirm":"DELETE"}`; the user id comes from the verified token; `delete_user_data` removes sync
rows, AI counters and the profile (which cascades to every social and progression table, including
the 1.5 `progress_*` tables), then the auth user is deleted (which cascades again). Data on the
device is not touched. Covered by `50_challenges_blocking_deletion.test.sql`.

**Sharing without a backend** (new): files and text codes never touch a server. The share
screen says what is included (exercises, sets, reps, rest, notes, custom exercises) and what is
not (target weights, history, anything about the user). Progress photos are never part of a
share.

Findings: none in the policies. One wording note for the Friends owner: `ai_usage`'s read policy
has no `to authenticated` clause; it is harmless (anon's grants are revoked and `auth.uid()` is
null for anon) but could be added for consistency.

## 5. Secrets

- Repository: `git ls-files` has only `forge/.env.example` (empty values). A search of all
  tracked files for private-key blocks, `sk-` / `sk-ant-` keys, JWTs, AWS, GitHub, Slack and
  Google API keys found nothing.
- Client environment variables are all public by design: `EXPO_PUBLIC_SUPABASE_URL`,
  `EXPO_PUBLIC_SUPABASE_ANON_KEY` (row-level security applies), `EXPO_PUBLIC_INVITE_BASE_URL`,
  `EXPO_PUBLIC_SOCIAL_STUB`, and build stamps. AI provider keys are Supabase function secrets.
- Built bundle: see [phase12-w8.md](phase12-w8.md) "Bundle check" for the search of the 1.6
  build (no keys, no Supabase host, no `service_role`).
- Logs: the client logs nothing personal (one `console.warn` names a Home widget id that
  failed). Edge functions do not log request bodies. The crash report masks emails and record
  ids, and is only ever opened as a pre-filled GitHub issue the user reads before posting.

## 6. Backend switched off

- Normal build: no Supabase variables, so no client is created (`supabase()` returns null), sync,
  Friends and the assistant say they are not configured, and the share screen offers file and
  text only. In the Playwright run every request went to the local server (details in
  [phase12-w8.md](phase12-w8.md)).
- `EXPO_PUBLIC_SOCIAL_STUB=1` builds use an in-memory Friends server (`createDemoSocialApi`) for
  screenshots and journeys; nothing is sent anywhere. The flag is read only in
  `src/features/social/api.ts` and `progressionSource.ts`; the release build does not set it.
- External requests that remain are user-initiated: Open Food Facts barcode lookups and USDA
  searches with the user's own key (a barcode or a search term, no personal data), and video
  players after a tap.

## 7. Not fixed here (other owners)

| Item | Owner | Suggestion |
|---|---|---|
| `saveWorkout` writes sets with raw SQL, so the data-layer range check does not cover sets typed in the workout logger. Restore and sync are covered. | Workout logging | Use `NumberField`'s new `plausible="setWeightKg"` / `"reps"` note in the set inputs; consider `impossibleWrite('sets', …)` before saving. |
| Numeric inputs in body, water, sleep and nutrition screens do not show the new soft warning yet. | Health, nutrition | Pass `plausible` (and `toBase` for lb or fl oz) to `NumberField`. |
| Photo screens still say photos are never "included in backups" (`src/app/body/index.tsx:165`, `src/app/body/photo-session.tsx:143,261`, `src/app/body/photos.tsx:5`). True by default; with "Include progress photos" on they are. `PHOTO_PRIVACY_TEXT` is updated. | Body | "…or put in a backup unless you include them". |
| Restoring from the first-run screen merges rows only; photos in the file are mentioned with a pointer to Export & import. | Onboarding | Optional: offer the full restore sheet there. |
| `ai_usage` read policy without `to authenticated`. | Backend | Cosmetic. |
