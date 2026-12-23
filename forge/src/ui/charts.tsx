/**
 * Lightweight SVG charts (react-native-svg) following the dataviz mark specs:
 * 2 px lines, ≤ 24 px bars with 4 px rounded data-ends, hairline solid grid, ~10 % area wash,
 * end markers with a 2 px surface ring, selective labels, press-and-drag tooltip.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Platform, View, type GestureResponderEvent, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { Row, Text } from './primitives';
import { edgeLabel } from './chartAxis';
import { useTheme } from './theme';
import { radius, space } from './tokens';

/** SVG text doesn't inherit React Native's font on web (it falls back to the browser serif). */
const chartFont = Platform.OS === 'web' ? 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' : undefined;

export function Ring({
  value,
  size = 96,
  stroke = 10,
  color,
  track,
  children,
  accessibilityLabel,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  children?: ReactNode;
  accessibilityLabel?: string;
}) {
  const { c } = useTheme();
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <View style={{ width: size, height: size }} accessibilityRole="progressbar" accessibilityLabel={accessibilityLabel} accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track ?? c.surface3} strokeWidth={stroke} fill="none" />
        {pct > 0 && (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={color ?? c.accent}
            strokeWidth={stroke}
            fill="none"
            strokeDasharray={`${circ * pct} ${circ}`}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </Svg>
      <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>{children}</View>
    </View>
  );
}

/**
 * Points a line (a trend) needs. Two points always make a straight line, which reads as a trend
 * it isn't; with fewer, charts say what they need instead of drawing.
 */
export const MIN_LINE_POINTS = 3;

export interface Point {
  x: number; // e.g. epoch ms or index
  y: number | null;
  label?: string;
}

/** Round tick values that cover [min, max] — the last tick is always ≥ max so no point is clipped. */
function niceTicks(min: number, max: number, count = 3): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) {
    const d = Math.abs(min) * 0.1 || 1;
    min -= d;
    max += d;
  }
  const span = max - min;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  // Labels show at most one decimal, so below 1 the steps are 0.1, 0.2 and 0.5 (a 0.25 step
  // read as 85.3, 85.0, 84.8, 84.5), allowing a tick or two more rather than halving the
  // detail; and never finer than 0.1, where neighbouring labels would read the same.
  const step =
    mag >= 1
      ? ([1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0)
      : Math.max(0.1, [1, 2, 5, 10].map((m) => Number((m * mag).toFixed(6))).find((s) => s >= step0 * 0.8) ?? step0);
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; out.length < 50; v += step) {
    out.push(Number(v.toFixed(6)));
    if (v >= max - step * 0.001) break;
  }
  return out;
}

const fmtTick = (v: number) => (Math.abs(v) >= 10000 ? `${Math.round(v / 1000)}K` : Math.abs(v) >= 100 ? Math.round(v).toLocaleString() : String(Number(v.toFixed(1))));

export interface LineSeries {
  points: Point[];
  color?: string;
  /** Draw points only (raw scale weights) */
  dotsOnly?: boolean;
  area?: boolean;
  name?: string;
}

