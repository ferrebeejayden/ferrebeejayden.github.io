/**
 * Drag-and-drop list (iOS and Android): a pan on the grip lifts the row, which follows the
 * finger on the UI thread (Reanimated) while the other rows slide to make room; releasing drops
 * it there. The web build uses DragList.web.tsx. Move up/down buttons in each row remain the
 * accessible way to reorder.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { dragShift, dragTargetIndex } from '@/core/training/builder';
import { haptic } from '@/services/haptics';
import { Icon } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { motion, radius, space } from '@/ui/tokens';

import { HANDLE_WIDTH, type DragListProps } from './dragTypes';

interface DragState {
  from: number;
  to: number;
  heights: number[];
}

export function DragList<T>({ items, keyOf, onMove, renderItem, handleLabel, gap = space.md }: DragListProps<T>) {
  const heights = useRef<number[]>([]);
  const dragRef = useRef<DragState | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dy = useSharedValue(0);
  const update = (d: DragState | null) => {
    dragRef.current = d;
    setDrag(d);
  };
  const handlers = {
    start: (i: number) => {
      dy.value = 0;
      haptic('selection');
      update({ from: i, to: i, heights: heights.current.slice(0, items.length) });
    },
    move: (y: number) => {
      const d = dragRef.current;
      if (!d) return;
      dy.value = y;
      const to = dragTargetIndex(d.heights, d.from, y, gap);
      if (to !== d.to) update({ ...d, to });
    },
    end: (cancel: boolean) => {
      const d = dragRef.current;
      update(null);
      dy.value = 0;
      if (!cancel && d && d.to !== d.from) onMove(d.from, d.to);
    },
  };
  return (
    <View style={{ gap }}>
      {items.map((item, i) => {
        const dragging = drag?.from === i;
        const shift = drag && !dragging ? dragShift(i, drag.from, drag.to, drag.heights[drag.from] ?? 0, gap) : 0;
        return (
          <DragRow
            key={keyOf(item)}
            dragging={dragging}
            shift={shift}
            dy={dy}
            onLayout={(h) => {
              heights.current[i] = h;
            }}
          >
            {renderItem(item, i, {
              dragging,
              handle: <Grip label={handleLabel(item, i)} onStart={() => handlers.start(i)} onMove={handlers.move} onEnd={handlers.end} />,
            })}
          </DragRow>
        );
      })}
    </View>
  );
}

function DragRow({ dragging, shift, dy, onLayout, children }: { dragging: boolean; shift: number; dy: SharedValue<number>; onLayout: (h: number) => void; children: ReactNode }) {
  const { c, reduceMotion } = useTheme();
  const offset = useSharedValue(0);
  useEffect(() => {
    offset.value = reduceMotion ? shift : withTiming(shift, { duration: motion.fast });
  }, [shift, reduceMotion, offset]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: dragging ? dy.value : offset.value }], zIndex: dragging ? 10 : 0 }), [dragging]);
  return (
    <Animated.View
      onLayout={(e) => onLayout(e.nativeEvent.layout.height)}
      style={[style, dragging && { shadowColor: c.overlay, shadowOpacity: 0.6, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 8, borderRadius: radius.xl }]}
    >
      {children}
    </Animated.View>
  );
}

function Grip({ label, onStart, onMove, onEnd }: { label: string; onStart: () => void; onMove: (dy: number) => void; onEnd: (cancel: boolean) => void }) {
  const { c } = useTheme();
  const cb = useRef({ onStart, onMove, onEnd });
  useEffect(() => {
    cb.current = { onStart, onMove, onEnd };
  });
  // Callbacks run on the JS thread: they only set a shared value and occasionally React state.
  const pan = usePanGesture({
    runOnJS: true,
    minDistance: 2,
    onActivate: () => cb.current.onStart(),
    onUpdate: (e) => cb.current.onMove(e.translationY),
    onDeactivate: (e) => cb.current.onEnd(e.canceled),
  });
  return (
    <GestureDetector gesture={pan}>
      <View
        accessibilityLabel={label}
        accessibilityHint="Drag to reorder. The move up and move down buttons do the same."
        style={{ width: HANDLE_WIDTH, minHeight: 44, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name="reorder-two" size={20} color={c.textFaint} />
      </View>
    </GestureDetector>
  );
}
