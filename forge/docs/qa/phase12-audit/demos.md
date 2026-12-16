# Forge exercise demonstrations: sources, licences, coverage (audit, 2026-12-16)

Read-only research for Forge (978 built-ins; 90 shipped Everkinetic start/end illustrations, 0 verified
videos). Nothing in the repository was changed. All scripts, downloads and outputs are under
`<scratch>/p12/audit/demos/`
(called `$OUT` below). Licence statements are quoted from files read in this session; nothing here is a
guess, and where a thing could not be read it says so. This is not legal advice.

## Verdict in one paragraph

No new image, GIF or video source reachable from here is both openly licensed *for the media* and
acceptable under Forge's own rules (no AI-generated demonstrations). Everkinetic (CC BY-SA 4.0, already
used) is still the only clean image source; this audit opened 18 of its 139 not-yet-used drawing sets and
found **4 more visual matches inside the top 200** (+1 plausible) and 3 more outside it. free-exercise-db
images are explicitly *not* covered by its Unlicense and were scraped from the web upstream. Every
"open" GIF/3D/illustration set created in 2026 is either AI-generated, proprietary (Gym visual, MoveKit,
Your Move), non-commercial, or a re-host of the same scraped photos. **New:** the YouTube oEmbed endpoint
answered 200 from this environment, so existence/embeddability can now be checked mechanically; a video
still needs a person to watch it before it counts as verified, so verified videos stay **0**.

## 1. Source table

"Media licence clarity" asks: does a file in the repository state the licence of the *images/videos
themselves* (not just the code or JSON)?

