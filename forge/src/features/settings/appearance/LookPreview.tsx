/**
 * A live miniature of the app in a given look: real components (text, a card, badges, progress,
 * a button, an icon tile and the tab bar) rendered inside a nested ThemeProvider and scaled
 * down. Used by the preset gallery, the colour editor and the onboarding quick picker.
 */
import { useEffect } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { IconTile } from '@/ui/components';
import { Badge, Button, Card, ProgressBar, Row, Text } from '@/ui/primitives';
import { ThemeProvider, useTheme } from '@/ui/theme';
import { widgetFrame } from '@/ui/tokens';
import { applyWebTheme } from '@/ui/web';

import type { LookState } from './model';
import { NavBarSample } from './parts';

/**
 * ThemeProvider paints its palette onto the web document (page background, `theme-color`, focus
 * ring). A nested preview provider would repaint the page in the previewed look, so every
 * preview puts the app's own look back. Parent effects run after their children's, so this runs
 * after the nested provider's.
 */
function useKeepDocumentTheme() {
  const { c, reduceMotion } = useTheme();
  useEffect(() => {
    if (Platform.OS === 'web') applyWebTheme(c, reduceMotion);
  });
}

/** `tile`: gallery card; `mini`: quick-picker tile; `wide`: the colour editor's preview. */
export type PreviewVariant = 'tile' | 'mini' | 'wide';

export function LookPreview({
  look,
  width,
  height,
  scale,
  variant = 'tile',
  textScale = 1,
  style,
}: {
  look: LookState;
  /** Size on screen. */
  width: number;
  height: number;
  /** Drawing scale: the miniature is laid out at width / scale and shrunk. */
  scale: number;
  variant?: PreviewVariant;
  textScale?: number;
  style?: StyleProp<ViewStyle>;
}) {
  useKeepDocumentTheme();
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={[{ width, height, overflow: 'hidden' }, style]}>
      <ThemeProvider pref={look.theme} accent={look.accent} customAccent={look.custom_accent} appearance={look.appearance} textScale={textScale}>
        <PreviewScreen width={width / scale} height={height / scale} scale={scale} variant={variant} />
      </ThemeProvider>
    </View>
  );
}

function PreviewScreen({ width, height, scale, variant }: { width: number; height: number; scale: number; variant: PreviewVariant }) {
  const { c, ui } = useTheme();
  const pad = ui.screenPad;
  const gap = Math.min(ui.gap, 12);
  const navH = variant === 'wide' ? 54 : 50;
  return (
    <View style={{ position: 'absolute', left: 0, top: 0, width, height, backgroundColor: c.bg, transform: [{ scale }], transformOrigin: 'top left' }}>
      <View style={{ paddingHorizontal: pad, paddingTop: pad, gap }}>
        {variant === 'tile' && (
          <View>
            <Text variant="overline" tone="accent">
              Today
            </Text>
            <Text variant="h2" numberOfLines={1}>
              Push day
            </Text>
          </View>
        )}
        {variant === 'wide' ? (
          <Row gap={gap} align="stretch">
            <View style={{ flex: 1.4, minWidth: 0 }}>
              <WorkoutCard />
            </View>
            <View style={[{ flex: 1, minWidth: 0, gap: 6 }, widgetFrame(c, ui)]}>
              <Row gap={8}>
                <IconTile icon="footsteps" color={c.success} size={30} iconSize={16} />
                <Text variant="smallStrong" tone="muted" numberOfLines={1}>
                  Steps
                </Text>
              </Row>
              <Text variant="h2" tabular>
                8,412
              </Text>
              <ProgressBar value={0.84} color={c.accent2} height={5} />
            </View>
          </Row>
        ) : (
          <WorkoutCard compact={variant === 'mini'} />
        )}
        {variant === 'wide' ? (
          <Row gap={gap}>
            <Button title="Start workout" icon="play" focusable={false} hapticFeedback={false} style={{ flex: 1 }} />
            <Button title="Edit" variant="secondary" focusable={false} hapticFeedback={false} />
          </Row>
        ) : (
          <Button title="Start" icon="play" focusable={false} hapticFeedback={false} full />
        )}
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
        <NavBarSample height={navH} framed={false} backdrop={false} />
      </View>
    </View>
  );
}

function WorkoutCard({ compact }: { compact?: boolean }) {
  const { c } = useTheme();
  return (
    <Card style={{ gap: 6 }}>
      <Row justify="space-between" gap={6}>
        <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
          Bench press
        </Text>
        {!compact && <Badge label="PR" tone="gold" />}
      </Row>
      <Text variant="small" tone="muted" numberOfLines={1}>
        4 × 8 · 80 kg
      </Text>
      <ProgressBar value={0.62} height={5} />
      {!compact && <ProgressBar value={0.38} height={5} color={c.accent2} />}
    </Card>
  );
}
