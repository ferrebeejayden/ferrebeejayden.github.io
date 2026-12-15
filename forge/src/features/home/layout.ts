/**
 * Pure helpers for the Home dashboard:
 *   - editing the saved widget list (add, remove, reorder, resize, layouts, restore default);
 *   - the widget grid: how many columns a width gets, how widgets pack into rows, where each
 *     one sits, and where a dragged widget lands.
 * No React and no database, so all of it is unit tested (tests/homeDashboard.test.ts,
 * tests/homeGrid.test.ts).
 */
import { DEFAULT_DASHBOARD, type WidgetConfig, type WidgetId, type WidgetSize } from '@/db/repos/settings';

import { canResize, effectiveSize, supportedSizes } from './widgetMeta';

// ───────────────────────── Editing the list ─────────────────────────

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

/**
 * Moves a widget among `shown`, the visible widgets Home draws (fewer than the visible ones while
 * some are switched off in Settings → Progression): the one at `from` goes to the place of the
 * one at `to`. Widgets that aren't shown keep their places, so they come back where they were.
 */
export function reorderShown(list: readonly WidgetConfig[], shown: readonly WidgetId[], from: number, to: number): WidgetConfig[] {
  if (from < 0 || from >= shown.length || !shown.length) return normalize(list);
  const vis = visibleWidgets(list);
  const a = vis.findIndex((w) => w.id === shown[from]);
  const b = vis.findIndex((w) => w.id === shown[Math.max(0, Math.min(shown.length - 1, to))]);
  return a < 0 || b < 0 ? normalize(list) : reorderVisible(list, a, b);
}

/** Moves a visible widget one place earlier (-1) or later (+1). */
export function moveWidget(list: readonly WidgetConfig[], id: WidgetId, delta: -1 | 1): WidgetConfig[] {
  const i = visibleWidgets(list).findIndex((w) => w.id === id);
  return i < 0 ? normalize(list) : reorderVisible(list, i, i + delta);
}

/** Shows a widget (added at the end of Home) or hides it, keeping its size. */
export function setVisible(list: readonly WidgetConfig[], id: WidgetId, visible: boolean): WidgetConfig[] {
  const w = list.find((x) => x.id === id);
  if (!w || w.visible === visible) return normalize(list);
  const rest = list.filter((x) => x.id !== id);
  return [...visibleWidgets(rest), { ...w, visible }, ...hiddenWidgets(rest)];
}

/** Adds a widget at the end of Home, at `size` when it comes in that size. */
export function addWidget(list: readonly WidgetConfig[], id: WidgetId, size?: WidgetSize): WidgetConfig[] {
  const shown = setVisible(list, id, true);
  return size && supportedSizes(id).includes(size) ? setSize(shown, id, size) : shown;
}

export const removeWidget = (list: readonly WidgetConfig[], id: WidgetId) => setVisible(list, id, false);

/** Adds a widget at the top of Home (the status window, from its notice). */
export function addWidgetFirst(list: readonly WidgetConfig[], id: WidgetId): WidgetConfig[] {
  const shown = addWidget(list, id);
  const i = visibleWidgets(shown).findIndex((w) => w.id === id);
  return i < 0 ? shown : reorderVisible(shown, i, 0);
}

/**
 * Home after the user activates a training plan: "Today's workout" joins a Home that is still in
 * its default layout, right after the status window, so the plan is one tap from Home. A Home the
 * user arranged (or one already showing it) stays exactly as it is: returns null then.
 */
export function withTodayWorkout(list: readonly WidgetConfig[]): WidgetConfig[] | null {
  if (!isDefaultLayout(list) || visibleWidgets(list).some((w) => w.id === 'today_workout')) return null;
  const shown = addWidget(list, 'today_workout', 'full');
  const vis = visibleWidgets(shown);
  const at = vis.findIndex((w) => w.id === 'today_workout');
  const to = vis[0]?.id === 'status' ? 1 : 0;
  return at > to ? reorderVisible(shown, at, to) : shown;
}

export function setSize(list: readonly WidgetConfig[], id: WidgetId, size: WidgetSize): WidgetConfig[] {
  return normalize(list.map((w) => (w.id === id ? { ...w, size } : w)));
}

