/**
 * A checked line illustration of an exercise's two positions (data/exercises/demoImages.ts),
 * shown in the Demonstration card on the web app, with its credit and licence beside it as the
 * licence requires. If a frame cannot load (the first view needs a connection; after that the
 * service worker keeps the files), `onError` tells the card to fall back to the drawing.
 *
 * The two frames are shown side by side, or faded into each other (start ↔ end) in one panel.
 * The fade is drawn at runtime from the same two files (crossfade.ts); nothing else is fetched.
 * With full motion it plays a few cycles when it appears, then shows both frames; with reduced
 * or no motion (the app setting or the device's) it shows both frames and shows them in turn
 * only after a tap on Play once (the app's reduced-motion CSS turns the fade into a plain swap).
 * It pauses while scrolled off screen or while the page is hidden.
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Image, Linking, Platform, Pressable, View } from 'react-native';

import { demoImageUrl, type DemoImage } from '@/data/exercises/demoImages';
import { Button, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { inlineTarget, radius, space, type as typography } from '@/ui/tokens';

import { cyclesOnTap, FADE_MS, fadePanelWidth, fitAligned, initialPlayback, nextAction, phaseAt, shouldRun, STEP_MS } from './crossfade';

/** Line art is black on white, so the panel stays white in both themes. */
const PANEL = '#ffffff';
const PAD = 6;
/** The opacity change is a CSS transition on the web (no per-frame JavaScript). */
const fadeStyle = Platform.OS === 'web' ? ({ transitionProperty: 'opacity', transitionDuration: `${FADE_MS}ms`, transitionTimingFunction: 'ease-in-out' } as object) : {};

function Link({ label, url, hint }: { label: string; url: string; hint: string }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={hint} onPress={() => void Linking.openURL(url).catch(() => undefined)} style={inlineTarget(typography.caption.lineHeight)}>
      <Text variant="caption" color={c.accent} style={{ textDecorationLine: 'underline' }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** False while the element is scrolled out of view (web; elsewhere always true). */
function useOnScreen(ref: RefObject<ComponentRef<typeof View> | null>, enabled: boolean): boolean {
  const [onScreen, setOnScreen] = useState(true);
  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === 'undefined') return;
    const el = ref.current as unknown as Element | null;
    if (!el || typeof el.getBoundingClientRect !== 'function') return;
    const io = new IntersectionObserver((entries) => setOnScreen(entries.some((e) => e.isIntersecting)), { threshold: 0.2 });
    io.observe(el);
    return () => {
      io.disconnect();
      setOnScreen(true);
    };
  }, [ref, enabled]);
  return onScreen;
}

/** False while the page is hidden (another tab, app in the background). */
function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const on = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}

/** Caption under a frame or under the fading panel. The current one is bold with a filled dot (not colour alone). */
function FrameLabel({ label, current }: { label: string; current?: boolean }) {
  const { c } = useTheme();
  return (
    <Row gap={4}>
      {current !== undefined && <View style={{ width: 7, height: 7, borderRadius: 4, borderWidth: 1.5, borderColor: current ? c.text : c.textFaint, backgroundColor: current ? c.text : 'transparent' }} />}
      <Text variant="overline" tone={current === false ? 'faint' : 'muted'} weight={current ? '800' : undefined}>
        {label}
      </Text>
    </Row>
  );
}