| Source (checked at) | Media | Count / format | Licence, verbatim excerpt | Media licence clarity | Provenance risks | Verdict |
|---|---|---|---|---|---|---|
| **everkinetic/data** @ `446bb9a` (2022-02-20; same commit as Forge's log) | Line drawings, start/end | 252 sets / 511 PNG in `src/images-web` (up to 960 px, 78–360 KB); 293 exercises in `exercises.json` | `LICENSE.md`: "# Attribution-ShareAlike 4.0 International"; `package.json`: `"license": "CC-BY-SA-4.0"`; README: "Open data project based on http://everkinetic.com created by Greg Priday." | Clear (one licence for the whole repo, nothing excludes images) | Several files mislabelled/duplicated (7 duplicate groups, e.g. `t-bar-rows` = `smith-machine-incline-bench-press` = `smith-machine-dead-lifts`; `air-bike` is a bicycle crunch). Original site everkinetic.com not reachable. | **Use** (only clean source). 113 sets examined in 11.1, 18 more here. |
| **yuhonas/free-exercise-db** @ `1970b4a` (2026-12-14) | Photos, 2 per exercise | 887 exercises (`dist/exercises.json`), 1,746 JPEG (850×567 typical, 35–145 KB) | `LICENSE` (Unlicense): "This is free and unencumbered software released into the public domain." README: "**Exercise Images:** **Not covered by The Unlicense.** These images were originally sourced from the web without confirmed copyright clearance. Do not assume they are public domain" (commit `08cad3e`, 2026-12-14; earlier `31126ce`: "I can't vouch for the images"). Kaggle metadata says CC0 but "Images are not included here." | Clear that images are **not** licensed | All 1,721 distinct image blobs are byte-identical (git blob hash) to wrkout/exercises.json's images. Samples show studio photography with a "BODY BUILDING" logo on the model's clothing and FreeMotion / TuffStuff / Iron Grip branding. Issues #2, #12, #13 ask about image copyright; #13 still open (comments unreadable, see Blockers). | **Do not use** images. JSON (Unlicense) is fine as metadata only. |
| **wrkout/exercises.json** @ `5994bea` (2025-02-16) | Same photos (upstream) | 1,746 JPEG | `CONTRIBUTING.md`: "Currently all exercises have two images, these have been scrapped off the internet, therefore l do not own the copy right for these images and would advise against using them in comercial projects." README advertises a paid dataset at wrkout.xyz. | Clear: owner disclaims rights | Upstream of free-exercise-db and gengyueworks. Issue #305 (image licence) open. | **Do not use.** |
| **wger-project/wger** @ `44761f1` (2026-12-10), depth-1 clone | Exercise images & videos | **Not in the repo**: only 2 test JPEGs (`wger/exercises/tests/*.jpg`). `download-exercise-images.py`: "Download exercise images from wger.de and update the local database". | README: "Application Code: AGPL-3.0-or-later" / "Exercise/Ingredient Data: Creative Commons (see individual entries)". `core/fixtures/licenses.json`: CC-BY-SA 3, CC-BY-SA 4, CC0, CC-BY 4, ODbL. Image model fields (test fixture): `license`, `license_author`, `license_author_url`, `license_derivative_source_url`, `is_ai_generated`. | Per item, but the per-item records live only on wger.de | Mirror (below) shows wger holds Everkinetic drawings re-uploaded with WordPress size suffixes (e.g. `Narrow-stance-hack-squats-1-1024x721.png`), so part of wger duplicates Everkinetic. | **Not usable now** (wger.de unreachable). Best future source for photos, item by item. |
| rubyosborne/sol-exercise-assets @ `3723677` (2026-07-24) — wger mirror | wger images | 273 files in 192 wger-UUID folders (png/jpg/webp/gif/avif/jfif) | README: "Exercise images from wger, licensed CC-BY-SA 3.0/4.0. Changes may have been made." CREDITS.md per-record lines: "Author: … Source: wger | Licence: see record" — the records are not in the repo. | Unclear per image (no per-image author/licence; `is_ai_generated` not carried) | Third-party re-host; attribution incomplete. | **Do not use**; at most a pointer to wger UUIDs to check on wger.de later. |
| **exercemus/exercises** @ `0ee5b74` (2025-07-31) | None; 24 YouTube URLs | 872 exercises, 0 images (`images/.gitkeep`) | `LICENSE`: MIT (code). README: "all exercises in this repository have a license associated with them that you must follow." Only 1 record carries a licence ("CC-BY-SA 3"). | n/a (no media) | YouTube URLs unverified. | **No media.** 24 video URLs are leads only. |
| **kinetic-place/exercises-json** @ `6719ea1` (2026-11-06) | None; YouTube references | 908 exercises, 906 with a YouTube id/title/channel | README: "the videos belong to their channels, and one can go private or be taken down after a release." Data: "MIT © Kinetic.place". | n/a (links, not media) | Channel quality varies (29 entries from a channel named "how to lose weight with the keto diet"; one pull-up "video" is a Short titled "✅ 5 pull-up tips"). | **Leads only** for video review (79 of top 200). |
| movekit-dev/exercise-database @ `b660cc8` (2026-12-14) + movekit SDK | 3D MP4 + posters (hosted) | 697 exercises; repo holds metadata only | `NOTICE`: "This repository contains metadata ONLY. No video or poster binary files are distributed here. MoveKit 3D exercise animation videos (.mp4), poster images … are excluded from CC BY 4.0 and MIT." / "Do not ship watermarked previews in production apps, mirror or redistribute raw MoveKit media". | Clear: media **excluded** (commercial) | Paid packs. | **Do not use** media. |
| hitmanrepo/open-exercise-illustrations @ `2786aef` (2026-10-03, 1 commit) | Rendered start/end stills | 415 exercises, 796 WebP (~24 MB, mostly 768×1024) | `LICENSE`: CC0 1.0. README: "**AI-generated illustrations. Not reviewed by a qualified coach or medical professional.**" | Clear (CC0), but AI output | AI-generated; "equipment may shift slightly between the start and end frames". | **Reject** (Forge does not ship AI-generated demonstrations). |
| AlexMollard/Open-Exercise-Art @ `0f11ea4` (2026-10-15) | Single-frame stills | 562 PNG + 562 SVG | `LICENSE-ARTWORK.md`: "offered under Creative Commons Attribution-ShareAlike 4.0". `PROVENANCE.md`: "generated with Codex's built-in image-generation tool … Their [Everkinetic, Workout Guide] source poses and equipment were used as reference". Code GPL-3.0-or-later. | Clear, but AI output | AI-generated; poses referenced from CC BY-SA sets; stills only (no start/end). | **Reject** (AI; one frame). |
| ozansozuozgit/flow-exercise-dataset @ `961bb27` (2026-09-13) | 3-frame SVG animations | 1,257 animations / 3,771 SVG (~44 MB) | `ARTWORK-LICENSE`: "SPDX-License-Identifier: CC0-1.0 … No warranty or third-party rights clearance is provided." `NOTICE.md`: "Generation metadata reports OpenAI Image Gen … Only 13 original prompt files remain; 1,244 are not retained." | Stated, with explicit no-clearance caveat | AI-generated; incomplete generation trail. | **Reject** (AI; provenance unproven by its own notice). |
| SalvadorRomeroB/zekt-exercise-illustrations @ `d5c8c88` (2026-09-30) | SVG start/end | 108 drawings / 216 SVG | `ATTRIBUTION.md`: "adapted from the Everkinetic exercise illustrations … licensed under CC BY-SA 4.0" (recoloured, split, 3 traced). | Clear | Pure derivative of Everkinetic. | **No gain**: use Everkinetic originals instead. |
| hasaneyldrm/exercises-dataset @ `7455efa` (2026-07-16; 24k stars) and its forks | GIFs + thumbnails | 1,324 GIF + 1,324 JPG at 180×180 | `LICENSE` "MEDIA EXCEPTION": "It DOES NOT cover the exercise media in the `images/` and `videos/` directories. That media is © Gym visual … Cloning this repository does not grant you any license to the media; obtain your own from Gym visual." | Clear: media proprietary | Commercial (Gym visual). Forks (Devillmy, wangmuerxiao, lwq200, frankdeng98, AkiroMusic, Johnson-Jia) inherit this. | **Do not use.** |
| CodeWithCJ/SparkyFitnessExerciseLibrary @ `31d32aa` (2026-12-05) | MP4 + WebP | 55 MP4, 108 WebP | `LICENSE`: "use, copy, modify, and distribute the Software for **non-commercial purposes only**" (covers "images, animations, and videos"). `NOTICE.md`: 25 videos from Your Move "free for commercial use, credit required, and not to be sold or redistributed as a standalone product or video library … Do not use these videos to train a machine-learning model". Own videos "generated" (docs/prompts/image-to-video.md). | Clear but restrictive | NC + generated media; Your Move terms only quoted second-hand (ymove.app not reachable). | **Do not use.** Your Move's own terms could be read later (see plan). |
| gengyueworks/gym-exercise-guide @ `ed41bb3` (2026-08-07) | Photos + AI photos | 2,193 distinct JPEG blobs | `LICENSE`: Unlicense ("content released into the public domain"). README: images "来自 yuhonas/free-exercise-db … 属于公有领域" (claims public domain) and "AI 生成的照片级男女演示图". | Misstated | 1,652 blobs identical to free-exercise-db's scraped images, relabelled public domain; rest AI-generated. | **Reject** (licence laundering). |
| @repdb/exercises (npm), @bryllim/workout-guide (npm), fithero-exercises / dziku-exercises (npm) | — | — | From phase 11.1 (not re-read): RepDB proprietary + "original works generated with AI tooling"; bryllim CC BY-SA, 76 frames are recoloured Everkinetic, rest of unclear method; fithero/dziku text only. | — | — | **No** (unchanged). |
| Found but not evaluated individually | GIF/MP4 | JahelCuadrado/ExerciseGymGifsDB (1300+ GIFs), mohamedatef90/exercise-library (1,112 GIFs), O-ELMA/exercise-dataset (1,269 GIFs), exercisedb-pro (MP4, "ExerciseDB Pro"), ymove-app (paid API), ExerciseDB/exercisedb-api (AGPL code, media via API), olwal/exercises.json-ai-visuals ("AI-generated exercise video demonstrations"), gellyfish-ai/gymbells ("free non-commercial tier"), dfourmarvel/posekit (AGPL procedural figures) | Not read | — | Descriptions alone signal commercial, AI or NC media; the GIF counts match the Gym visual/ExerciseDB catalogue sizes (inference, not checked). | Not pursued. |

Searches run (GitHub REST `search/repositories`, 25 queries, and `search/issues` for the two upstream repos, results in `$OUT/search/`; npm
registry search, 8 queries). GitLab search returned HTTP 429 and was not retried.

## 2. Coverage estimate for the top 200

**Top-200 list** (`$OUT/data/top200.json`): ranks 1–111 are `src/data/exercises/popular.ts` in order;
ranks 112–200 are the remaining non-duplicate built-ins ordered by how often the premade sessions
(`src/data/premade/sessions`, 84 sessions) use them (2 × slot + alternates), then beginner first, then
name. Composition: 155 strength, 14 cardio, 11 calisthenics, 5 rehab, 5 mobility, 4 stretching,
4 plyometric, 2 strongman. Forge data came from a vitest probe (`$OUT/forge-dump.probe.ts` →
`$OUT/data/forge-exercises.json`).

**Method.** Each top-200 exercise was compared with (a) Everkinetic's 252 sets: the phase 11.1 log
(90 verified, 28 rejected) plus name screening of the 139 unused sets and opening 18 of them; (b)
free-exercise-db's 887 exercises: name and equipment reviewed by hand for 148 ids (the rest by an
automatic token match, marked as such), plus 10 sets opened; (c) kinetic-place's YouTube references
by automatic token match (score ≥ 0.6), unreviewed. Full per-exercise detail:
`$OUT/candidate-mapping.json`.