export function LineChart({
  series,
  height = 160,
  formatY = fmtTick,
  formatX,
  formatTooltip,
  yMin,
  yMax,
  style,
  showEndLabel = true,
  emptyText = 'Not enough data yet',
}: {
  series: LineSeries[];
  height?: number;
  formatY?: (v: number) => string;
  formatX?: (x: number) => string;
  formatTooltip?: (p: Point, s: LineSeries) => string;
  yMin?: number;
  yMax?: number;
  style?: StyleProp<ViewStyle>;
  showEndLabel?: boolean;
  emptyText?: string;
}) {
  const { c } = useTheme();
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const all = series.flatMap((s) => s.points.filter((p) => p.y != null)) as (Point & { y: number })[];
  const padL = 36;
  const padR = showEndLabel ? 44 : 10;
  const padT = 10;
  const padB = formatX ? 22 : 8;
  const geom = useMemo(() => {
    if (all.length < MIN_LINE_POINTS || !w) return null;
    const xs = all.map((p) => p.x);
    const ys = all.map((p) => p.y);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const ticks = niceTicks(yMin ?? Math.min(...ys), yMax ?? Math.max(...ys), 3);
    const y0 = Math.min(ticks[0], yMin ?? Infinity);
    const y1 = Math.max(ticks[ticks.length - 1], yMax ?? -Infinity);
    const sx = (x: number) => padL + ((x - x0) / (x1 - x0 || 1)) * (w - padL - padR);
    const sy = (y: number) => padT + (1 - (y - y0) / (y1 - y0 || 1)) * (height - padT - padB);
    return { x0, x1, ticks, sx, sy };
  }, [all, w, height, yMin, yMax, padR, padB]);

  const onLayout = (e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width);
  if (all.length < MIN_LINE_POINTS) {
    return (
      <View style={[{ height, alignItems: 'center', justifyContent: 'center' }, style]}>
        <Text variant="small" tone="faint">
          {emptyText}
        </Text>
      </View>
    );
  }
  const primary = series[0];
  const primaryPts = primary.points.filter((p) => p.y != null) as (Point & { y: number })[];
  const nearest = (px: number) => {
    if (!geom) return null;
    let best = 0;
    let bd = Infinity;
    primaryPts.forEach((p, i) => {
      const d = Math.abs(geom.sx(p.x) - px);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  };
  const hp = hover != null ? primaryPts[hover] : null;
  return (
    <View
      style={[{ height }, style]}
      onLayout={onLayout}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => setHover(nearest(e.nativeEvent.locationX))}
      onResponderMove={(e) => setHover(nearest(e.nativeEvent.locationX))}
      onResponderRelease={() => setHover(null)}
      onResponderTerminate={() => setHover(null)}
      accessibilityRole="image"
      accessibilityLabel={`Chart: ${primaryPts.length} points, latest ${formatY(primaryPts[primaryPts.length - 1].y)}`}
    >
      {geom && (
        <Svg width={w} height={height}>
          {geom.ticks.map((t) => (
            <G key={t}>
              <Line x1={padL} x2={w - padR} y1={geom.sy(t)} y2={geom.sy(t)} stroke={c.chartGrid} strokeWidth={1} />
              <SvgText fontFamily={chartFont} x={padL - 6} y={geom.sy(t) + 4} fontSize={10} fill={c.textFaint} textAnchor="end">
                {formatY(t)}
              </SvgText>
            </G>
          ))}
          {series.map((s, si) => {
            const pts = s.points.filter((p) => p.y != null) as (Point & { y: number })[];
            const color = s.color ?? c.accent;
            if (s.dotsOnly) return pts.map((p, i) => <Circle key={`${si}-${i}`} cx={geom.sx(p.x)} cy={geom.sy(p.y)} r={2.5} fill={color} opacity={0.55} />);
            const d = pts.map((p, i) => `${i ? 'L' : 'M'}${geom.sx(p.x).toFixed(1)},${geom.sy(p.y).toFixed(1)}`).join(' ');
            const base = geom.sy(geom.ticks[0]);
            const area = `${d} L${geom.sx(pts[pts.length - 1].x).toFixed(1)},${base} L${geom.sx(pts[0].x).toFixed(1)},${base} Z`;
            const last = pts[pts.length - 1];
            return (
              <G key={si}>
                {s.area && <Path d={area} fill={color} opacity={0.1} />}
                <Path d={d} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
                {si === 0 && <Circle cx={geom.sx(last.x)} cy={geom.sy(last.y)} r={4} fill={color} stroke={c.surface} strokeWidth={2} />}
                {si === 0 && showEndLabel && (
                  <SvgText fontFamily={chartFont} x={geom.sx(last.x) + 8} y={geom.sy(last.y) + 4} fontSize={11} fontWeight="600" fill={c.text}>
                    {formatY(last.y)}
                  </SvgText>
                )}
              </G>
            );
          })}
          {formatX && (
            <>
              <SvgText fontFamily={chartFont} x={padL} y={height - 6} fontSize={10} fill={c.textFaint}>
                {formatX(geom.x0)}
              </SvgText>
              <SvgText fontFamily={chartFont} x={w - padR} y={height - 6} fontSize={10} fill={c.textFaint} textAnchor="end">
                {formatX(geom.x1)}
              </SvgText>
            </>
          )}
          {hp && (
            <G>
              <Line x1={geom.sx(hp.x)} x2={geom.sx(hp.x)} y1={padT} y2={height - padB} stroke={c.borderStrong} strokeWidth={1} />
              <Circle cx={geom.sx(hp.x)} cy={geom.sy(hp.y)} r={5} fill={primary.color ?? c.accent} stroke={c.surface} strokeWidth={2} />
            </G>
          )}
        </Svg>
      )}
      {hp && geom && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: Math.min(Math.max(0, geom.sx(hp.x) - 70), Math.max(0, w - 140)),
            width: 140,
            backgroundColor: c.surface3,
            borderRadius: radius.md,
            paddingHorizontal: 8,
            paddingVertical: 5,
          }}
        >
          <Text variant="caption" center>
            {formatTooltip ? formatTooltip(hp, primary) : `${hp.label ?? (formatX ? formatX(hp.x) : '')} · ${formatY(hp.y)}`}
          </Text>
        </View>
      )}
    </View>
  );
}

