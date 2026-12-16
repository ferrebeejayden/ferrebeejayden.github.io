/**
 * Checked still illustrations (start and end position) for built-in exercises, from openly
 * licensed sources. Each one was opened and compared with the exercise's written steps before it
 * was mapped; the record of what was seen, and of the images that were rejected, is in
 * docs/qa/phase11.1-demonstrations-log.json and docs/qa/phase12-demonstrations-log.json. Nothing
 * here is mapped by file name alone.
 *
 * The manifest (source, licence, original files, attribution and verification status of every
 * illustration and video link) is demoManifest.json; scripts/demo-images.py writes it and the
 * compact list this module reads (demoImageList.ts), and tests check that they agree.
 *
 * The files live in public/demos/v1/ (served with the web app, not bundled into native builds,
 * which keep the drawing). They are not part of the offline precache: the service worker keeps
 * each one after it is first shown, and the drawing and written steps stay as the offline
 * fallback.
 */
import { EVERKINETIC_COMMIT, EVERKINETIC_IMAGES, FRAME_ALIGN, FRAME_LABELS } from './demoImageList';

export interface DemoImageSource {
  id: 'everkinetic';
  /** Name shown in credits. */
  name: string;
  /** Creator, as the source credits them. */
  author: string;
  /** Short licence name, e.g. 'CC BY-SA 4.0'. */
  licence: string;
  licenceUrl: string;
  /** Where the original files are (pinned to the commit that was checked). */
  sourceUrl: string;
  /** What Forge changed (licence requirement: indicate changes). */
  changes: string;
  /** Share-alike: the adapted files are offered under the same licence. */
  shareAlike: boolean;
}

export const DEMO_IMAGE_SOURCES: Readonly<Record<DemoImageSource['id'], DemoImageSource>> = {
  everkinetic: {
    id: 'everkinetic',
    name: 'Everkinetic',
    author: 'Greg Priday',
    licence: 'CC BY-SA 4.0',
    licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    sourceUrl: `https://github.com/everkinetic/data/tree/${EVERKINETIC_COMMIT}`,
    changes: 'Cropped, resized and converted to WebP.',
    shareAlike: true,
  },
};

/** Folder (under the web app's base URL) that holds the converted files. */
export const DEMO_IMAGE_DIR = 'demos/v1';

export interface DemoFrame {
  role: 'start' | 'end';
  /** Path under the app's base URL, e.g. 'demos/v1/everkinetic/push-up-start.webp'. */
  path: string;
  /** The original file this frame was converted from. */
  original: string;
}

/** A frame's place on the original drawing's canvas, as shares (0–1) of the two frames' union box. */
export interface DemoFrameBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * How the two frames line up: both are crops of drawings on the same canvas, so they can be shown
 * at one scale, where the artist put them, and faded into each other without the figure jumping.
 */
export interface DemoAlign {
  /** Width ÷ height of the union of the two crops. */
  aspect: number;
  boxes: readonly [DemoFrameBox, DemoFrameBox];
}

export interface DemoImage {
  exerciseId: string;
  source: DemoImageSource;
  frames: readonly [DemoFrame, DemoFrame];
  /** Captions for the two frames: "Start" and "End", or e.g. "One arm" / "Other arm" for alternating exercises. */
  labels: readonly [string, string];
  /** Where the frames sit on their shared canvas (null if unknown: fade them centred instead). */
  align: DemoAlign | null;
  /** Credit line to show with the image. */
  credit: string;
}

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

function alignFor(exerciseId: string): DemoAlign | null {
  if (!own(FRAME_ALIGN, exerciseId)) return null;
  const [uw, uh, ...r] = FRAME_ALIGN[exerciseId];
  if (!(uw > 0 && uh > 0) || r.length !== 8) return null;
  const box = (i: number): DemoFrameBox => ({ left: r[i] / uw, top: r[i + 1] / uh, width: r[i + 2] / uw, height: r[i + 3] / uh });
  return { aspect: uw / uh, boxes: [box(0), box(4)] };
}

const has = (id: string) => own(EVERKINETIC_IMAGES, id);

/** Built-in exercise ids that have a checked illustration, sorted. */
export function demoImageIds(): string[] {
  return Object.keys(EVERKINETIC_IMAGES).sort();
}

/**
 * The checked illustration for a built-in exercise, or null. Only call it for built-ins: a
 * custom exercise never gets a built-in's illustration.
 */
export function demoImageFor(exerciseId: string): DemoImage | null {
  if (!has(exerciseId)) return null;
  const [name, start, end] = EVERKINETIC_IMAGES[exerciseId];
  const source = DEMO_IMAGE_SOURCES.everkinetic;
  const frame = (role: DemoFrame['role'], n: number): DemoFrame => ({
    role,
    path: `${DEMO_IMAGE_DIR}/everkinetic/${exerciseId}-${role}.webp`,
    original: `https://github.com/everkinetic/data/blob/${EVERKINETIC_COMMIT}/src/images-web/${name}-${n}.png`,
  });
  return {
    exerciseId,
    source,
    frames: [frame('start', start), frame('end', end)],
    labels: own(FRAME_LABELS, exerciseId) ? FRAME_LABELS[exerciseId] : ['Start', 'End'],
    align: alignFor(exerciseId),
    credit: `Image: ${source.name} (${source.author}), ${source.licence}. ${source.changes}`,
  };
}

/** Full URL for a frame path on the web app (`base` is the app's base URL, e.g. '/forge'). */
export function demoImageUrl(path: string, base: string = process.env.EXPO_BASE_URL ?? ''): string {
  return `${base.replace(/\/$/, '')}/${path}`;
}