export function DemoIllustration({ image, name, size, onError }: { image: DemoImage; name: string; size: number; onError: () => void }) {
  const { c, motion } = useTheme();
  const half = Math.floor((size - space.sm) / 2);
  const { source, labels } = image;
  const still = motion !== 'full';

  const [initial] = useState(() => initialPlayback(motion));
  const [playing, setPlaying] = useState(initial.playing);
  const [cycles, setCycles] = useState(initial.cycles);
  const [step, setStep] = useState(0);
  const area = useRef<ComponentRef<typeof View>>(null);
  // The device's reduce-motion setting can arrive after the first render: an automatic start
  // (not one the person asked for) then stops and the frames are shown side by side.
  const asked = useRef(false);
  useEffect(() => {
    if (motion !== 'full' && !asked.current) {
      setPlaying(false);
      setStep(0);
    }
  }, [motion]);
  const onScreen = useOnScreen(area, playing);
  const pageVisible = usePageVisible();
  const run = shouldRun({ playing, onScreen, pageVisible });

  // One timer per step; it is cleared (and the step restarts) whenever the fade must pause.
  useEffect(() => {
    if (!run) return;
    const t = setTimeout(() => {
      if (nextAction(step, cycles) === 'advance') setStep(step + 1);
      else {
        setPlaying(false);
        setStep(0);
      }
    }, STEP_MS);
    return () => clearTimeout(t);
  }, [run, step, cycles]);

  const toggle = useCallback(() => {
    setStep(0);
    if (playing) setPlaying(false);
    else {
      asked.current = true;
      setCycles(cyclesOnTap(motion));
      setPlaying(true);
    }
  }, [playing, motion]);

  const phase = phaseAt(step);
  const innerH = half - 2 * PAD;
  const panelW = fadePanelWidth(image.align, innerH, PAD, half, size);
  const rects = fitAligned(image.align, panelW - 2 * PAD, innerH);
  const describe = labels[0] === 'Start' ? 'the start and end positions' : `${labels[0].toLowerCase()} and ${labels[1].toLowerCase()}`;

  return (
    <Stack gap={space.sm} testID="demo-illustration">
      <View ref={area}>
        {playing ? (
          <Stack gap={6} style={{ alignItems: 'center' }} testID="demo-fade">
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={`${name}: line illustration fading between ${describe}.`}
              style={{ width: panelW, height: half, borderRadius: radius.lg, backgroundColor: PANEL, borderWidth: 1, borderColor: c.border, overflow: 'hidden', padding: PAD }}
            >
              <View style={{ flex: 1 }}>
                {image.frames.map((f, i) => (
                  <View key={f.role} style={[{ position: 'absolute', ...rects[i], opacity: i === phase ? 1 : 0 }, fadeStyle]}>
                    <Image source={{ uri: demoImageUrl(f.path) }} accessibilityIgnoresInvertColors onError={onError} resizeMode="contain" style={{ flex: 1 }} testID={`demo-frame-${f.role}`} />
                  </View>
                ))}
              </View>
            </View>
            <Row gap={space.md} justify="center" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              <FrameLabel label={labels[0]} current={phase === 0} />
              <FrameLabel label={labels[1]} current={phase === 1} />
            </Row>
          </Stack>
        ) : (
          <Row gap={space.sm} justify="center" align="flex-start" accessible accessibilityRole="image" accessibilityLabel={`${name}: line illustration of ${describe}.`} testID="demo-pair">
            {image.frames.map((f, i) => (
              <Stack key={f.role} gap={6} style={{ width: half, alignItems: 'center' }}>
                <View style={{ width: half, height: half, borderRadius: radius.lg, backgroundColor: PANEL, borderWidth: 1, borderColor: c.border, overflow: 'hidden', padding: PAD }}>
                  <Image source={{ uri: demoImageUrl(f.path) }} accessibilityIgnoresInvertColors onError={onError} resizeMode="contain" style={{ flex: 1 }} testID={`demo-frame-${f.role}`} />
                </View>
                <FrameLabel label={labels[i]} />
              </Stack>
            ))}
          </Row>
        )}
      </View>
      <Row gap={space.sm} justify="space-between" wrap>
        <Text variant="caption" tone="muted" style={{ flex: 1, minWidth: 150 }}>
          {playing ? (still ? 'Showing each frame in turn.' : 'Fading between the two frames.') : 'Both frames, side by side.'}
        </Text>
        <Button
          size="sm"
          variant="secondary"
          icon={playing ? 'stop' : 'play'}
          title={playing ? 'Stop' : still ? 'Play once' : 'Play'}
          accessibilityLabel={playing ? 'Stop the fade and show both frames' : 'Fade between the two frames'}
          onPress={toggle}
          testID="demo-fade-toggle"
        />
      </Row>
      <Text variant="caption" tone="muted" testID="demo-credit">
        {image.credit}
      </Text>
      <Row gap={space.md} wrap>
        <Link label="Original images" url={image.frames[0].original} hint={`Original images on ${source.name} (opens in your browser)`} />
        <Link label={source.licence} url={source.licenceUrl} hint={`${source.licence} licence (opens in your browser)`} />
      </Row>
    </Stack>
  );
}
