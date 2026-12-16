/**
 * Fixed row heights for Workout history. Every month heading and every card row has a height
 * known before it renders, so the list can place rows without measuring them: measuring each
 * cell as it mounted (a layout observer plus a forced layout per row) was most of the cost of
 * scrolling a long history on the web.
 *
 * Heights follow the type scale times the text size, so they stay right for larger text.
 */
import { type } from '@/ui/tokens';
import type { DayKey } from '@/core/dates';

import { historyItems, monthLabel } from '../historyModel';

export type HistoryRow<T> = { kind: 'month'; key: string; label: string; month: string } | { kind: 'cards'; key: string; rows: T[] };

/** Month headings and rows of `cols` cards (sessions newest first). */
export function historyRows<T extends { id: string; date: DayKey }>(sessions: readonly T[], cols = 1): HistoryRow<T>[] {
  const out: HistoryRow<T>[] = [];
  for (const it of historyItems(sessions, cols)) {
    if (it.header) out.push({ kind: 'month', key: `m:${it.rows[0].date.slice(0, 7)}`, label: monthLabel(it.rows[0].date), month: it.rows[0].date.slice(0, 7) });
    out.push({ kind: 'cards', key: it.key, rows: it.rows });
  }
  return out;
}

/** Space below each card row. */
export const CARD_GAP = 8;
/** Padding and border around a card's content. */
const CARD_CHROME = 12 * 2 + 1 * 2;
/** Gap between the lines of a card. */
export const LINE_GAP = 4;
/** Month heading: space above and below the label. */
export const MONTH_PAD = { top: 12, bottom: 8 };
/** Date block on the left of a card. */
export const DATE_BLOCK = 52;

export interface HistoryMetrics {
  /** A card itself (without the gap below it). */
  card: number;
  /** A card row including the gap below. */
  cardRow: number;
  month: number;
}

/**
 * Card: name line (or the records pill, if taller), the time and totals line, then two lines
 * for the exercises; next to the date block. `scale` is the text size multiplier.
 */
export function historyMetrics(scale: number): HistoryMetrics {
  const s = scale > 0 ? scale : 1;
  const title = Math.max(type.h3.lineHeight * s, 6 + type.caption.lineHeight * s);
  const text = title + LINE_GAP + type.small.lineHeight * s + LINE_GAP + 2 * type.small.lineHeight * s;
  const date = 8 + (type.overline.lineHeight + type.h2.lineHeight) * s;
  const card = Math.ceil(CARD_CHROME + Math.max(text, date, DATE_BLOCK));
  const month = Math.ceil(MONTH_PAD.top + Math.max(type.overline.lineHeight, type.caption.lineHeight) * s + MONTH_PAD.bottom);
  return { card, cardRow: card + CARD_GAP, month };
}

/** Offsets of every row from the top of the list content (after a header of `header` px). */
export function rowOffsets<T>(rows: readonly HistoryRow<T>[], m: HistoryMetrics, header = 0): number[] {
  const out = new Array<number>(rows.length);
  let y = header;
  for (let i = 0; i < rows.length; i++) {
    out[i] = y;
    y += rows[i].kind === 'month' ? m.month : m.cardRow;
  }
  return out;
}
