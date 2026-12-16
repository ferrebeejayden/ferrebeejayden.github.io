/**
 * Hand-verified demonstration videos for built-in exercises.
 *
 * Empty in this release: no list of videos has been checked yet, and Forge never ships a video
 * address it has not verified (built-ins show a clearly labelled YouTube *search* link instead).
 *
 * To add one (see docs/14-EXERCISE-EDUCATION.md):
 *  1. Watch it in full and check the technique matches the exercise's written steps.
 *  2. Confirm it exists and may be embedded with YouTube's oEmbed endpoint:
 *     https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=<videoId>
 *     (a 200 response gives the title and channel; 401/403 means embedding is disabled, 404
 *     means it is gone). Copy `title` and `author_name` exactly.
 *  3. Add an entry below with today's date as `verifiedOn`, plus `licence`, `attribution` and
 *     `startSec` where they apply. tests/exerciseVideos.test.ts checks every entry: a known
 *     exercise id, an 11-character video id, a title, a channel and a date.
 *
 * Sources checked for Phase 11 (none imported): docs/qa/phase11-demonstrations.md.
 *
 * Separately, `unreviewedVideoFor` below gives oEmbed-checked links that nobody has watched;
 * they are shown as "not reviewed by Forge" and never count as verified.
 */
import { VIDEO_LINKS } from './demoVideoList';

export interface VerifiedVideo {
  /** YouTube video id (the 11 characters after `v=`). */
  videoId: string;
  /** Title exactly as YouTube's oEmbed response gives it. */
  title: string;
  /** Channel name (oEmbed `author_name`). */
  channel: string;
  /** Day the video was watched and checked, 'YYYY-MM-DD'. */
  verifiedOn: string;
  /**
   * Licence or permission it is shown under, e.g. 'YouTube embed (uploader allows embedding)'
   * or 'CC BY 4.0'. Optional for YouTube embeds; required for anything copied or hosted.
   */
  licence?: string;
  /** Credit line to show with it, e.g. "Video: Jane Coach (YouTube)". */
  attribution?: string;
  /** Second to start playing at, when the demonstration starts part-way through. */
  startSec?: number;
}

/** Exercise id → verified video. Keep sorted by exercise id. */
export const VERIFIED_VIDEOS: Readonly<Record<string, VerifiedVideo>> = {};

/** The verified video for a built-in exercise, if one has been checked. */
export function verifiedVideoFor(exerciseId: string): VerifiedVideo | null {
  return Object.prototype.hasOwnProperty.call(VERIFIED_VIDEOS, exerciseId) ? VERIFIED_VIDEOS[exerciseId] : null;
}

/**
 * A video link that is NOT a verified demonstration. It came from a third-party dataset
 * (kinetic-place/exercises-json); Forge checked with YouTube oEmbed that the video exists and may
 * be embedded, and that its title names this exercise and its equipment, but nobody watched it.
 * The app labels it "not reviewed by Forge" and never calls it verified. Generated from the
 * manifest (demoManifest.json) into demoVideoList.ts by scripts/demo-images.py.
 */
export interface UnreviewedVideoLink {
  videoId: string;
  /** Title as YouTube's oEmbed response gave it. */
  title: string;
  /** Channel (oEmbed `author_name`). */
  channel: string;
  /** Day the link was checked with oEmbed, 'YYYY-MM-DD'. */
  checkedOn: string;
  /** Watch address built from the checked id. */
  url: string;
}

/** The unreviewed video link for a built-in exercise, if there is one. */
export function unreviewedVideoFor(exerciseId: string): UnreviewedVideoLink | null {
  if (!Object.prototype.hasOwnProperty.call(VIDEO_LINKS, exerciseId)) return null;
  const [videoId, title, channel, checkedOn] = VIDEO_LINKS[exerciseId];
  return { videoId, title, channel, checkedOn, url: `https://www.youtube.com/watch?v=${videoId}` };
}

/** Built-in exercise ids with an unreviewed video link, sorted. */
export function unreviewedVideoIds(): string[] {
  return Object.keys(VIDEO_LINKS).sort();
}
