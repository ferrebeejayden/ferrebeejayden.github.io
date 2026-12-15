# Phase 11: exercise demonstrations (sources, licences and coverage)

Can Forge show more real demonstrations (images, GIFs or videos) for its 978 built-in exercises,
and under what terms? This page records what was checked, what was decided, and how to add a
demonstration later without breaking the rule that Forge only ships what it has verified.

> **Updated in Phase 11.1 (1.5.1):** Everkinetic's repository and licence file were checked, and
> 90 of its illustrations were imported after each was compared with Forge's steps. See
> [phase11.1-demonstrations.md](phase11.1-demonstrations.md). The rest of this page is the
> Phase 11 record as written.

**Result for this phase:** no third-party images, GIFs or videos were imported, and no new video
addresses were added. Forge's own drawings stay, and the YouTube search link is now labelled
"Search YouTube — results not checked by Forge".

## 1. Sources considered

The network was blocked in this session, so no source could be opened, downloaded or checked
item by item. Each finding below is from what is publicly documented about the project, and each
one needs checking again before anything is used.

| Source | What it offers | Licence position | Decision |
|---|---|---|---|
| **wger** (open-source workout manager) | Exercise images and some videos, uploaded by its community | Per item: each image or video has its own Creative Commons licence and author fields in wger's API | **Not imported.** It could not be reached to verify any item, its licence and its author. Usable later, item by item, with attribution (see section 4). |
| **Everkinetic** | Anatomical exercise illustrations | Labelled CC BY-SA 4.0, but it isn't clear that the licence covers the images themselves, and the images are hosted on a commercial domain | **Not used.** The licence for the images is unclear. |
| **free-exercise-db** (public dataset on GitHub) | Exercise text and photos | The data is released under the Unlicense, but where the photos come from and what licence they have is unknown | **Excluded.** Unknown origin of the images. |
| **ExerciseDB and other commercial GIF APIs** | Animated GIFs for most gym exercises | Paid API; the GIFs are copyrighted and licensed per subscription | **Excluded.** Not free, not offline, and not ours to redistribute. |
| **YouTube embeds** | Technique videos | Allowed when the uploader allows embedding; YouTube's terms apply | **Allowed, one by one.** Each video must be watched in full and checked against Forge's steps. **0 verified** in this phase. |
| **Wikimedia Commons** | Some exercise photos and animations | Per file: each file has its own licence (public domain, CC BY, CC BY-SA…) and author | **Not imported.** Would need an individual licence and quality check for every file. |

## 2. What Forge shows instead

- **Animated drawings:** 24 original stick-figure animations drawn for Forge (no third-party
  artwork), chosen by exercise family (`src/features/exercises/movements.ts`).
- **Pictograms:** 27 hand-drawn pictogram families for everything not animated
  (`src/features/exercises/pictograms.ts`).
- **Written guide:** setup, steps, cues, common mistakes, and now breathing and safety for
  every built-in (`src/data/exercises/guidance.ts`).
- **Search fallback:** "Search YouTube — results not checked by Forge" opens YouTube's own search
  for the exercise. Nothing is fetched until it is tapped.
- **Your own links:** a video link per exercise (`exercise_prefs.video_url`) and per machine
  (`equipment.video_url`).

## 3. Coverage

Worked out by `educationCoverage()` (`src/features/exercises/education.ts`) and printed by
`node scripts/audit-exercises.cjs --json` under `info.demonstrations`:

| Demonstration | Built-in exercises (of 978) |
|---|---|
| Animated drawing | 310 |
| Pictogram only | 668 |
| Verified video | 0 |
| Search fallback (no verified video) | 978 |
| Your own video links | per device (stored in `exercise_prefs`, not in the library) |

Breathing and safety guidance: 978 of 978, 217 of them with family-specific wording.
`tests/exerciseGuidance.test.ts` checks these numbers stay complete.

## 4. How to add a verified demonstration

Only add something you have checked yourself. A remembered or guessed address can be gone, can
block embedding, or can show different technique.

**A YouTube video**

1. Watch the whole video. Check that the technique matches the exercise's written setup, steps
   and cues in Forge, and that nothing in it is unsafe.
2. Check it exists and can be embedded with YouTube's oEmbed endpoint (free, no key):
   `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=<videoId>`.
   A 200 response gives `title` and `author_name`. 401 or 403 means embedding is off: don't add
   it. 404 means it is gone or private.
3. Add an entry to `VERIFIED_VIDEOS` in `src/data/exercises/videos.ts`, under the exercise id,
   sorted by id: `videoId`, `title` and `channel` exactly as oEmbed gives them, and `verifiedOn`
   (today, `YYYY-MM-DD`). Optional fields:
   - `licence`: for example "YouTube embed (uploader allows embedding)";
   - `attribution`: the credit line to show, for example "Video: <channel> (YouTube)";
   - `startSec`: where the demonstration starts, if not at the beginning.
4. Run `npx vitest run tests/exerciseVideos.test.ts tests/exerciseGuidance.test.ts` and
   `node scripts/audit-exercises.cjs --json` (the verified count goes up by one).

**An image or animation from wger or Wikimedia Commons**

1. Open the item's own page and record its licence and author. Only public domain, CC0, CC BY
   or CC BY-SA are acceptable, and CC BY-SA means the image stays under that licence.
2. Check the image matches Forge's steps for that exact exercise (equipment, grip, stance).
3. Store it with the app (no hotlinking, so it works offline), with the licence, author and
   source address next to it, and show the attribution wherever it is shown.
4. Add a test that every shipped image has a licence and an attribution.

Nothing in this phase does steps 3–4 for images: there is no shipped image list yet.

## 5. Not done in this phase

- No source was reachable, so nothing was downloaded, checked or imported.
- No physical-device testing: screenshots are Chromium emulation only.
