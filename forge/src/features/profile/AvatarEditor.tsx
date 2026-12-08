/**
 * Profile picture editor (controlled): a custom avatar (the builder), a photo from the library
 * or camera, initials (default from the name, up to two characters) on a colour, or none (a
 * plain person icon). `value` null is the default (initials). It saves nothing itself: the
 * Avatar settings screen and onboarding call `updateProfile({ avatar })` with
 * `normalizeAvatar(value)`.
 *
 * It fills the space it is given (flex: 1): the builder keeps its preview fixed and scrolls the
 * options; the other kinds scroll as one column. The custom avatar is kept when switching to
 * another kind, so switching back finds it again.
 */
import { Platform, ScrollView, View } from 'react-native';

import type { AvatarConfig } from '@/core/types';
import { AvatarBuilder, type BuilderTab } from '@/features/avatar/AvatarBuilder';
import { DEFAULT_FIGURE, normalizeFigure } from '@/features/avatar/catalog';
import { Swatch } from '@/features/avatar/controls';
import { Avatar, initialsFor } from '@/ui/Avatar';
import { Segmented, TextField, toast } from '@/ui/inputs';
import { Button, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { ACCENTS, fitAccent, space, type AccentKey } from '@/ui/tokens';

import { avatarKind, cleanInitials } from './avatar';
import { pickAvatarPhoto, resolveAvatarUri } from './avatarPhoto';

const PRESETS = Object.keys(ACCENTS) as AccentKey[];

/** The avatar with its file URI re-anchored (iOS moves the app folder on updates). */
export function resolvedAvatar(a: AvatarConfig | null | undefined): AvatarConfig | null {
  if (!a) return null;
  return a.kind === 'photo' ? { ...a, photoUri: resolveAvatarUri(a.photoUri) } : a;
}

const KINDS: { value: AvatarConfig['kind']; label: string }[] = [
  { value: 'figure', label: 'Avatar' },
  { value: 'photo', label: 'Photo' },
  { value: 'initials', label: 'Initials' },
  { value: 'none', label: 'None' },
];

export function AvatarEditor({
  value,
  onChange,
  name,
  previewSize = 96,
  initialTab,
}: {
  value: AvatarConfig | null;
  onChange: (v: AvatarConfig | null) => void;
  name: string | null | undefined;
  previewSize?: number;
  /** Builder tab to open on. */
  initialTab?: BuilderTab;
}) {
  const { c } = useTheme();
  const kind = avatarKind(value);
  const fromName = initialsFor(name);
  const set = (patch: Partial<AvatarConfig>) =>
    onChange({ kind, color: value?.color ?? null, initials: value?.initials ?? null, photoUri: value?.photoUri ?? null, figure: value?.figure ?? null, ...patch });

  const pick = async (source: 'camera' | 'library') => {
    const r = await pickAvatarPhoto(source);
    if (r.ok) return set({ kind: 'photo', photoUri: r.uri });
    if (r.reason === 'denied') toast(source === 'camera' ? 'Allow camera access in Settings to take a photo' : 'Allow photo access in Settings to choose a photo');
    else if (r.reason === 'too_large') toast('That photo is too large. Try another one.');
    else if (r.reason === 'error') toast(r.message ? `Could not use that photo: ${r.message}` : 'Could not use that photo');
  };

  const kinds = (
    <Segmented
      accessibilityLabel="Profile picture type"
      options={KINDS}
      value={kind}
      onChange={(k) => {
        if (k === 'figure') set({ kind: 'figure', figure: value?.figure ? normalizeFigure(value.figure) : normalizeFigure(DEFAULT_FIGURE) });
        else if (k === 'photo') {
          if (value?.photoUri) set({ kind: 'photo' });
          else void pick('library');
        } else set({ kind: k });
      }}
    />
  );

  if (kind === 'figure' && value?.figure)
    return (
      <View style={{ flex: 1, gap: space.md }}>
        {kinds}
        <AvatarBuilder value={value.figure} onChange={(f) => set({ kind: 'figure', figure: f })} initialTab={initialTab} />
      </View>
    );

  return (
    <View style={{ flex: 1, gap: space.md }}>
      {kinds}
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.lg, paddingTop: space.sm, paddingBottom: space.xl }}>
        <View style={{ alignItems: 'center', gap: space.sm }}>
          <Avatar avatar={resolvedAvatar(value)} name={name} size={previewSize} label="Preview of your profile picture" />
          <Text variant="caption" tone="muted" center>
            Shown in Forge on this device. Your photo and custom avatar are never shared.
          </Text>
        </View>

        {kind === 'initials' ? (
          <Stack gap={space.md}>
            <TextField
              label="Initials"
              value={value?.initials ?? ''}
              placeholder={fromName || 'AB'}
              onChangeText={(t) => set({ initials: cleanInitials(t) || null })}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={4}
              hint={fromName ? `Leave empty to use ${fromName} from your name.` : 'Up to two letters or numbers.'}
            />
            <Stack gap={space.sm}>
              <Text variant="smallStrong" tone="muted">
                Colour
              </Text>
              <Row gap={space.xs} wrap accessibilityRole="radiogroup" accessibilityLabel="Colour">
                <Swatch color={c.accent} label="Theme accent" selected={!value?.color} onPress={() => set({ color: null })} />
                {PRESETS.map((k) => (
                  <Swatch key={k} color={fitAccent(ACCENTS[k].base, c, c.mode).base} label={ACCENTS[k].name} selected={value?.color === k} onPress={() => set({ color: k })} />
                ))}
              </Row>
            </Stack>
          </Stack>
        ) : kind === 'photo' ? (
          <Row gap={space.sm} wrap>
            <Button title="Choose another photo" icon="images-outline" variant="secondary" size="sm" onPress={() => void pick('library')} />
            {Platform.OS !== 'web' && <Button title="Take a photo" icon="camera-outline" variant="secondary" size="sm" onPress={() => void pick('camera')} />}
            <Button title="Remove photo" icon="trash-outline" variant="ghost" size="sm" onPress={() => set({ kind: 'initials', photoUri: null })} />
          </Row>
        ) : (
          <Text variant="small" tone="muted" center>
            No picture: a plain person icon is shown instead.
          </Text>
        )}

        <Text variant="caption" tone="faint">
          {kind === 'photo'
            ? 'The photo is shrunk on this device and stays on it.'
            : kind === 'none'
              ? 'You can switch back at any time; your custom avatar is kept.'
              : 'Changing your name updates the initials unless you set your own.'}
        </Text>
      </ScrollView>
    </View>
  );
}
