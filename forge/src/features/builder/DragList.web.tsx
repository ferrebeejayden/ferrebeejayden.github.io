/**
 * Drag-and-drop list for the web. Pressing the grip and moving lifts the row; the others slide
 * to make room; releasing drops it there. Uses the responder system (mouse, touch and pen) so
 * the web bundle doesn't load the native gesture libraries; DragList.tsx is the native version.
 * Move up/down buttons in each row remain the keyboard and screen-reader way to reorder.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, View, type ViewStyle } from 'react-native';

import { dragShift, dragTargetIndex } from '@/core/training/builder';
import { Icon } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { motion, radius, space } from '@/ui/tokens';

import { HANDLE_WIDTH, type DragListProps } from './dragTypes';

interface DragState {
  from: number;
  to: number;
  dy: number;
  /** Row heights when the drag started. */
  heights: number[];
}

export function DragList<T>({ items, keyOf, onMove, renderItem, handleLabel, gap = space.md }: DragListProps<T>) {
  const heights = useRef<number[]>([]);
  const dragRef = useRef<DragState | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const { c, reduceMotion } = useTheme();
  const update = (d: DragState | null) => {
    dragRef.current = d;
    setDrag(d);
  };
  const handlers = {
    start: (i: number) => update({ from: i, to: i, dy: 0, heights: heights.current.slice(0, items.length) }),
    move: (dy: number) => {
      const d = dragRef.current;
      if (d) update({ ...d, dy, to: dragTargetIndex(d.heights, d.from, dy, gap) });
    },
    end: (cancel: boolean) => {
      const d = dragRef.current;
      update(null);
      if (!cancel && d && d.to !== d.from) onMove(d.from, d.to);
    },
  };
  return (
    <View style={{ gap }}>
      {items.map((item, i) => {
        const dragging = drag?.from === i;
        const shift = drag && !dragging ? dragShift(i, drag.from, drag.to, drag.heights[drag.from] ?? 0, gap) : 0;
        return (
          <View
            key={keyOf(item)}
            onLayout={(e) => {
              heights.current[i] = e.nativeEvent.layout.height;
            }}
            style={rowStyle(dragging ? drag.dy : shift, dragging, !!drag && !reduceMotion, c.overlay)}
          >
            {renderItem(item, i, {
              dragging,
              handle: <Grip label={handleLabel(item, i)} onStart={() => handlers.start(i)} onMove={handlers.move} onEnd={handlers.end} />,
            })}
          </View>
        );
      })}
    </View>
  );
}

function rowStyle(dy: number, dragging: boolean, animate: boolean, shadow: string): ViewStyle {
  return {
    transform: [{ translateY: dy }],
    zIndex: dragging ? 10 : 0,
    // Rows that make room glide; the dragged row follows the pointer exactly.
    ...(animate && !dragging ? ({ transitionProperty: 'transform', transitionDuration: `${motion.fast}ms` } as object) : null),
    ...(dragging ? ({ boxShadow: `0 12px 28px ${shadow}`, borderRadius: radius.xl, cursor: 'grabbing' } as object) : null),
  };
}

function Grip({ label, onStart, onMove, onEnd }: { label: string; onStart: () => void; onMove: (dy: number) => void; onEnd: (cancel: boolean) => void }) {
  const { c } = useTheme();
  const cb = useRef({ onStart, onMove, onEnd });
  useEffect(() => {
    cb.current = { onStart, onMove, onEnd };
  });
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => cb.current.onStart(),
        onPanResponderMove: (_, g) => cb.current.onMove(g.dy),
        onPanResponderRelease: () => cb.current.onEnd(false),
        onPanResponderTerminate: () => cb.current.onEnd(true),
      }),
    [],
  );
  return (
    <View
      {...responder.panHandlers}
      accessibilityLabel={label}
      accessibilityHint="Drag to reorder. The move up and move down buttons do the same."
      // Keeps the page from scrolling while a finger drags the grip, and text from being selected.
      style={[{ width: HANDLE_WIDTH, minHeight: 44, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm }, { cursor: 'grab', touchAction: 'none', userSelect: 'none' } as object]}
    >
      <Icon name="reorder-two" size={20} color={c.textFaint} />
    </View>
  );
}
