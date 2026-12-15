/**
 * A checked line illustration of an exercise's start and end positions (data/exercises/demoImages.ts),
 * shown in the Demonstration card on the web app, with its credit and licence beside it as the
 * licence requires. If a frame cannot load (the first view needs a connection; after that the
 * service worker keeps the files), `onError` tells the card to fall back to the drawing.
 */
import { Image, Linking, Pressable, View } from 'react-native';

import { demoImageUrl, type DemoImage } from '@/data/exercises/demoImages';
import { Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { inlineTarget, radius, space, type as typography } from '@/ui/tokens';

/** Line art is black on white, so the panel stays white in both themes. */
const PANEL = '#ffffff';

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

export function DemoIllustration({ image, name, size, onError }: { image: DemoImage; name: string; size: number; onError: () => void }) {
  const { c } = useTheme();
  const half = Math.floor((size - space.sm) / 2);
  const { source } = image;
  return (
    <Stack gap={space.sm} testID="demo-illustration">
      <Row gap={space.sm} justify="center" align="flex-start" accessible accessibilityRole="image" accessibilityLabel={`${name}: line illustration of the start and end positions.`}>
        {image.frames.map((f) => (
          <Stack key={f.role} gap={6} style={{ width: half, alignItems: 'center' }}>
            <View style={{ width: half, height: half, borderRadius: radius.lg, backgroundColor: PANEL, borderWidth: 1, borderColor: c.border, overflow: 'hidden', padding: 6 }}>
              <Image source={{ uri: demoImageUrl(f.path) }} accessibilityIgnoresInvertColors onError={onError} resizeMode="contain" style={{ flex: 1 }} testID={`demo-frame-${f.role}`} />
            </View>
            <Text variant="overline" tone="muted">
              {f.role === 'start' ? 'Start' : 'End'}
            </Text>
          </Stack>
        ))}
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
