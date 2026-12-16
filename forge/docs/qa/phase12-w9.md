# Phase 12 · W9: Exercise demonstrations

Branch `worktree-agent-aa8da97db01850983`. It was fast-forwarded to the lead branch at 617eac6
(Phase 12 plan, audits and migration v12) before any work started. The detailed results, with
every count, are in `docs/qa/phase12-demonstrations.md`. This file covers what changed, the
decisions, the tests and what is left.

## What changed and why

| Brief item / audit ref | Change |
|---|---|
| New Everkinetic matches (audit `demos.md` §3–4) | **8 illustrations added**, each checked frame by frame. Two start on frame 2 (decline press, hip adduction). Same processing as 1.5.1, and the attribution and share-alike notes are kept. `air-bike` → `crunch-bicycle` is only `plausible` and is not shipped. Totals: 98 illustrated, 47 of the top 100 (unchanged) and 58 of the top 200 (was 53). |
| Structured manifest | `src/data/exercises/demoManifest.json`, written by `scripts/demo-images.py` from the 1.5.1 and Phase 12 logs. Each entry has the source, licence and URL, original files, Forge id, attribution, status (`verified-by-review` / `plausible` / `not-reviewed`), date, notes and log. |
| Credits screen from the manifest | New `src/app/settings/credits.tsx`, opened from About & privacy › Exercise illustrations. Its pure helpers are in `src/features/exercises/demoCredits.ts`. |
| Manifest test | `tests/demoManifest.test.ts` checks that every shipped image has an entry with a licence and attribution, and that no entry points at a missing file. It also checks the lists, statuses, video checks, coverage and credits text. |
| Animation | A two-frame cross-fade drawn at runtime: `src/features/exercises/crossfade.ts` and `DemoIllustration.tsx`. The frames are aligned on their shared canvas. It respects reduced motion (still pair with Play once), pauses off screen or when the page is hidden, and adds no media. |
| Videos (audit §5) | 79 leads in the top 200. The title pre-screen kept 37, all 37 got oEmbed HTTP 200, and all 37 are included. They show as **"Video link (not reviewed by Forge)"** in the existing tap-to-load embed. The search link stays. Nothing is labelled verified. |
| Fallbacks and user content | Checked the SW config: `demos/` is not precached and is cached on first view; no change was needed. Written steps work offline. User links are untouched (`src/core/videoLinks.ts` not edited). |
| Machine setup notes | The About tab now shows `equipment.notes` and the latest `exercise_logs.settings_json` per machine (new section), plus the notes on saved settings. Code: `src/db/repos/machineSetup.ts`, `src/features/exercises/machineSetupText.ts`. |
| Step text errors (audit §7) | Three one-line family-step edits (lateral raise, skull crusher, hip adduction). `EXERCISE_LIBRARY_VERSION` goes 2 → 3 so existing databases re-seed the instructions. |
| Bundle | Images stay out of the initial bundle and the precache (0 under `demos/`). Initial JS +14,081 raw / +4,723 gzip. The new `credits` lazy chunk is 130,931 raw / 17,720 gzip. Full before/after table is in the demonstrations doc, §6. |
| Docs | Updated `docs/14-EXERCISE-EDUCATION.md`. New `docs/qa/phase12-demonstrations.md`, `docs/qa/phase12-demonstrations-log.json` and this file. |

## Decisions

- **Hold-back rules:**
  - **Decline press accepted as `verified-by-review`:** it is the same machine series as the
    incline press accepted in 1.5.1. The note says the exact machine type can't be identified.
  - **Bicycle crunch held back:** frame 2 is unclear and neither frame shows the start.
  - **Video titles:** I included only titles that name the exercise and the equipment or
    variation. Unqualified names are accepted only for bench press, deadlift and sumo deadlift.
    The Arnold Press title says "How to Properly Perform… (You're Doing It WRONG)". It is a
    how-to with the exercise named, so I kept it.
- **Labels:**
  - Video links are labelled "not reviewed by Forge", never "verified". `VERIFIED_VIDEOS` stays
    empty.
  - Alternating curl frames are labelled "One arm" / "Other arm", because neither frame is a
    start position.
