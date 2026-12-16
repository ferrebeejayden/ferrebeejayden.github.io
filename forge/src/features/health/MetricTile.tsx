/**
 * The Health dashboard's metric tiles: the metric's name in its colour, today's value large, one
 * caption line, and the last seven days underneath (bars toward the goal, or the weight trend as a
 * line). Today's bar is full colour and earlier days are lighter; days with nothing logged show a
 * stub, never a zero bar that looks like data. An optional action (water's quick add) sits beside
 * the tile's own button, never inside it.
 */
import { useMemo, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Line, Path, Rect } from 'react-native-svg';

import { withAlpha } from '@/ui/color';
import { Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { useMetricColors } from './dashboard';
import { ensureContrast, HEALTH_METRIC_META, type HealthMetric } from './metrics';

export interface MetricTileProps {
  metric: HealthMetric;
  label: string;
  value: string | null;
  unit?: string;
  caption: string;
  emptyText?: string;
  /** Seven values, oldest first, today last (null: nothing logged that day). */
  week?: (number | null)[];
  /** Goal for the bars (dashed line); null draws bars against the week's largest value. */
  goal?: number | null;
  /** A trend line instead of bars (weight). */
  line?: (number | null)[];
  onPress: () => void;
  accessibilityLabel: string;
  /** A small action beside the tile's button (water: add a glass). */
  action?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

const CHART_H = 34;

export function MetricTile({ metric, label, value, unit, caption, emptyText = 'Not logged', week, goal, line, onPress, accessibilityLabel, action, style }: MetricTileProps) {
  const { c, ui } = useTheme();
  const color = useMetricColors()[metric];
  // The name is text, so it needs 4.5:1 (the icon and bars only need 3:1).
  const labelColor = useMemo(() => ensureContrast(color, () => [c.surface, c.surface2], c.text, 4.5), [color, c]);
  const meta = HEALTH_METRIC_META[metric];
  return (
    <View style={[{ borderRadius: ui.cardRadius, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={({ pressed }) => ({ padding: space.md, gap: 6, flexGrow: 1, backgroundColor: pressed ? c.surface2 : 'transparent' })}
        {...insetFocus}
      >
        <Row gap={6} style={{ paddingRight: action ? 40 : 0 }}>
          <Icon name={meta.icon} size={16} color={color} />
          <Text variant="smallStrong" style={{ color: labelColor, flexShrink: 1 }} numberOfLines={1}>
            {label}
          </Text>
          {!action && (
            <>
              <View style={{ flex: 1 }} />
              <Icon name="chevron-forward" size={14} color={c.textFaint} />
            </>
          )}
        </Row>
        {value != null ? (
          <Row gap={4} align="flex-end">
            <Text variant="metric" numberOfLines={1} style={{ flexShrink: 1 }}>
              {value}
            </Text>
            {!!unit && (
              <Text variant="small" tone="muted" style={{ marginBottom: 4 }}>
                {unit}
              </Text>
            )}
          </Row>
        ) : (
          <Text variant="h3" tone="faint" numberOfLines={1} style={{ minHeight: 32, paddingTop: 4 }}>
            {emptyText}
          </Text>
        )}
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {caption}
        </Text>
        <View style={{ marginTop: 'auto', paddingTop: space.xs }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {line ? <TrendLine values={line} color={color} /> : week ? <WeekBars values={week} goal={goal ?? null} color={color} /> : null}
        </View>
      </Pressable>
      {action && <View style={{ position: 'absolute', top: 6, right: 6 }}>{action}</View>}
    </View>
  );
}

/** Seven bars, today last and strongest; the goal as a dashed line. Measures its own width. */
function WeekBars({ values, goal, color }: { values: (number | null)[]; goal: number | null; color: string }) {
  const { c } = useTheme();
  const n = values.length;
  const max = Math.max(goal ?? 0, ...values.map((v) => v ?? 0), 1);
  const W = 140;
  const gap = 5;
  const bw = (W - gap * (n - 1)) / n;
  const track = withAlpha(c.text, 0.08);
  const gy = goal ? CHART_H - (goal / max) * (CHART_H - 2) : null;
  return (
    <Svg width="100%" height={CHART_H} viewBox={`0 0 ${W} ${CHART_H}`} preserveAspectRatio="none">
      {values.map((v, i) => {
        const x = i * (bw + gap);
        if (v == null || v <= 0) return <Rect key={i} x={x} y={CHART_H - 3} width={bw} height={3} rx={1.5} fill={track} />;
        const h = Math.max(3, (v / max) * (CHART_H - 2));
        return <Rect key={i} x={x} y={CHART_H - h} width={bw} height={h} rx={Math.min(3, bw / 2)} fill={i === n - 1 ? color : withAlpha(color, goal && v >= goal ? 0.6 : 0.35)} />;
      })}
      {gy != null && <Line x1={0} x2={W} y1={gy} y2={gy} stroke={withAlpha(c.text, 0.35)} strokeWidth={1} strokeDasharray="3 3" />}
    </Svg>
  );
}

/** The weight trend as a smooth line with the latest point marked. */
function TrendLine({ values, color }: { values: (number | null)[]; color: string }) {
  const pts = values.map((v, i) => ({ i, v })).filter((p): p is { i: number; v: number } => p.v != null);
  if (pts.length < 2) return <View style={{ height: CHART_H }} />;
  const W = 140;
  const min = Math.min(...pts.map((p) => p.v));
  const max = Math.max(...pts.map((p) => p.v));
  const span = max - min || 1;
  const sx = (i: number) => 3 + (i / Math.max(1, values.length - 1)) * (W - 6);
  const sy = (v: number) => 4 + (1 - (v - min) / span) * (CHART_H - 8);
  const d = pts.map((p, k) => `${k ? 'L' : 'M'}${sx(p.i).toFixed(1)},${sy(p.v).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  return (
    <Svg width="100%" height={CHART_H} viewBox={`0 0 ${W} ${CHART_H}`} preserveAspectRatio="none">
      <Path d={`${d} L${sx(last.i).toFixed(1)},${CHART_H} L${sx(pts[0].i).toFixed(1)},${CHART_H} Z`} fill={withAlpha(color, 0.12)} />
      <Path d={d} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </Svg>
  );
}

/** Small square shortcut to another health screen (icon in the metric colour and a name). */
export function HealthShortcut({ metric, title, onPress }: { metric: HealthMetric; title: string; onPress: () => void }) {
  const { c } = useTheme();
  const color = useMetricColors()[metric];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: 76, alignItems: 'center', justifyContent: 'center', gap: 6, padding: space.xs, borderRadius: radius.lg, backgroundColor: pressed ? c.surface3 : c.surface2 })}
      {...insetFocus}
    >
      <View style={{ width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: withAlpha(color, 0.14) }}>
        <Icon name={HEALTH_METRIC_META[metric].icon} size={18} color={color} />
      </View>
      {/* Never break inside a word ("Supplement-s"): long names are set a little smaller. */}
      <Text variant="caption" weight="600" center numberOfLines={1} style={title.length > 9 ? { fontSize: 11, letterSpacing: -0.2 } : undefined}>
        {title}
      </Text>
    </Pressable>
  );
}

/** Rows of `cols` equal cells; a short last row keeps its cells the same width. */
export function TileGrid({ cols, children }: { cols: number; children: ReactNode[] }) {
  const rows: ReactNode[][] = [];
  for (let i = 0; i < children.length; i += cols) rows.push(children.slice(i, i + cols));
  return (
    <Stack gap={space.sm}>
      {rows.map((r, i) => (
        <Row key={i} gap={space.sm} align="stretch">
          {r}
          {Array.from({ length: cols - r.length }, (_, k) => (
            <View key={`pad${k}`} style={{ flex: 1 }} />
          ))}
        </Row>
      ))}
    </Stack>
  );
}
