/**
 * "Change" on a planned day of a weekly training plan (1.6): today only, as before (another
 * saved workout, a rest day or a freestyle workout), or "Every Wednesday" from now on, which
 * gives that plan day another saved workout for the rest of the plan without opening the plan
 * editor. Other days with the same workout keep it; done workouts stay as they are; Undo puts
 * everything back. Plain one-off days use the shared ChooseWorkoutSheet.
 */
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { WEEKDAY_LONG, weekday, type DayKey } from '@/core/dates';
import { estimateLabel, groupsLabel } from '@/core/training/templateStats';
import { sameDayGroup, switchPlanDay } from '@/db/repos/planVersions';
import { listTemplateCards, type TemplateCard } from '@/db/repos/templates';
import { sortForPicking } from '@/features/home/summaries';
import { changeToday } from '@/features/home/todayPlan';
import { startEmptyFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { IconTile } from '@/ui/components';
import { Segmented, Sheet, toast } from '@/ui/inputs';
import { Badge, Button, Icon, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

const TABLES = ['workout_templates', 'template_exercises', 'template_sets', 'program_days', 'scheduled_workouts'];

type Scope = 'today' | 'every';

function PickRow({ icon, color, title, subtitle, onPress, right, accessibilityLabel }: { icon: IconName; color?: string; title: string; subtitle?: string; onPress: () => void; right?: ReactNode; accessibilityLabel?: string }) {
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

const cardSub = (t: TemplateCard) => [groupsLabel(t.stats.groups) || null, t.stats.minutes ? estimateLabel(t.stats) : null, `${t.stats.exercises} exercise${t.stats.exercises === 1 ? '' : 's'}`].filter(Boolean).join(' · ');

export function ChangeTodaySheet({
  visible,
  onClose,
  date,
  programId,
  programDayId,
  currentTemplateId,
}: {
  visible: boolean;
  onClose: () => void;
  date: DayKey;
  programId: string;
  programDayId: string;
  /** Today's planned saved workout (marked, not offered). */
  currentTemplateId: string | null;
}) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const [scope, setScope] = useState<Scope>('today');
  const cards = useLive(() => (visible ? sortForPicking(listTemplateCards(prefs.default_rest_sec)) : []), [visible, prefs.default_rest_sec], TABLES);
  // The plan's own workout on this day of the week (today may already have been swapped).
  const group = useLive(() => (visible ? sameDayGroup(programId, programDayId) : null), [visible, programId, programDayId], TABLES);
  const day = WEEKDAY_LONG[weekday(date)];
  const every = scope === 'every' && !!group && group.weekday != null;

  const close = () => {
    setScope('today');
    onClose();
  };
  const today = (choice: Parameters<typeof changeToday>[1], label: string) => {
    const undo = changeToday(date, choice);
    close();
    toast(label, { label: 'Undo', onPress: undo });
  };
  const everyWeek = (t: TemplateCard) => {
    if (!group) return;
    const res = switchPlanDay(programId, programDayId, t.id, date);
    // Today was already swapped for something else: it follows the new choice too.
    const undoToday = currentTemplateId !== t.id && currentTemplateId !== group.templateId ? changeToday(date, { kind: 'template', templateId: t.id }) : null;
    close();
    if (!res && !undoToday) {
      toast(`${day}s already use ${t.name}`);
      return;
    }
    const n = res?.rowIds.length ?? 0;
    toast(`Every ${day}: ${t.name}${n > 1 ? ` (next ${n} workouts)` : ''}`, {
      label: 'Undo',
      onPress: () => {
        undoToday?.();
        res?.undo();
      },
    });
  };

  return (
    <Sheet visible={visible} onClose={close} title="Change today’s workout">
      {group && group.weekday != null && (
        <Segmented
          options={[
            { value: 'today', label: 'Today only' },
            { value: 'every', label: `Every ${day}` },
          ]}
          value={scope}
          onChange={setScope}
          accessibilityLabel="Change today only, or this day every week"
        />
      )}
      <Text variant="small" tone="muted">
        {every
          ? `From today, every ${day} in your plan gets the workout you pick. Other days keep theirs, and workouts you have done stay as they are.`
          : 'Swaps today only. Your training plan and saved workouts stay as they are.'}
      </Text>
      {!every && (
        <View style={{ gap: space.sm }}>
          <PickRow
            icon="add-circle-outline"
            title="Freestyle workout"
            subtitle="Start now and add exercises as you go"
            onPress={() => {
              close();
              startEmptyFlow();
            }}
          />
          <PickRow icon="moon-outline" color={c.category.recovery} title="Rest day" subtitle="Take today off; the rest of the week stays planned" onPress={() => today({ kind: 'rest' }, 'Today is now a rest day')} />
        </View>
      )}
      <Text variant="overline" tone="muted" style={{ marginTop: space.xs }}>
        {every ? `Every ${day} from now on` : 'My workouts'}
      </Text>
      {cards.length ? (
        <View style={{ gap: space.sm }}>
          {cards.map((t) => {
            const current = every ? t.id === group?.templateId : t.id === currentTemplateId;
            return (
              <PickRow
                key={t.id}
                icon={t.favorite ? 'star' : 'barbell-outline'}
                color={t.favorite ? c.gold : undefined}
                title={t.name}
                subtitle={cardSub(t)}
                accessibilityLabel={`${current ? (every ? `Planned every ${day}: ` : 'Planned today: ') : every ? `Every ${day}: ` : ''}${t.name}, ${cardSub(t)}`}
                right={current ? <Badge label="Planned" tone="muted" /> : undefined}
                onPress={() => {
                  if (current) return close();
                  if (every) everyWeek(t);
                  else today({ kind: 'template', templateId: t.id }, `Today’s workout: ${t.name}`);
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
              close();
              router.push({ pathname: '/templates/[id]', params: { id: 'new' } });
            }}
          />
        </View>
      )}
    </Sheet>
  );
}
