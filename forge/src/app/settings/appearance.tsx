import { Pressable, View } from 'react-native';

import { updatePreferences } from '@/db/repos/settings';
import { usePrefs } from '@/hooks/usePrefs';
import { Segmented, Stepper, SwitchRow } from '@/ui/inputs';
import { Group, Screen, Section } from '@/ui/layout';
import { Icon, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { ACCENTS, type AccentKey } from '@/ui/tokens';

export default function Appearance() {
  const { c } = useTheme();
  const p = usePrefs();
  return (
    <Screen back title="Appearance">
      <Section title="Theme">
        <Segmented
          options={[
            { value: 'system', label: 'System' },
            { value: 'dark', label: 'Dark' },
            { value: 'oled', label: 'Black' },
            { value: 'light', label: 'Light' },
          ]}
          value={p.theme}
          onChange={(v) => updatePreferences({ theme: v })}
        />
      </Section>
      <Section title="Accent colour">
        <Row gap={14} wrap accessibilityRole="radiogroup" accessibilityLabel="Accent colour">
          {(Object.keys(ACCENTS) as AccentKey[]).map((k) => (
            <Pressable
              key={k}
              onPress={() => updatePreferences({ accent: k })}
              accessibilityRole="radio"
              accessibilityState={{ checked: p.accent === k }}
              accessibilityLabel={ACCENTS[k].name}
              style={{ alignItems: 'center', gap: 6, minWidth: 52, borderRadius: 12 }}
            >
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: ACCENTS[k].base, alignItems: 'center', justifyContent: 'center', borderWidth: p.accent === k ? 3 : 0, borderColor: c.text }}>
                {p.accent === k && <Icon name="checkmark" size={20} color={ACCENTS[k].on} />}
              </View>
              <Text variant="caption" tone={p.accent === k ? 'default' : 'muted'}>
                {ACCENTS[k].name}
              </Text>
            </Pressable>
          ))}
        </Row>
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
          <SwitchRow label="Reduce motion" hint="Fewer animations and transitions. Also follows your device’s reduce-motion setting." value={p.reduce_motion} onChange={(v) => updatePreferences({ reduce_motion: v })} />
          <SwitchRow label="Haptics" hint="Vibration feedback for set completion and timers." value={p.haptics} onChange={(v) => updatePreferences({ haptics: v })} />
          <SwitchRow label="Sounds" hint="Rest timer sound when the app is open." value={p.sounds} onChange={(v) => updatePreferences({ sounds: v })} />
        </Group>
      </Section>
    </Screen>
  );
}
