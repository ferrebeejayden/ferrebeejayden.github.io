import { CLOCK_FORMAT_LABELS, deviceClockFormat, formatHm } from '@/core/timeFormat';
import { setTimeFormat } from '@/db/repos/health';
import { updatePreferences } from '@/db/repos/settings';
import { useHealthPrefs } from '@/features/health/healthPrefs';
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
  const clock = useHealthPrefs().timeFormat;
  return (
    <Screen back title="Units" subtitle="Switching only changes how your history is shown">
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
          {p.unit_weight === 'kg' ? 'Switching to pounds sets the bar to 45 lb and your plates to standard pound plates.' : 'Switching to kilograms sets the bar to 20 kg and your plates to standard kilogram plates.'}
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
      <InfoSection icon="time-outline" iconColor={tone} title="Time format">
        <Segmented
          options={[
            { value: 'device', label: `${CLOCK_FORMAT_LABELS.device} (${formatHm(23 * 60 + 30, deviceClockFormat())})` },
            { value: '12h', label: CLOCK_FORMAT_LABELS['12h'] },
            { value: '24h', label: CLOCK_FORMAT_LABELS['24h'] },
          ]}
          value={clock ?? 'device'}
          onChange={(v) => setTimeFormat(v === 'device' ? null : v)}
        />
        <Text variant="caption" tone="faint">
          How times show across Forge, like {formatHm(23 * 60 + 30, '12h')} or {formatHm(23 * 60 + 30, '24h')}. You can type either.
        </Text>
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
        <Text variant="caption" tone="faint">
          Used by calendars, weekday pickers, weekly totals and streaks.
        </Text>
      </InfoSection>
    </Screen>
  );
}