export interface Bar {
  label: string;
  value: number;
  color?: string;
  sub?: string;
  /**
   * Nothing was logged for this bar (a night without sleep data, a month without water): drawn as
   * a small hollow marker on the baseline and read as "no data", never as a zero-height bar.
   */
  missing?: boolean;
}

/**
 * Vertical columns with labels under each; value on cap for the highlighted/last bar. Bars marked
 * `missing` show a "no data" marker instead of a column.
 */
export function BarChart({
  bars,
  height = 140,
  formatValue = fmtTick,
  highlight,
  goal,
  style,
}: {
  bars: Bar[];
  height?: number;
  formatValue?: (v: number) => string;
  highlight?: number;
  goal?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(goal ?? 0, ...bars.map((b) => b.value), 1);
  const padB = 18;
  const padT = 16;
  const slot = bars.length ? w / bars.length : 0;
  const bw = Math.min(24, slot * 0.6);
  const sy = (v: number) => padT + (1 - v / max) * (height - padT - padB);
  const hi = hover ?? highlight ?? bars.length - 1;
  return (
    <View
      style={[{ height }, style]}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => setHover(Math.floor(e.nativeEvent.locationX / (slot || 1)))}
      onResponderMove={(e) => setHover(Math.max(0, Math.min(bars.length - 1, Math.floor(e.nativeEvent.locationX / (slot || 1)))))}
      onResponderRelease={() => setHover(null)}
      accessibilityRole="image"
      accessibilityLabel={bars.map((b) => `${b.label} ${b.missing ? 'no data' : formatValue(b.value)}`).join(', ')}
    >
      {w > 0 && (
        <Svg width={w} height={height}>
          <Line x1={0} x2={w} y1={height - padB} y2={height - padB} stroke={c.chartGrid} strokeWidth={1} />
          {goal != null && <Line x1={0} x2={w} y1={sy(goal)} y2={sy(goal)} stroke={c.textFaint} strokeWidth={1} opacity={0.6} />}
          {bars.map((b, i) => {
            const x = i * slot + (slot - bw) / 2;
            const y = b.missing ? height - padB : sy(b.value);
            const h = height - padB - y;
            const r = Math.min(4, h);
            const d = h <= 0 ? '' : `M${x},${height - padB} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + bw - r},${y} Q${x + bw},${y} ${x + bw},${y + r} L${x + bw},${height - padB} Z`;
            const dot = Math.max(2, Math.min(3.5, bw / 4));
            return (
              <G key={i}>
                {h > 0 && <Path d={d} fill={b.color ?? c.accent} opacity={i === hi ? 1 : 0.55} />}
                {/* No data: a hollow dot just above the baseline, so a gap never reads as zero. */}
                {b.missing && <Circle cx={x + bw / 2} cy={height - padB - dot - 2} r={dot} fill="none" stroke={c.textFaint} strokeWidth={1} />}
                {i === hover && b.missing && (
                  <SvgText fontFamily={chartFont} x={x + bw / 2} y={height - padB - dot * 2 - 8} fontSize={10} fill={c.textMuted} textAnchor="middle">
                    no data
                  </SvgText>
                )}
                {i === hi && !b.missing && b.value > 0 && (
                  <SvgText fontFamily={chartFont} x={x + bw / 2} y={Math.max(11, y - 4)} fontSize={10} fontWeight="600" fill={c.text} textAnchor="middle">
                    {formatValue(b.value)}
                  </SvgText>
                )}
                <SvgText fontFamily={chartFont} y={height - 4} fontSize={10} fill={i === hi ? c.text : c.textFaint} {...edgeLabel(x + bw / 2, b.label, w)}>
                  {b.label}
                </SvgText>
              </G>
            );
          })}
        </Svg>
      )}
    </View>
  );
}

export { edgeLabel };

