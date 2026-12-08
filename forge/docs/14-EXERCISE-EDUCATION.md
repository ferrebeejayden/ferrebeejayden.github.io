# Exercise education, discovery and the muscle map

This document covers how Forge teaches built-in exercises (drawings, written instructions,
videos), how the exercise library's filters work, and what the muscle map does and doesn't
show. Everything here works offline except loading a video.

## 1. What every built-in shows

The exercise screen's **About** tab shows, for all 978 built-in exercises:

| Section | Source | Coverage |
|---|---|---|
| Demonstration (animation or pictogram) | `src/features/exercises/movements.ts`, `pictograms.tsx` | 978 / 978 |
| Muscles: front/back map plus "Main muscles" and "Also works" lists | `primary`, `secondary` | 978 have main muscles; 853 also list assisting muscles (the other 125 show "None listed") |
| Equipment and setup | `equipment`, the first instructions | 978 / 978 |
| Steps | the remaining instructions | 978 / 978 (at least 4 instructions each, setup included) |
| Form cues | `cues` | 978 / 978 (at least 3 each) |
| Common mistakes | `mistakes` | 978 / 978 (at least 2 each) |
| Alternatives | `alternatives`, then same family and pattern | 978 / 978 have an explicit list |
| Videos | verified list, your own link, machine links, YouTube search | see section 3 |

Setup and steps come from the same `instructions` list. The library builder always writes
equipment setup first; `builtinSetupSteps(id)` in `src/data/exercises/library.ts` says how
many of them there are, and `splitInstructions` (`src/features/exercises/education.ts`) splits
them. Rehab entries end with a general safety note, which is shown on its own under the steps.
Custom exercises have no known split, so all their instructions are shown as steps.

`educationCoverage(EXERCISES)` works these numbers out, and `tests/movements.test.ts` checks
that every built-in has steps, mistakes, main muscles and alternatives.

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

### Not used: AI-generated demonstrations

Forge doesn't use AI-generated images or videos of exercises. A generated demonstration can
look convincing and still show a wrong joint angle, an unsafe back position or an impossible
grip. Each one would need review by a qualified coach or physiotherapist before it could be
shipped, and Forge has no such review process. The stick figures are drawn by hand from the
written steps and kept deliberately simple, so they don't suggest more precision than they have.

## 3. Videos

### Verified videos: 0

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
   exactly, use today's date for `verifiedOn`, and keep the list sorted by exercise id.
4. Run `npx vitest run tests/exerciseVideos.test.ts`.

### Search links

Every exercise has a **Search YouTube for "<name> form"** link to
`https://www.youtube.com/results?search_query=<name>+form`. It opens YouTube's own search
results. The link says that results
come from YouTube and aren't reviewed by Forge. Nothing is fetched until it's tapped.

### Your own links

- **Exercise video:** on any exercise's About tab, "Add your own video link". It is saved in
  `exercise_prefs.video_url`, so it works for built-in and custom exercises, and Edit and
  Remove are next to it.
- **Machine video:** in a gym's equipment sheet, "Video link" (`equipment.video_url`). It shows
  in the equipment sheet and on the About tab of every exercise you've used that machine for
  (saved settings or logged sets), with an Edit button that opens the machine.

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

## 4. Finding exercises: filters

The library's filter sheet (`src/features/exercises/filters.ts`, used by `ExerciseBrowser`) has:

- **Sort:** most used, recent, A–Z.
- **Show:** all, favourites, recent, most used, my exercises, or my gym (with a gym picker).
- **Exercise type:** strength, Olympic lifts, calisthenics, plyometrics, strongman, cardio,
  mobility, stretching, rehab.
- **Difficulty:** beginner, intermediate, advanced.
- **Equipment.**
- **Muscles:** individual muscles by group. An exercise matches if a picked muscle is a main or
  assisting muscle.
- **Archived:** show archived custom exercises.

Within a section, picks widen the results (any of them). Across sections they narrow (all of
them). "My gym" limits equipment to that gym's kit. With no equipment picked, it shows
everything that kit allows, plus bodyweight exercises.

The Filters button shows how many filters are active. Each active filter also appears as a chip
under the search box that removes just that filter, next to **Clear all**. Filters only change
what's shown. Resetting them never changes favourites, gyms or saved machine settings.

Filtering runs on the in-memory search index, in the same single pass as text search, so
typing stays fast. `tests/exerciseFilters.test.ts` checks that a filtered text search of the
whole library takes under 25 ms.

## 5. Muscle map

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

## 6. Screenshots

`docs/screenshots/phase10/education/` and `docs/screenshots/phase10/muscles/` were taken by
`e2e/education-shots.cjs` in Chromium emulation at 390 × 844 and 412 × 915. They weren't taken
on physical devices. The video links in them are placeholders (a YouTube address with a dummy id,
and an example.com page). Nothing is loaded from either.
