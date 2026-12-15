/**
 * Where the tour's explanation bubble goes (pure maths, unit tested).
 *
 * The highlighted element gets a rounded cut-out (its box plus `padding`, kept on screen). The
 * bubble goes on the first side in `prefer` where it fits whole inside the safe area (window
 * minus safe-area insets minus `margin`), `gap` away from the cut-out, centred on it as far as
 * the edges allow. If no side fits (a large element, very large text), the bubble is pinned to
 * the edge with more room and the cut-out is trimmed so the bubble never covers it. Without an
 * element (hidden on this layout, not measured), the bubble is centred and nothing is cut out.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type Side = 'top' | 'bottom' | 'left' | 'right';

export interface PlacementInput {
  viewport: { width: number; height: number };
  insets: Insets;
  /** The highlighted element in window coordinates (null: none). */
  target: Rect | null;
  /** The bubble's natural height at `width` (0 before it is measured). */
  bubbleHeight: number;
  /** Sides to try, in order (default bottom, top, right, left). */
  prefer?: readonly Side[];
  /** Space kept free inside the safe area (default 12). */
  margin?: number;
  /** Space between the cut-out and the bubble, room for the arrow (default 12). */
  gap?: number;
  /** Space around the element inside the cut-out (default 6). */
  padding?: number;
  /** Widest bubble (default 380). */
  maxWidth?: number;
  /** Closest the arrow may come to a bubble corner (default 20). */
  arrowInset?: number;
}

export interface Placement {
  /** Where the bubble sits relative to the cut-out ('center': no cut-out). */
  side: Side | 'center';
  x: number;
  y: number;
  width: number;
  /** Tallest the bubble may be (its content scrolls beyond this). */
  maxHeight: number;
  /** The cut-out (null: none). */
  hole: Rect | null;
  /** Middle of the arrow on the bubble's edge, pointing at the cut-out (null: no arrow). */
  arrow: { x: number; y: number } | null;
}

export const DEFAULT_SIDES: readonly Side[] = ['bottom', 'top', 'right', 'left'];

const clamp = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.max(lo, Math.min(hi, v)));

/** The safe area the bubble must stay inside. */
export function safeArea(viewport: { width: number; height: number }, insets: Insets, margin = 12): { x: number; y: number; right: number; bottom: number } {
  const x = Math.max(0, insets.left) + margin;
  const y = Math.max(0, insets.top) + margin;
  const right = Math.max(x, viewport.width - Math.max(0, insets.right) - margin);
  const bottom = Math.max(y, viewport.height - Math.max(0, insets.bottom) - margin);
  return { x, y, right, bottom };
}

/** Bubble width: up to `maxWidth`, never wider than the safe area. */
export function bubbleWidth(viewport: { width: number; height: number }, insets: Insets, maxWidth = 380, margin = 12): number {
  const a = safeArea(viewport, insets, margin);
  return Math.max(0, Math.min(maxWidth, a.right - a.x));
}

/** The cut-out stays this far inside the window, so its outline is whole at the screen edges. */
export const CUTOUT_EDGE = 2;

/**
 * The cut-out for an element: its box grown by `padding` and clipped to the window (less
 * `CUTOUT_EDGE`). Null when the element has no size or lies entirely off screen.
 */