- **Cross-fade behaviour:**
  - The fade panel is the same height as the side-by-side frames, so stopping the fade does not
    move the page.
  - With full motion it plays 3 cycles and stops. It never loops forever.
  - If the device's reduce-motion setting arrives late (it is read asynchronously), an
    automatic start stops.
- **Bundle:** the full manifest is imported only by the credits screen, so it is in that lazy
  chunk. Compact lists in the shared chunk drive the exercise page.
- **Images:** `demos/v1` is not renamed. The existing 180 files are byte-identical, so cached
  copies stay valid.
- **Library version:** bumping it was needed for the step fixes to reach existing databases.
  W1 may bump it too, for muscle changes. Both would set the same line to 3, so the merge is
  trivial. If both land, 3 is still enough, because one re-seed applies both changes.

## Tests

- **Typecheck** (`npm run typecheck`): passes.
- **Unit tests** (`npx vitest run`, full suite):
  - **2,998 passed, 4 skipped** (baseline 2,953 passed, 4 skipped).
  - New: `demoManifest` 20, `crossfade` 13, `machineSetup` 9, `exerciseStepFixes` 3.
  - Updated: `demoImages` now reads both logs and checks the "not reviewed" label. Its test
    count is unchanged.
  - Updated: `exercises` expects library version 3. The reason is in a comment in the test.
  - An earlier full run had one timing flake in `exerciseSearch.test.ts` (16.8 ms against a
    16 ms limit, while the machine was under load). It passes on its own and in the final full
    run.
- **Database tests** (`npm run test:db`): 323 passed, 0 failed.
- **Browser** (`node e2e/demonstrations.cjs <dist>`): **18/18 passed** on the final build. That
  is the 11 checks from 1.5.1, updated for the fade, plus 7 new ones (all listed in the
  demonstrations doc, §8). Chromium emulation only.

## Screenshots looked at

These are in `docs/screenshots/phase12/W9/`:

- `08-bench-fade-iphone13-dark.jpg`
- `10-bench-video-link-not-reviewed.jpg`
- `12-alternating-curl-labels.jpg`
- `13-credits-iphone13-dark.jpg`
- `15-hip-adduction-desktop-light.jpg`
- `16-credits-desktop-light.jpg`
- `17-bench-reduced-motion-pair.jpg`
- `18-machine-setup-iphone13-dark.jpg`
- `19-machine-setup-desktop-light.jpg`

I also looked at the other e2e captures in the scratch folder: the pair after Stop, the hip
adduction on the phone, the credits "not shipped" section and the 1.5.1 set. Nothing was
clipped or overlapping in dark or light. One fix came from this review: the check date on the
video card showed as "2026-12-16", and it now reads "16 Dec 2026".

## Edits outside my files

- `src/app/settings/about.tsx`: the Exercise illustrations row opens the credits screen. Its
  subtitle gains "Tap for the full credits, including video links." and it has an
  accessibility label.
- `src/data/exercises/shoulders.ts`, `arms.ts`, `legs.ts`: one step line each (step text only).
- `src/data/exercises/library.ts`: `EXERCISE_LIBRARY_VERSION` 2 → 3.
- `tests/exercises.test.ts`: expects version 3, with a comment.
- New files: `src/db/repos/machineSetup.ts` (read-only queries),
  `src/features/exercises/machineSetupText.ts`, `src/features/exercises/demoCredits.ts` and
  `src/app/settings/credits.tsx`.

No database columns were added, and `src/db/migrations.ts` was not touched.

## What is left

- **Videos:** a person should watch the 37 links against Forge's steps. Until then they stay
  "not reviewed". One (front squat) may be a Short.
- **Illustrations:** top-100 coverage is still 47. The rest have no clean, openly licensed
  match reachable from here (Wikimedia and wger were blocked).
- **Credits chunk size:** about 131 KB raw / 18 KB gzip in the precache. It could be trimmed
  with a separate projection if needed.