/** Compact ⇄ Expanded, for widgets that come in both sizes (others are left as they are). */
export function toggleSize(list: readonly WidgetConfig[], id: WidgetId): WidgetConfig[] {
  const w = list.find((x) => x.id === id);
  if (!w || !canResize(id)) return normalize(list);
  return setSize(list, id, effectiveSize(w) === 'compact' ? 'full' : 'compact');
}

export function restoreDefaults(): WidgetConfig[] {
  return DEFAULT_DASHBOARD.map((w) => ({ ...w }));
}

// ───────────────────────── Ready-made layouts ─────────────────────────

export type LayoutKey = 'minimal' | 'detailed';

/** Visible widgets of each ready-made layout, in order. Minimal is the default Home. */
export const LAYOUTS: Record<LayoutKey, readonly Pick<WidgetConfig, 'id' | 'size'>[]> = {
  minimal: visibleWidgets(DEFAULT_DASHBOARD).map(({ id, size }) => ({ id, size })),
  // Close to the 1.2 Home: today's training and food first, then the day's numbers, then trends.
  detailed: [
    { id: 'today_workout', size: 'full' },
    { id: 'nutrition', size: 'full' },
    { id: 'steps', size: 'compact' },
    { id: 'sleep', size: 'compact' },
    { id: 'water', size: 'compact' },
    { id: 'body_weight', size: 'compact' },
    { id: 'readiness', size: 'compact' },
    { id: 'consistency', size: 'compact' },
    { id: 'weight_trend', size: 'compact' },
    { id: 'goal_progress', size: 'compact' },
    { id: 'upcoming', size: 'full' },
  ],
};

export const LAYOUT_INFO: Record<LayoutKey, { title: string; description: string }> = {
  minimal: { title: 'Minimal', description: 'The default Home: your status window, then steps, sleep, water and weight.' },
  detailed: { title: 'Detailed', description: 'Today’s workout, calories and macros, the day’s numbers, readiness, weekly training, weight trend, goal and upcoming workouts.' },
};

/**
 * The list with a ready-made layout on Home: its widgets in its order and sizes; every other
 * widget hidden (keeping its size for when it is added back). Nothing is ever dropped.
 */
export function applyLayout(list: readonly WidgetConfig[], key: LayoutKey): WidgetConfig[] {
  const preset = LAYOUTS[key];
  const byId = new Map(list.map((w) => [w.id, w]));
  const shown: WidgetConfig[] = [];
  for (const p of preset) {
    const w = byId.get(p.id) ?? DEFAULT_DASHBOARD.find((d) => d.id === p.id);
    if (w) shown.push({ ...w, visible: true, size: p.size });
  }
  const rest = list.filter((w) => !preset.some((p) => p.id === w.id)).map((w) => ({ ...w, visible: false }));
  return [...shown, ...rest];
}

/** True when Home shows exactly this layout (same widgets, order and drawn sizes). */
export function matchesLayout(list: readonly WidgetConfig[], key: LayoutKey): boolean {
  const a = visibleWidgets(list);
  const b = LAYOUTS[key];
  return a.length === b.length && a.every((w, i) => w.id === b[i].id && effectiveSize(w) === effectiveSize(b[i]));
}

/** True when the list is the default layout (same order, visibility and sizes of visible widgets). */
export const isDefaultLayout = (list: readonly WidgetConfig[]) => matchesLayout(list, 'minimal');

// ───────────────────────── The grid ─────────────────────────

/**
 * Columns for a grid `width` pt wide: two on phones (compact = half, expanded = full width),
 * four on tablets and narrower desktop windows, six on wide desktop windows. Always even, so an
 * expanded widget (two columns) lines up with two compact ones.
 */
export function gridColumns(width: number): number {
  return width >= 1080 ? 6 : width >= 600 ? 4 : 2;
}

export interface GridItem {
  id: WidgetId;
  /** Columns wanted: 1 (compact) or 2 (expanded). */
  span: number;
}

