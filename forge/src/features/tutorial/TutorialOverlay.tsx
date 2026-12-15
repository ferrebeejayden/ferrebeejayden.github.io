/**
 * The app tour on screen, mounted once above the tabs (app/(tabs)/_layout.tsx).
 *
 * A pending tour opens on Home. Each step opens its tab for real, waits for the screen to settle,
 * measures the highlighted element (anchors.tsx) and dims everything else around a rounded
 * cut-out, with an explanation bubble beside it (placement.ts): progress dots and "2 of 7",
 * Back / Next / Skip, and on the last step "Create my training plan" or "Maybe later".
 *
 * Keyboard (web): Esc skips, ← / → go back and forward, Enter goes on (a focused button handles
 * its own Enter). Screen readers: the bubble is a modal dialog; focus moves to the step title,
 * which reads "Step 2 of 7, Training". Reduced motion: no fades. An element that isn't on
 * screen in this layout gets a centred bubble without a cut-out.
 */
import { router, usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Animated, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect as SvgRect } from 'react-native-svg';

import { usePrefs } from '@/hooks/usePrefs';
import { Button, Row, Stack, Text } from '@/ui/primitives';
import { parseColor } from '@/ui/color';
import { TAB_BAR_HEIGHT } from '@/ui/layout';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { measureAnchor, useAnchorsVersion } from './anchors';
import { isTabAnchor, type TutorialAnchorId } from './ids';
import { shouldAutoStart } from './machine';
import { clipAbove, placeBubble, roundedRectPath, sameRect, type Rect, type Side } from './placement';
import { finishTutorial, skipTutorial, startTutorial, tutorialBack, tutorialNext, useTutorial, watchTutorial } from './state';
import { CREATE_PLAN_HREF, stepLabel, stepText, tutorialContext, TUTORIAL_STEPS } from './steps';

/** How long after a step opens before the bubble shows without a highlight (element not found). */
const GIVE_UP_MS = 900;
/** Measuring again while the screen settles (images, widgets and fonts move things). */
const MEASURE_AT_MS = [60, 160, 320, 600, 900, 1500];
/** Space between the highlighted element and the cut-out's edge. */
const HOLE_PAD = 6;
const WIDE_SIDES: readonly Side[] = ['right', 'bottom', 'top', 'left'];

export function TutorialOverlay() {
  const running = useTutorial((s) => s.running);
  const step = useTutorial((s) => s.step);
  const status = useTutorial((s) => s.saved?.status ?? null);
  const path = usePathname();
  useEffect(() => watchTutorial(), []);
  const onHome = path === '/';
  // A pending tour opens once Home has painted.
  useEffect(() => {
    if (!shouldAutoStart({ running, saved: status ? { status, step: 0 } : null }, onHome)) return;
    const t = setTimeout(startTutorial, 700);
    return () => clearTimeout(t);
  }, [running, status, onHome]);
  if (!running) return null;
  return <Tour step={step} />;
}

interface Found {
  step: number;
  rect: Rect | null;
  id: TutorialAnchorId | null;
}