/** Horizontal labelled bars (e.g. weekly sets per muscle group). */
export function HBars({
  rows,
  max,
  color,
  formatValue = (v) => String(Math.round(v)),
  target,
}: {
  rows: { label: string; value: number; target?: number }[];
  max?: number;
  color?: string;
  formatValue?: (v: number) => string;
  target?: boolean;
}) {
  const { c } = useTheme();
  const m = max ?? Math.max(1, ...rows.map((r) => Math.max(r.value, r.target ?? 0)));
  return (
    <View style={{ gap: 10 }}>
      {rows.map((r) => (
        <Row key={r.label} gap={space.md}>
          <Text variant="small" style={{ width: 92 }} numberOfLines={1}>
            {r.label}
          </Text>
          <View style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: c.surface3, overflow: 'hidden', justifyContent: 'center' }}>
            <View style={{ width: `${Math.min(1, r.value / m) * 100}%`, height: 10, borderRadius: 5, backgroundColor: color ?? c.accent }} />
            {target && r.target != null && <View style={{ position: 'absolute', left: `${Math.min(1, r.target / m) * 100}%`, width: 2, height: 14, backgroundColor: c.text, opacity: 0.6 }} />}
          </View>
          <Text variant="smallStrong" tabular numberOfLines={1} style={{ minWidth: 36, textAlign: 'right' }}>
            {formatValue(r.value)}
          </Text>
        </Row>
      ))}
    </View>
  );
}

export function Sparkline({ values, width = 80, height = 28, color }: { values: (number | null)[]; width?: number; height?: number; color?: string }) {
  const { c } = useTheme();
  const pts = values.map((v, i) => ({ i, v })).filter((p) => p.v != null) as { i: number; v: number }[];
  if (pts.length < MIN_LINE_POINTS) return <View style={{ width, height }} />;
  const min = Math.min(...pts.map((p) => p.v));
  const max = Math.max(...pts.map((p) => p.v));
  const sx = (i: number) => 2 + (i / (values.length - 1)) * (width - 4);
  const sy = (v: number) => 3 + (1 - (v - min) / (max - min || 1)) * (height - 6);
  const d = pts.map((p, k) => `${k ? 'L' : 'M'}${sx(p.i).toFixed(1)},${sy(p.v).toFixed(1)}`).join(' ');
  return (
    <Svg width={width} height={height}>
      <Path d={d} stroke={color ?? c.accent} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}

/** Legend row for ≥ 2 series. */
export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <Row gap={space.md} wrap>
      {items.map((i) => (
        <Row key={i.label} gap={6}>
          <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: i.color }} />
          <Text variant="caption" tone="muted">
            {i.label}
          </Text>
        </Row>
      ))}
    </Row>
  );
}

export interface TrendSeries {
  key: string;
  color: string;
  /** Oldest first. `id` comes back in `onSelect`. */
  points: { x: number; y: number; id: string }[];
  /** Draw the line (enough points for a trend); otherwise only the points. */
  line: boolean;
}

export interface TrendSelection {
  series: string;
  id: string;
}

/**
 * A line per series with tap-to-select points (strength per machine). One y axis, hairline grid,
 * 2 px lines, dots with a surface ring where points are sparse enough to tell apart, and the
 * selected point marked with a crosshair. A tap picks the nearest point of any line (the dot is
 * the visual, the whole plot is the target); dragging scrubs; the selection stays after the
 * finger lifts so the caller can show its details and a way to open it. Series without enough
 * points for a trend are drawn as dots only.
 */
