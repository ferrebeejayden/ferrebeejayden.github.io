/**
 * The two-frame cross-fade of a checked illustration (DemoIllustration), as pure functions so it
 * can be tested without a browser: when it plays, how many frame changes it makes, when its
 * timer may run, and where the two frames go inside the panel.
 *
 * It is drawn at runtime from the two licensed frames that are already shipped; no animated file
 * is made or downloaded.
 */
import type { DemoAlign } from '@/data/exercises/demoImages';

/** How long each frame is shown fully before the next change starts. */
export const HOLD_MS = 1200;
/** Length of the opacity change between the frames. */
export const FADE_MS = 600;
/** Time between two frame changes. */
export const STEP_MS = HOLD_MS + FADE_MS;
/** Full start → end → start cycles played on open with full motion; then it stops (no endless loop). */
export const AUTO_CYCLES = 3;

export type Motion = 'full' | 'reduced' | 'off';

/**
 * What the illustration does when it appears. Full motion plays a few cycles by itself; reduced
 * or no motion shows the two frames side by side and fades only when the person taps Play once.
 */
export function initialPlayback(motion: Motion): { playing: boolean; cycles: number } {
  return motion === 'full' ? { playing: true, cycles: AUTO_CYCLES } : { playing: false, cycles: 1 };
}

/** Cycles played when the person taps Play (full motion) or Play once (reduced or no motion). */
export const cyclesOnTap = (motion: Motion): number => (motion === 'full' ? AUTO_CYCLES : 1);

/** Frame changes in `cycles` full cycles (start → end and end → start each count once). */
export function stepsFor(cycles: number): number {
  return Math.max(0, Math.floor(cycles)) * 2;
}

/** Which frame shows after `step` changes: 0 = the first (start), 1 = the second (end). */
export function phaseAt(step: number): 0 | 1 {
  return step % 2 === 1 ? 1 : 0;
}

/**
 * What the timer does after the current step: make the next change, or stop (show both frames
 * side by side again) once every cycle has come back to the start frame.
 */
export function nextAction(step: number, cycles: number): 'advance' | 'stop' {
  return step < stepsFor(cycles) ? 'advance' : 'stop';
}

/**
 * The timer runs only while the fade is playing, the panel is on screen and the page is visible,
 * so it pauses when scrolled away or when the app is in the background, and carries on after.
 */
export function shouldRun(s: { playing: boolean; onScreen: boolean; pageVisible: boolean }): boolean {
  return s.playing && s.onScreen && s.pageVisible;
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Places the two frames in a box of `width` × `height` at one scale, where they sit on their
 * shared canvas: the union of the two crops is fitted (contain) and centred, and each frame keeps
 * its place inside it. Without alignment data each frame fills the box (centred by the image).
 */
export function fitAligned(align: DemoAlign | null, width: number, height: number): [Rect, Rect] {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  if (!align || !(align.aspect > 0)) {
    const full = { left: 0, top: 0, width: w, height: h };
    return [full, { ...full }];
  }
  let uw = w;
  let uh = w / align.aspect;
  if (uh > h) {
    uh = h;
    uw = h * align.aspect;
  }
  const ox = (w - uw) / 2;
  const oy = (h - uh) / 2;
  const place = (b: DemoAlign['boxes'][number]): Rect => ({ left: ox + b.left * uw, top: oy + b.top * uh, width: b.width * uw, height: b.height * uh });
  return [place(align.boxes[0]), place(align.boxes[1])];
}

/** Width of the fading panel: wide enough for the union at the panel height, between `min` and `max`. */
export function fadePanelWidth(align: DemoAlign | null, innerHeight: number, padding: number, min: number, max: number): number {
  const aspect = align && align.aspect > 0 ? align.aspect : 1;
  return Math.round(Math.min(max, Math.max(min, innerHeight * aspect + 2 * padding)));
}
