import { updatePreferences } from '@/db/repos/settings';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { useTheme } from '@/ui/theme';
import { usePrefs } from '@/hooks/usePrefs';
import { Segmented } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Text } from '@/ui/primitives';

export default function Units() {
  const { c } = useTheme();
  const tone = toneColor(c, 'info');
  const p = usePrefs();
  return (
    <Screen back title="Units" subtitle="How weights, distances and dates are shown">
      <Text variant="small" tone="muted">
        Everything is stored in metric internally, so switching units never changes your history, only how it is shown.
      </Text>
      <InfoSection icon="barbell-outline" iconColor={tone} title="Weight">
        <Segmented
          options={[
            { value: 'lb', label: 'Pounds (lb)' },
            { value: 'kg', label: 'Kilograms (kg)' },
          ]}
          value={p.unit_weight}
          onChange={(v) => updatePreferences({ unit_weight: v, plates: [], bar_weight_kg: v === 'kg' ? 20 : 20.411656 })}
        />
        <Text variant="caption" tone="faint">
          Changing this resets the bar to {p.unit_weight === 'kg' ? '45 lb' : '20 kg'} and your plate set to the standard plates for that unit.
        </Text>
      </InfoSection>
      <InfoSection icon="navigate-outline" iconColor={tone} title="Distance">
        <Segmented
          options={[
            { value: 'mi', label: 'Miles' },
            { value: 'km', label: 'Kilometres' },
          ]}
          value={p.unit_distance}
          onChange={(v) => updatePreferences({ unit_distance: v })}
        />
      </InfoSection>
      <InfoSection icon="resize-outline" iconColor={tone} title="Body measurements">
        <Segmented
          options={[
            { value: 'in', label: 'Inches / ft' },
            { value: 'cm', label: 'Centimetres' },
          ]}
          value={p.unit_length}
          onChange={(v) => updatePreferences({ unit_length: v })}
        />
      </InfoSection>
      <InfoSection icon="water-outline" iconColor={tone} title="Fluids">
        <Segmented
          options={[
            { value: 'oz', label: 'Fluid ounces' },
            { value: 'ml', label: 'Millilitres' },
          ]}
          value={p.unit_fluid}
          onChange={(v) => updatePreferences({ unit_fluid: v })}
        />
      </InfoSection>
      <InfoSection icon="calendar-outline" iconColor={tone} title="Week starts on">
        <Segmented
          options={[
            { value: 0, label: 'Monday' },
            { value: 6, label: 'Sunday' },
          ]}
          value={p.week_start}
          onChange={(v) => updatePreferences({ week_start: v })}
        />
      </InfoSection>
    </Screen>
  );
}