export function TrendChart({
  series,
  height = 200,
  formatY = fmtTick,
  formatX,
  selected,
  onSelect,
  endLabel,
  accessibilityLabel,
}: {
  series: TrendSeries[];
  height?: number;
  formatY?: (v: number) => string;
  formatX?: (x: number) => string;
  selected?: TrendSelection | null;
  onSelect?: (s: TrendSelection | null) => void;
  /** Value printed at the end of the line (single-series charts). */
  endLabel?: boolean;
  accessibilityLabel: string;
}) {
  const { c } = useTheme();
  const [w, setW] = useState(0);
  const padL = 40;
  const padR = endLabel ? 46 : 14;
  const padT = 14;
  const padB = formatX ? 24 : 10;
  const geom = useMemo(() => {
    const all = series.flatMap((s) => s.points);
    if (!all.length || !w) return null;
    const xs = all.map((p) => p.x);
    const ys = all.map((p) => p.y);
    let x0 = Math.min(...xs);
    let x1 = Math.max(...xs);
    if (x0 === x1) {
      x0 -= 86400000;
      x1 += 86400000;
    }
    const ticks = niceTicks(Math.min(...ys), Math.max(...ys), 3);
    const y0 = ticks[0];
    const y1 = ticks[ticks.length - 1];
    const sx = (x: number) => padL + ((x - x0) / (x1 - x0)) * (w - padL - padR);
    const sy = (y: number) => padT + (1 - (y - y0) / (y1 - y0 || 1)) * (height - padT - padB);
    return { x0, x1, ticks, sx, sy };
  }, [series, w, height, padR, padB]);

  const pick = (lx: number, ly: number) => {
    if (!geom || !onSelect) return;
    let best: TrendSelection | null = null;
    let bd = Infinity;
    for (const s of series)
      for (const p of s.points) {
        // Time is what a finger aims at; height breaks ties between lines.
        const dx = geom.sx(p.x) - lx;
        const dy = (geom.sy(p.y) - ly) * 0.35;
        const d = dx * dx + dy * dy;
        if (d < bd) {
          bd = d;
          best = { series: s.key, id: p.id };
        }
      }
    if (best && (best.series !== selected?.series || best.id !== selected?.id)) onSelect(best);
  };
  const sel = selected ? series.find((s) => s.key === selected.series)?.points.find((p) => p.id === selected.id) : null;
  const selColor = selected ? (series.find((s) => s.key === selected.series)?.color ?? c.accent) : c.accent;
  const plotW = Math.max(1, w - padL - padR);

  return (
    <View
      style={{ height }}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      {...(onSelect
        ? {
            onStartShouldSetResponder: () => true,
            onResponderTerminationRequest: () => true,
            onResponderGrant: (e: GestureResponderEvent) => pick(e.nativeEvent.locationX, e.nativeEvent.locationY),
            onResponderMove: (e: GestureResponderEvent) => pick(e.nativeEvent.locationX, e.nativeEvent.locationY),
          }
        : null)}
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    >
      {geom && (
        <Svg width={w} height={height} pointerEvents="none">
          {geom.ticks.map((t) => (
            <G key={t}>
              <Line x1={padL} x2={w - padR} y1={geom.sy(t)} y2={geom.sy(t)} stroke={c.chartGrid} strokeWidth={1} />
              <SvgText fontFamily={chartFont} x={padL - 8} y={geom.sy(t) + 4} fontSize={11} fill={c.textFaint} textAnchor="end">
                {formatY(t)}
              </SvgText>
            </G>
          ))}
          {sel && <Line x1={geom.sx(sel.x)} x2={geom.sx(sel.x)} y1={padT - 6} y2={height - padB} stroke={c.borderStrong} strokeWidth={1} />}
          {series.map((s) => {
            const pts = s.points;
            if (!pts.length) return null;
            const d = pts.map((p, i) => `${i ? 'L' : 'M'}${geom.sx(p.x).toFixed(1)},${geom.sy(p.y).toFixed(1)}`).join(' ');
            // Dots on every session while they stay apart (≥ 14 px each); else the end only.
            const sparse = pts.length <= plotW / 14;
            const last = pts[pts.length - 1];
            return (
              <G key={s.key}>
                {s.line && <Path d={d} stroke={s.color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />}
                {(sparse || !s.line) && pts.map((p) => <Circle key={p.id} cx={geom.sx(p.x)} cy={geom.sy(p.y)} r={s.line ? 3 : 4} fill={s.color} stroke={c.surface} strokeWidth={s.line ? 1.5 : 2} />)}
                {s.line && !sparse && <Circle cx={geom.sx(last.x)} cy={geom.sy(last.y)} r={4} fill={s.color} stroke={c.surface} strokeWidth={2} />}
                {endLabel && s.line && (
                  <SvgText fontFamily={chartFont} x={geom.sx(last.x) + 8} y={geom.sy(last.y) + 4} fontSize={12} fontWeight="600" fill={c.text}>
                    {formatY(last.y)}
                  </SvgText>
                )}
              </G>
            );
          })}
          {sel && <Circle cx={geom.sx(sel.x)} cy={geom.sy(sel.y)} r={6} fill={selColor} stroke={c.surface} strokeWidth={2.5} />}
          {formatX && (
            <>
              <SvgText fontFamily={chartFont} x={padL} y={height - 6} fontSize={11} fill={c.textFaint}>
                {formatX(geom.x0)}
              </SvgText>
              <SvgText fontFamily={chartFont} x={w - padR} y={height - 6} fontSize={11} fill={c.textFaint} textAnchor="end">
                {formatX(geom.x1)}
              </SvgText>
            </>
          )}
        </Svg>
      )}
    </View>
  );
}

/** Generic Rect export so screens can draw tiny inline bars without importing svg directly. */
export { Rect };
