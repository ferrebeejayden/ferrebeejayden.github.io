# Exercise education, discovery and the muscle map

This document covers how Forge teaches built-in exercises (drawings, written instructions,
breathing and safety, illustrations, videos), how substitutes are chosen, how the exercise
library's filters work, and what the muscle map does and doesn't show. Everything here works
offline except loading a video, and the first view of an illustration (section 2).

## 1. What every built-in shows

The exercise screen's **About** tab shows, for all 978 built-in exercises:

| Section | Source | Coverage |
|---|---|---|
| Demonstration (animation or pictogram) | `src/features/exercises/movements.ts`, `pictograms.ts` | 978 / 978 |
| Checked line illustration, start and end, shown side by side or cross-faded (web app) | `src/data/exercises/demoImages.ts` (Everkinetic, CC BY-SA 4.0), recorded in `demoManifest.json` | 98 / 978 (47 of the top 100 and 58 of the top 200 most used); the drawing is still one tap away |
| Muscles: front/back map plus "Main muscles" and "Also works" lists | `primary`, `secondary` | 978 have main muscles; 853 also list assisting muscles (the other 125 show "None listed") |
| Also called, category and movement | `aliases`, `category`, `pattern` | 978 / 978 (aliases where the library has them) |
| Equipment and setup | `equipment`, the first instructions | 978 / 978 |
| Steps | the remaining instructions | 978 / 978 (at least 4 instructions each, setup included) |
| Form cues | `cues` | 978 / 978 (at least 3 each) |
| Common mistakes | `mistakes` | 978 / 978 (at least 2 each) |
| Breathing and safety | `src/data/exercises/guidance.ts` | 978 / 978; 217 with family-specific wording |
| My notes | `exercise_prefs.notes` | any exercise, edited in place |
| Progression | `exercise_prefs.progression`, `increment_kg`, `target_rir` | any exercise; Edit offers the methods that fit how it is tracked (weight and reps, reps only or no load, time, distance) and the card names the method the workout will use (`methodFor`) |
| Alternatives | substitutes by tier (section 4) | 978 / 978 |
| Videos | verified list (empty), checked links not reviewed by Forge, your own link, machine links, YouTube search | see section 3 |
| Machine setup | `equipment.notes`, the latest `exercise_logs.settings_json` per machine, saved settings and their notes | exercises you have set up or logged on a machine |

Setup and steps come from the same `instructions` list. The library builder always writes
equipment setup first; `builtinSetupSteps(id)` in `src/data/exercises/library.ts` says how
many of them there are, and `splitInstructions` (`src/features/exercises/education.ts`) splits
them. Rehab entries end with a general safety note, which is shown on its own under the steps.
Custom exercises have no known split, so all their instructions are shown as steps.

`educationCoverage(EXERCISES)` works these numbers out, and `tests/movements.test.ts` checks
that every built-in has steps, mistakes, main muscles and alternatives.
`tests/exerciseGuidance.test.ts` checks breathing, safety and demonstration coverage.

### Breathing and safety

`guidanceFor()` in `src/data/exercises/guidance.ts` gives one breathing sentence and a few short
safety points. It is written once per movement pattern, replaced by the kind of training for
Olympic lifts, jumps, cardio, mobility, stretching and rehab, and by 57 families that need
their own words (carries, kettlebell swings, gymnastics skills, strongman lifts, foam rolling…).
Heavy barbell presses add a spotter or safety-arm note, barbell squats and lunges a safety-pin
note, and Smith machine work a safety-stop note. Every entry ends with "Stop if you feel sharp
or unusual pain." Rehab entries keep their "not a treatment" note. The wording makes no medical
claims (the same check as `tests/exercises.test.ts`).

Custom exercises get the guidance for their movement pattern, or for the built-in they are
**based on**, labelled "General guidance for this kind of movement".

## 2. Demonstrations

### Animations

24 original stick-figure animations cover the main strength movements. Each is two or three
key poses of one figure. Poses are joint angles, so bones keep their length and limbs move in
arcs. Hands and feet that hold something (the floor, a bar, a bench) are worked out again for
every frame so they stay in place while the body moves.

Animations are chosen by **exercise family**, not by movement pattern. An animation is only used
where it matches how the exercise is done: the lying press animates bench presses but not dips,
which share the push pattern. Cardio, mobility, stretching and Olympic lifts are never animated.

