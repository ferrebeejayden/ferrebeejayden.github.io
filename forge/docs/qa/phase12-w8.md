# Phase 12 W8: data safety, security and sharing

**Done**
- AW-1: every backup and sync column checked (`db/repos/backupRules.ts`); stored JSON read by shape (`db/jsonShape.ts`); root error screen with Try again, Reload, Export, Undo restore, Report.
- AW-3: links https only, on restore, sync and render.
- AW-2: preview per category; Merge (default, newer wins) or Replace everything (type REPLACE); undo copy saved first after a space check; "Undo restore" and "Keep the restored data"; warning that deleting the app or site data can delete everything.
- AW-4: value ranges (`core/validation.ts`), refused at the data layer; `NumberField plausible` soft note.
- HH-8/AW-19: photos as a ZIP (images, JSON, CSV); optional "Include progress photos" in backups with a size estimate; never synced or shared.
- AW-15: CSV formula guard. AW-11: share as a `.forge.json` file or text code; import shows a preview and adds new copies.
- Cross-version: 1.2–1.5 backups (schema 8–11) restore with nothing skipped; the 1.5.1 build refuses a 1.6 file ("made by a newer version") and keeps working.

**Checks**
- New tests: 92 in 10 files, all pass. Full vitest: 3,043 passed, 2 failed, 4 skipped (3,049), under load average 26; the 2 are speed limits (`exerciseSearch`, `foods`) that pass alone (143/143).
- `npm run typecheck` clean. `npm run test:db` 323 passed, 0 failed. Bundle: no keys found.
- Playwright on the production build, phone 390×844 dark and desktop 1280×800 light: 9 of 9 checks each (preview, replace, undo, share, import, error screen); 0 external requests; 0 page errors. 1.5.1: 2 of 2.

**Screenshots** (scratchpad `p12/w8/shots2/`): restore preview, categories, replace preview and confirmation, result toast, undo row and confirmation, share, share import, imported copy, error screen; 1.5.1 refusal.

**Outside my files (small edits):** `db/helpers.ts`, JSON parse lines in `db/repos/*` and `settings.ts`, `ExerciseVideos.tsx`, `services/files.ts`, `photoStore(.web).ts` privacy text, `ui/inputs.tsx`, share entry rows in `templates/[id].tsx`, `programs/[id].tsx`, `MyWorkouts.tsx`, `e2e/journeys.cjs`, docs 02, 03, 10. Columns added: none.

**Known issues:** see "Open" in [phase12-security.md](phase12-security.md). Lint not run (no ESLint config). The error screen has no dialogs or toasts (it sits outside the app's providers).
