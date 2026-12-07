/** The week (or rotation cycle) of a training plan as a row of day cells. */
import { View } from 'react-native';

import { mixColor } from '@/ui/color';
import { Icon, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { stripSummary, type StripModel, type StripState } from './planWeek';

const ICON: Record<StripState, IconName | null> = {
  done: 'checkmark',
  today: 'barbell',
  upcoming: 'barbell-outline',
  missed: 'close',
  rest: 'moon-outline',
  cardio: 'bicycle-outline',
  recovery: 'leaf-outline',
  empty: null,
};

export function PlanStrip({ model, showTitles }: { model: StripModel; showTitles?: boolean }) {
  const { c } = useTheme();
  const look = (s: StripState): { bg: string; border: string; fg: string } => {
    switch (s) {
      case 'done':
        return { bg: c.accent, border: c.accent, fg: c.onAccent };
      case 'today':
        return { bg: c.accentDim, border: c.accent, fg: c.accent };
      case 'upcoming':
        return { bg: c.surface2, border: c.borderStrong, fg: c.textMuted };
      case 'missed':
        return { bg: mixColor(c.surface, c.danger, 0.12), border: c.danger, fg: c.danger };
      case 'cardio':
        return { bg: c.surface2, border: c.info, fg: c.info };
      case 'recovery':
        return { bg: c.surface2, border: c.border, fg: c.success };
      case 'rest':
        return { bg: 'transparent', border: c.border, fg: c.textFaint };
      default:
        return { bg: 'transparent', border: 'transparent', fg: c.textFaint };
    }
  };
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={stripSummary(model)} style={{ flexDirection: 'row', gap: space.xs }}>
      {model.days.map((d) => {
        const l = look(d.state);
        const icon = ICON[d.state];
        return (
          <View key={d.date} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 6 }}>
            <Text variant="caption" weight={d.isToday ? '800' : '600'} color={d.isToday ? c.accent : c.textFaint}>
              {d.short}
            </Text>
            <View
              style={{
                width: '100%',
                maxWidth: 40,
                aspectRatio: 1,
                borderRadius: 999,
                backgroundColor: l.bg,
                borderWidth: d.state === 'empty' ? 0 : d.state === 'today' ? 2 : 1.5,
                borderColor: l.border,
                borderStyle: d.state === 'rest' ? 'dashed' : 'solid',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {icon ? <Icon name={icon} size={16} color={l.fg} /> : <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: c.textFaint }} />}
            </View>
            {showTitles && (
              <Text variant="caption" tone={d.state === 'rest' || d.state === 'empty' ? 'faint' : 'muted'} numberOfLines={1} center style={{ alignSelf: 'stretch' }}>
                {d.state === 'empty' ? ' ' : d.state === 'rest' ? 'Rest' : (d.title ?? '')}
              </Text>
            )}
            {d.isToday && <View style={{ width: 16, height: 2, borderRadius: 1, backgroundColor: c.accent, marginTop: showTitles ? -2 : 0 }} />}
          </View>
        );
      })}
    </View>
  );
}
