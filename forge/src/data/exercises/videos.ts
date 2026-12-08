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
 *  3. Add an entry below with today's date as `verifiedOn`. tests/exerciseVideos.test.ts checks
 *     every entry: a known exercise id, an 11-character video id, a title, a channel and a date.
 */

export interface VerifiedVideo {
  /** YouTube video id (the 11 characters after `v=`). */
  videoId: string;
  /** Title exactly as YouTube's oEmbed response gives it. */
  title: string;
  /** Channel name (oEmbed `author_name`). */
  channel: string;
  /** Day the video was watched and checked, 'YYYY-MM-DD'. */
  verifiedOn: string;
}

/** Exercise id → verified video. Keep sorted by exercise id. */
export const VERIFIED_VIDEOS: Readonly<Record<string, VerifiedVideo>> = {};

/** The verified video for a built-in exercise, if one has been checked. */
export function verifiedVideoFor(exerciseId: string): VerifiedVideo | null {
  return Object.prototype.hasOwnProperty.call(VERIFIED_VIDEOS, exerciseId) ? VERIFIED_VIDEOS[exerciseId] : null;
}
