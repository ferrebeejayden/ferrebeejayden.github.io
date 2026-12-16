/**
 * The demonstration card on an exercise's About tab: an original stick-figure animation of the
 * movement for the main pattern families (`movements.ts`), or the static pictogram for the rest.
 *
 * Motion follows the app setting: with full motion the figure plays three slow repetitions and
 * stops (no endless loop); with reduced or no motion it shows the start and end positions side
 * by side, and the animation only runs when the person taps Play. The drawing is always
 * described in words, and the card says plainly that it is a simplified drawing.
 *
 * On the web app, built-ins with a checked line illustration (data/exercises/demoImages.ts) show
 * it first (its two frames faded into each other, or side by side; DemoIllustration), with its
 * credit and licence, and a switch back to the drawing. If the illustration
 * cannot load (it needs a connection the first time), the card shows the drawing instead.
 */
import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { demoImageFor } from '@/data/exercises/demoImages';
import type { Exercise } from '@/db/repos/exercises';
import { mixColor } from '@/ui/color';
import { Segmented } from '@/ui/inputs';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { DemoIllustration } from './DemoIllustration';
import { mainGroup, useGroupColor } from './ExerciseVisuals';
import { MOVEMENTS, movementDrawing, movementFor, REP_SECONDS, repProgress, VIEW_BOX, type MovementDrawing, type MovementKey } from './movements';
import { PATTERN_LABELS, pictogramFor } from './pictograms';

/** Repetitions played automatically (full motion) before the figure rests at the start. */
export const AUTO_REPS = 3;
/** Frame interval: about 30 frames a second is smooth enough for slow movements. */
const FRAME_MS = 33;

interface FigureColors {
  bg: string;
  figure: string;
  scenery: string;
  kit: string;
  cable: string;
}

function useFigureColors(primary: Exercise['primary']): FigureColors {
  const { c } = useTheme();
  const group = useGroupColor()(mainGroup(primary));
  return {
    bg: mixColor(c.surface2, group, c.mode === 'light' ? 0.1 : 0.14),
    figure: mixColor(group, c.text, c.mode === 'light' ? 0.25 : 0.1),
    scenery: c.textFaint,
    kit: c.accent2,
    cable: c.textMuted,
  };
}

