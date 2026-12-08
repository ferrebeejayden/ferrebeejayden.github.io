import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { updatePreferences } from '@/db/repos/settings';
import { usePrefs } from '@/hooks/usePrefs';
import { normalizeHex } from '@/ui/color';
import { MuscleChip } from '@/ui/components';
import { Segmented, Stepper, SwitchRow, TextField } from '@/ui/inputs';
import { Columns, Group, Screen, Section } from '@/ui/layout';
import { Badge, Button, Icon, ProgressBar, Row, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { ACCENTS, palette, THEME_IDS, THEMES, type AccentChoice, type AccentKey, type Palette, type ThemeId } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

/** Quick picks for a custom accent; any colour can be typed too. */
const CUSTOM_SUGGESTIONS = ['#3A86FF', '#00C2A8', '#FFD166', '#EF476F', '#8338EC', '#FB5607', '#06D6A0', '#E0B0FF'];

export default function Appearance() {
  const p = usePrefs();
  const { theme } = useTheme();
  const { bp } = useBreakpoint();
  const auto = p.theme === 'system';
  const pickTheme = (id: ThemeId) => updatePreferences({ theme: id, accent: p.accent === 'custom' ? 'custom' : 'theme' });
  return (
    <Screen back title="Appearance" subtitle="Themes apply across the whole app and are saved on this device." width="default">
      <Section title="Theme">
        <Group>
          <SwitchRow
            label="Match device"
            hint="Light when your device is in light mode, Forge Original when it is dark."
            value={auto}
            onChange={(v) => updatePreferences({ theme: v ? 'system' : theme })}
          />
        </Group>
        <Columns cols={bp === 'phone' ? 2 : 4} gap={12}>
          {THEME_IDS.map((id) => (
            <ThemeCard key={id} id={id} selected={!auto && theme === id} dimmed={auto} onPress={() => pickTheme(id)} accent={p.accent} custom={p.custom_accent} />
          ))}
        </Columns>
      </Section>
      <AccentSection accent={p.accent} custom={p.custom_accent} themeId={theme === 'custom' ? 'graphite' : theme} />
      <Section title="Preview">
        <PreviewCard />
      </Section>
      <Section title="Accessibility">
        <Stepper
          showLabel
          label="Text size"
          hint="Scales text across the app."
          value={Math.round(p.text_scale * 100)}
          step={10}
          min={80}
          max={150}
          format={(v) => `${v}%`}
          onChange={(v) => updatePreferences({ text_scale: v / 100 })}
        />
        <Group>
          <SwitchRow label="Reduce motion" hint="Fewer animations and transitions. Also follows your device’s reduce-motion setting." value={p.appearance.motion !== 'full'} onChange={(v) => updatePreferences({ reduce_motion: v, appearance: { ...p.appearance, motion: v ? 'off' : 'full' } })} />
          <SwitchRow label="Haptics" hint="Vibration feedback for set completion and timers." value={p.haptics} onChange={(v) => updatePreferences({ haptics: v })} />
          <SwitchRow label="Sounds" hint="Rest timer sound when the app is open." value={p.sounds} onChange={(v) => updatePreferences({ sounds: v })} />
        </Group>
      </Section>
    </Screen>
  );
}

/** Miniature of the theme: background, a card with text lines, and its accent on a button. */
function ThemeCard({ id, selected, dimmed, onPress, accent, custom }: { id: ThemeId; selected: boolean; dimmed: boolean; onPress: () => void; accent: AccentChoice; custom: string | null }) {
  const { c } = useTheme();
  const def = THEMES[id];
  // Picking a theme switches to its own accent (a custom colour is kept), so preview exactly that.
  const t: Palette = palette(id, accent === 'custom' ? 'custom' : 'theme', custom);
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={selected}
      accessibilityLabel={`${def.name}. ${def.description}`}
      onPress={onPress}
      style={({ pressed }) => ({ borderRadius: 18, borderWidth: 2, borderColor: selected ? c.accent : 'transparent', padding: 3, opacity: pressed ? 0.85 : dimmed ? 0.7 : 1 })}
      {...insetFocus}
    >
      <View style={{ borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: c.border }}>
        <View style={{ backgroundColor: t.bg, padding: 10, gap: 6, height: 96 }}>
          <View style={{ backgroundColor: t.surface, borderRadius: 8, padding: 8, gap: 5, borderWidth: 1, borderColor: t.border }}>
            <View style={{ width: '60%', height: 6, borderRadius: 3, backgroundColor: t.text }} />
            <View style={{ width: '85%', height: 5, borderRadius: 3, backgroundColor: t.textMuted, opacity: 0.8 }} />
            <Row gap={4}>
              {(['Chest', 'Back', 'Legs'] as const).map((g) => (
                <View key={g} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.muscle[g] }} />
              ))}
            </Row>
          </View>
          <View style={{ alignSelf: 'flex-start', backgroundColor: t.accent, borderRadius: 6, paddingHorizontal: 10, height: 14, justifyContent: 'center' }}>
            <View style={{ width: 22, height: 4, borderRadius: 2, backgroundColor: t.onAccent }} />
          </View>
        </View>
        <View style={{ backgroundColor: c.surface, paddingHorizontal: 10, paddingVertical: 8, gap: 1 }}>
          <Row justify="space-between">
            <Text variant="smallStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
              {def.name}
            </Text>
            {selected && <Icon name="checkmark-circle" size={18} color={c.accent} />}
          </Row>
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {def.description}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

