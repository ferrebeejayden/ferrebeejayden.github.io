# Phase 12 (1.6.0): security findings and fixes

## Fixed

| Finding | Fix | Tests |
|---|---|---|
| A restored or synced row was only type-checked; one bad value could blank screens. | Every column checked before writing (`src/db/repos/backupRules.ts`): JSON shape, no `__proto__`/`constructor`/`prototype`, depth ≤ 32, dates, timestamps 1970–2100, text length and control characters, number ranges. Bad key value skips the row; bad optional value is cleared. | `restoreMalicious` |
| Stored JSON parsed without a shape check could crash a screen. | Read by shape everywhere (`src/db/jsonShape.ts`), default on mismatch. | `jsonShape` |
| A render error showed a blank page. | Root error boundary (`src/app/_layout.tsx`, `src/features/app/CrashScreen.tsx`): Try again, Reload, Export my data, Undo last restore, Report. | `errorBoundary` |
| `javascript:`, `data:`, `http:` links could be stored and opened. | `safeVideoUrl` (https, known hosts) on restore, sync and render; no Open button for a bad link. | `restoreMalicious` |
| Impossible values (900 kg body weight) were accepted. | Ranges in `src/core/validation.ts`; refused in `insert`/`update` (`src/db/helpers.ts`). | `validation` |
| Restore could overwrite without asking; unique-key twins were replaced by `INSERT OR REPLACE`. | Preview first; Merge (newer wins) or Replace (type REPLACE, one transaction); undo copy saved first; twins resolved by newer-wins. | `restoreModes` |
| A file could turn on the assistant or sync. | Device consent never read from a file or sync. | `restoreMalicious` |
| CSV cells starting `=`, `+`, `-`, `@` ran as formulas. | Prefixed with `'`; removed again on import. | `csvInjection` |
| Photos in backups trusted the file's type. | Checked by magic bytes and size; existing or deleted photos never replaced. | `photoBackup` |
| Shared codes (new) are untrusted input. | Size cap, no evaluation, control and direction characters removed, strict `parseSnapshot`, always imported as new copies. | `shareCode` |

## Checked, no finding

- Secrets: no keys in tracked files (only an empty `.env.example`) or in the built bundle. Client variables are public by design (Supabase URL and anon key, invite URL, stub flag).
- Row-level security: `npm run test:db` 323 passed, 0 failed. Definer functions set `search_path` and revoke `execute` from `public`/`anon`.
- Account deletion needs the caller's token and `{"confirm":"DELETE"}`; cascades to every social and progression table.
- No `dangerouslySetInnerHTML`, `innerHTML` or `eval`. Video iframe built from a parsed id, after a tap, sandboxed. CSP limits scripts, connections and frames.
- Backend off: Friends, sync and assistant say "not configured"; sharing works by file and text. Playwright run: 0 external requests.
- No analytics or ad SDKs. Logs hold nothing personal; crash reports mask emails and ids and are posted only by the user.

## Open (other owners)

| Item | Suggestion |
|---|---|
| Sets saved by `saveWorkout` (raw SQL) skip the data-layer range check. | `impossibleWrite('sets', …)` before saving; `plausible` on set inputs. |
| Body, water, sleep and nutrition inputs don't show the soft warning yet. | Pass `plausible` (and `toBase`) to `NumberField`. |
| Photo screens say photos are never in backups (`src/app/body/index.tsx:165`, `photo-session.tsx:143,261`, `photos.tsx:5`). | "…unless you include them". |
| `ai_usage` read policy lacks `to authenticated`. | Cosmetic. |