| | Top 100 | Top 200 |
|---|---|---|
| Everkinetic, verified and shipped (1.5.1) | **47** | **53** |
| Everkinetic, new visual match in this audit (needs second review + log entry) | 0 | **4** (`triceps-extension-machine-selectorized`, `biceps-curl-dumbbell-alternating`, `leg-press-calf-raise-45-degree`, `leg-raise-lying`) |
| Everkinetic, plausible (machine type unclear) | 0 | 1 (`decline-press-selectorized`) |
| Everkinetic rejected before / no drawing | 19 / 34 | 21 / 121 |
| **Lawful image coverage reachable now** | **47 %** | **26.5 % → 28.5 %** (57/200) |
| free-exercise-db exact / plausible by metadata (licence-blocked, *not* usable) | 62 / 22 | 96 / 37 |
| YouTube leads from kinetic-place (unverified) | 52 | 79 |
| Verified videos | 0 | 0 |

Everkinetic matches outside the top 200 found here: `hip-adduction-cable` (start = frame 2),
`bent-over-row-barbell-underhand`, `bulgarian-split-squat-barbell`; plausible: `crunch-bicycle`
(Everkinetic's file is named `air-bike`).

Reading the numbers: Everkinetic is exhausted for the top 100 (every top-100 candidate was already
looked at in 11.1). The top-200 gain is 4–5 exercises. free-exercise-db would cover roughly two thirds
by metadata, which is why it is tempting, but its images cannot be licensed by anyone reachable.

## 3. Sample visual verification

Frames were extracted from the git objects into `$OUT/dl/samples/<source>/` (untrusted data) and
viewed as side-by-side composites in `$OUT/samples-view/` (left = file 1 / `0.jpg`, right = file 2 /
`1.jpg`). SHA-256 of every source frame: `$OUT/samples-view/manifest.json`. Compared against Forge's
written steps for the exact id.

**Everkinetic (18 sets, CC BY-SA 4.0)**

| Set (view file `everkinetic--<set>.jpg`) | Compared with | Result | What the drawing shows |
|---|---|---|---|
| triceps-extensions-using-machine | triceps-extension-machine-selectorized | **Match** (1→2) | Seated, upper arms on a front pad; elbows bent, then straight |
| alternating-bicep-curl-with-dumbbell | biceps-curl-dumbbell-alternating | **Match** | Standing; one arm curled, then the other |
| calves-press-on-leg-machine | leg-press-calf-raise-45-degree | **Match** (small but visible) | 45° plate-loaded sled, legs straight, ankles flexed then pointed |
| flat-bench-leg-raises | leg-raise-lying | **Match** | On the floor (no bench drawn despite the name), straight legs raised to ~70° |
| hip-adduction | hip-adduction-cable | **Match**, frames reversed | Side-on to a low pulley, ankle cuff on near leg; leg out (frame 2) → legs together (frame 1). Not the adduction *machine*. |
| reverse-grips-bent-over-barbell-rows | bent-over-row-barbell-underhand | **Match** | Underhand grip, hinged, row to the abdomen. Not the overhand Bent-Over Row (#16). |
| one-leg-squat-with-barbell | bulgarian-split-squat-barbell | **Match** | From behind: bar on back, rear foot on a low bench, lowering |
| decline-chest-press | decline-press-selectorized | Plausible, frames reversed | Reclined seat, lever arms from above; machine type not identifiable |
| air-bike | crunch-bicycle | Plausible | Bicycle crunch — **mislabelled**; would be wrong for `stationary-bike-air-bike` |
| preacher-curl-with-machine | preacher-curl-selectorized | Mismatch | No preacher pad; elbows unsupported |
| lying-triceps-extension-with-dumbbells | skull-crusher-dumbbell | Mismatch | One dumbbell in both hands; Forge uses one in each hand |
| body-leg-lifts | leg-raise-lying | Mismatch | Standing bodyweight leg curl, hand on wall |
| dumbbell-raise | lateral-raise-dumbbell-seated | Mismatch | Standing upright-row-like raise |
| seated-rear-lateral-cable-raise | rear-delt-fly-cable | Mismatch | Seated, low pulleys, arms from the sides |
| seated-overhead-triceps-extension-with-barbell | overhead-triceps-extension-ez-bar | Mismatch | Straight barbell, not EZ bar |
| front-raises | front-raise-dumbbell | Mismatch | One dumbbell, raised only to chest height |
| single-leg-squat-with-barbell | — | Unusable | Two near-identical frames |
| wide-stance-squat-with-barbell | — | No Forge target | Wide-stance back squat; Forge has no such id |

**free-exercise-db (10 of 12 extracted sets viewed; all licence-blocked regardless of result)**

| Set (view file `free-exercise-db--<set>.jpg`) | Compared with | Result | Notes |
|---|---|---|---|
| Bent_Over_Barbell_Row | bent-over-row-barbell | Match | Studio photos, logo on shirt |
| Barbell_Hip_Thrust | hip-thrust-barbell | Match | Commercial gym photos |
| Face_Pull | face-pull-cable | Match | FreeMotion placard visible |
| One-Arm_Dumbbell_Row | single-arm-row-dumbbell | Match | "BODY BUILDING" logo on clothing |
| Split_Squat_with_Dumbbells | bulgarian-split-squat-dumbbell | Match | Rear foot on bench (name says "split squat") |
| Goblet_Squat | goblet-squat-dumbbell / -kettlebell | Mismatch / match | It is a kettlebell |
| One-Arm_Kettlebell_Swings | kettlebell-swing | Mismatch | One-arm; Forge's is two-handed |
| Plank | plank | Partial | Frame 0 is a kneeling set-up |
| Hanging_Leg_Raise | leg-raise-hanging | Mismatch | Knees bent (knee raise), head cropped, TuffStuff branding |
| Leg_Press | leg-press-45-degree | Match | 45° plate-loaded, Iron Grip plates |
| Sumo_Deadlift, Seated_Calf_Raise | — | Extracted, not viewed | — |

Mismatches by name in both sources (air-bike, flat-bench-leg-raises without a bench, Goblet Squat with a
kettlebell, "Split Squat" that is Bulgarian, Hanging Leg Raise with bent knees) confirm that nothing may
be mapped by name.

## 4. Videos and animation

- **Openly licensed exercise video sets (CC BY / CC0):** none found on GitHub, GitLab (rate-limited) or
  npm. The video-bearing sets are commercial (MoveKit, exercisedb-pro, ymove-app API), non-commercial
  (SparkyFitness), AI-generated (olwal, SparkyFitness's own) or GIFs © Gym visual.
- **Your Move free videos** (ymove.app/free-exercise-videos): only known second-hand from SparkyFitness's
  NOTICE ("free for commercial use, credit required, … not to be sold or redistributed as a standalone
  product or video library … Do not use these videos to train a machine-learning model"). ymove.app was
  not tested (not on the reachable list). A library of bundled demo videos inside Forge may conflict with
  "not redistributed as a standalone video library"; the owner would need to read the original terms or
  ask Your Move in writing.
- **YouTube oEmbed (one attempt, 2026-12-16T03:02:07Z):**
  `GET https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=hWbUlkb5Ms4` →
  **HTTP 200**, `{"title":"How To Bench Press With Perfect Technique (5 Steps)","author_name":"Jeff Nippard",…}`
  (saved in `$OUT/dl/oembed/`). The id came from kinetic-place's data. So existence and embeddability can
  now be checked from this environment (the 11.1 blocker no longer applies). It was **not watched**, so it is
  not a verified demonstration, and no other id was checked.
- **Embedding in principle:** Forge never copies the video; the uploader's embedding setting (oEmbed
  401/403 when off) and YouTube's terms govern it, and Forge already loads only on tap from
  youtube-nocookie.com inside its CSP (`frame-src https://www.youtube-nocookie.com https://player.vimeo.com`,
  `scripts/pwa/lib.mjs:150`). Embedding does not give offline playback; downloading or re-hosting
  YouTube videos is not permitted, so videos can never be an offline fallback.
- **Two-frame animation (cross-fade) from Everkinetic:** showing the two shipped WebP frames alternately
  with CSS opacity changes is presentation of the same two files; Forge's existing credit ("Cropped,
  resized and converted to WebP") covers them. If Forge instead *bakes* an animated WebP/GIF, that file is
  Adapted Material under CC BY-SA 4.0 §1(a): it must carry the credit, say what changed ("combined into a
  looping animation"), and be offered under CC BY-SA 4.0 (§3(b)) — exactly as the converted stills already
  are. ShareAlike attaches to the adapted image, not to Forge's code. Frame order must come from the log
  (two of this audit's matches have start = frame 2). Respect reduced motion: show both frames side by side.

## 5. Recommended plan

1. **Sources.** Everkinetic only, for now: add the 4 top-200 matches and 3 outside matches after a second
   person repeats the check (write `saw`, frame order and SHA-256 into the 11.1 log; the frames' SHA-256
   are in `$OUT/samples-view/manifest.json`), then re-run `scripts/demo-images.py`. Screen the remaining
   121 unused Everkinetic sets against all 978 exercises (not just the top 200). Do not use free-exercise-db,
   wrkout, gengyueworks, Gym visual forks, MoveKit, SparkyFitness or any AI-generated set.
2. **wger later, item by item:** when wger.de is reachable, query each candidate exercise's images with
   their `license`, `license_author`, `license_author_url`, `license_derivative_source_url` and
   `is_ai_generated`; accept only CC0 / CC BY / CC BY-SA with a named author and `is_ai_generated=false`;
   skip images that are Everkinetic re-uploads (use the originals). Priority gaps: barbell bent-over row,
   single-arm DB row, hip thrust, Bulgarian split squat (DB), face pull, plank, kettlebell swing,
   farmer's carry, hanging leg raise, standing overhead press, 45° leg press.
3. **Videos:** keep `VERIFIED_VIDEOS` as the only place a video becomes "verified". Build a review queue
   from leads (kinetic-place: 52 of top 100; exercemus: 24), run oEmbed for existence/embedding (now
   possible here), and have a person watch each one against Forge's steps before adding it. Prefer one
   video per top-100 exercise; record channel, title, `startSec`, `verifiedOn`, reviewer.
4. **Manifest fields** (one record per media item, superset of today's `DemoImage` + log):
   `exerciseId`, `mediaType` (`image-pair` | `animation` | `video-embed` | `link`), `source`
   {`id`, `name`, `repository`/`url`, `commit` or `version`}, `originalFiles` [{`path`, `sha256`, `role`}],
   `servedFiles` [{`path`, `sha256`, `bytes`, `width`, `height`}], `licence` {`spdx`, `url`, `evidence`
   (file + quote)}, `attribution` {`creator`, `creditLine`, `sourceUrl`}, `changes`, `shareAlike`,
   `aiGenerated` (must be `false`), `mapping` {`match`: exact|plausible, `saw`, `frameOrder`, `equipment`,
   `start`, `end`}, `verification` {`status`: candidate|verified|rejected, `reviewers`, `date`, `method`,
   `reason`}, for videos `availability` {`oembedStatus`, `checkedOn`, `embeddable`, `title`, `channel`},
   and `recheckAfter`.
5. **Attribution UI:** keep the credit line under each illustration/animation, the "Original images" and
   licence links, the About › Data sources rows and `ATTRIBUTION.txt`; add "combined into an animation" to
   changes if a baked animation is ever shipped; for embeds show "Video: <channel> (YouTube)".
6. **Keep media out of the initial download:** unchanged design — `demos/` excluded from precache
   (`shouldPrecache`), cache-on-first-view in `forge-media-v1`, drawing + steps as the offline fallback.
   Optionally add a user-initiated "Save demonstrations for offline" (≈1.6 MB today, ≈1.7 MB with the
   new sets). Native builds: bundle the WebP files only if wanted (≈1.7 MB).
7. **Expected verified coverage:** images — top 100 stays **47 %**, top 200 rises to **28.5 %** (57)
   with the Everkinetic additions; anything beyond needs wger (unknown yield, each item checked) or
   commissioned original drawings. Videos — **0 %** until people watch them; candidate leads exist for
   52 % of the top 100.
8. **Cannot be done (lawfully, from here):** ship free-exercise-db/wrkout photos; ship Gym visual GIFs or
   MoveKit/ymove media without a paid or written licence; re-host or download YouTube videos; declare a
   video verified without watching it; use AI-generated sets under Forge's policy; reach wger.de or
   Wikimedia Commons.

## 6. Blockers (exact errors)

- **GitHub REST `repos/*`** for non-session repositories: `gh api repos/yuhonas/free-exercise-db` and
  `…/issues/13/comments` → HTTP 403 `"GitHub access to this repository is not enabled for this session. …"`.
  `search/*` endpoints worked; git clone over github.com worked.
- **github.com issue pages via curl** (`https://github.com/yuhonas/free-exercise-db/issues/13`, `/2`, `/12`,
  `wrkout/exercises.json/issues/305`) → HTTP 403, 736-byte body with the same message. Issue bodies were read
  through `search/issues`; the comment threads were not readable.
- **GitLab** `https://gitlab.com/api/v4/projects?search=exercise%20images…` → HTTP 429 (not retried).
- **wger.de, commons.wikimedia.org, everkinetic.com:** not retried, per instructions (refused / DNS in 11.1).
- **ymove.app:** not tested (not on the reachable list), so Your Move's terms are second-hand.
- **YouTube oEmbed:** not a blocker any more (HTTP 200). Watching videos needs a person.

## 7. Side findings in Forge's text (affect mapping checks)

- `lateral-raise-dumbbell-seated`: "Sit on the end of a bench…" then "Stand tall with a slight forward lean…".
- `skull-crusher-dumbbell`: two set-up lines ("…a dumbbell in each hand…" and "…holding the weight…").
- `hip-adduction-cable`: "Sit or stand tall…" for a standing exercise.

## 8. Files

- `$OUT/candidate-mapping.json` — top-200 mapping (Everkinetic, free-exercise-db, YouTube leads; class, usability, frames with SHA-256), plus `everkineticAuditOutsideTop200`.
- `$OUT/data/top200.json`, `$OUT/data/forge-exercises.json`, `$OUT/data/auto-candidates.json`.
- `$OUT/samples-view/*.jpg` (31 composites) and `manifest.json`; raw frames in `$OUT/dl/samples/`.
- `$OUT/scripts/match.py`, `sample.py`, `build_mapping.py`; `$OUT/forge-dump.probe.ts`.
- Clones (blobless, untrusted): `$OUT/dl/<owner>_<repo>/`; oEmbed response `$OUT/dl/oembed/`.
