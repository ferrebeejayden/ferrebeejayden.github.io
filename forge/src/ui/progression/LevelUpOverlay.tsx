/**
 * A short celebration for a new level, rank or attribute level. Show it after the data is
 * saved; it never holds anything up:
 *
 * - at most 1.5 s, then it closes on its own (`overlayTimeline`); a tap anywhere or the
 *   visible Continue button closes it at once;
 * - full motion: a 220 ms entrance, one ring burst behind the emblem and (with progression
 *   effects) one scan line across the panel; reduced or no motion: it simply appears, with no
 *   movement at all;
 * - an optional success haptic, which also respects Settings › Haptics;
 * - screen readers hear what happened; on iOS and Android, while one is running, the overlay
 *   waits for Continue instead of closing on its own, so the announcement is never cut off.
 *   The web cannot tell, so it always closes on its own: show the new level in place as well
 *   (the overlay is a celebration, never the only place the result appears).
 *
 * It draws with the current look's tokens, so it suits every look, not only System.
 */
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, Platform, Pressable, View } from 'react-native';

import { haptic } from '@/services/haptics';

import { withAlpha } from '../color';
import { Gradient } from '../PanelSheen';
import { Button, Text } from '../primitives';
import { useTheme } from '../theme';
import { LevelBadge, RankBadge } from './Badges';
import { overlayTimeline, rankLabel, type MasteryRank } from './model';
import { SystemPanel } from './SystemPanel';

export interface LevelUpOverlayProps {
  visible: boolean;
  /** What went up: the overall level (default), an exercise rank, or an attribute's level. */
  kind?: 'level' | 'rank' | 'attribute';
  /** The level reached (level and attribute). */
  level?: number;
  /** The rank reached (rank). */
  rank?: MasteryRank;
  /** Overline, e.g. "Level up" (defaults per kind). */
  title?: string;
  /** What it is about: "Bench press (barbell)", "Strength". */
  subject?: string;
  /** One supporting line, e.g. "+133 XP". */
  detail?: string;
  /** Called when it closes (tap, Continue, or on its own). */
  onDismiss: () => void;
  /** Time on screen before it closes on its own, in ms (at most 1,500; default 1,400). */
  duration?: number;
  /** A success haptic when it appears (default on; off anyway when haptics are off in Settings). */
  haptics?: boolean;
  /**
   * Default true: a modal over the app (a tap anywhere closes it). False: it floats over the
   * screen it is placed in (render it as the last child of a full-screen view) and lets every
   * touch outside the panel through, so the screen keeps scrolling and its buttons keep working
   * while it shows. The workout summary uses this.
   */
  blocking?: boolean;
}

const TITLES = { level: 'Level up', rank: 'New rank', attribute: 'Attribute level up' } as const;