| Animation | Exercises | Animation | Exercises |
|---|---|---|---|
| Lying press | 43 | Leg curl | 11 |
| Squat | 27 | Pulldown | 10 |
| Pull-up | 21 | Calf raise | 10 |
| Hip hinge | 21 | Hip thrust | 9 |
| Curl | 20 | Crunch | 9 |
| Bent-over row | 19 | Seated row | 8 |
| Overhead press | 19 | Triceps pushdown | 6 |
| Split squat | 18 | Leg press | 6 |
| Push-up | 14 | Glute bridge | 6 |
| Lateral raise | 11 | Front raise | 5 |
| Jump squat | 5 | Pullover | 4 |
| Lying triceps extension | 4 | Leg extension | 4 |

That is **310 animated exercises** (267 strength, 33 calisthenics, 5 plyometric, 3 rehab and
2 strongman). The other **668** show a static pictogram from one of **27 pictogram families**
(bench, overhead, fly, row, pull, pullover, raise, shrug, curl, pushdown, squat, lunge, hinge,
bridge, leg extension, leg curl, calf, crunch, plank, rotation, carry, olympic, jump, run,
stretch, neck and stand). Every built-in has one or the other.

### Motion settings

- **Full motion:** the animation plays three repetitions when the screen opens, then stops.
  A Pause/Play button is always shown.
- **Reduced or off** (Forge's motion setting, or the device's reduce-motion setting): nothing
  moves on its own. The start and end positions are drawn side by side and described in words,
  with a "Play once" button.
- **Not animated:** the static pictogram.

Each demonstration is labelled as a simplified drawing, not a technique video, and is always
shown with the written steps. The drawings show one side of the body and leave out grip and
foot detail.

### Illustrations (web app): 98 checked

