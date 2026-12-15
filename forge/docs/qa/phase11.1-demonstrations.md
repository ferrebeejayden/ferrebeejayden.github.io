# Phase 11.1: legitimate movement demonstrations (1.5.1)

What was added to the exercise demonstrations in 1.5.1, where it came from, under what licence,
how each item was checked, what was rejected, and what could not be done. It follows
[phase11-demonstrations.md](phase11-demonstrations.md), which imported nothing.

## Result

| What | Count |
|---|---|
| Built-in exercises with a checked illustration (start and end frames) | **90** of 978 |
| … of them on the popular list (`src/data/exercises/popular.ts`, 111 ids) | **47** of 111 (16 of the top 20, 32 of the top 50) |
| Illustration files shipped | **180** WebP frames, all from Everkinetic |
| Mappings looked at and rejected | **28** |
| Verified videos | **0** (unchanged; see Blockers) |
| Animated drawings / pictograms (kept, unchanged) | 310 / 668 |
| Exercises with written steps, breathing and safety (kept, unchanged) | 978 / 978 |

By source: Everkinetic 90 exercises (180 frames). Every other source: 0.

All 90 are on the web app (the files are served from `public/demos/`). Native builds keep the
drawing. The drawing, pictogram and written steps are still there for every exercise; the
illustration is shown first, with a switch back to the drawing.

## How each illustration was checked

Nothing was mapped by file name. For each candidate, both frames of the Everkinetic set were
opened and compared with Forge's written steps for that exact exercise id: equipment, grip,
stance, body position, and which frame is the start and which the end. The decision and what was
seen are in the verification log, one entry per exercise:
[phase11.1-demonstrations-log.json](phase11.1-demonstrations-log.json).

- `verified` (90): exercise id and name, popular rank, Everkinetic set name, the start and end
  source files with their SHA-256, what the drawing shows (`saw`), and `match: true`.
- `rejected` (28): the same, with `match: false` and the reason.

Viewing mattered. Several Everkinetic files are mislabelled or duplicated, so mapping by name
would have shipped wrong demonstrations:

- `t-bar-rows`, `smith-machine-incline-bench-press` and `smith-machine-dead-lifts` are all the
  same stability-ball exercise.
- `rear-lunges` are the same files as the forward lunges; `leg-press` is the narrow-stance set.
- `thigh-abductor` and `thigh-adductor` show the same machine; `hack-squat-machine` has two
  identical frames; the calf-raise drawings are cropped at mid-calf, so the movement isn't visible.

Rejected for not matching Forge's version of the exercise (reasons in the log): Overhead Press
(Barbell) (the drawing is seated; used for the seated press instead), Goblet Squat, Hack Squat
(Plate-Loaded), Pec Deck, Chest Fly (Cable) (high pulleys; used for the high-to-low fly
instead), Bent-Over Reverse Fly, Standing Calf Raise, 45-Degree Leg Press, Skull Crusher (EZ Bar)
(straight bar; used for the barbell version), T-Bar Row, Incline Bench Press (Smith), Hip
Adduction, Crunch, Kneeling Crunch (Cable), Arnold Press, Reverse Lunge (Dumbbell and Barbell),
Chest Dip, Side Plank, JM Press, Overhead Triceps Extension (Cable), Zottman Curl, Front Raise
(Dumbbell and Cable), Bench Dip, Diamond Push-Up, Rear Delt Row (Barbell and Dumbbell).

Popular exercises still without an illustration, because Everkinetic has no matching drawing:
Bent-Over Row (Barbell) (its set has no images), Single-Arm Row, Hip Thrust, Bulgarian Split
Squat, Face Pull, Reverse Pec Deck, Single-Arm Cable Lateral Raise, Seated Calf Raise,
chest-supported rows, assisted pull-up and dip, sumo and trap-bar deadlifts, Kettlebell Swing,
Farmer's Carry, Plank, Hanging Leg Raise, Ab Wheel, Nordic Curl, pendulum and belt squats,
landmine press and Meadows row, Seal Row, Pallof Press, machine hip thrust, lateral raise,
chest press, lat pulldown and horizontal leg press, Russian Twist, Dead Bug, Wrist Curl,
Tibialis Raise, Sled Push, and all cardio.

## Sources evaluated

Checked on 2026-12-15. Licence files were read in the repository or package itself, not taken
from a README alone.