export function cutout(target: Rect | null, viewport: { width: number; height: number }, padding = 6): Rect | null {
  if (!target || !(target.width > 0) || !(target.height > 0)) return null;
  if (![target.x, target.y, target.width, target.height].every(Number.isFinite)) return null;
  const x1 = Math.max(CUTOUT_EDGE, target.x - padding);
  const y1 = Math.max(CUTOUT_EDGE, target.y - padding);
  const x2 = Math.min(viewport.width - CUTOUT_EDGE, target.x + target.width + padding);
  const y2 = Math.min(viewport.height - CUTOUT_EDGE, target.y + target.height + padding);
  if (x2 - x1 < 1 || y2 - y1 < 1) return null;
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** The two boxes overlap (touching edges do not count). */
/**
 * Phones: the tab bar floats over the bottom of the page, so a highlighted part of the page that
 * runs under it is cut off at the bar's top edge (`barTop`) and the ring never sits on the tab
 * bar. Null when less than `min` of it shows above the bar.
 */
export function clipAbove(target: Rect, barTop: number, min = 8): Rect | null {
  if (target.y + target.height <= barTop) return target;
  const height = barTop - target.y;
  return height >= min ? { ...target, height } : null;
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function placeBubble(i: PlacementInput): Placement {
  const margin = i.margin ?? 12;
  const gap = i.gap ?? 12;
  const inset = i.arrowInset ?? 20;
  const area = safeArea(i.viewport, i.insets, margin);
  const areaH = area.bottom - area.y;
  const width = bubbleWidth(i.viewport, i.insets, i.maxWidth ?? 380, margin);
  const h = Math.min(Math.max(0, i.bubbleHeight), areaH);
  const hole = cutout(i.target, i.viewport, i.padding ?? 6);

  if (!hole) {
    return { side: 'center', x: area.x + (area.right - area.x - width) / 2, y: area.y + (areaH - h) / 2, width, maxHeight: areaH, hole: null, arrow: null };
  }

  const cx = hole.x + hole.width / 2;
  const cy = hole.y + hole.height / 2;
  const holeRight = hole.x + hole.width;
  const holeBottom = hole.y + hole.height;
  const xCentred = clamp(cx - width / 2, area.x, area.right - width);
  const yCentred = clamp(cy - h / 2, area.y, area.bottom - h);
  const arrowX = (x: number) => clamp(cx, x + inset, x + width - inset);
  const arrowY = (y: number) => clamp(cy, y + Math.min(inset, h / 2), y + h - Math.min(inset, h / 2));

  const tryside = (side: Side): Placement | null => {
    switch (side) {
      case 'bottom': {
        const y = holeBottom + gap;
        if (y + h > area.bottom) return null;
        return { side, x: xCentred, y, width, maxHeight: areaH, hole, arrow: { x: arrowX(xCentred), y } };
      }
      case 'top': {
        const y = hole.y - gap - h;
        if (y < area.y) return null;
        return { side, x: xCentred, y, width, maxHeight: areaH, hole, arrow: { x: arrowX(xCentred), y: y + h } };
      }
      case 'right': {
        const x = holeRight + gap;
        if (x + width > area.right) return null;
        return { side, x, y: yCentred, width, maxHeight: areaH, hole, arrow: { x, y: arrowY(yCentred) } };
      }
      case 'left': {
        const x = hole.x - gap - width;
        if (x < area.x) return null;
        return { side, x, y: yCentred, width, maxHeight: areaH, hole, arrow: { x: x + width, y: arrowY(yCentred) } };
      }
    }
  };

  for (const side of i.prefer ?? DEFAULT_SIDES) {
    const p = tryside(side);
    if (p) return p;
  }
  // Nothing fits: pin to the edge with more room and trim the cut-out to what stays visible.
  const roomAbove = hole.y - area.y;
  const roomBelow = area.bottom - holeBottom;
  if (roomBelow >= roomAbove) {
    const y = area.bottom - h;
    const bottom = Math.min(holeBottom, y - gap);
    const trimmed = bottom - hole.y >= 8 ? { ...hole, height: bottom - hole.y } : null;
    return { side: trimmed ? 'bottom' : 'center', x: xCentred, y, width, maxHeight: areaH, hole: trimmed, arrow: trimmed ? { x: arrowX(xCentred), y } : null };
  }
  const y = area.y;
  const top = Math.max(hole.y, y + h + gap);
  const trimmed = holeBottom - top >= 8 ? { ...hole, y: top, height: holeBottom - top } : null;
  return { side: trimmed ? 'top' : 'center', x: xCentred, y, width, maxHeight: areaH, hole: trimmed, arrow: trimmed ? { x: arrowX(xCentred), y: y + h } : null };
}

/** SVG path of a rounded rectangle (for the cut-out, drawn even-odd inside the dim). */
export function roundedRectPath(r: Rect, radius: number): string {
  const k = Math.max(0, Math.min(radius, r.width / 2, r.height / 2));
  const { x, y, width: w, height: h } = r;
  const n = (v: number) => Math.round(v * 100) / 100;
  return [
    `M${n(x + k)} ${n(y)}`,
    `H${n(x + w - k)}`,
    `A${n(k)} ${n(k)} 0 0 1 ${n(x + w)} ${n(y + k)}`,
    `V${n(y + h - k)}`,
    `A${n(k)} ${n(k)} 0 0 1 ${n(x + w - k)} ${n(y + h)}`,
    `H${n(x + k)}`,
    `A${n(k)} ${n(k)} 0 0 1 ${n(x)} ${n(y + h - k)}`,
    `V${n(y + k)}`,
    `A${n(k)} ${n(k)} 0 0 1 ${n(x + k)} ${n(y)}`,
    'Z',
  ].join(' ');
}

/** Same box within half a pixel (re-measuring must not re-render for sub-pixel noise). */
export function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (!a || !b) return a === b;
  return Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;
}
