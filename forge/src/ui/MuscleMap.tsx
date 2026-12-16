/**
 * Front / back anatomical muscle map.
 *
 * Two uses:
 *  - heat map: `intensities` (0..1 per muscle) interpolate each muscle from `colors.base`
 *    to `colors.accent`;
 *  - exercise detail: `primary` muscles in `colors.accent`, `secondary` muscles in
 *    `colors.secondary` (default: 45 % of the way from base to accent). When `primary` or
 *    `secondary` is passed, `intensities` is ignored;
 *  - explicit colours: `fills` gives a colour per muscle (e.g. muscle-group colours on the
 *    workout summary); muscles without one use `colors.base`. Takes precedence over the others.
 *
 * All geometry is static (src/ui/muscleMapPaths.ts); renders are memoised per figure and
 * per muscle so a changed intensity only re-renders the muscles whose colour changed.
 */
import { memo, useMemo, type JSX } from 'react';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { G, Path, Text as SvgText } from 'react-native-svg';
import { MUSCLE_LABELS, MUSCLES, type MuscleId } from '@/core/types';
import { mixColor } from './color';
import {
  BACK_MUSCLES,
  BACK_OUTLINE,
  BACK_UNTRACKED,
  FIGURE_HEIGHT,
  FIGURE_WIDTH,
  FRONT_MUSCLES,
  FRONT_OUTLINE,
  FRONT_UNTRACKED,
  MUSCLE_MAP_STYLE as STYLE,
  muscleLabelMetrics,
  type MuscleLabelMetrics,
  type MuscleMapSide,
  type MusclePath,
} from './muscleMapPaths';

export type MuscleMapView = MuscleMapSide | 'both';

export interface MuscleMapColors {
  /** Untrained / unhighlighted muscle fill. */
  base: string;
  /** Seams between muscles and the body outline (the card colour gives a "cut-out" look). */
  outline: string;
  /** Fully trained / primary muscle fill. */
  accent: string;
  /** Secondary muscle fill (default: mix(base, accent, 0.45)). */
  secondary?: string;
  /** Colour the map sits on; used to tint the silhouette. Not painted. Default #0B0C0E. */
  background?: string;
  /** Silhouette fill (head, hands, joints). Default: mix(background, base, 0.4). */
  body?: string;
  /** "Front" / "Back" caption colour. */
  label?: string;
  /** Outline drawn round the `selected` muscle (default: the label colour). */
  selection?: string;
}

export interface MuscleMapProps {
  /** 0..1 intensity per muscle; missing = 0 */
  intensities?: Partial<Record<MuscleId, number>>;
  /** Alternatively: highlight primary/secondary muscles for an exercise */
  primary?: MuscleId[];
  secondary?: MuscleId[];
  /** Or: an explicit fill per muscle (others use `colors.base`). Overrides the props above. */
  fills?: Partial<Record<MuscleId, string>>;
  /** Default 'both' (front and back side by side). */
  view?: MuscleMapView;
  /** Total width; height is derived from the aspect ratio (see `getMuscleMapHeight`). */
  width?: number;
  colors: MuscleMapColors;
  onPressMuscle?: (m: MuscleId) => void;
  accessibilityLabel?: string;
  /** "Front" / "Back" captions under the figures. Default: true for 'both', false otherwise. */
  showLabels?: boolean;
  /** A muscle drawn with a thick outline on top (a shape cue as well as colour). */
  selected?: MuscleId | null;
  style?: StyleProp<ViewStyle>;
}

const DEFAULT_BACKGROUND = '#0B0C0E';
const DEFAULT_WIDTH: Record<MuscleMapView, number> = { both: 300, front: 150, back: 150 };

interface MuscleGroupPaths {
  muscle: MuscleId;
  paths: string[];
}

function groupByMuscle(list: readonly MusclePath[]): MuscleGroupPaths[] {
  const byMuscle = new Map<MuscleId, string[]>();
  for (const { muscle, d } of list) {
    const paths = byMuscle.get(muscle);
    if (paths) paths.push(d);
    else byMuscle.set(muscle, [d]);
  }
  return [...byMuscle].map(([muscle, paths]) => ({ muscle, paths }));
}

const FIGURES: Record<MuscleMapSide, { outline: string[]; untracked: string[]; groups: MuscleGroupPaths[]; label: string }> = {
  front: { outline: FRONT_OUTLINE, untracked: FRONT_UNTRACKED, groups: groupByMuscle(FRONT_MUSCLES), label: 'Front' },
  back: { outline: BACK_OUTLINE, untracked: BACK_UNTRACKED, groups: groupByMuscle(BACK_MUSCLES), label: 'Back' },
};