| Source | Licence (as checked) | Attribution required | How it was checked | Used? |
|---|---|---|---|---|
| **Everkinetic** data, [github.com/everkinetic/data](https://github.com/everkinetic/data) at commit `446bb9a3d0c3beb6b84f7c9d77dfc8af707a2ab6` (2022-02-20) | **CC BY-SA 4.0.** `LICENSE.md` at the root is the full CC BY-SA 4.0 text and has been there since the first commit (`e26fe30`, 2017-03-25); `package.json` says `"license": "CC-BY-SA-4.0"` with authors Greg Priday and Frank Paczynski; the README says "Open data project based on http://everkinetic.com created by Greg Priday." Nothing in the repository excludes the images. | Creator (Greg Priday / Everkinetic), licence name and link, link to the source, note of changes; share-alike for adapted images | Cloned from github.com (full history); licence, package metadata and history read; each of the 180 frames used was opened. Two later packages that redistribute Everkinetic artwork (`fithero-exercises`, `@bryllim/workout-guide`) also cite it as CC BY-SA 4.0. | **Yes: 90 exercises, 180 frames** from `src/images-web` (the original drawings). The `dist/png` set (lower-quality traced copies) was not used. |
| **free-exercise-db** (yuhonas), GitHub | The Unlicense, for the JSON only. Its README: "Exercise Images: These images were originally sourced from an upstream project Do not assume they are public domain". The upstream project (`wrkout/exercises.json`) says in its contributing notes that the images were scraped from the internet and it does not own their copyright. | n/a | Both repositories cloned; README, licence and contributing files read | **No.** Unknown image ownership. |
| **wger** (open-source workout manager) | Per item (CC BY-SA 3.0/4.0, CC0, CC BY 4.0 and others listed in its fixtures) | Per item | GitHub repository (`wger-project/wger`) cloned sparsely: it holds exercise data and the licence list, but not the images, which are served from wger.de. **wger.de was refused by this session's network proxy** (CONNECT 403). | **No.** No image or its per-item licence could be opened. |
| **@repdb/exercises** 2026.11.1 (npm) | Proprietary "RepDB Free Tier License": free inside apps with attribution, but "No redistribution as a dataset", "All rights reserved", and "All images are original works generated with AI tooling" | Yes (link to RepDB) | Package downloaded from the npm registry; `LICENSE.md` read | **No.** Not an open licence, and Forge does not ship AI-generated demonstrations ([docs/14-EXERCISE-EDUCATION.md](../14-EXERCISE-EDUCATION.md)). |
| **@bryllim/workout-guide** 1.0.0 (npm, 2026) and its GitHub repository | Code MIT; artwork CC BY-SA 4.0 (`LICENSE-ASSETS`) | Yes | Package and repository downloaded; `LICENSES.md`, `ATTRIBUTION.md` and frames viewed | **No.** 76 first frames are recoloured Everkinetic drawings (the originals were used instead). The rest are "made and curated" by the author with no stated method, and show drawing artefacts (doubled outlines, inconsistent benches), so their provenance is unclear. |
| **fithero-exercises**, **dziku-exercises** (npm) | CC BY-SA 4.0 | Yes | Packages downloaded | **No.** Text only, no images. |
| **Wikimedia Commons** | Per file | Per file | **commons.wikimedia.org was refused by this session's network proxy** (CONNECT 403) | **No.** Nothing could be opened. |
| **ExerciseDB and other commercial GIF APIs** | Paid, per subscription | n/a | Not downloaded (Phase 11 finding) | **No.** Not free, not redistributable. |
| **YouTube** | YouTube terms; embedding per uploader | Channel | Not checked: see Blockers | **No new videos. 0 verified.** |

## Licence obligations and how they are met (CC BY-SA 4.0)

- **Attribution where the image is shown:** under every illustration, "Image: Everkinetic (Greg
  Priday), CC BY-SA 4.0. Cropped, resized and converted to WebP." with links to the original
  files (pinned to the checked commit) and to the licence (`src/features/exercises/DemoIllustration.tsx`).
- **Licences page:** Settings › About & privacy › Data sources has "Exercise illustrations"
  (source, author, licence, changes, share-alike, no endorsement) and "Illustration licence
  (CC BY-SA 4.0)" (`src/app/settings/about.tsx`).
- **Next to the files:** `public/demos/v1/everkinetic/ATTRIBUTION.txt` names the licence and maps
  every converted file to its original.
- **Changes indicated:** cropped to the drawing, scaled to fit 400 × 400, converted to WebP.
- **Share-alike:** the converted images are adaptations, so they are offered under CC BY-SA 4.0
  too. This covers the image files only. Forge's code and its own data are separate works and
  keep their own terms.
- **No endorsement implied:** the About row says Everkinetic does not endorse Forge.
- **Not checked:** the old everkinetic.com site (said to have used CC BY-SA 3.0) does not resolve
  any more (DNS failure), so only the repository's CC BY-SA 4.0 licence was relied on.

## Offline behaviour and size impact

| | Files | Size |
|---|---|---|
| Illustrations on disk (`public/demos/v1/everkinetic`, 180 WebP) | 180 | 1,611 KB (4–14 KB each) |
| Attribution file | 1 | 28 KB |
| Precache, 1.5.0 build | 135 | 9.58 MB |
| Precache, this build | 135 (no `demos/` files) | 9.59 MB (10,059,110 bytes; +12,012 bytes of JavaScript, +0.12%) |