export function LevelUpOverlay({ visible, kind = 'level', level, rank, title, subject, detail, onDismiss, duration, haptics = true, blocking = true }: LevelUpOverlayProps) {
  const { c, ui, motion, dark } = useTheme();
  const t = overlayTimeline(motion, duration);
  const full = motion === 'full';
  const enter = useRef(new Animated.Value(full ? 0 : 1)).current;
  const burst = useRef(new Animated.Value(0)).current;
  const scan = useRef(new Animated.Value(0)).current;
  const [reader, setReader] = useState(false);
  const done = useRef(false);
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);

  const heading = kind === 'rank' ? (rank ? rankLabel(rank) : 'New rank') : `Level ${Math.floor(level ?? 0)}`;
  const overline = title ?? TITLES[kind];
  const summary = [overline, subject, heading, detail].filter(Boolean).join('. ');

  const close = () => {
    if (done.current) return;
    done.current = true;
    dismissRef.current();
  };

  useEffect(() => {
    if (!visible) return;
    done.current = false;
    let alive = true;
    if (haptics) haptic('success');
    // react-native-web always reports a screen reader, so on the web it closes on its own too
    // (the live region announces it as it appears).
    if (Platform.OS !== 'web') {
      AccessibilityInfo.isScreenReaderEnabled?.()
        .then((on) => alive && setReader(!!on))
        .catch(() => {});
      AccessibilityInfo.announceForAccessibility?.(summary);
    }
    const anims: Animated.CompositeAnimation[] = [];
    if (full) {
      enter.setValue(0);
      burst.setValue(0);
      scan.setValue(0);
      anims.push(Animated.timing(enter, { toValue: 1, duration: t.enter, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }));
      anims.push(Animated.timing(burst, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }));
      if (ui.fx === 'animated') anims.push(Animated.timing(scan, { toValue: 1, duration: 800, delay: 120, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }));
      anims.forEach((a) => a.start());
    } else enter.setValue(1);
    return () => {
      alive = false;
      anims.forEach((a) => a.stop());
    };
    // Plays once per showing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Closes on its own after at most 1.5 s, unless a screen reader is running.
  useEffect(() => {
    if (!visible || reader) return;
    const out = setTimeout(() => {
      if (!full) return close();
      Animated.timing(enter, { toValue: 0, duration: t.exit, useNativeDriver: Platform.OS !== 'web' }).start(() => close());
    }, t.total - t.exit);
    return () => clearTimeout(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reader, t.total, t.exit, full]);

  if (!visible) return null;
  const emblem = kind === 'rank' && rank ? <RankBadge rank={rank} size="lg" /> : <LevelBadge level={level ?? 0} size="lg" tone={kind === 'attribute' ? 'neutral' : 'accent'} />;
  const tint = kind === 'rank' && (rank === 'S' || rank === 'A') ? c.gold : c.accent;
  const card = (
        <Animated.View
          accessibilityViewIsModal={blocking}
          accessibilityLiveRegion={blocking ? 'assertive' : 'polite'}
          aria-live={blocking ? 'assertive' : 'polite'}
          style={[
            { width: '100%', maxWidth: 340, transform: full ? [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] : undefined },
            // Floating over a screen: a shadow separates it from the content underneath.
            !blocking ? { boxShadow: dark ? '0 18px 48px rgba(0,0,0,0.55)' : '0 14px 40px rgba(10,14,24,0.22)', borderRadius: ui.cardRadius } : null,
          ]}
        >
          {/* An opaque base under the panel: glass panels would otherwise show the screen behind. */}
          <Pressable accessible={false} onPress={close} style={{ backgroundColor: c.bg, borderRadius: ui.cardRadius }}>
            <SystemPanel tone={tint === c.gold ? 'gold' : 'accent'} padded={22} gap={14} style={{ alignItems: 'center', overflow: 'hidden' }}>
              {ui.fx === 'animated' && full && (
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    height: 2,
                    top: 0,
                    opacity: scan.interpolate({ inputRange: [0, 0.1, 0.9, 1], outputRange: [0, 1, 1, 0] }),
                    transform: [{ translateY: scan.interpolate({ inputRange: [0, 1], outputRange: [0, 320] }) }],
                  }}
                >
                  <Gradient colors={[withAlpha(tint, 0), withAlpha(tint, 0.8), withAlpha(tint, 0)]} direction="right" style={{ flex: 1 }} />
                </Animated.View>
              )}
              <View style={{ width: 120, height: 120, alignItems: 'center', justifyContent: 'center' }}>
                {/* A ring behind the emblem: one burst outwards with full motion, a still halo otherwise. */}
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    width: 112,
                    height: 112,
                    borderRadius: 56,
                    borderWidth: 1.5,
                    borderColor: withAlpha(tint, 0.6),
                    opacity: full ? burst.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.9, 0] }) : 0.35,
                    transform: full ? [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [0.62, 1.12] }) }] : undefined,
                  }}
                />
                <View pointerEvents="none" style={{ position: 'absolute', width: 92, height: 92, borderRadius: 46, backgroundColor: withAlpha(tint, dark ? 0.1 : 0.08) }} />
                {emblem}
              </View>
              <View style={{ alignItems: 'center', gap: 4 }}>
                <Text variant="overline" color={tint === c.gold ? c.gold : c.accent} center>
                  {overline}
                </Text>
                <Text variant="title" center numberOfLines={2}>
                  {heading}
                </Text>
                {subject ? (
                  <Text variant="body" tone="muted" center numberOfLines={2}>
                    {subject}
                  </Text>
                ) : null}
                {detail ? (
                  <Text variant="smallStrong" color={c.accent2} center tabular>
                    {detail}
                  </Text>
                ) : null}
              </View>
              <Button title="Continue" onPress={close} full style={{ alignSelf: 'stretch' }} hapticFeedback={false} />
            </SystemPanel>
          </Pressable>
        </Animated.View>
  );
  if (!blocking)
    return (
      // Touches outside the panel reach the screen underneath (box-none): it never holds anything up.
      <Animated.View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 24, opacity: enter }}>
        {card}
      </Animated.View>
    );
  return (
    <Modal visible transparent animationType="none" onRequestClose={close} statusBarTranslucent>
      <Animated.View style={{ flex: 1, backgroundColor: dark ? 'rgba(2,4,10,0.72)' : 'rgba(10,12,16,0.4)', alignItems: 'center', justifyContent: 'center', padding: 24, opacity: enter }}>
        {/* A tap anywhere closes it (the Continue button is the accessible way). */}
        <Pressable accessible={false} onPress={close} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
        {card}
      </Animated.View>
    </Modal>
  );
}
