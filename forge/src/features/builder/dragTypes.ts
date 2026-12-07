import type { ReactNode } from 'react';

export interface DragListProps<T> {
  items: readonly T[];
  keyOf: (item: T) => string;
  /** Called once when a drag ends somewhere else. */
  onMove: (from: number, to: number) => void;
  /** `handle` is the drag grip to place in the row; `dragging` is true for the row being moved. */
  renderItem: (item: T, index: number, ctx: { handle: ReactNode; dragging: boolean }) => ReactNode;
  /** Screen-reader name of the grip ("Reorder Incline Press"). Move up/down buttons are the accessible way to reorder. */
  handleLabel: (item: T, index: number) => string;
  gap?: number;
}

export const HANDLE_WIDTH = 28;