function AccentSection({ accent, custom, themeId }: { accent: AccentChoice; custom: string | null; themeId: ThemeId }) {
  const { c } = useTheme();
  const [hex, setHex] = useState(custom ?? '');
  useEffect(() => setHex(custom ?? ''), [custom]);
  const valid = normalizeHex(hex);
  const themeAccent = THEMES[themeId].accent;
  const fitted = valid ? palette(themeId, 'custom', valid).accent : null;
  const adjusted = valid && fitted && fitted.toLowerCase() !== valid.toLowerCase();
  const swatch = (key: AccentKey | 'theme') => {
    const sel = accent === key;
    const color = key === 'theme' ? palette(themeId, 'theme').accent : palette(themeId, key).accent;
    const name = key === 'theme' ? `Theme (${ACCENTS[themeAccent].name})` : ACCENTS[key].name;
    return (
      <Pressable
        key={key}
        onPress={() => updatePreferences({ accent: key })}
        accessibilityRole="radio"
        aria-checked={sel}
        accessibilityLabel={name}
        style={{ alignItems: 'center', gap: 6, minWidth: 56, borderRadius: 12 }}
        {...insetFocus}
      >
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: color, alignItems: 'center', justifyContent: 'center', borderWidth: sel ? 3 : 0, borderColor: c.text }}>
          {sel ? <Icon name="checkmark" size={20} color={palette(themeId, key).onAccent} /> : key === 'theme' ? <Icon name="color-palette-outline" size={18} color={palette(themeId, key).onAccent} /> : null}
        </View>
        <Text variant="caption" tone={sel ? 'default' : 'muted'} numberOfLines={1}>
          {key === 'theme' ? 'Theme' : ACCENTS[key].name}
        </Text>
      </Pressable>
    );
  };
  return (
    <Section title="Accent colour" hint="Used for buttons, selection and progress. Colours are adjusted where needed so text stays readable.">
      <Row gap={10} wrap accessibilityRole="radiogroup" accessibilityLabel="Accent colour">
        {swatch('theme')}
        {(Object.keys(ACCENTS) as AccentKey[]).map(swatch)}
      </Row>
      <View style={{ gap: 10, backgroundColor: c.surface, borderRadius: 22, padding: 16, borderWidth: 1, borderColor: accent === 'custom' ? c.accent : c.border }}>
        <Row justify="space-between">
          <Text variant="bodyStrong">Custom colour</Text>
          {accent === 'custom' && <Badge label="In use" />}
        </Row>
        <Row gap={8} wrap>
          {CUSTOM_SUGGESTIONS.map((h) => (
            <Pressable
              key={h}
              accessibilityRole="button"
              accessibilityLabel={`Use ${h}`}
              onPress={() => {
                setHex(h);
                updatePreferences({ accent: 'custom', custom_accent: h });
              }}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              {...insetFocus}
            >
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: h, borderWidth: custom?.toLowerCase() === h.toLowerCase() && accent === 'custom' ? 3 : 0, borderColor: c.text }} />
            </Pressable>
          ))}
        </Row>
        <Row gap={8} align="flex-end">
          <TextField
            label="Hex colour"
            placeholder="#3A86FF"
            value={hex}
            onChangeText={setHex}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={7}
            error={hex && !valid ? 'Use a colour like #3A86FF' : undefined}
            containerStyle={{ flex: 1 }}
          />
          <Button title="Apply" disabled={!valid} onPress={() => valid && updatePreferences({ accent: 'custom', custom_accent: valid })} style={{ marginBottom: hex && !valid ? 22 : 0 }} />
        </Row>
        {adjusted && (
          <Row gap={8}>
            <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: fitted! }} />
            <Text variant="caption" tone="muted" style={{ flex: 1 }}>
              Shown as {fitted!.toUpperCase()} in {THEMES[themeId].name} so text on and around it stays readable.
            </Text>
          </Row>
        )}
      </View>
    </Section>
  );
}

function PreviewCard() {
  const { c } = useTheme();
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: 22, padding: 16, gap: 12, borderWidth: 1, borderColor: c.border }}>
      <Row justify="space-between">
        <View style={{ gap: 2, flex: 1 }}>
          <Text variant="overline" tone="accent">
            Today
          </Text>
          <Text variant="h2">Push A</Text>
          <Text variant="small" tone="muted">
            6 exercises · 16 working sets · 55 min
          </Text>
        </View>
        <Badge label="PR" tone="gold" />
      </Row>
      <Row gap={6} wrap>
        <MuscleChip group="Chest" sets={8} />
        <MuscleChip group="Shoulders" sets={5} />
        <MuscleChip group="Arms" sets={3} />
      </Row>
      <ProgressBar value={0.6} />
      <Row gap={8}>
        <Button title="Start" icon="play" style={{ flex: 1 }} />
        <Button title="Preview" variant="secondary" style={{ flex: 1 }} />
      </Row>
      <Segmented options={[{ value: 'a', label: 'Selected' }, { value: 'b', label: 'Option' }]} value="a" onChange={() => {}} />
    </View>
  );
}
