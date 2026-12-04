# QA findings: exercises (library, search, custom exercises, screens)

Scope: built-in exercise library (`src/data/exercises/*`), search and the exercise repository (`src/db/repos/exercises.ts`, `src/db/repos/exerciseSearch.ts`), custom exercise management and sharing (`src/features/exercises/*`), exercise screens (`src/app/exercises/*`).

Summary counts

| What | Count |
| --- | --- |
| Built-ins audited | 962 (library v1) |
| True duplicates found / merged | 0 / 0 (195 near-duplicate pairs reviewed, 9 recorded as genuinely distinct) |
| Classification fixes | 3 (2 tracking metrics, 1 equipment/naming) + 3 alias fixes |
| Exercises added | 16 (library now 978) |
| Naming changes | 538 renamed to "Movement (Equipment)"; every old name kept as an alias |
| Built-in ids changed or removed | 0 (all 962 v1 ids checked by the audit and tests) |
| Search test queries | 104 (table-driven) |
| Schema migrations added | 0 (migration version 4 not needed) |

## Findings

| # | Issue found | Severity | Fix | Status |
| --- | --- | --- | --- | --- |
| 1 | Search was a plain substring match. "lat raise", "pec dec", "incline db", "rdl", plurals, word order and typos found nothing or ranked obscure variants first. Only 54 of 76 real queries put the right exercise first. | high | New ranked search engine (`exerciseSearch.ts`): one vocabulary for queries and names (db/bb/kb/ez, ohp, rdl, sldl, "sl dl", ghr, bss, lat/side raise, rear raise, rev fly, pec dec, hammies, quads, tri/bi, chins, pull ups…), prefix matching while typing, any word order, plural folding, light typo tolerance. Ranking tiers: exact name > exact alias > name prefix > alias prefix > all words in name > all words in name and aliases > muscles. Ties go to a curated list of common lifts, then the user's own usage and favourites. | fixed (104/104 table queries; 76/76 on the old overlap) |
| 2 | Muscle-only queries ("quads", "hammies") returned whatever contained the word. | med | Muscle mode ranks exercises that train the muscle, main movements first. | fixed |
| 3 | No naming convention ("Barbell Bench Press", "Bench Press", "Dumbbell Incline Press", "Incline Press (Dumbbell)" coexisted), so similar exercises were hard to tell apart in pickers. | med | 538 built-ins renamed to "Movement (Equipment)". The v1 names are frozen in `legacyNames.ts` and kept as aliases, so old names, backups and the conversational logger still match. Ids unchanged. | fixed |
| 4 | Missing common machines and movements: hip thrust machine, preacher curl machine, seated plate-loaded and kneeling leg curl, plate-loaded glute kickback, hack squat calf raise, torso rotation machine, kettlebell and dumbbell windmill, behind-the-neck press, single-arm DB lateral raise, kickstand RDL, frog pump, Jefferson curl, B-stance hip thrust, cross-body cable triceps extension. | med | 16 exercises added (962 → 978). 126 must-have movements are checked by the audit. | fixed |
| 5 | No way to re-audit the library after edits. | med | `scripts/audit-exercises.cjs` (rerunnable; `--json`, `--similar`). Hard rules: v1 ids kept, naming and equipment words, name-implied equipment, pattern and name → primary muscle, tracking, hidden-alias integrity, exact-duplicate key, must-have list, enums. Review section lists near-duplicates. A test runs it. | fixed (PASS) |
| 6 | Possible duplicates. | med | Audit found 0 true duplicates and 195 near-duplicate pairs; each pair was reviewed as a real variant, and the 9 closest are recorded as distinct (e.g. high-to-low vs low-to-high cable fly). For future merges: `canonical` in the builder sets `canonicalId`; the hidden entry keeps its id but leaves search, pickers and alternatives; `exerciseIdGroup()` returns ids whose history belongs together. Not used by any entry yet. | fixed (nothing to merge) |
| 7 | `hip-hinge-drill` and `toe-towel-scrunch` (unloaded drills) tracked weight × reps. | low | Changed to reps only. | fixed |
| 8 | Dip-belt belt squat name did not match its equipment. | low | Renamed "Belt Squat (Kettlebell)". | fixed |
| 9 | Alias collisions: "Hip thrust machine" pointed at the plate-loaded glute drive, "Preacher curl machine" at the plate-loaded preacher (both clash with the new machine entries); "Helms row" missing. | low | Aliases corrected; the builder drops generated aliases that collide with another exercise's name or alias. | fixed |
| 10 | Muscle assignments. | low | Pattern and name rules found no wrong primary muscles after tuning out false positives ("Reverse Pec Deck", glute kickbacks). | verified, nothing to fix |
| 11 | `saveCustomExercise(input, id)` accepted a built-in id and would turn the library row into a custom one (`is_builtin = 0`), which library updates then skip. | high | Built-in ids are refused (archive and delete too). Built-ins take preferences or can be duplicated. | fixed (tests) |
| 12 | No duplicate action; built-ins could not be customised beyond reps, rest and load type. | med | `duplicateExercise()`, shown as **Duplicate** on the exercise page and **Duplicate as my own exercise** in the built-in editor. The copy uses the user's preferences, has no aliases and lists the source as its first alternative. | fixed |
| 13 | Custom exercises could not be deleted, and archived ones could not be found again from the library. | med | **Delete** archives when history, templates, PRs or the workout in progress use the exercise (the dialog says where); otherwise it deletes with the app's sync-safe soft delete, along with its favourite, preferences and machine settings. **Show archived** filter, plus an archived banner with **Restore**. | fixed |
| 14 | No share, export or import. | med | `src/features/exercises/share.ts` (documented API): `exportExercise` (portable "forge.exercise" v1 JSON), `exerciseShareText` (readable text with the payload embedded), `parseExerciseShare` (tolerates curly quotes), `importExercise`. Import resolves built-ins to the local entry and matches existing custom exercises by name (ignoring case, punctuation, plurals and abbreviations), equipment and tracking; archived matches are restored. All input is validated and clamped. UI: **Share exercise** (share sheet; clipboard on browsers without one) and an **Import** sheet in the library. | fixed |
| 15 | Risk that editing a custom exercise's name, muscles or load type rewrites logged history or PRs. | high | Verified: logs keep their own name, load type and metric; PRs are keyed by id plus the logged load type. Tests compare full log, set and PR rows before and after an edit. | verified (already correct; now tested) |
| 16 | **New** in the picker created the exercise, then opened its detail page; the user had to go back and find it. | med | Single pick: the new exercise is chosen straight away. Multi pick: it is added to the selection. | fixed (browser-verified) |
| 17 | The editor kept the previous form when reopened for another id (e.g. after **Duplicate as my own exercise**). | low | Form keyed by id. | fixed |
| 18 | Touch targets under 44 pt: favourite star 30 px (hitSlop ignored on web), clear search 18 px, filter chips 36 px, header **Create**/**New** 36 px, small tabs 32 px, editor chips 36 px. | med | All 44 px or more on the exercise screens; tabs use the taller Segmented size (38 px). | fixed in the mobile UI review: star, clear-search, filter chips and Create/New are all ≥ 44 pt at every phone size (`docs/qa/ui-review.md`; audit: 0 controls under 44 pt) |
| 19 | Long "Movement (Equipment)" names were cut to one line on phones. | low | Names wrap to two lines. | fixed |
| 20 | Search ran synchronously on every keystroke; the list kept its old scroll position on new results. | low | `useDeferredValue` for ranking; the list scrolls to the top when the query or filters change. | fixed |
| 21 | Alternatives put technique variants first (Bench Press (Dumbbell) → Reverse-Grip Bench Press (Barbell)); a custom exercise with no pattern got one odd suggestion (Skin the Cat for a lat row). | med | Common lifts first within a family, then the main variant, the same equipment and the nearest variants. For custom exercises, `alternativesFor` falls back to common lifts for the main muscle. 404 of 978 entries now start with a common lift (was 135). | fixed |
| 22 | History, chart and PR queries in `sessions.ts` use a single exercise id, so they would not combine a hidden duplicate with its main entry. | low | `exerciseIdGroup()` is ready; no duplicates are hidden today, so nothing in the sessions area needed to change. | not fixed (not needed until a duplicate is merged) |

## Measurements

Search latency (Node 22 + sql.js, library + 200 custom exercises, warm cache unless noted):

| | Items | Queries | p50 | p95 | Index rebuild |
| --- | --- | --- | --- | --- | --- |
| Before (substring) | 1162 | 91 × 20 | 0.098 ms | 0.22 ms | 8.6 ms warm |
| After (ranked), 3 runs | 1178 | 102 × 10 | 0.53–0.61 ms | 0.91–1.07 ms | ~8.5 ms warm; 94–126 ms cold first build (includes JIT warm-up) |

The new engine does more per query (tiers, synonyms, typo checks), but p95 stays around 1 ms, far under a 16 ms frame. Per-exercise search data is cached, so favourite and usage changes don't rebuild the vocabulary.

Accuracy: correct first result on the shared queries went from 54/76 to 76/76; the full table passes 104/104 (`tests/fixtures/exercise-search-cases.json`).

Browser timing (rough, not a device benchmark; Chromium emulation on a shared, busy machine, production web build): typing each acceptance query one key at a time until the expected first result appeared took 71–426 ms, including Playwright key dispatch and 10 ms polling.

## Verification

- `npm run typecheck` passes; `npx vitest run` passes 23 files, 544 tests (on the workstream branch).
- `tests/exerciseSearch.test.ts` (117): the 104 query cases, acceptance examples, order and plurals, partial words, typos, custom exercises, favourites and usage, archived and hidden exercises, filters, normalisation, speed.
- `tests/exerciseCustom.test.ts` (16): edits never rewrite logged names, sets or PRs; built-in guards; duplicate; archive; delete or archive; alternatives; sharing (export, text and parse round trip, import on a fresh database, repeat imports, spelling variants, archived matches, built-ins, future built-ins, untrusted payloads).
- `tests/exerciseUpgrade.test.ts` (7): a database on library v1 (962 ids, v1 names) with history, two sessions with PRs, a template, favourites, preferences, machine settings and custom exercises (one archived, one named like a new built-in) is upgraded to v2. Results:
  - every user table and custom exercise row is byte-for-byte unchanged;
  - all v1 ids exist with their new names;
  - logs keep their v1 names, while history, PRs and templates resolve under the new names;
  - all 538 renamed exercises are still found by their v1 names (top 3);
  - seeding again does nothing.
- `tests/exercises.test.ts` (36): library shape, v1 ids fixture, legacy names, naming format, hidden-duplicate rules, audit script, common swaps first.
- Browser, verified in Chromium phone emulation (`devices['iPhone 13']` and `devices['Pixel 7']`; not real Safari or a physical device): 31/31 checks pass on both. Covered: the 978-exercise index loads; no horizontal scroll; acceptance queries; "lat raise" top 5 are all lateral raises; 44 px+ targets (star, clear, filters, chips, Import, Create, rows); show-archived switch; create; tabs; share (clipboard fallback, since headless Chromium has no `navigator.share`); duplicate into the editor; archive banner and restore; delete; import creates the exercise and a second import deduplicates; alternatives navigation; template picker search; **New** from the picker kept selected (**Add 2**) with the template receiving both; no page errors.
- Audit (`node scripts/audit-exercises.cjs`): PASS; total 978, 16 added since v1, must-have 126/126, 195 near-duplicate pairs to review, 0 hidden aliases.

## Remaining limitations

- Only Chromium phone emulation was used. The real iOS and Android share sheets (`Share.share`) and pasting from messaging apps need a physical device; curly-quote tolerance is unit-tested only.
- Detail tabs use the shared Segmented primitive, which is 38 px at its larger size; 44 px needs a change in that primitive.
- No muscle ids for tibialis or rotator cuff (mapped to calves, and to rear/front delts); adding them touches shared types and the muscle map.
- The popular-lifts list behind search tie-breaks and alternative order is an editorial judgement, not usage data.
- Import is paste-only: no deep link, QR code or file import.
- Creating a custom exercise doesn't warn about a duplicate name (import does dedupe).
- Deleting an unused custom exercise sets `deleted_at` so the deletion syncs; the row stays locally but is hidden everywhere.
- History, charts and PRs in `sessions.ts` query one id; switch them to `exerciseIdGroup()` when a duplicate is first hidden with `canonical`.
- Typo tolerance is deliberately light; very misspelled queries can return nothing rather than a guess.

## Integration notes

- No schema migration (version 4 unused). Library version is now 2 (`EXERCISE_LIBRARY_VERSION`); bootstrap re-seeds built-ins once and never touches custom exercises or user tables.
- Built-in display names changed. Other tests or fixtures asserting old names (e.g. "Barbell Bench Press") need the new ones ("Bench Press (Barbell)"). Ids are unchanged and old names still match through aliases and search.
- API additions: `exerciseIndex({ includeArchived })`; `ExerciseIndexItem.archived` and `.doc`; `ExerciseFilter.includeArchived` and `.archivedOnly`; `exerciseToInput`, `duplicateExercise`, `exerciseUsage`, `deleteCustomExercise`, `isHiddenBuiltin`, `exerciseIdGroup`; the share API in `src/features/exercises/share.ts` (usable by the social workstream).
- Behaviour change: `saveCustomExercise` and `archiveExercise` now throw for built-in ids.
- Files touched outside this area: `src/core/types.ts` (optional `ExerciseDef.canonicalId`), `src/db/repos/backup.ts` (comment only), `tests/data.test.ts` (`matchExercise` expectations for new names).
