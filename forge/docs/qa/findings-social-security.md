# Findings: Friends & social, database security and security audit (workstream G)

Scope: the optional Friends feature (new), the Supabase schema and edge functions, sync,
backup/restore, account deletion, and a security review of the web build. Owner setup and
free-tier limits are in [`docs/10-FRIENDS-AND-BACKEND.md`](../10-FRIENDS-AND-BACKEND.md).

Nothing here needs a paid service. Without an account (or without a Supabase project at all)
the app works as before: Friends, sync and the assistant say "not configured" or ask you to
sign in, and everything else works offline.

## Part 1: Friends & social

What was built (none of it existed before):

- Email one-time-code sign-in, shared by Friends and Backup & sync (`features/account/EmailSignIn.tsx`).
- A public profile with a handle, display name, avatar colour and initials.
- Invite links (`https://ferrebeejayden.github.io/forge/invite/<code>`, route `/invite/[code]`)
  and invite codes typed into Friends. Codes expire after 1 to 30 days and allow 1 to 10 uses.
  You can accept, decline, revoke an invite, remove a friend, and block or unblock someone.
- Share a template or program: "Share with friends" in the template options and on the
  program screen. The friend previews a snapshot and imports a copy. Built-in exercises travel
  by id. Custom exercises carry their definition and are deduped on import. Importing only
  inserts rows, so history and existing templates are never changed.
- A friends-only feed. Workout summaries and PRs are posted by hand or automatically (opt-in).
  You can give kudos and delete your own posts.
- Challenges (most workouts, sets or volume): create, join, leave and delete. The leaderboard
  is computed only from workouts people posted.
- Privacy: every switch starts off; there are separate switches for workouts, PRs, automatic
  posting and challenges; you can delete posts and shares; "Leave Friends" deletes everything.
- All network access for Friends goes through `src/features/social/api.ts` (the stub seam is
  documented in its header and in 10-FRIENDS-AND-BACKEND.md).