/** Rows of widgets, in order: each row takes widgets until the next one doesn't fit. */
export function packRows(items: readonly GridItem[], cols: number): GridItem[][] {
  const n = Math.max(1, Math.floor(cols));
  const rows: GridItem[][] = [];
  let row: GridItem[] = [];
  let used = 0;
  for (const it of items) {
    const span = Math.max(1, Math.min(n, Math.round(it.span)));
    if (used + span > n && row.length) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push({ id: it.id, span });
    used += span;
  }
  if (row.length) rows.push(row);
  return rows;
}

export interface GridCell {
  id: WidgetId;
  row: number;
  /** Left edge and width in pt (whole points, so a row never wraps early). */
  x: number;
  width: number;
}

/**
 * Where each widget sits in a grid `width` pt wide with `gap` between widgets. Full rows line
 * up with the columns; a row that isn't full (an expanded widget didn't fit after it) is
 * stretched so it has no hole: its widgets keep their proportions and fill the width.
 */
export function gridCells(rows: readonly GridItem[][], cols: number, width: number, gap: number): GridCell[] {
  const unit = (width - gap * (cols - 1)) / cols;
  const out: GridCell[] = [];
  rows.forEach((row, r) => {
    const used = row.reduce((a, it) => a + it.span, 0);
    let x = 0;
    for (const it of row) {
      const s = (it.span * cols) / used;
      const w = unit * s + gap * (s - 1);
      out.push({ id: it.id, row: r, x: Math.floor(x), width: Math.max(0, Math.floor(x + w) - Math.floor(x)) });
      x += w + gap;
    }
  });
  return out;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Rectangles for cells, given each row's height (widgets in a row share it). A row whose
 * height isn't known yet counts as `fallback`.
 */
export function cellRects(cells: readonly GridCell[], rowHeights: readonly (number | undefined)[], gap: number, fallback = 120): (Rect & { id: WidgetId; row: number })[] {
  const rowCount = cells.reduce((n, c) => Math.max(n, c.row + 1), 0);
  const tops: number[] = [];
  let y = 0;
  for (let r = 0; r < rowCount; r++) {
    tops.push(y);
    y += (rowHeights[r] ?? fallback) + gap;
  }
  return cells.map((c) => ({ id: c.id, row: c.row, x: c.x, y: tops[c.row], width: c.width, height: rowHeights[c.row] ?? fallback }));
}

/** Row heights from measured widget heights (the tallest widget in each row). */
export function rowHeightsFor(cells: readonly GridCell[], heights: ReadonlyMap<WidgetId, number>): (number | undefined)[] {
  const out: (number | undefined)[] = [];
  for (const c of cells) {
    const h = heights.get(c.id);
    if (h != null) out[c.row] = Math.max(out[c.row] ?? 0, h);
  }
  return out;
}

/** `ids` with the item at `from` moved to `to` (clamped). */
export function moveIndex<T>(ids: readonly T[], from: number, to: number): T[] {
  const out = [...ids];
  if (from < 0 || from >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x);
  return out;
}

/**
 * Drag to reorder: where the dragged widget goes next. `rects` is the grid as currently drawn
 * (the dragged widget already at `target`, in visible order), `point` the centre of the dragged
 * widget. Over another widget, the dragged one takes that widget's place (it moves out of the
 * way, so the drop spot is stable under the finger); below the grid it goes last; elsewhere
 * (a gap, its own spot) nothing changes. The inner `inset` of each widget's edge is ignored so
 * a widget on the boundary doesn't flicker between places. Returns the new index.
 */
export function dragTarget(rects: readonly (Rect & { id: WidgetId })[], dragged: WidgetId, target: number, point: { x: number; y: number }, inset = 0.15): number {
  const last = rects.length - 1;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (r.id === dragged) continue;
    const ix = r.width * inset;
    const iy = r.height * inset;
    if (point.x >= r.x + ix && point.x <= r.x + r.width - ix && point.y >= r.y + iy && point.y <= r.y + r.height - iy) return i;
  }
  const bottom = rects.reduce((b, r) => Math.max(b, r.y + r.height), 0);
  if (rects.length && point.y > bottom) return last;
  if (rects.length && point.y < 0) return 0;
  return target;
}
