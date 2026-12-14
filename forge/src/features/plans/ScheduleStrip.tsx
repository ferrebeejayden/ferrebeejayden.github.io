import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { MuscleGroup } from '@/core/types';
import { useMuscleColor } from '@/ui/components';
import { mixColor } from '@/ui/color';
import { Icon, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

export interface StripCell {
  key: string | number;
  /** "Mon" or "Day 3". */
  label: string;
  /** Workout name; null for a rest day. */
  title: string | null;
  group?: MuscleGroup | null;
  today?: boolean;
  /** Dimmed (days already past, not started yet). */
  muted?: boolean;
  /** An easy active-recovery day: shown as "Easy" with a walking icon, never as a hard workout. */
  recovery?: boolean;
}

/**
 * A week (or rotation) at a glance: one tile per day with the day, the workout name and a
 * muscle-group colour bar. Names are always written out, so colour is never the only signal.
 * Active-recovery days read "Easy" with a walking icon (the full name does not fit a tile).
 */
export function ScheduleStrip({ cells, onPress, selected, bleed = 0, action = 'Change' }: { cells: StripCell[]; onPress?: (i: number) => void; selected?: number | null; bleed?: number; action?: string }) {
  const { c } = useTheme();
  const groupColor = useMuscleColor();
  const { wide } = useBreakpoint();
  const [width, setWidth] = useState(0);
  // Every tile stays at least 44 pt wide: phones fit 7, a narrow column on a tablet may not, so
  // the row count follows the measured width. Longer rotations wrap into even rows (8 days: 4 + 4).
  const fit = width > 0 ? Math.max(1, Math.floor((width + 2) / (touch.min + 2))) : 7;
  const rowsNeeded = Math.ceil(cells.length / Math.min(wide ? 10 : 7, fit)) || 1;
  const perRow = Math.max(1, Math.ceil(cells.length / rowsNeeded));
  const gap = perRow >= 7 ? 2 : space.xs;
  const rows: StripCell[][] = [];
  for (let i = 0; i < cells.length; i += perRow) rows.push(cells.slice(i, i + perRow));
  return (
    <View style={{ gap, marginHorizontal: -bleed }} accessibilityRole="list" onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap }}>
          {row.map((cell, j) => {
            const i = r * perRow + j;
            const color = cell.recovery ? c.category.recovery : cell.title ? (cell.group ? groupColor(cell.group) : c.accent) : c.textFaint;
            const sel = selected === i;
            const body = (
              <View
                style={{
                  minHeight: 76,
                  borderRadius: radius.md,
                  paddingHorizontal: 4,
                  paddingTop: space.xs,
                  paddingBottom: space.sm,
                  gap: 4,
                  alignItems: 'center',
                  backgroundColor: cell.title ? mixColor(c.surface2, color, c.mode === 'light' ? 0.1 : 0.14) : c.surface2,
                  borderWidth: sel || cell.today ? 2 : 1,
                  borderColor: sel ? c.accent : cell.today ? c.text : c.border,
                  opacity: cell.muted ? 0.55 : 1,
                }}
              >
                <Text variant="caption" tone={cell.today ? 'default' : 'muted'} weight={cell.today ? '700' : undefined} numberOfLines={1}>
                  {cell.label}
                </Text>
                <View style={{ width: '70%', height: 3, borderRadius: 2, backgroundColor: cell.title ? color : c.border }} />
                {cell.title && cell.recovery ? (
                  <View style={{ alignItems: 'center', gap: 2 }}>
                    <Icon name="walk-outline" size={14} color={color} />
                    <Text variant="caption" weight="600" center numberOfLines={1} style={{ fontSize: 11, lineHeight: 14 }}>
                      Easy
                    </Text>
                  </View>
                ) : cell.title ? (
                  <Text variant="caption" weight="600" center numberOfLines={2} style={{ fontSize: 11, lineHeight: 14 }}>
                    {cell.title}
                  </Text>
                ) : (
                  <Icon name="moon-outline" size={14} color={c.textFaint} />
                )}
              </View>
            );
            const a11y = `${cell.label}: ${cell.recovery ? 'Active recovery, easy day' : (cell.title ?? 'Rest')}${cell.today ? ', today' : ''}`;
            return (
              <View key={cell.key} style={{ flex: 1, minWidth: 0 }} accessibilityRole={onPress ? undefined : 'text'} accessibilityLabel={onPress ? undefined : a11y}>
                {onPress ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${a11y}. ${action}`}
                    aria-selected={sel}
                    onPress={() => onPress(i)}
                    style={({ pressed }) => ({ minHeight: touch.min, opacity: pressed ? 0.8 : 1 })}
                  >
                    {body}
                  </Pressable>
                ) : (
                  body
                )}
              </View>
            );
          })}
          {/* Keep tiles the same width in a short last row of a long rotation. */}
          {row.length < perRow && Array.from({ length: perRow - row.length }, (_, k) => <View key={`pad-${k}`} style={{ flex: 1 }} />)}
        </View>
      ))}
    </View>
  );
}