function sidesOf(view: MuscleMapView): MuscleMapSide[] {
  return view === 'both' ? ['front', 'back'] : [view];
}

/** Rendered height for a given width (same maths the component uses). */
export function getMuscleMapHeight(width: number, view: MuscleMapView = 'both', showLabels = view === 'both'): number {
  const vbW = FIGURE_WIDTH * sidesOf(view).length;
  const vbH = FIGURE_HEIGHT + (showLabels ? muscleLabelMetrics(width, sidesOf(view).length).height : 0);
  return (width * vbH) / vbW;
}

/** SVG text falls back to a serif font on the web unless told otherwise. */
const labelFont = Platform.OS === 'web' ? 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' : undefined;

/**
 * An image role and label for the figure. On the web react-native-svg hands its props straight to
 * the <svg> element, where `accessible` is not an attribute (React warns), so use ARIA there.
 */
function svgA11y(label: string): Record<string, unknown> {
  return Platform.OS === 'web' ? { role: 'img', 'aria-label': label } : { accessible: true, accessibilityRole: 'image', accessibilityLabel: label };
}

/** Fill colour for every muscle (pure; exported for reuse in legends and tests). */
export function resolveMuscleFills(opts: {
  intensities?: Partial<Record<MuscleId, number>>;
  primary?: readonly MuscleId[];
  secondary?: readonly MuscleId[];
  fills?: Partial<Record<MuscleId, string>>;
  colors: Pick<MuscleMapColors, 'base' | 'accent' | 'secondary'>;
}): Record<MuscleId, string> {
  const { intensities, primary, secondary, colors } = opts;
  if (opts.fills) {
    const out = {} as Record<MuscleId, string>;
    for (const m of MUSCLES) out[m] = opts.fills[m] ?? colors.base;
    return out;
  }
  const highlight = primary !== undefined || secondary !== undefined;
  const primarySet = new Set(primary);
  const secondarySet = new Set(secondary);
  const secondaryFill = colors.secondary ?? mixColor(colors.base, colors.accent, 0.45);
  const fills = {} as Record<MuscleId, string>;
  for (const m of MUSCLES) {
    if (highlight) {
      fills[m] = primarySet.has(m) ? colors.accent : secondarySet.has(m) ? secondaryFill : colors.base;
    } else {
      const t = intensities?.[m] ?? 0;
      fills[m] = t > 0 ? mixColor(colors.base, colors.accent, t) : colors.base;
    }
  }
  return fills;
}

function describe(intensities: Partial<Record<MuscleId, number>> | undefined, primary: readonly MuscleId[] | undefined, secondary: readonly MuscleId[] | undefined, fills?: Partial<Record<MuscleId, string>>): string {
  const names = (ms: readonly MuscleId[]) => ms.map((m) => MUSCLE_LABELS[m]).join(', ');
  if (fills) {
    const shown = MUSCLES.filter((m) => fills[m]);
    return shown.length ? `Muscle map. Highlighted: ${names(shown)}.` : 'Muscle map. No muscles highlighted.';
  }
  if (primary !== undefined || secondary !== undefined) {
    const parts = ['Muscle map'];
    if (primary?.length) parts.push(`Primary: ${names(primary)}`);
    if (secondary?.length) parts.push(`Secondary: ${names(secondary)}`);
    return `${parts.join('. ')}.`;
  }
  const trained = MUSCLES.filter((m) => (intensities?.[m] ?? 0) > 0).sort((a, b) => (intensities?.[b] ?? 0) - (intensities?.[a] ?? 0));
  return trained.length ? `Muscle map. Trained: ${names(trained)}.` : 'Muscle map. No muscles trained.';
}

const PathList = memo(function PathList({ paths }: { paths: readonly string[] }) {
  return (
    <>
      {paths.map((d, i) => (
        <Path key={i} d={d} />
      ))}
    </>
  );
});

/** Outline pass (thick stroke) under a fill pass → one clean body outline from overlapping parts. */
const Silhouette = memo(function Silhouette({ paths, fill, stroke }: { paths: string[]; fill: string; stroke: string }) {
  return (
    <>
      <G fill="none" stroke={stroke} strokeWidth={STYLE.outlineWidth} strokeLinejoin="round">
        <PathList paths={paths} />
      </G>
      <G fill={fill}>
        <PathList paths={paths} />
      </G>
    </>
  );
});