| # | Issue found | Severity | Fix | Status |
|---|---|---|---|---|
| 1 | There were no social features: no accounts beyond sync, no friends, sharing, feed or challenges. | high | Built the feature set above: 6 new screens under `src/app/social/`, plus `/invite/[code]`, `features/social/*` and migration `20261203000200_social.sql`. | fixed |
| 2 | Health data could leak through social. | high | It cannot be represented: `feed_posts` has typed columns only (no body weight, nutrition, photo or health column) and `exercises` is a checked JSON shape (`name`, `sets`, `reps`). Bodyweight-based PR kinds are never posted. Tests 40_* and `tests/social.test.ts` check this. | fixed |
| 3 | When a session's PRs were recomputed (after an edit), the old `personal_records` rows were deleted without tombstones, so other synced devices kept them and showed duplicates. | med | `computeSessionPrs` now tombstones the replaced rows (2 lines in B's `sessions.ts`). | fixed |
| 4 | A PR post's identity changed when PRs were recomputed, so auto-posting would post the same PR twice. | med | Stable `prSourceId` (session id plus a hash of exercise, kind and weight). There is also a server unique key per author, kind and source. | fixed |
| 5 | Auto-posting could act on cached settings from a different account after an account switch, and could post old workouts. | med | Auto-posting requires the cached user to match the signed-in user and refreshes settings every 12 h. It only posts workouts finished after the switch was turned on (newest 50 per pass). It does nothing until Friends has been opened once. | fixed |
| 6 | Imports must never modify history or existing templates. | high | Import only inserts; it never edits an existing row. Each shared exercise is matched to the same built-in (by id), then to one of my custom exercises with the same name and equipment, then to a built-in with the same name. Only if none matches is a new custom exercise created. Tested. | fixed |
| 7 | Snapshots from the network are untrusted. | med | Validated with zod (`parseSnapshot`): sizes and counts are bounded and unknown keys dropped. The server also checks the shape and caps snapshots at 256 KB. | fixed |
| 8 | The seeded demo snapshot failed validation (missing `builtin` flag), found by e2e. | low | Fixed the demo and added a regression test. | fixed |
| 9 | Kudos chip was 36 px tall (below 44 px). | low | `minHeight: 44`. | fixed |
| 10 | The join-consent button label "Turn on and join" was cut off at phone width. | low | Shortened to "Turn on". The title explains the rest. | fixed |
| 11 | Text inputs had no accessible names (handle, display name, initials, invite code, challenge name, email, code). | low | Added `accessibilityLabel`s. | fixed |
| 12 | Volume numbers used the device locale's separators inconsistently with the rest of the app. | low | `volumeText` with a fixed format and a unit per preference. | fixed |
| 13 | `SwitchRow` (shared UI kit, `src/ui/inputs.tsx`) renders a 40×20 px switch on web. The row is 56 px tall, but only the switch is tappable. | low | Not changed: shared component outside this area. Suggested fix: make the whole row a `Pressable` with `accessibilityRole="switch"`. | verified in the mobile UI review: the whole 56 pt row is the switch on web (see nutrition #26) |
| 14 | `Segmented` (shared UI kit) tabs are 38 px tall on Pixel 7 emulation. | low | Not changed: shared component. Suggested `minHeight: 44` for size `md`. | fixed in the mobile UI review: segments are full-height 44 pt (46 pt for `md`) targets and size to their labels on narrow phones |
| 15 | On native builds an invite link opens the website, not the app. | low | Native users type the code in Friends → "Invite code" (12 characters, dashes optional). | partial: universal/app links need native config (A) and a store build |
| 16 | The Friends screens loaded once and did not refresh when you came back from another screen (new posts, joined challenges and changed settings stayed stale). | low | `useResult` reloads when its screen regains focus. | fixed |

## Part 2: Database (real PostgreSQL RLS harness)

`npm run test:db` runs `supabase/tests/run.mjs`. It starts a throwaway PostgreSQL 16 cluster,
loads Supabase stand-ins (`auth.uid()`, `auth.jwt()`, roles, default grants), applies every
migration in order, and runs 6 SQL test files as anon, alice, bob, carol, an anonymous user
and the service role. It reports 219 assertions. These problems were found in the existing
migrations; they are fixed by a new migration (`20261203000100_hardening.sql`) and no applied
migration was edited.

| # | Issue found | Severity | Fix | Status |
|---|---|---|---|---|
| D1 | AI cost was unbounded. The limit was per user only, and anonymous sign-ins are free (30/hour per IP), so anyone with the site URL could multiply the per-user quota against the owner's paid AI key. | high | `ai_quota_hit`: a per-user limit plus a project-wide daily cap (`AI_GLOBAL_DAILY_LIMIT`, default 2000), counted under an advisory lock. Anonymous users get a lower limit (`AI_ANON_DAILY_LIMIT`, 50) and can be refused entirely (`AI_ALLOW_ANONYMOUS=false`). Refused calls are not counted. | fixed |
| D2 | `sync_push` failed the whole batch when one row appeared twice ("ON CONFLICT … cannot affect row a second time"). That happens when a row and its tombstone are in the same push, and that device could then never sync again. | high | The server keeps the latest copy of each key (`distinct on`); the client also dedupes before pushing. | fixed |
| D3 | A device clock set in the future (or a crafted client) won every later last-writer-wins conflict for that row, forever. | med | The server caps `updated_at` at server time + 5 min. Pulled rows are capped the same way on the client. `server_time_ms()` lets the app warn about a clock that is more than 2 minutes off. | fixed |
| D4 | There was no per-account storage limit, so one account (or a buggy client) could fill the free-tier database for everyone. | med | `private.sync_limits`: 50 MB of JSON, 300,000 rows and 64 KiB per row per account (the owner can raise these). Error 53400 is shown as "Your cloud storage is full. Your data is safe on this device." | fixed |
| D5 | Malformed sync rows (non-numeric time, non-object data, empty ids, bad table names) gave raw cast errors or stored junk. | low | Every row is validated, with a clear error. | fixed |
| D6 | SECURITY DEFINER functions used `search_path = public`. | low | `search_path = ''` with fully qualified names; a catalog test enforces it for every definer function. | fixed |
| D7 | Supabase's default grants gave `anon` every privilege, and `authenticated` TRUNCATE/TRIGGER/REFERENCES, on `ai_usage` and `sync_rows`, plus use of the sequence. RLS does not cover TRUNCATE. The Data API doesn't expose TRUNCATE, so this was defence in depth. | low | Revoked. Catalog tests check that RLS is on for every table, that no view bypasses RLS, and that anon can execute nothing. | fixed |
| D8 | (New code) Social RLS: blocked users, non-friends, anonymous users and signed-out visitors must see nothing; invite codes must not be guessable or enumerable; leaving must remove data. | high | All helpers are in the unexposed schema `private`. Invite codes are 12 characters from a 31-letter alphabet (~8×10^17), and lookups are limited to 30/hour. Unknown, expired, used-up and blocked codes look the same. Blocking ends the friendship, withdraws shares and kudos, and removes challenge links. 146 assertions in tests 30–50. | fixed |
| D9 | (New code) Spam/abuse limits on social writes. | med | Per-user daily limits: posts 60, kudos 300, invites 20, shares 30, challenges 10. | fixed |

## Part 3: Security audit

| # | Issue found | Severity | Fix | Status |
|---|---|---|---|---|
| S1 | **Backup/restore:** A crafted backup or synced row could switch on this device's consent settings (`ai_enabled`, `ai_permissions_json`, `sync_enabled`). That would silently enable the assistant and its data access. | high | `DEVICE_PREFS` always keep this device's values (or the defaults, which are off). | fixed |
| S2 | **Backup/restore:** Restore wrote any synced table, including `progress_photos` and assistant chats. A crafted file could plant a "photo" pointing at a remote URL (an IP-leaking tracker) or fake assistant messages. | med | Restore only touches portable tables. `*_uri` columns must be local (`file:`, `content:`, `ph:`, `blob:` or a `data:image/…` URI); anything else is set to null. | fixed |
| S3 | **Backup/restore:** Tombstones in a file could delete built-in exercises or the singleton `profile`/`preferences` rows, breaking the app. | med | Built-ins and singletons can't be deleted or overwritten. `ensureSingletons()` runs after a restore. | fixed |
| S4 | **Backup/restore:** One bad row aborted the whole restore, and objects or arrays were bound as SQLite values. | med | Each value is checked (`cell()`); bad rows are skipped one by one and counted. Constraint failures skip only that row. | fixed |
| S5 | **Backup/restore:** There was no size limit, so a huge file could exhaust memory in `JSON.parse`. | low | Refused above 150 M characters or 2 M rows. Unknown tables are listed as ignored. | fixed |
| S6 | **Sync:** A pulled row's `data.id` and `data.updated_at` were trusted over the server's `row_id` and capped time. | med | `id` is forced to `row_id`, and `updated_at` is the minimum of the two. | fixed |
| S7 | **Sync:** If a device clock moved backwards, edits made after the jump were older than the push cursor and were never pushed (silently). | med | When the clock is behind the cursor, the next sync re-sends everything (safe under LWW). There is also a 1 ms cursor overlap. | fixed |
| S8 | **Sync:** A single row over 64 KiB made every later push fail. | med | Such rows stay on the device and are reported ("N items are too large to sync"). | fixed |
| S9 | **Sync:** Raw server errors were shown. | low | Plain-language messages for quota, sign-in and offline errors. | fixed |
| S10 | **Sync / offline:** LWW works per row: two devices editing different fields of the same row while offline keep only the later edit. | low | Documented. Per-field merge would need a schema change. | not fixed (design) |
| S11 | **Account deletion:** There was no way to delete the server account: only sign-out. | high | New `delete-account` edge function and a "Delete account" button in Backup & sync. It deletes the cloud copy, AI usage, Friends data (cascade) and the sign-in. The user id comes from the verified token only, and `{"confirm":"DELETE"}` is required. If the data step fails, the sign-in is kept so the person can retry. Data on the device is untouched; sync turns off and the social cache is cleared. | fixed (function not deployed: owner step) |
| S12 | **AI proxy:** CORS was `*`. | low | `ALLOWED_ORIGINS` allowlist (403 for other browser origins; native apps send no Origin). CORS is not authentication: the token check and quotas are the real gate. | fixed |
| S13 | **AI proxy:** The body was read fully before the size check. | low | `readCapped` stops reading past 1.2 MB and returns 413. Existing validation (history ≤ 200 messages, image ≤ 700 k characters) is kept. | fixed |
| S14 | **AI proxy:** Keys and model. | — | Keys are server secrets only. No key, service-role or secret-key string is in the repo or the web bundle (grep of `dist/`). The assistant stays off by default (`preferences.ai_enabled = 0`). | verified |
| S15 | **Auth / web:** On web, the Supabase session (including the refresh token) is in `localStorage`, so any XSS could steal it. | med | No HTML sinks in `src` (no `dangerouslySetInnerHTML`, `innerHTML`, `eval` or `new Function`). Friend-supplied text is rendered as React text, and the server rejects control characters. The CSP below blocks injected scripts and limits where data can be sent. Native uses SecureStore. | partial (inherent to a static site: httpOnly cookies need a server) |
| S16 | **Web / CSP:** GitHub Pages cannot send security headers, and there was no CSP. | med | The exact meta tag below was verified against a production build. | fixed at integration: `scripts/pwa/lib.mjs` emits a CSP meta (hash-pinned boot script, `wasm-unsafe-eval`, connect-src limited to self, USDA, Open Food Facts and the configured Supabase origin); tested in `pwaBuild.test.ts` |
| S17 | **Web:** `frame-ancestors` (clickjacking) is ignored in a meta tag, and GitHub Pages can't set `X-Frame-Options`. | low | Destructive actions all use a confirm dialog. | not fixable on GitHub Pages |
| S18 | **Auth:** One-code sign-in creates accounts for any email, and the anon key is public by design, so strangers can create accounts. They see nothing without an invite, but each can use sync storage. | med | Per-account storage limit (D4). The owner guide explains how to switch off sign-ups after inviting friends, or to add friends manually. | partial (owner setting) |
| S19 | **Progress photos:** Photos are never synced or included in backups (they existed before as local files; on web they are data URIs inside the local database). Restore can no longer inject them (S2). | — | Unchanged by design. Note: native copies keep the original file's metadata, but they never leave the device. | verified by reading code |
| S20 | **Migrations / update:** Local migrations are append-only, transactional per version, and contain no `DROP` or `DELETE`. This branch needed no local schema change (Friends state lives in `kv`). Server migrations are additive and the harness applies them in order. An old cached bundle opening a database migrated by a newer version runs without migrating; this is safe while migrations stay additive with defaults. | low | Documented; the PWA update prompt is A's. | verified by reading code |

### CSP meta tag for GitHub Pages (for workstream A)

Put this first in `<head>`. Replace `YOUR-PROJECT` with the Supabase project ref; drop both
Supabase entries if no backend is configured.

```html
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://YOUR-PROJECT.supabase.co wss://YOUR-PROJECT.supabase.co https://world.openfoodfacts.org https://api.nal.usda.gov; worker-src 'self' blob:; manifest-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'" />
```

- `'wasm-unsafe-eval'` is required: without it sql.js fails ("WebAssembly.instantiate() …
  violates … script-src") and the app has no database. This was checked by serving the same
  build with and without it.
- `'unsafe-inline'` for styles is required by react-native-web, which injects style tags.
  Scripts need no inline allowance: the Expo export loads only external `defer` scripts.
- If another area adds remote images (for example Open Food Facts product photos), add that
  host to `img-src` (`https://images.openfoodfacts.org`).
- COOP/COEP headers are not needed (sql.js does not use `SharedArrayBuffer`), and GitHub Pages
  cannot send them anyway.

## Verification

- `npm run typecheck`: passes (typed routes, app `tsc`, edge functions `tsc`).
- `npx vitest run`: 433 tests in 23 files pass. New tests: `tests/social.test.ts` (12),
  `tests/syncSecurity.test.ts` (12) and `tests/edgeFunctions.test.ts` (10), which runs both
  edge functions with Deno and supabase-js stubbed. One existing timing test,
  `foods.test.ts › searches all foods in well under 50 ms`, failed in some full runs at 58 ms
  while the machine was at load average 13 on 4 cores (other workstreams building). It passes
  on its own (3 of 3) and is unchanged by this branch.
- `npm run test:db`: 219 passed, 0 failed (PostgreSQL 16.15; files 00 catalog 15, 10 sync 33,
  20 AI usage 25, 30 profiles/invites 54, 40 feed/shares 46, 50 challenges/blocking/deletion 46).
- Browser end-to-end check in **Chromium phone emulation** (Playwright `iPhone 13` and
  `Pixel 7`) against a web build made with `EXPO_PUBLIC_SOCIAL_STUB=1` (seeded in-memory
  friend world, no network). The script has 28 checks:
  - creating a profile, with the handle normalised;
  - the feed and kudos;
  - opening a shared template and importing it, which opens the copy with the new custom exercise;
  - creating an invite (code and link shown) and redeeming a typed code;
  - challenge join with the consent prompt, then the leaderboard;
  - privacy switches start off, and auto-post is revealed when sharing is turned on;
  - posting with no workouts;
  - a deep link for someone without a profile;
  - a malformed invite link;
  - no console errors;
  - no horizontal overflow.

  Results, with and without the CSP meta: iPhone 13 27/28, Pixel 7 26/28. The only failures are the shared-kit touch
  targets (#13, #14). Screenshots and results JSON are in the workstream scratch folder
  (`social/shots/`).

  **Final rerun** after the mobile UI review, on the stub PWA build served like GitHub Pages
  under `/forge/`: **28/28 on iPhone 13 and 28/28 on Pixel 7**. #13 and #14 now pass. The
  script is in the repo as `e2e/friends.cjs`. The only 404 was the `/forge/social` deep-link
  page load, which GitHub Pages answers with `404.html` before forwarding to the app; the
  script now reports failed requests by URL and accepts only that case.
- CSP: the same build served with the meta tag above showed:
  - no `securitypolicyviolation` events and no console errors;
  - onboarding rendered and the exercise library loaded from the sql.js database;
  - the IndexedDB database `forge` was created;
  - the e2e script under the CSP: the same results as without it.
- Not verified, because nothing was deployed (by rule):
  - real Supabase Auth email delivery;
  - deployed edge functions;
  - real-time cross-device sync against a live project.

  The SQL ran on real PostgreSQL with Supabase stand-ins for `auth.*`, not on Supabase itself.

## Remaining limitations

- Physical devices were not tested: the native share sheet, SecureStore session storage,
  keyboard behaviour for the code field, and opening invite links on iOS/Android. All of this
  needs a physical device.
- Invite links open the web app. Native app/universal links need associated-domain config and
  a store build.
- The built-in Supabase email sender only delivers to the project's team members and is
  limited to 2 emails per hour. Friends can only sign in after the owner sets up custom SMTP
  (see 10-FRIENDS-AND-BACKEND.md). That is an owner action and may need a free account with an
  email provider.
- A free Supabase project pauses after about a week without activity. Friends, sync and the
  assistant then fail until the owner restores the project; local use is unaffected.
- The web session lives in `localStorage` (S15). The CSP meta is now emitted by the PWA build
  (S16, fixed at integration). Clickjacking headers are impossible on GitHub Pages (S17).
- LWW sync keeps whole rows (S10). Clock-skew handling caps damage but cannot merge edits.
- The feed has no push notifications or realtime updates. It refreshes when you open or
  return to it.
- Challenge totals count posted workouts only, by the workout's date. Deleting a post removes
  it from the totals.
- Shared exercises are matched to built-ins by id, then by canonical name or alias (the
  library's own normaliser since the merge), so a friend's older or renamed exercise name
  still maps to the same built-in.
