/**
 * Pure helpers for the Home dashboard: editing the saved widget list (reorder, show, hide,
 * size, restore defaults), the drag-to-reorder target, and how widgets are arranged on phones
 * (small metric widgets paired side by side) and on wide screens (balanced columns).
 */
import { DEFAULT_DASHBOARD, type WidgetConfig, type WidgetId, type WidgetSize } from '@/db/repos/settings';

/** Visible widgets first (in their order), then hidden ones: the order of hidden widgets never matters. */
export function normalize(list: readonly WidgetConfig[]): WidgetConfig[] {
  return [...list.filter((w) => w.visible), ...list.filter((w) => !w.visible)];
}

export const visibleWidgets = (list: readonly WidgetConfig[]) => list.filter((w) => w.visible);
export const hiddenWidgets = (list: readonly WidgetConfig[]) => list.filter((w) => !w.visible);

/** Moves the visible widget at index `from` (among visible widgets) to index `to`. */
export function reorderVisible(list: readonly WidgetConfig[], from: number, to: number): WidgetConfig[] {
  const vis = visibleWidgets(list);
  if (from < 0 || from >= vis.length) return normalize(list);
  const target = Math.max(0, Math.min(vis.length - 1, to));
  const [moved] = vis.splice(from, 1);
  vis.splice(target, 0, moved);
  return [...vis, ...hiddenWidgets(list)];
}

/** Moves a visible widget one place earlier (-1) or later (+1). */
export function moveWidget(list: readonly WidgetConfig[], id: WidgetId, delta: -1 | 1): WidgetConfig[] {
  const i = visibleWidgets(list).findIndex((w) => w.id === id);
  return i < 0 ? normalize(list) : reorderVisible(list, i, i + delta);
}

/** Shows a widget (added at the end of Home) or hides it. */
export function setVisible(list: readonly WidgetConfig[], id: WidgetId, visible: boolean): WidgetConfig[] {
  const w = list.find((x) => x.id === id);
  if (!w || w.visible === visible) return normalize(list);
  const rest = list.filter((x) => x.id !== id);
  if (visible) return [...visibleWidgets(rest), { ...w, visible: true }, ...hiddenWidgets(rest)];
  return [...visibleWidgets(rest), { ...w, visible: false }, ...hiddenWidgets(rest)];
}

export function setSize(list: readonly WidgetConfig[], id: WidgetId, size: WidgetSize): WidgetConfig[] {
  return normalize(list.map((w) => (w.id === id ? { ...w, size } : w)));
}

export function restoreDefaults(): WidgetConfig[] {
  return DEFAULT_DASHBOARD.map((w) => ({ ...w }));
}

/** True when the list is the default layout (same order, visibility and sizes of visible widgets). */
export function isDefaultLayout(list: readonly WidgetConfig[]): boolean {
  const a = visibleWidgets(list);
  const b = visibleWidgets(DEFAULT_DASHBOARD);
  return a.length === b.length && a.every((w, i) => w.id === b[i].id && w.size === b[i].size);
}

/**
 * Where a dragged row lands: `heights` are the rows' heights (in order), `from` the dragged
 * row and `dy` how far it has moved. The row goes past each neighbour whose middle it crosses.
 */
export function reorderTarget(heights: readonly number[], from: number, dy: number): number {
  if (from < 0 || from >= heights.length) return from;
  const tops: number[] = [];
  let y = 0;
  for (const h of heights) {
    tops.push(y);
    y += h;
  }
  const centre = tops[from] + heights[from] / 2 + dy;
  let to = from;
  if (dy > 0) {
    for (let i = from + 1; i < heights.length; i++) if (centre > tops[i] + heights[i] / 2) to = i;
  } else if (dy < 0) {
    for (let i = from - 1; i >= 0; i--) if (centre < tops[i] + heights[i] / 2) to = i;
  }
  return to;
}

/** How far row `i` shifts while row `from` is dragged to `to` (the others make room). */
export function shiftFor(i: number, from: number, to: number, draggedHeight: number): number {
  if (from < to && i > from && i <= to) return -draggedHeight;
  if (from > to && i >= to && i < from) return draggedHeight;
  return 0;
}

/**
 * Phone layout: one column, except that two small metric widgets next to each other share a
 * row. Returns rows of one or two ids, in order.
 */
export function packPhoneRows(items: readonly { id: WidgetId; small: boolean }[]): WidgetId[][] {
  const rows: WidgetId[][] = [];
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    const b = items[i + 1];
    if (a.small && b?.small) {
      rows.push([a.id, b.id]);
      i++;
    } else rows.push([a.id]);
  }
  return rows;
}

/**
 * Wide layout: widgets go, in order, to the column that is currently shortest (by estimated
 * height), so columns end at about the same place. Reading order is kept within each column.
 */
export function distributeColumns<T extends { weight: number }>(items: readonly T[], cols: number): T[][] {
  const n = Math.max(1, Math.floor(cols));
  const out: T[][] = Array.from({ length: n }, () => []);
  const heights = new Array<number>(n).fill(0);
  for (const it of items) {
    let best = 0;
    for (let c = 1; c < n; c++) if (heights[c] < heights[best] - 1e-9) best = c;
    out[best].push(it);
    heights[best] += Math.max(0, it.weight);
  }
  return out;
}