const MuscleGroup = memo(function MuscleGroup({ muscle, paths, fill, onPress }: { muscle: MuscleId; paths: string[]; fill: string; onPress?: (m: MuscleId) => void }) {
  return (
    <G fill={fill} onPress={onPress ? () => onPress(muscle) : undefined}>
      <PathList paths={paths} />
    </G>
  );
});

const Figure = memo(function Figure({
  side,
  offsetX,
  fills,
  bodyFill,
  baseFill,
  outline,
  labelColor,
  showLabel,
  label,
  onPressMuscle,
  selected,
  selectionColor,
}: {
  side: MuscleMapSide;
  offsetX: number;
  fills: Record<MuscleId, string>;
  bodyFill: string;
  baseFill: string;
  outline: string;
  labelColor: string;
  showLabel: boolean;
  label: MuscleLabelMetrics;
  onPressMuscle?: (m: MuscleId) => void;
  selected?: MuscleId | null;
  selectionColor: string;
}) {
  const fig = FIGURES[side];
  const sel = selected ? fig.groups.find((g) => g.muscle === selected) : undefined;
  return (
    <G transform={offsetX ? `translate(${offsetX} 0)` : undefined}>
      <Silhouette paths={fig.outline} fill={bodyFill} stroke={outline} />
      <G stroke={outline} strokeWidth={STYLE.muscleStrokeWidth} strokeLinejoin="round">
        {fig.untracked.length > 0 && (
          <G fill={baseFill}>
            <PathList paths={fig.untracked} />
          </G>
        )}
        {fig.groups.map((g) => (
          <MuscleGroup key={g.muscle} muscle={g.muscle} paths={g.paths} fill={fills[g.muscle]} onPress={onPressMuscle} />
        ))}
      </G>
      {sel && (
        <G fill={fills[sel.muscle]} stroke={selectionColor} strokeWidth={STYLE.muscleStrokeWidth * 3} strokeLinejoin="round" onPress={onPressMuscle ? () => onPressMuscle(sel.muscle) : undefined}>
          <PathList paths={sel.paths} />
        </G>
      )}
      {showLabel && (
        <SvgText x={FIGURE_WIDTH / 2} y={label.baseline} fill={labelColor} fontFamily={labelFont} fontSize={label.fontSize} fontWeight="600" letterSpacing={0.6} textAnchor="middle">
          {fig.label}
        </SvgText>
      )}
    </G>
  );
});

export function MuscleMap({ intensities, primary, secondary, fills: explicitFills, view = 'both', width, colors, onPressMuscle, accessibilityLabel, showLabels, style, selected }: MuscleMapProps): JSX.Element {
  const labels = showLabels ?? view === 'both';
  const sides = sidesOf(view);
  const vbW = FIGURE_WIDTH * sides.length;
  const w = width ?? DEFAULT_WIDTH[view];
  const label = useMemo(() => muscleLabelMetrics(w, sides.length), [w, sides.length]);
  const vbH = FIGURE_HEIGHT + (labels ? label.height : 0);
  const h = (w * vbH) / vbW;

  const { base, accent, outline, secondary: secondaryColor, background, body, label: labelTint } = colors;
  const fills = useMemo(
    () => resolveMuscleFills({ intensities, primary, secondary, fills: explicitFills, colors: { base, accent, secondary: secondaryColor } }),
    [intensities, primary, secondary, explicitFills, base, accent, secondaryColor],
  );
  const bodyFill = useMemo(() => body ?? mixColor(background ?? DEFAULT_BACKGROUND, base, STYLE.bodyMix), [body, background, base]);
  const labelColor = useMemo(() => labelTint ?? mixColor(base, '#9aa0a8', 0.85), [labelTint, base]);
  const a11yLabel = useMemo(() => accessibilityLabel ?? describe(intensities, primary, secondary, explicitFills), [accessibilityLabel, intensities, primary, secondary, explicitFills]);

  return (
    <Svg width={w} height={h} viewBox={`0 0 ${vbW} ${vbH}`} style={style} {...svgA11y(a11yLabel)}>
      {sides.map((side, i) => (
        <Figure
          key={side}
          side={side}
          offsetX={i * FIGURE_WIDTH}
          fills={fills}
          bodyFill={bodyFill}
          baseFill={base}
          outline={outline}
          labelColor={labelColor}
          showLabel={labels}
          label={label}
          onPressMuscle={onPressMuscle}
          selected={selected}
          selectionColor={colors.selection ?? labelColor}
        />
      ))}
    </Svg>
  );
}