Since 1.5.1, built-ins with a checked illustration show it first, with a switch to the drawing:
90 in 1.5.1, and 8 more in Phase 12 (Triceps Extension (Machine), Alternating Biceps Curl
(Dumbbell), Leg Press Calf Raise (Plate-Loaded), Lying Leg Raise, Decline Chest Press (Machine),
Standing Hip Adduction (Cable), Underhand Row (Barbell) and Bulgarian Split Squat (Barbell); two
of them, the decline press and the hip adduction, start on the original's frame 2). They are Everkinetic's drawings by Greg Priday (CC BY-SA 4.0), cropped,
resized and converted to WebP. Every pair was opened and compared with Forge's steps for that
exact exercise (equipment, grip, stance, start and end) before it was mapped; 28 more were looked
at and rejected (wrong variation, mislabelled files, identical frames, cropped feet…). The record
of what was seen, frame by frame, is `docs/qa/phase11.1-demonstrations-log.json` and
`docs/qa/phase12-demonstrations-log.json`; sources, licences and blockers are in
`docs/qa/phase11.1-demonstrations.md` and `docs/qa/phase12-demonstrations.md`.

- **Manifest:** `src/data/exercises/demoManifest.json` records, for every illustration and video
  link, the source, licence and licence URL, original file names, the Forge exercise id,
  attribution text, verification status (`verified-by-review`, `plausible` or `not-reviewed`),
  date and notes. `scripts/demo-images.py` writes it from the logs, with the compact lists the
  app reads (`demoImageList.ts`, `demoVideoList.ts`). `tests/demoManifest.test.ts` checks that
  every shipped image has an entry with a licence and attribution, that no entry points at a
  missing file, and that the lists agree with it.
- **Cross-fade:** the two frames fade into each other in one panel (`crossfade.ts`,
  `DemoIllustration.tsx`), drawn at runtime from the same two files, at one scale and where the
  artist placed them on the shared canvas so the figure does not jump. With full motion it plays
  three cycles (12.6 s) and stops on the pair; Stop and Play are always shown. With reduced or no
  motion the pair is shown still with **Play once**, which shows each frame in turn once (the
  reduced-motion CSS makes it a plain swap). The timer pauses while the card is off screen or
  the page is hidden. Alternating exercises are labelled "One arm" / "Other arm" instead of
  Start / End.
- **Credits screen:** Settings › About & privacy › Exercise illustrations opens **Demonstration
  credits**, built from the manifest (sources, licences, status counts, every illustrated
  exercise with its original files and check date, every video link, and what was checked but
  not shipped). The manifest is imported only by that screen, so it is not in the first download.

- **Credit where it is shown:** "Image: Everkinetic (Greg Priday), CC BY-SA 4.0. Cropped, resized
  and converted to WebP." with links to the original files (pinned to the checked commit) and
  the licence; also under Settings › About & privacy › Data sources, and in
  `public/demos/v1/everkinetic/ATTRIBUTION.txt` next to the files.
- **Share-alike:** the converted images are adaptations, so they stay under CC BY-SA 4.0. That
  applies to the image files only, not to Forge's code or data.
- **Offline:** the files (about 1.7 MB for all 196) are not precached. The service worker keeps
  each one the first time it is shown (`forge-media-v1`), so an illustration seen once still
  shows offline. One that was never shown falls back to the drawing, with a note and "Try
  again". The written steps and drawings are always there.
- **Native builds** show the drawing: the files are served with the web app (`public/demos/`).
- **Lists** keep the pictogram thumbnails.
- **Adding more:** check the frames by eye against the steps, add the entry (with what you saw and
  each file's SHA-256) to the log, run `python3 -I scripts/demo-images.py --everkinetic <checkout>`,
  then `npx vitest run tests/demoImages.test.ts`. Never map by file name alone: several
  Everkinetic files are mislabelled or duplicated.

### Not used: AI-generated demonstrations

Forge doesn't use AI-generated images or videos of exercises. A generated demonstration can
look convincing and still show a wrong joint angle, an unsafe back position or an impossible
grip. Each one would need review by a qualified coach or physiotherapist before it could be
shipped, and Forge has no such review process. The stick figures are drawn by hand from the
written steps and kept deliberately simple, so they don't suggest more precision than they have.

## 3. Videos

### Verified videos: 0

Phase 12 adds **checked links that are not reviewed** (next section); none of them is verified.

`src/data/exercises/videos.ts` (`VERIFIED_VIDEOS`) maps a built-in exercise id to a checked
YouTube video. **It ships empty.** No video has been watched and checked against Forge's written
steps yet, and Forge never ships a video address it hasn't verified. A guessed or remembered
link could be gone, blocked from embedding, or show different technique. `tests/exerciseVideos.test.ts`
checks every entry the list does have.

How to add one:

1. Watch the whole video and check the technique matches the exercise's written steps and cues.
2. Check it exists and can be embedded using YouTube's oEmbed endpoint (free, no key):
   `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=<videoId>`.
   - A 200 response gives `title` and `author_name` (the channel).
   - 401 or 403 means the owner has turned embedding off, so don't add it.
   - 404 means the video is gone or private.
3. Add `{ videoId, title, channel, verifiedOn }` under the exercise id. Copy the title and channel
   exactly, use today's date for `verifiedOn`, and keep the list sorted by exercise id. Optional:
   `licence`, `attribution` (the credit line shown with it) and `startSec`.
4. Run `npx vitest run tests/exerciseVideos.test.ts`.

Which outside sources were considered for demonstrations (wger, Everkinetic, free-exercise-db,
commercial GIF APIs, YouTube, Wikimedia Commons), their licences, and the coverage table are in
`docs/qa/phase11-demonstrations.md`, updated by `docs/qa/phase11.1-demonstrations.md`. Videos
are still 0 verified: YouTube pages could not be opened from the session that did that work, so
no video could be checked.

### Video links not reviewed by Forge: 37

Some built-ins show a card headed **Video link (not reviewed by Forge)**. Each link came from
the kinetic-place/exercises-json dataset (MIT; 79 links for the top 200), was screened by title,
then checked once with YouTube's oEmbed endpoint: 37 answered 200 (exists, embedding allowed) and
all 37 titles name the same exercise and equipment, so all 37 are included. Nobody has watched
them, and the card says so and asks you to follow the written steps if they differ. The title,
channel and check date are shown; the video plays in the tap-to-load embed below. The manifest
records each check (`availability.httpStatus`, `checkedAt`, `verification.status: not-reviewed`),
and the request log is in `docs/qa/phase12-demonstrations-log.json`. The YouTube search link
stays under it.

### Search links

Every exercise without a verified video has a **Search YouTube — results not checked by
Forge** link to `https://www.youtube.com/results?search_query=<name>+form`. It opens YouTube's
own search results, and its caption names the search. Nothing is fetched until it's tapped.

### Your own links

- **Exercise video:** on any exercise's About tab, "Add your own video link". It is saved in
  `exercise_prefs.video_url`, so it works for built-in and custom exercises, and Edit and
  Remove are next to it.
- **Machine video:** in a gym's equipment sheet, "Video link" (`equipment.video_url`). It shows
  in the equipment sheet and on the About tab of every exercise you've used that machine for
  (saved settings or logged sets), with an Edit button that opens the machine.

### Machine setup

The About tab's **Saved machine settings** rows show each saved set's note too, and a
**Machine setup** section lists, for each machine the exercise was set up for or logged on, your
note on the machine (`equipment.notes`) and the settings logged with the latest workout on it
(`exercise_logs.settings_json`, with the day), when they differ from the saved settings
(`src/db/repos/machineSetup.ts`). It is read only.

Links are checked by `validateVideoUrl` (`src/core/videoLinks.ts`). They must:

- use https;
- be at most 500 characters;
- have a real host name (no IP addresses, no user names or passwords in the address).

Any https site can be saved. YouTube (`youtube.com`, `youtu.be`, Shorts, embed and live links,
with start times) and Vimeo links are recognised and can be embedded. Others open as links.

### Embedding

On the web, a recognised YouTube or Vimeo link shows a privacy note and a **Load video**
button. Nothing is loaded from the video site until it's tapped. After that, the player loads
from `www.youtube-nocookie.com` (YouTube's privacy-enhanced player) or `player.vimeo.com`
(with `dnt=1`) in a sandboxed frame. The note says the site can then see your IP address and
may store data on the device. The web app's content security policy allows frames from those
two hosts only. When the device is offline, the button is replaced by a message.

In the iPhone and Android apps, videos open in the YouTube or Vimeo app or the browser;
there's no in-app player.

## 4. Substitutes

`rankSubstitutes(target, candidates, ctx)` in `src/core/training/substitutes.ts` (pure) sorts
candidates into two tiers, each entry with a score, short reasons and flags:

- **Close matches:** the same movement — the same joint actions (presses at any bench angle
  count as one movement), at least one main muscle in common or the same family, the same kind of
  training and the same way of counting it (reps for reps, a hold for a hold). An incline Smith,
  machine or barbell press is a close match for an incline dumbbell press.
- **Same muscle, different movement:** trains a main muscle another way, labelled "Not a
  like-for-like press" (or row, squat…). A fly is never a close match for a press.

Ranking uses the movement first (family, pattern, bench angle, muscles), then the person:
favourites (+), exercises done in the last 30 days (+), the library's own alternatives (+) and
the gym's known kit (+). Exercises above both your level and the target's are flagged
**Harder**; one-arm or one-leg work is noted; machine, Smith, cable, band and bodyweight swaps
get a one-line note. Hidden exercises and equipment marked unavailable are left out (or flagged
when asked). The order is deterministic. Reads only: swapping never moves logs, records or ranks.

`substitutesFor(id, { gymId, limit, limitPerTier, includeUnavailable, includeHidden, only })`
(`src/db/repos/exercises.ts`) builds the context from the database. `alternativesFor(id, limit)`
keeps its signature and now returns the same ranking as full records.

Where they show:

- **Picker in replace mode** (`/exercises/pick?replacing=…`): "From your workout" (the
  `preferred` route param, comma-separated ids), then "Close matches" and "Same muscle, different
  movement", each row with a reason line and a More button (open guide, favourite, **Not at
  <gym>**, hide). The `gym` param picks the gym (default: the active gym).
- **About tab:** Alternatives grouped by tier with reasons; equipment not at the active gym is
  shown, flagged.
- **Workout builder:** the Swap sheet shows the reason under each pick.

### Hiding exercises and unavailable equipment

- **Hide** (exercise page → Manage, or a suggestion's More button) sets `exercise_prefs.hidden`.
  Hidden exercises are left out of search, pickers, suggestions and substitutes; their page
  still shows history, charts and records with a "Hidden" banner and an Unhide button.
  `hiddenExerciseIds()` returns them. Turn on **Show hidden exercises** in the filters to find one.
- **Not available here** (gym screen chips, or "Not at <gym>" on a suggestion) stores
  equipment kinds in `gyms.unavailable_json`. `gymEquipment()` subtracts them, so the "My gym"
  filter and substitutes leave them out. Bodyweight is always available.

## 5. Finding exercises: filters

The library's filter sheet (`src/features/exercises/filters.ts`, used by `ExerciseBrowser`) has:

- **Sort:** most used, recent, A–Z.
- **Show:** all, favourites, recent, most used, my exercises, or my gym (with a gym picker).
- **Exercise type:** strength, Olympic lifts, calisthenics, plyometrics, strongman, cardio,
  mobility, stretching, rehab.
- **Movement:** the movement pattern (horizontal press, row, squat, hip hinge…).
- **Difficulty:** beginner, intermediate, advanced.
- **Equipment.**
- **Muscles:** individual muscles by group. An exercise matches if a picked muscle is a main or
  assisting muscle.
- **Archived:** show archived custom exercises.
- **Hidden:** show exercises you hid.

Within a section, picks widen the results (any of them). Across sections they narrow (all of
them). "My gym" limits equipment to that gym's kit. With no equipment picked, it shows
everything that kit allows, plus bodyweight exercises.

The Filters button shows how many filters are active. Each active filter also appears as a chip
under the search box that removes just that filter, next to **Clear all**. Filters only change
what's shown. Resetting them never changes favourites, gyms or saved machine settings.

Filtering runs on the in-memory search index, in the same single pass as text search, so
typing stays fast. `tests/exerciseFilters.test.ts` checks that a filtered text search of the
whole library takes under 25 ms.

## 6. Muscle map

**Progress → Muscle map** (also on Training and from the Progress heat map) shows front and back
body maps coloured by **weekly sets**, either averaged over the last 4 weeks or for this week
so far. The colour legend is in words: None, under 5 sets, 5–9, 10–19, 20 or more. Tap a muscle,
or pick one from the "All muscles" list, to see:

- weekly sets this week and averaged over 4 weeks, plus a 12-week chart;
- days trained a week, over 4 and 12 weeks;
- how long since it was last trained as a main mover;
- recent exercises, marked "Main mover" or "Assisting";
- the estimated one-rep max trend of its most-trained exercise;
- personal records from the last 12 weeks on the exercises that trained it (up to six).

Sets follow the Progress rules: hard working sets only (RIR 4 or less, RPE 6 or more, failure, or
no effort logged), one-sided sets count as half, and a set where the muscle assists counts as
half a set.

### Activity, not growth

The screen says plainly: "This shows training activity: the hard sets you've logged for each
muscle. It doesn't measure muscle growth, strength or recovery." Set counts show what you've
done, not what it did to the muscle. Muscle roles come from the exercise library and are
approximate. Forge doesn't measure muscle size, soreness or recovery, and doesn't recommend
how many sets to do.

### For developers

- `MuscleActivityMap` (`src/features/muscles/MuscleActivityMap.tsx`) is the reusable
  coloured map. Its props are `data` (a map of muscle to summary), `measure`
  (`'weeklyAvg' | 'thisWeek'`), `selected`, `onSelect`, `view`, `width` and `showLegend`.
  It also exports `ActivityLegend` and `ACTIVITY_NOTE`.
- Data comes from `src/db/repos/muscleActivity.ts`:
  - `muscleActivityOverview(today, weekStart)` for every muscle;
  - `muscleActivityDetail(muscle, today, weekStart)` for one.
  Both build on `muscleSetsByDay` in `analytics.ts`, which reads only the date window needed and
  totals sets per exercise and day in SQL.
- `tests/muscleActivity.test.ts` runs both on a real database.

## 7. Screenshots

`docs/screenshots/phase10/education/` and `docs/screenshots/phase10/muscles/` were taken by
`e2e/education-shots.cjs` in Chromium emulation at 390 × 844 and 412 × 915. They weren't taken
on physical devices. The video links in them are placeholders (a YouTube address with a dummy id,
and an example.com page). Nothing is loaded from either.

`docs/screenshots/phase11/exercises-*.png` were taken by `e2e/exercises-shots.cjs` in Chromium
emulation at 390 × 844, device scale factor 2, in dark and light. They weren't taken on physical
devices. `swap`, `picker`, `filters`, `filters-hidden` and `gym` are whole screens. `facts`,
`guide` and `alternatives` are parts of the guide's About tab, cut from one full-page capture.