The illustrations are left out of the precache (`shouldPrecache` in `scripts/pwa/lib.mjs`), so
installing or updating the app downloads nothing extra for them. The service worker keeps each
illustration the first time it is shown, in its own cache (`forge-media-v1`); after that it
shows offline. One that has never been shown falls back to the drawing offline, with "The
illustration couldn't load. It needs a connection the first time; after that it works offline."
and a "Try again" button. The written steps and drawings are part of the app and always work
offline.

Sizes are from `node scripts/build-pwa.mjs --base /forge` (this branch) against the 1.5.0 build
(`1fc7a14`; the only app-source difference between the two commits besides this work is one
line of release text). The JavaScript growth is the mapping table, the illustration component
and the coverage count. The 180 files are about 1.6 MB on the server; a person who opens every
illustrated exercise once stores at most that much in `forge-media-v1`.

## Tests and browser checks

- `tests/demoImages.test.ts`: every mapped id is a real, visible built-in; the mapping is exactly
  the log's verified entries, frame for frame; nothing rejected is mapped; every illustration
  has a source, licence, licence link, author, changes and credit; every file exists, is a WebP
  under 20 KB, and the folder holds nothing else; the attribution file lists every file; no
  YouTube id is presented as verified (`VERIFIED_VIDEOS` stays empty and the search row keeps
  its "results not checked by Forge" label); the coverage count matches.
- `tests/swPrecache.test.ts`: an illustration is kept the first time and served offline after;
  one never shown gives a network error offline; nothing else is stored at runtime; old
  illustration caches are removed on activate.
- `tests/pwaBuild.test.ts`: `demos/` is not precached.
- `e2e/demonstrations.cjs` (Chromium emulation, not physical devices or Safari), against the
  build above, **11 of 11 checks passed**:
  1. Bench Press (Barbell), iPhone 13 size, dark: both frames load from
     `/forge/demos/v1/everkinetic/`, the credit line reads "Image: Everkinetic (Greg Priday),
     CC BY-SA 4.0. Cropped, resized and converted to WebP.", the "Original images" and licence
     links are there, and the written steps show.
  2. The switch shows the animated drawing instead, and back.
  3. Kettlebell Swing (no illustration): the drawing and steps, no switch.
  4. Cache Storage: 135 precached files, none under `demos/`; `forge-media-v1` holds only the
     two Bench Press frames that were shown.
  5. About & privacy shows the illustration credit and licence rows.
  6. Offline (browser offline and the server stopped): Bench Press still shows both frames (from
     the service worker), the credit and the steps.
  7. Offline: Push-Up, whose illustration was never shown, falls back to the drawing with the
     note and "Try again", and still shows its steps.
  8. Offline: Kettlebell Swing shows its drawing and steps.
  9. Bench Press in the light theme at desktop size.
  10. No request left the local server (no third-party hosts).
  11. No page errors.

Screenshots (JPEG quality 80, Chromium emulation) in `docs/screenshots/phase11.1/D/`:
`01-bench-illustration-iphone13-dark.jpg`, `02-bench-drawing-toggle.jpg`,
`03-kettlebell-drawing-only.jpg`, `04-about-credits.jpg`, `06-offline-pushup-fallback.jpg`,
`07-bench-illustration-desktop-light.jpg`. The offline Bench Press screenshot (05) came out
byte-for-byte identical to 01, so it is not kept.

## Blockers

- **YouTube:** videos could not be verified. Checking a video needs its oEmbed response or watch
  page, and an earlier attempt from this environment was refused, so by agreement it was not
  tried again. Videos stay as "Search YouTube — results not checked by Forge" links. **0 verified
  videos.**
- **wger.de** and **commons.wikimedia.org**: refused by the network proxy (CONNECT tunnel 403),
  not retried.
- **everkinetic.com**: does not resolve (DNS), so the site's own licence notice could not be read.
- **api.github.com**: 403 for repositories outside this session; git over github.com worked and
  was used instead.

## Future work

- Check YouTube videos one by one from a machine that can open them (steps in
  [docs/14-EXERCISE-EDUCATION.md](../14-EXERCISE-EDUCATION.md), section 3).
- wger images, item by item with their own licence and author, once wger.de can be reached;
  likely candidates for the popular gaps above (rows, hip thrust, face pull, kettlebell swing,
  plank).
- Wikimedia Commons files, item by item, for the same gaps.
- Native builds: bundle the 1.6 MB of illustrations as assets if they are wanted there.
- New drawings for popular exercises Everkinetic doesn't cover would need an artist and the
  same review; Forge does not use AI-generated demonstrations.