function Figure({ d, size, colors }: { d: MovementDrawing; size: number; colors: FigureColors }) {
  const p = (paths: string[], props: Record<string, unknown>, key: string) => paths.map((x, i) => <Path key={`${key}${i}`} d={x} {...props} />);
  const line = { strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  return (
    <Svg width={size} height={size} viewBox={VIEW_BOX}>
      {p(d.scenery, { ...line, stroke: colors.scenery, strokeWidth: 1.6 }, 's')}
      {p(d.cables, { ...line, stroke: colors.cable, strokeWidth: 0.8 }, 'c')}
      {p(d.far, { ...line, stroke: colors.figure, strokeOpacity: 0.4, strokeWidth: 2.6 }, 'f')}
      {p(d.strokes, { ...line, stroke: colors.figure, strokeWidth: 2.6 }, 'b')}
      <Path d={d.head} fill={colors.figure} />
      {p(d.kit, { ...line, stroke: colors.kit, strokeWidth: 1.6 }, 'k')}
      {p(d.weights, { stroke: colors.kit, strokeWidth: 1.4, fill: colors.bg }, 'w')}
      {p(d.dots, { fill: colors.cable }, 'd')}
    </Svg>
  );
}

/** Plays `reps` repetitions (resuming after a pause), then stops. Returns the progress (0..1). */
function usePlayback(playing: boolean, reps: number, setPlaying: (on: boolean) => void) {
  const [progress, setProgress] = useState(0);
  const elapsed = useRef(0);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = 0;
    let shown = 0;
    const tick = (now: number) => {
      if (last) elapsed.current += (now - last) / 1000;
      last = now;
      if (elapsed.current >= reps * REP_SECONDS) {
        elapsed.current = 0;
        setProgress(0);
        setPlaying(false);
        return;
      }
      if (now - shown >= FRAME_MS) {
        shown = now;
        setProgress(repProgress(elapsed.current));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, reps, setPlaying]);
  return progress;
}

function Animated({ ex, move, size }: { ex: Exercise; move: MovementKey; size: number }) {
  const { motion, c } = useTheme();
  const spec = MOVEMENTS[move];
  const colors = useFigureColors(ex.primary);
  const still = motion !== 'full';
  // Full motion plays a few repetitions on open; reduced or no motion waits for a tap.
  const [playing, setPlaying] = useState(!still);
  const [reps, setReps] = useState(still ? 1 : AUTO_REPS);
  const progress = usePlayback(playing, reps, setPlaying);
  const description = `${spec.label}, simplified drawing. Starts: ${spec.ends[0].toLowerCase()}. Then: ${spec.ends[1].toLowerCase()}.`;
  const showPair = still && !playing;
  const half = Math.floor((size - space.sm) / 2);
  return (
    <Stack gap={space.sm}>
      {showPair ? (
        <Row gap={space.sm} justify="center" align="flex-start" accessible accessibilityRole="image" accessibilityLabel={description}>
          {spec.ends.map((label, i) => (
            <Stack key={label} gap={6} style={{ width: half, alignItems: 'center' }}>
              <View style={{ borderRadius: radius.lg, backgroundColor: colors.bg, overflow: 'hidden' }}>
                <Figure d={movementDrawing(move, i)} size={half} colors={colors} />
              </View>
              <Text variant="overline" tone="muted">
                {i === 0 ? 'Start' : 'End'}
              </Text>
              <Text variant="caption" center>
                {label}
              </Text>
            </Stack>
          ))}
        </Row>
      ) : (
        <View accessible accessibilityRole="image" accessibilityLabel={description} style={{ alignSelf: 'center', borderRadius: radius.lg, backgroundColor: colors.bg, overflow: 'hidden' }}>
          <Figure d={movementDrawing(move, progress)} size={size} colors={colors} />
        </View>
      )}
      <Row gap={space.sm} justify="space-between" wrap>
        <Text variant="caption" tone="muted" style={{ flex: 1, minWidth: 160 }}>
          {showPair ? 'Start and end positions.' : `${spec.ends[0]} → ${spec.ends[1].charAt(0).toLowerCase()}${spec.ends[1].slice(1)}.`}
        </Text>
        <Button
          size="sm"
          variant="secondary"
          icon={playing ? 'pause' : 'play'}
          title={playing ? 'Pause' : still ? 'Play once' : 'Play'}
          accessibilityLabel={playing ? 'Pause the demonstration' : 'Play the demonstration'}
          onPress={() => {
            if (playing) setPlaying(false);
            else {
              setReps(still ? 1 : AUTO_REPS);
              setPlaying(true);
            }
          }}
        />
      </Row>
      <Text variant="caption" color={c.textFaint}>
        {still ? 'Motion is reduced (in Settings or on this device), so the drawing only moves when you tap Play.' : `Plays ${AUTO_REPS} slow repetitions, then stops.`}
      </Text>
    </Stack>
  );
}

function Still({ ex, size }: { ex: Exercise; size: number }) {
  const colors = useFigureColors(ex.primary);
  const p = pictogramFor(ex.pattern);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Simplified drawing of the movement pattern: ${PATTERN_LABELS[ex.pattern]}.`}
      style={{ alignSelf: 'center', borderRadius: radius.lg, backgroundColor: colors.bg, overflow: 'hidden' }}
    >
      <Svg width={size} height={size} viewBox="-4 -4 56 56">
        {p.motion?.map((d, i) => <Path key={`m${i}`} d={d} stroke={colors.figure} strokeOpacity={0.55} strokeWidth={1.4} strokeDasharray="2.5 2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
        {p.strokes.map((d, i) => <Path key={`s${i}`} d={d} stroke={colors.figure} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
        {p.fills.map((d, i) => <Path key={`f${i}`} d={d} fill={colors.figure} />)}
      </Svg>
    </View>
  );
}

/** Checked illustrations are web files (public/demos), so native builds keep the drawing. */
const ILLUSTRATIONS = Platform.OS === 'web';

/** The "Demonstration" card. `width` is the space available inside the card. */
export function MovementDemo({ ex, width = 280 }: { ex: Exercise; width?: number }) {
  const move = movementFor(ex);
  const size = Math.max(160, Math.min(260, Math.round(width)));
  const image = ILLUSTRATIONS && ex.isBuiltin ? demoImageFor(ex.id) : null;
  const [view, setView] = useState<'illustration' | 'drawing'>('illustration');
  // Remembered per exercise, so moving to another exercise tries its illustration afresh.
  const [failedId, setFailedId] = useState<string | null>(null);
  const failed = failedId === ex.id;
  const showImage = !!image && !failed && view === 'illustration';
  const drawingCaption = move
    ? 'A simplified drawing of the movement, not a technique video. Follow the written steps.'
    : `A simplified drawing of the movement pattern (${PATTERN_LABELS[ex.pattern].toLowerCase()}). Follow the written steps.`;
  return (
    <Card style={{ gap: space.md }} testID="movement-demo">
      <Stack gap={2}>
        <Text variant="h3">Demonstration</Text>
        <Text variant="caption" tone="muted">
          {showImage
            ? `A line illustration of ${image.labels[0] === 'Start' ? 'the start and end positions' : 'two positions of the movement'}, checked against the steps for this exercise. Follow the written steps.`
            : drawingCaption}
        </Text>
      </Stack>
      {image && !failed && (
        <Segmented
          size="sm"
          accessibilityLabel="Demonstration style"
          options={[
            { value: 'illustration', label: 'Illustration' },
            { value: 'drawing', label: move ? 'Animated drawing' : 'Drawing' },
          ]}
          value={view}
          onChange={setView}
        />
      )}
      {showImage ? (
        <DemoIllustration key={ex.id} image={image} name={ex.name} size={Math.max(size, Math.min(320, Math.round(width)))} onError={() => setFailedId(ex.id)} />
      ) : (
        <View testID="movement-drawing">{move ? <Animated ex={ex} move={move} size={size} /> : <Still ex={ex} size={Math.min(size, 180)} />}</View>
      )}
      {image && failed && (
        <Stack gap={space.xs}>
          <Text variant="caption" tone="muted" testID="demo-offline-note">
            The illustration couldn’t load. It needs a connection the first time; after that it works offline.
          </Text>
          <Button size="sm" variant="secondary" icon="refresh" title="Try again" accessibilityLabel="Try loading the illustration again" onPress={() => setFailedId(null)} style={{ alignSelf: 'flex-start' }} />
        </Stack>
      )}
    </Card>
  );
}