function Tour({ step }: { step: number }) {
  const s = TUTORIAL_STEPS[step]!;
  const total = TUTORIAL_STEPS.length;
  const last = step === total - 1;
  const { c, ui, reduceMotion } = useTheme();
  const prefs = usePrefs();
  // The status window step says so when that part is switched off or not on Home.
  const text = stepText(s, tutorialContext(prefs));
  const insets = useSafeAreaInsets();
  const { width: W, height: H, wide } = useBreakpoint();
  const version = useAnchorsVersion();
  const [found, setFound] = useState<Found | null>(null);
  const [bubbleH, setBubbleH] = useState(0);
  const titleRef = useRef<ComponentRef<typeof View>>(null);
  const fade = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  // Open the step's tab for real.
  useEffect(() => {
    router.navigate(s.route);
  }, [s.route]);

  // Phones: the tab bar covers the bottom of every tab's page.
  const bar = wide ? 0 : TAB_BAR_HEIGHT + insets.bottom;
  const measure = useCallback(
    async (reveal: boolean, startedAt: number) => {
      const covered = (a: TutorialAnchorId) => (isTabAnchor(a) ? 0 : bar);
      let id: TutorialAnchorId | null = s.anchor;
      let rect = await measureAnchor(s.anchor, { reveal, covered: covered(s.anchor) });
      if (!rect && s.fallback) {
        id = s.fallback;
        rect = await measureAnchor(s.fallback, { reveal, covered: covered(s.fallback) });
      }
      if (!rect) id = null;
      // Until the element shows up, keep waiting (the tab may still be opening); then centre.
      if (!rect && Date.now() - startedAt < GIVE_UP_MS) return;
      setFound((prev) => (prev && prev.step === step && prev.id === id && sameRect(prev.rect, rect) ? prev : { step, rect, id }));
    },
    [s, step, bar],
  );

  // Measure as the screen settles, when anchors mount or move, and when the window changes size.
  useEffect(() => {
    const startedAt = Date.now();
    const timers = MEASURE_AT_MS.map((ms, i) => setTimeout(() => void measure(i < 3, startedAt), ms));
    return () => timers.forEach(clearTimeout);
  }, [measure, version, W, H]);

  // Web: scrolling (any scroll view) and resizing move the element.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    let raf = 0;
    const again = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => void measure(false, 0));
    };
    window.addEventListener('scroll', again, true);
    window.addEventListener('resize', again);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', again, true);
      window.removeEventListener('resize', again);
    };
  }, [measure]);

  const ready = found?.step === step && bubbleH > 0;

  // Show the bubble (a short fade unless motion is reduced) and move focus to its title.
  useEffect(() => {
    if (!ready) {
      fade.setValue(reduceMotion ? 1 : 0);
      return;
    }
    if (!reduceMotion) Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: Platform.OS !== 'web' }).start();
    const t = setTimeout(() => {
      const node = titleRef.current;
      if (!node) return;
      if (Platform.OS === 'web') (node as unknown as { focus?: (o?: object) => void }).focus?.({ preventScroll: true });
      else AccessibilityInfo.sendAccessibilityEvent(node, 'focus');
    }, 50);
    return () => clearTimeout(t);
  }, [ready, step, reduceMotion, fade]);

  const primary = useCallback(() => {
    if (!last) return tutorialNext();
    finishTutorial();
    router.push(CREATE_PLAN_HREF);
  }, [last]);

  // Web keyboard: ← / → step, Enter goes on unless a button has focus (it handles Enter itself).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key === 'ArrowRight' && !last) {
        e.preventDefault();
        tutorialNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        tutorialBack();
      } else if (e.key === 'Enter') {
        const el = e.target as { closest?: (sel: string) => unknown } | null;
        if (el?.closest?.('[role="button"],[role="link"],button,a')) return;
        e.preventDefault();
        primary();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [last, primary]);

  const measured = found?.step === step ? found.rect : null;
  // A part of the page that runs under the phone tab bar is highlighted down to the bar only
  // (the cut-out adds HOLE_PAD around it and its ring is 2 wide).
  const target = measured && bar && found?.id && !isTabAnchor(found.id) ? clipAbove(measured, H - bar - HOLE_PAD - 1) : measured;
  const prefer = wide && found?.id && isTabAnchor(found.id) ? WIDE_SIDES : undefined;
  const p = placeBubble({ viewport: { width: W, height: H }, insets, target, bubbleHeight: bubbleH, prefer, padding: HOLE_PAD, gap: 14 });
  const holeRadius = Math.min(ui.cardRadius, radius.lg);
  const rgb = parseColor(c.overlay) ?? parseColor(c.bg) ?? [0, 0, 0];
  const scrim = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  const scrimOpacity = c.mode === 'light' ? 0.55 : 0.72;
  const titleId = `tour-title-${step}`;
  const bodyId = `tour-body-${step}`;

  return (
    <Modal visible transparent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={skipTutorial} statusBarTranslucent navigationBarTranslucent>
      {/* The dim with a rounded cut-out around the element; taps on it do nothing. */}
      <Pressable accessible={false} importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill} onPress={() => {}}>
        <Svg width={W} height={H} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Path d={`M0 0H${W}V${H}H0Z${p.hole ? ` ${roundedRectPath(p.hole, holeRadius)}` : ''}`} fill={scrim} fillOpacity={scrimOpacity} fillRule="evenodd" />
          {p.hole && <SvgRect x={p.hole.x} y={p.hole.y} width={p.hole.width} height={p.hole.height} rx={holeRadius} ry={holeRadius} fill="none" stroke={c.accent} strokeWidth={2} />}
        </Svg>
      </Pressable>
      <Animated.View
        accessibilityViewIsModal
        role="dialog"
        aria-modal
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          if (Math.abs(h - bubbleH) >= 1) setBubbleH(h);
        }}
        style={{
          position: 'absolute',
          left: p.x,
          top: p.y,
          width: p.width,
          maxHeight: p.maxHeight,
          opacity: ready ? fade : 0,
          backgroundColor: c.surface,
          borderRadius: Math.min(ui.cardRadius, radius.xl),
          borderWidth: 1,
          borderColor: c.borderStrong,
          shadowColor: c.shadow,
          shadowOpacity: 1,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 6 },
          elevation: 8,
        }}
      >
        {p.arrow && p.side !== 'center' && <Arrow side={p.side} x={p.arrow.x - p.x} y={p.arrow.y - p.y} />}
        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: space.lg, paddingBottom: space.md, gap: space.sm }} showsVerticalScrollIndicator={false}>
          <Row gap={space.sm} style={{ minHeight: touch.min, marginTop: -space.sm }}>
            <Dots step={step} total={total} />
            <Text variant="caption" tone="muted" style={{ flex: 1 }} accessibilityElementsHidden importantForAccessibility="no">
              {stepLabel(step, total)}
            </Text>
            {!last && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Skip the tour"
                onPress={skipTutorial}
                style={({ pressed }) => ({ minHeight: touch.min, minWidth: touch.min, paddingHorizontal: space.xs, alignItems: 'flex-end', justifyContent: 'center', marginRight: -space.xs, opacity: pressed ? 0.6 : 1 })}
                {...insetFocus}
              >
                <Text variant="smallStrong" tone="accent">
                  Skip
                </Text>
              </Pressable>
            )}
          </Row>
          {/* Focus lands here on each step: "Step 2 of 7, Training, heading". */}
          <View ref={titleRef} nativeID={titleId} accessible accessibilityRole="header" accessibilityLabel={`Step ${stepLabel(step, total)}, ${s.title}`} tabIndex={-1}>
            <Text variant="h3">{s.title}</Text>
          </View>
          {/* The dialog's description: the body and any points under it. */}
          <View nativeID={bodyId} style={{ gap: space.sm }}>
            <Text variant="body" tone="muted">
              {text.body}
            </Text>
            {text.points.map((t) => (
              <Row key={t} gap={space.sm} align="flex-start">
                {/* A small accent dash marks each point; the sentence carries the meaning. */}
                <View accessibilityElementsHidden importantForAccessibility="no" style={{ width: 8, height: 2, borderRadius: 1, marginTop: 9, backgroundColor: c.accent }} />
                <Text variant="small" style={{ flex: 1 }}>
                  {t}
                </Text>
              </Row>
            ))}
          </View>
        </ScrollView>
        <Stack gap={space.sm} style={{ paddingHorizontal: space.lg, paddingBottom: space.lg }}>
          {last ? (
            <>
              <Button title="Create my training plan" icon="add-circle-outline" onPress={primary} full />
              <Row gap={space.sm}>
                <Button title="Back" variant="secondary" onPress={tutorialBack} style={{ flex: 1 }} />
                <Button title="Maybe later" variant="secondary" onPress={finishTutorial} style={{ flex: 1 }} />
              </Row>
            </>
          ) : (
            <Row gap={space.sm}>
              {step > 0 && <Button title="Back" variant="secondary" onPress={tutorialBack} style={{ flex: 1 }} />}
              <Button title="Next" onPress={tutorialNext} style={{ flex: step > 0 ? 1.4 : 1 }} accessibilityLabel={`Next: step ${step + 2} of ${total}`} />
            </Row>
          )}
        </Stack>
      </Animated.View>
    </Modal>
  );
}

/** Progress dots (the "2 of 7" text next to them is what screen readers use). */
function Dots({ step, total }: { step: number; total: number }) {
  const { c } = useTheme();
  return (
    <Row gap={5} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={{ width: i === step ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: i === step ? c.accent : i < step ? c.textMuted : c.surface3 }} />
      ))}
    </Row>
  );
}

const ARROW = 14;

/** A small diamond on the bubble's edge pointing at the cut-out (same fill, outer edges bordered). */
function Arrow({ side, x, y }: { side: Side; x: number; y: number }) {
  const { c } = useTheme();
  const edges = {
    bottom: { borderTopWidth: 1, borderLeftWidth: 1 },
    top: { borderBottomWidth: 1, borderRightWidth: 1 },
    right: { borderBottomWidth: 1, borderLeftWidth: 1 },
    left: { borderTopWidth: 1, borderRightWidth: 1 },
  }[side];
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: 'absolute',
        left: x - ARROW / 2,
        top: y - ARROW / 2,
        width: ARROW,
        height: ARROW,
        backgroundColor: c.surface,
        borderColor: c.borderStrong,
        transform: [{ rotate: '45deg' }],
        zIndex: 1,
        ...edges,
      }}
    />
  );
}
