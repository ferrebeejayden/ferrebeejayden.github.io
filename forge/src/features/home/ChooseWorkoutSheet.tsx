/**
 * Picks today's training. "change" swaps today's planned workout for another saved workout or
 * a rest day (with undo), or starts a freestyle workout. "choose" (nothing planned, or a rest
 * day) starts a freestyle workout or opens a saved workout's preview.
 */
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import type { DayKey } from '@/core/dates';
import { durationLabel, groupsLabel } from '@/core/training/templateStats';
import { listTemplateCards, type TemplateCard } from '@/db/repos/templates';
import { startEmptyFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { IconTile } from '@/ui/components';
import { Sheet, toast } from '@/ui/inputs';
import { Badge, Button, Icon, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { sortForPicking } from './summaries';
import { changeToday } from './todayPlan';

const TABLES = ['workout_templates', 'template_exercises', 'template_sets'];

function OptionRow({ icon, color, title, subtitle, onPress, right, accessibilityLabel }: { icon: IconName; color?: string; title: string; subtitle?: string; onPress: () => void; right?: ReactNode; accessibilityLabel?: string }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title)}
      onPress={() => {
        haptic('selection');
        onPress();
      }}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.lg, backgroundColor: pressed ? c.surface3 : c.surface2 })}
      {...insetFocus}
    >
      <IconTile icon={icon} color={color} size={36} iconSize={18} />
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {title}
        </Text>
        {subtitle && (
          <Text variant="small" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
      {right ?? <Icon name="chevron-forward" size={18} color={c.textFaint} />}
    </Pressable>
  );
}

const cardSub = (t: TemplateCard) => [groupsLabel(t.stats.groups) || null, t.stats.minutes ? `≈ ${durationLabel(t.stats.minutes)}` : null, `${t.stats.exercises} exercise${t.stats.exercises === 1 ? '' : 's'}`].filter(Boolean).join(' · ');

export function ChooseWorkoutSheet({
  visible,
  onClose,
  mode,
  date,
  currentTemplateId,
  isRest,
  onPreview,
}: {
  visible: boolean;
  onClose: () => void;
  mode: 'change' | 'choose';
  date: DayKey;
  /** Today's planned saved workout (marked and not offered as a swap). */
  currentTemplateId?: string | null;
  /** Today is already a rest day ("Rest day" isn't offered). */
  isRest?: boolean;
  /** "choose" mode: show this saved workout's preview (Start is there). */
  onPreview?: (templateId: string) => void;
}) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const cards = useLive(() => (visible ? sortForPicking(listTemplateCards(prefs.default_rest_sec)) : []), [visible, prefs.default_rest_sec], TABLES);

  const swap = (choice: Parameters<typeof changeToday>[1], label: string) => {
    const undo = changeToday(date, choice);
    onClose();
    toast(label, { label: 'Undo', onPress: undo });
  };
  const freestyle = () => {
    onClose();
    startEmptyFlow();
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={mode === 'change' ? 'Change today’s workout' : 'Choose a workout'}>
      <Text variant="small" tone="muted">
        {mode === 'change' ? 'Swaps today only. Your training plan and saved workouts stay as they are.' : 'Start a freestyle workout, or pick one of your saved workouts to preview and start.'}
      </Text>
      <View style={{ gap: space.sm }}>
        <OptionRow icon="add-circle-outline" title="Freestyle workout" subtitle="Start now and add exercises as you go" onPress={freestyle} />
        {mode === 'change' && !isRest && (
          <OptionRow icon="moon-outline" color={c.category.recovery} title="Rest day" subtitle="Take today off; the rest of the week stays planned" onPress={() => swap({ kind: 'rest' }, 'Today is now a rest day')} />
        )}
      </View>
      <Text variant="overline" tone="muted" style={{ marginTop: space.xs }}>
        My workouts
      </Text>
      {cards.length ? (
        <View style={{ gap: space.sm }}>
          {cards.map((t) => {
            const current = t.id === currentTemplateId;
            return (
              <OptionRow
                key={t.id}
                icon={t.favorite ? 'star' : 'barbell-outline'}
                color={t.favorite ? c.gold : undefined}
                title={t.name}
                subtitle={cardSub(t)}
                accessibilityLabel={`${current ? 'Planned today: ' : ''}${t.name}, ${cardSub(t)}`}
                right={current ? <Badge label="Planned" tone="muted" /> : undefined}
                onPress={() => {
                  if (mode === 'change') {
                    if (current) return onClose();
                    swap({ kind: 'template', templateId: t.id }, `Today’s workout: ${t.name}`);
                  } else {
                    onClose();
                    onPreview?.(t.id);
                  }
                }}
              />
            );
          })}
        </View>
      ) : (
        <View style={{ gap: space.sm, padding: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, minHeight: touch.min }}>
          <Text variant="bodyStrong">No saved workouts yet</Text>
          <Text variant="small" tone="muted">
            Build a workout once and start it from here any day.
          </Text>
          <Button
            title="Build a workout"
            icon="add"
            size="sm"
            variant="tonal"
            style={{ alignSelf: 'flex-start' }}
            onPress={() => {
              onClose();
              router.push({ pathname: '/templates/[id]', params: { id: 'new' } });
            }}
          />
        </View>
      )}
    </Sheet>
  );
}
