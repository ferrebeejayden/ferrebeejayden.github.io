# Phase 12: exercise demonstrations

Workstream W9. This builds on `docs/qa/phase11.1-demonstrations.md` (1.5.1) and the Phase 12
audit `docs/qa/phase12-audit/demos.md`. Every illustration and video link is now recorded in a
manifest, and the app's credits screen is built from it. The record of what was looked at is
`docs/qa/phase12-demonstrations-log.json`. Checked on 16 Dec 2026.

## 1. Counts

"Top 100" and "top 200" use the ranking in the log (`top200`, the audit's list). Ranks 1–111
follow `src/data/exercises/popular.ts` in order. Ranks 112–200 are the remaining non-duplicate
built-ins, ordered by premade-session use.

| | 1.5.1 | Phase 12 |
|---|---|---|
| Built-ins with a checked illustration | 90 | **98** |
| … in the top 100 | 47 | **47** |
| … in the top 200 | 53 | **58** |
| Image files shipped (WebP) | 180 | **196** (1,835,130 bytes with `ATTRIBUTION.txt`) |
| Verified videos (watched and checked) | 0 | **0** |
| Video links not reviewed by Forge | 0 | **37** (24 in the top 100, 37 in the top 200) |
| Top 200 with an illustration or a video link | – | 77 (55 of the top 100) |

Verification status, as recorded in `src/data/exercises/demoManifest.json`:

| Status | Meaning | Count |
|---|---|---|
| `verified-by-review` | Both frames looked at and compared with Forge's steps for this exact exercise | 98 illustrations (90 from 1.5.1, 8 new) |
| `plausible` | Looked at, probably right, not confirmed. Recorded but not shipped | 1 (`crunch-bicycle` from Everkinetic `air-bike`) |
| `not-reviewed` | Nobody has watched it. Used only for video links, and labelled that way | 37 video links |

### Licences

| Source | Licence | Shipped items | Notes |
|---|---|---|---|
| Everkinetic (Greg Priday), `everkinetic/data` at 446bb9a | CC BY-SA 4.0 | 98 illustrations, 196 files | Cropped, scaled to 400 px, WebP quality 75. Adapted files are shared under the same licence. Credit is shown with every illustration, on the credits screen and in `public/demos/v1/everkinetic/ATTRIBUTION.txt`. Everkinetic does not endorse Forge. |
| YouTube (each video's channel) | YouTube Terms of Service, embedded player only | 37 links | Links and the official privacy-enhanced embed after a tap. Nothing is downloaded, copied or hosted. |
| kinetic-place/exercises-json at 6719ea1 | MIT (the dataset) | 0 files; used only as leads | The source of the 79 candidate video IDs. |

Rejected, as in the audit: free-exercise-db and wrkout (scraped, no licence), AI-generated sets,
and restricted-licence sets. Not reachable from this session: wger.de, Wikimedia and
everkinetic.com.

## 2. New illustrations (8)

I opened each pair as a side-by-side composite and checked it myself against Forge's steps for
that exact exercise. The SHA-256 of every original frame matches the audit's, and I recomputed
them from my own blobless clone of `everkinetic/data` at 446bb9a. Re-encoding the 1.5.1 files
gives byte-identical output, so the existing 180 files are unchanged.

| Forge exercise | Top-200 rank | Everkinetic set | Frames (start → end) | Note |
|---|---|---|---|---|
| Triceps Extension (Machine) | 144 | triceps-extensions-using-machine | 1 → 2 | Seat, arm pad and handles; not mapped to plate-loaded or MTS versions. |
| Alternating Biceps Curl (Dumbbell) | 161 | alternating-bicep-curl-with-dumbbell | 1 → 2 | Labelled "One arm" / "Other arm": no frame shows both arms down. |
| Leg Press Calf Raise (Plate-Loaded) | 189 | calves-press-on-leg-machine | 1 → 2 | Ankles flexed → extended (confirmed with a colour overlay). The movement is small. |
| Lying Leg Raise | 190 | flat-bench-leg-raises | 1 → 2 | On the floor; no bench is drawn. |
| Decline Chest Press (Machine) | 157 | decline-chest-press | **2 → 1** | Same machine series as the incline press accepted in 1.5.1. The exact machine type can't be identified. |
| Standing Hip Adduction (Cable) | – | hip-adduction | **2 → 1** | Side-on to a low pulley with an ankle cuff. The leg goes out toward the stack, then in. |
| Underhand Row (Barbell) | – | reverse-grips-bent-over-barbell-rows | 1 → 2 | Underhand grip. |
| Bulgarian Split Squat (Barbell) | – | one-leg-squat-with-barbell | 1 → 2 | Seen from behind, rear foot on the bench. |

Not shipped: `air-bike` looks like a bicycle crunch, but frame 2 is hard to read and neither
frame shows the start, so it is only `plausible`. The file name must never be used for the Air
Bike cardio machine.

## 3. Video links

- **Leads:** the kinetic-place dataset has 906 YouTube IDs. 79 of them are for exercises in the
  top 200 (52 in the top 100). I confirmed them in my own clone at 6719ea1. They are unchecked
  leads.
- **Title pre-screen** (before any request):
  - The rule: the title must name the same exercise and the same equipment or variation.
  - An unqualified lift name is accepted only for the barbell competition lifts (bench press,
    deadlift, sumo deadlift).
  - Mistakes, tips, comparison, variations and workout videos are excluded.
  - **42 excluded**, each with a reason in the log. The commonest reasons: equipment, machine or
    attachment not named, or a different machine type (24); a different variation or exercise
    (8); mistakes, tips,
    comparison, variations or workout videos (10). Each exclusion is counted under one main
    reason.
- **oEmbed:** 37 requests to `https://www.youtube.com/oembed?format=json&url=<watch url>`, one
  every 2 seconds, between 03:43:56 and 03:45:11 UTC on 16 Dec 2026. I validated each ID before
  the request, and the request carried no personal data. Result: **37 × HTTP 200** (the video
  exists and embedding is allowed). All 37 titles matched the dataset's titles and still passed
  the title rule, so **37 are included**. Every request, with its status, title, channel and
  time, is logged under `videoChecks` in the log.
- **In the app:** a card headed **Video link (not reviewed by Forge)**.
  - It shows the title, the channel and "The link was checked on 16 Dec 2026, but Forge has not
    watched the video. If it differs from the written steps, follow the steps."
  - The video plays in the existing tap-to-load `youtube-nocookie.com` embed, and nothing loads
    before the tap. "Open in YouTube" is beside it.
  - The labelled YouTube search link stays.
  - `VERIFIED_VIDEOS` stays empty, and nothing is called "verified".
- **Manifest:** each link records `availability` (`method`, `httpStatus: 200`,
  `embeddable: true`, `checkedAt`) and `verification` (`not-reviewed`, date, notes, log).

## 4. Manifest and credits

- **The manifest:** `src/data/exercises/demoManifest.json` (schema 1) is written by
  `scripts/demo-images.py` from the two logs. Each entry has:
  - the source;
  - the licence and its URL;
  - the original file names (and, for images, the crop boxes);
  - the Forge exercise id and name;
  - the attribution text;
  - the verification status, date and notes, and which log holds the details.

  The app reads compact lists generated alongside it (`demoImageList.ts`, `demoVideoList.ts`).
- **Credits screen:** Settings › About & privacy › Exercise illustrations now opens
  **Demonstration credits** (`src/app/settings/credits.tsx`). It is built entirely from the
  manifest and shows:
  - the summary counts and licence totals;
  - the status legend with counts;
  - the Everkinetic source, original files and licence links;
  - all 98 illustrated exercises, with their original file names, status and date;
  - all 37 video links, with title, channel, status and check date;
  - the entry that was checked but not shipped.

  The manifest is imported only by this screen, so it loads with that screen's own chunk, not in
  the first download.
- **Tests:** `tests/demoManifest.test.ts` checks that:
  - every image under `public/demos` has a manifest entry with a licence and attribution;
  - no entry points at a missing file;
  - the compact lists match the manifest;
  - alignment is derived from the crop boxes;
  - statuses and dates are valid, and each named log exists;
  - every video is `not-reviewed`, has oEmbed 200 and a date, and matches the log;
  - the top-100 and top-200 coverage is as above;
  - the credits text is right;
  - only the credits screen imports the manifest.

## 5. Animation

- **The cross-fade:** `crossfade.ts` (pure, tested) and `DemoIllustration.tsx` fade the start
  frame into the end frame in one panel. No new media: it uses the same two WebP files.
- **No jumping:** each frame was cropped separately, so the script records both crop boxes, and
  the app places the two frames at one scale where they sit on the original canvas.
- **Timing:** each frame is held 1.2 s and the fade takes 0.6 s, as a CSS opacity transition.
  - **Full motion:** it plays 3 cycles (12.6 s) when the card appears, then stops on the
    side-by-side pair. Stop and Play are always shown.
  - **Reduced or no motion** (the app setting or the device's): it shows the still pair with
    **Play once**. With reduced motion, the app's CSS turns the fade into a plain swap.
  - If the device's setting arrives after the card has mounted, an automatic start stops.
- **Pausing:** the timer stops while the card is off screen (IntersectionObserver) or the page
  is hidden (`visibilitychange`), and carries on after.
- **Accessibility:** frame labels use a filled or hollow dot and bold text, not colour alone.
  The panel and the button have accessibility labels.

## 6. Offline, caching and bundle size

- **Images:**
  - Not precached: `shouldPrecache` excludes `demos/`.
  - The service worker caches each file in `forge-media-v1` the first time it is shown. Its
    `demos/` rule covers the new files without a change.
  - `demos/v1` keeps its name because the existing 180 files are byte-identical.
  - Images load only when an exercise page is opened.
- **Offline fallbacks:**
  - The written steps are in the database and always work offline.
  - An illustration never seen falls back to the drawing, with a note and "Try again".
  - Video cards say a connection is needed.
- **User links:** they are unchanged and still work (`src/core/videoLinks.ts` was not touched;
  W8 owns its sanitizer).
- **Build:** `node scripts/build-pwa.mjs --base /forge`, measured with
  `node e2e/perf.cjs bundle`. Before is 617eac6; after is this branch.

| | Before | After | Change |
|---|---|---|---|
| Initial JS (raw / gzip) | 5,838,168 / 1,854,170 | 5,852,249 / 1,858,893 | +14,081 / +4,723 |
| Lazy chunks | 98 | 99 | + `credits` (130,931 raw, 17,720 gzip; holds the manifest) |
| Lazy JS (raw / gzip) | 2,235,481 / 738,446 | 2,376,027 / 759,609 | +140,546 / +21,163 |
| Precache entries / bytes | 136 / 10,185,242 | 137 / 10,339,869 | +1 / +154,627 (all JS; the credits chunk is most of it) |
| Files under `demos/` in the precache | 0 | 0 | – |
| `dist/demos` | 181 files, 1,678,690 bytes | 197 files, 1,835,130 bytes | +16 WebP files (lazy, cached on view) |

## 7. Other changes

- **Machine setup on the exercise page:**
  - The Saved machine settings rows now show their note.
  - A new **Machine setup** section lists, for each machine the exercise was set up for or
    logged on:
    - the person's note on the machine (`equipment.notes`);
    - the settings from the latest workout on it (`exercise_logs.settings_json`, with the day),
      when they differ from the saved settings.
  - It reads from `src/db/repos/machineSetup.ts` and is read only. Tests are in
    `tests/machineSetup.test.ts`.
- **Step text** (audit §7):
  - Three shared family steps were corrected with one-line edits:
    - lateral raise: "Brace your midsection and keep your torso still.";
    - skull crusher: "Start with your arms straight and the weight over your shoulders.";
    - hip adduction: "Keep your torso tall and your midsection braced.".
  - The library version goes to 3, so existing databases re-seed the built-in instructions.
  - Tests are in `tests/exerciseStepFixes.test.ts`.

## 8. Browser check

`node e2e/demonstrations.cjs <dist>`: **18/18 passed** on the final build. These are Chromium
emulation runs, not physical devices or Safari. The 11 checks from 1.5.1 still pass, updated for
the fade being the default with full motion. New checks:

- the cross-fade swaps opacity (sampled 1/0 → 0.5/0.5 → 0/1);
- Stop shows the pair, and Play starts the fade again;
- no frame changes in 4.5 s off screen or in 4 s with the page hidden, and it resumes after both;
- the not-reviewed video label, with title and channel from the manifest and no request before
  the tap;
- Standing Hip Adduction (Cable) frames and credit;
- the alternating curl's labels;
- the credits screen's counts, statuses and rows checked against the manifest file;
- reduced motion: a still pair with "Play once", one cycle, then back to the pair (5.8 s);
- no requests to other hosts and no page errors.

Screenshots are in `docs/screenshots/phase12/W9/`:

- phone (390 × 844, dark, scale 2):
  - `08-bench-fade-iphone13-dark.jpg`;
  - `10-bench-video-link-not-reviewed.jpg`;
  - `12-alternating-curl-labels.jpg`;
  - `13-credits-iphone13-dark.jpg`;
  - `17-bench-reduced-motion-pair.jpg`;
- desktop (1280 × 800, light):
  - `15-hip-adduction-desktop-light.jpg`;
  - `16-credits-desktop-light.jpg`;
- Machine setup, from a seeded profile at scale 1:
  - `18-machine-setup-iphone13-dark.jpg`;
  - `19-machine-setup-desktop-light.jpg`.

## 9. Limits and what is left

- **Videos:**
  - No video has been watched. The 37 links are labelled "not reviewed" for that reason. A person
    should watch each one against the steps before any becomes verified.
  - oEmbed cannot tell a Short from a full video. The front squat link's title has hashtags, so
    it may be a Short.
  - Links can disappear or have embedding turned off later. The manifest's check date says when
    each was last confirmed.
- **Illustrations:**
  - Coverage of the top 100 is unchanged (47). The remaining top-100 exercises have no clean
    Everkinetic match. Wikimedia and wger were unreachable.
  - The decline press illustration shows a generic chest-press machine, and the calf-raise
    movement is small.
- **Size:** the credits chunk adds about 131 KB raw (18 KB gzip) to the precache. It could be
  cut with a separate trimmed credits file if that matters.
