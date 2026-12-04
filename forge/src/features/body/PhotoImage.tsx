import { Image, type ImageContentFit } from 'expo-image';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius } from '@/ui/tokens';

import { usePhotoSource } from './photoStore';

/** A stored progress photo (file on native, IndexedDB blob on web) with a neutral placeholder while it loads. */
export function PhotoImage({ uri, fit = 'cover', style, accessibilityLabel }: { uri: string; fit?: ImageContentFit; style?: StyleProp<ViewStyle>; accessibilityLabel?: string }) {
  const { c } = useTheme();
  const src = usePhotoSource(uri);
  const base: StyleProp<ViewStyle> = [{ width: '100%', aspectRatio: 3 / 4, borderRadius: radius.md, backgroundColor: c.surface2, overflow: 'hidden' }, style];
  if (!src)
    return (
      <View style={[base, { alignItems: 'center', justifyContent: 'center' }]} accessibilityLabel={accessibilityLabel} accessible={!!accessibilityLabel}>
        <Icon name="image-outline" size={22} color={c.textFaint} />
      </View>
    );
  return <Image source={{ uri: src }} contentFit={fit} style={base as never} accessibilityLabel={accessibilityLabel} accessibilityIgnoresInvertColors />;
}
