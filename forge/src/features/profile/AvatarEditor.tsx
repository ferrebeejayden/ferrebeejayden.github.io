/**
 * Profile picture editor (controlled): a live preview, initials (default from the name, up to
 * two characters) on a colour (the theme accent or a preset), or a photo from the library or
 * camera. `value` null is the default. It saves nothing itself: the Avatar settings screen
 * and onboarding call `updateProfile({ avatar })` with `normalizeAvatar(value)`.
 */
import { Platform, Pressable, View } from 'react-native';

import type { AvatarConfig } from '@/core/types';
import { Avatar, initialsFor } from '@/ui/Avatar';
import { contrastRatio } from '@/ui/color';
import { Segmented, TextField, toast } from '@/ui/inputs';
import { Button, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { ACCENTS, fitAccent, space, type AccentKey } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { cleanInitials } from './avatar';
import { pickAvatarPhoto, resolveAvatarUri } from './avatarPhoto';

const PRESETS = Object.keys(ACCENTS) as AccentKey[];

/** The avatar with its file URI re-anchored (iOS moves the app folder on updates). */
export function resolvedAvatar(a: AvatarConfig | null | undefined): AvatarConfig | null {
  if (!a) return null;
  return a.kind === 'photo' ? { ...a, photoUri: resolveAvatarUri(a.photoUri) } : a;
}

export function AvatarEditor({ value, onChange, name, previewSize = 96 }: { value: AvatarConfig | null; onChange: (v: AvatarConfig | null) => void; name: string | null | undefined; previewSize?: number }) {
  const { c } = useTheme();
  const kind = value?.kind === 'photo' && value.photoUri ? 'photo' : 'initials';
  const fromName = initialsFor(name);
  const set = (patch: Partial<AvatarConfig>) => onChange({ kind, color: value?.color ?? null, initials: value?.initials ?? null, photoUri: value?.photoUri ?? null, ...patch });

  const pick = async (source: 'camera' | 'library') => {
    const r = await pickAvatarPhoto(source);
    if (r.ok) return set({ kind: 'photo', photoUri: r.uri });
    if (r.reason === 'denied') toast(source === 'camera' ? 'Allow camera access in Settings to take a photo' : 'Allow photo access in Settings to choose a photo');
    else if (r.reason === 'too_large') toast('That photo is too large. Try another one.');
    else if (r.reason === 'error') toast(r.message ? `Could not use that photo: ${r.message}` : 'Could not use that photo');
  };

  return (
    <Stack gap={space.lg}>
      <View style={{ alignItems: 'center', gap: space.sm }}>
        <Avatar avatar={resolvedAvatar(value)} name={name} size={previewSize} label="Preview of your profile picture" />
        <Text variant="caption" tone="muted" center>
          Shown on your profile and to friends you share with.
        </Text>
      </View>

      <Segmented
        accessibilityLabel="Profile picture type"
        options={[
          { value: 'initials', label: 'Initials' },
          { value: 'photo', label: 'Photo' },
        ]}
        value={kind}
        onChange={(k) => {
          if (k === 'initials') set({ kind: 'initials' });
          else if (value?.photoUri) set({ kind: 'photo' });
          else void pick('library');
        }}
      />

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
      ) : (
        <Row gap={space.sm} wrap>
          <Button title="Choose another photo" icon="images-outline" variant="secondary" size="sm" onPress={() => void pick('library')} />
          {Platform.OS !== 'web' && <Button title="Take a photo" icon="camera-outline" variant="secondary" size="sm" onPress={() => void pick('camera')} />}
          <Button title="Remove photo" icon="trash-outline" variant="ghost" size="sm" onPress={() => set({ kind: 'initials', photoUri: null })} />
        </Row>
      )}

      <Text variant="caption" tone="faint">
        {kind === 'photo' ? 'The photo is shrunk on this device and stays on it.' : 'Changing your name updates the initials unless you set your own.'}
      </Text>
    </Stack>
  );
}

/** A 44 pt colour choice with a check on the selected one. */
function Swatch({ color, label, selected, onPress }: { color: string; label: string; selected: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      aria-checked={selected}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}
      {...insetFocus}
    >
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: color, borderWidth: selected ? 3 : 1, borderColor: selected ? c.text : c.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
        {selected && <Icon name="checkmark" size={18} color={contrastRatio('#0B0C0E', color) >= contrastRatio('#FFFFFF', color) ? '#0B0C0E' : '#FFFFFF'} />}
      </View>
    </Pressable>
  );
}
