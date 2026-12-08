import { Image, View, type StyleProp, type ViewStyle } from 'react-native';

import type { AvatarConfig } from '@/core/types';

import { contrastRatio, normalizeHex } from './color';
import { Icon, Text } from './primitives';
import { useTheme } from './theme';
import { ACCENTS, fitAccent, type AccentKey } from './tokens';

/** Initials from a display name: first letters of the first two words ("Sam Lee" → "SL"). */
export function initialsFor(name: string | null | undefined): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const first = [...words[0]][0] ?? '';
  const second = words.length > 1 ? ([...words[words.length - 1]][0] ?? '') : '';
  return (first + second).toUpperCase();
}

/** Background colour for initials: the avatar's colour (an accent key or hex), else the accent. */
export function useAvatarColor(avatar: AvatarConfig | null | undefined): string {
  const { c } = useTheme();
  const raw = avatar?.color;
  if (raw && raw in ACCENTS) return fitAccent(ACCENTS[raw as AccentKey].base, c, c.mode).base;
  if (raw && normalizeHex(raw)) return fitAccent(raw, c, c.mode).base;
  return c.accent;
}

/**
 * Profile picture: a photo, or initials on a colour (a person icon when there is no name).
 * Purely presentational; it never shows placeholder numbers or levels.
 */
export function Avatar({ avatar, name, size = 44, style, label }: { avatar: AvatarConfig | null | undefined; name?: string | null; size?: number; style?: StyleProp<ViewStyle>; label?: string }) {
  const bg = useAvatarColor(avatar);
  // Dark or white initials, whichever reads better on the colour.
  const fg = contrastRatio('#0B0C0E', bg) >= contrastRatio('#FFFFFF', bg) ? '#0B0C0E' : '#FFFFFF';
  const text = (avatar?.initials?.trim() || initialsFor(name)).slice(0, 2);
  const box: ViewStyle = { width: size, height: size, borderRadius: size / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: bg };
  const a11y = { accessibilityRole: 'image' as const, accessibilityLabel: label ?? (name ? `Profile picture, ${name}` : 'Profile picture') };
  if (avatar?.kind === 'photo' && avatar.photoUri)
    return (
      <View style={[box, style]} {...a11y}>
        <Image source={{ uri: avatar.photoUri }} style={{ width: size, height: size }} resizeMode="cover" />
      </View>
    );
  return (
    <View style={[box, style]} {...a11y}>
      {text ? (
        <Text weight="700" color={fg} style={{ fontSize: Math.round(size * 0.38), lineHeight: Math.round(size * 0.46) }} maxFontSizeMultiplier={1}>
          {text}
        </Text>
      ) : (
        <Icon name="person" size={Math.round(size * 0.5)} color={fg} />
      )}
    </View>
  );
}
