/**
 * Accessible horizontal slider for the colour editor (hue, saturation, lightness).
 *
 * - Touch and mouse: press anywhere on the 44 pt tall track and drag (the responder system, so
 *   it works the same in iPhone Safari, Android Chrome and natively). `onChange` follows the
 *   finger; `onCommit` fires once on release, so a drag saves once.
 * - Keyboard (web): arrows step, Page Up / Page Down take big steps, Home / End jump to the ends.
 * - Screen readers: an adjustable control (role "slider" on the web) with its value as text;
 *   swipe up / down (VoiceOver, TalkBack) steps it.
 */
import { useEffect, useRef, useState } from 'react';
import { PanResponder, Platform, View, type AccessibilityActionEvent, type ViewStyle } from 'react-native';

import { Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { touch } from '@/ui/tokens';

const THUMB = 28;
const COMMIT_DELAY = 350;

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  bigStep,
  onChange,
  onCommit,
  format,
  track,
  thumbColor,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Page Up / Page Down step (default 10 steps). */
  bigStep?: number;
  /** Every change, while dragging too. */
  onChange: (v: number) => void;
  /** Once a change is finished (drag released, or a moment after the last key press). */
  onCommit: (v: number) => void;
  format: (v: number) => string;
  /** Colours drawn along the track, left to right. */
  track: string[];
  thumbColor: string;
}) {
  const { c, textScale } = useTheme();
  const [width, setWidth] = useState(0);
  const [focused, setFocused] = useState(false);
  const live = useRef({ value, width, onChange, onCommit, min, max, step });
  useEffect(() => {
    live.current = { value, width, onChange, onCommit, min, max, step };
  });
  const grantX = useRef(0);
  const latest = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (e) => {
        grantX.current = e.nativeEvent.locationX;
        drag(grantX.current);
      },
      onPanResponderMove: (_, g) => drag(grantX.current + g.dx),
      onPanResponderRelease: () => live.current.onCommit(latest.current),
      onPanResponderTerminate: () => live.current.onCommit(latest.current),
    }),
  ).current;

  function snap(v: number): number {
    const { min: lo, max: hi, step: st } = live.current;
    return Math.max(lo, Math.min(hi, Math.round((v - lo) / st) * st + lo));
  }

  function drag(x: number) {
    const { width: w, min: lo, max: hi } = live.current;
    const travel = Math.max(1, w - THUMB);
    const t = Math.max(0, Math.min(1, (x - THUMB / 2) / travel));
    const next = snap(lo + t * (hi - lo));
    if (next !== latest.current) {
      latest.current = next;
      live.current.onChange(next);
    }
  }

  /** A keyboard or screen-reader step: change now, save shortly after the last one. */
  function nudge(next: number) {
    const v = snap(next);
    latest.current = v;
    live.current.onChange(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => live.current.onCommit(latest.current), COMMIT_DELAY);
  }

  const big = bigStep ?? step * 10;
  const onKeyDown = (e: { key: string; preventDefault: () => void }) => {
    const v = live.current.value;
    const next = { ArrowRight: v + step, ArrowUp: v + step, ArrowLeft: v - step, ArrowDown: v - step, PageUp: v + big, PageDown: v - big, Home: min, End: max }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    nudge(next);
  };
  const onAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'increment') nudge(value + step);
    if (e.nativeEvent.actionName === 'decrement') nudge(value - step);
  };

  const t = max > min ? (value - min) / (max - min) : 0;
  const left = t * Math.max(0, width - THUMB);
  const text = format(value);
  const web = Platform.OS === 'web' ? ({ touchAction: 'none', cursor: 'pointer', userSelect: 'none', outlineStyle: 'none' } as unknown as ViewStyle) : null;
  const webEvents = Platform.OS === 'web' ? ({ onKeyDown, onFocus: () => setFocused(true), onBlur: () => setFocused(false) } as object) : {};

  return (
    <Row gap={10}>
      <Text variant="smallStrong" tone="muted" numberOfLines={1} style={{ width: Math.round(86 * textScale) }}>
        {label}
      </Text>
      <View
        {...pan.panHandlers}
        {...webEvents}
        focusable
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={text}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onAction}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={[{ flex: 1, minWidth: 0, height: touch.min, justifyContent: 'center', borderRadius: 12, borderWidth: 2, borderColor: focused ? c.accent : 'transparent' }, web]}
      >
        <View pointerEvents="none" style={{ height: 14, marginHorizontal: THUMB / 2 - 4, borderRadius: 7, overflow: 'hidden', flexDirection: 'row', borderWidth: 1, borderColor: c.borderStrong }}>
          {track.map((col, i) => (
            <View key={i} style={{ flex: 1, backgroundColor: col }} />
          ))}
        </View>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left,
            width: THUMB,
            height: THUMB,
            borderRadius: THUMB / 2,
            backgroundColor: thumbColor,
            borderWidth: 3,
            borderColor: c.mode === 'light' ? '#FFFFFF' : c.text,
            shadowColor: '#000',
            shadowOpacity: 0.35,
            shadowRadius: 3,
            shadowOffset: { width: 0, height: 1 },
            elevation: 3,
          }}
        />
      </View>
      <Text variant="smallStrong" tabular numberOfLines={1} style={{ width: Math.round(42 * textScale), textAlign: 'right' }}>
        {text}
      </Text>
    </Row>
  );
}
