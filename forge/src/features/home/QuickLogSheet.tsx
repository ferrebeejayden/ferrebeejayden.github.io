/**
 * Quick log (Home's "+"): the things people log every day, one tap each, for today or (from the
 * day choice at the top) yesterday or an earlier day. Training starts what is planned (or resumes
 * the open workout), and for an earlier day logs a past workout; water adds one glass with Undo;
 * steps, weight and sleep open a short form for that day; food opens the food diary's search on
 * that day.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { formatFluid } from '@/core/units';
import type { DayKey } from '@/core/dates';
import { WeightSheet } from '@/features/body/WeightSheet';
import { dayPhrase } from '@/features/health/format';
import { useQuickWater } from '@/features/health/healthPrefs';
import { SleepSheet } from '@/features/health/SleepSheet';
import { StepsSheet } from '@/features/health/StepsSheet';
import { DayStepper } from '@/features/health/ui';
import { addWater } from '@/features/health/WaterQuickAdd';
import { nutritionNav } from '@/features/nutrition/nav';
import { logPastWorkout } from '@/features/training/DaySheet';
import { useTodayTraining } from '@/features/training/useTodayTraining';
import { startEmptyFlow, startTemplateFlow } from '@/features/workout/start';
import { usePrefs } from '@/hooks/usePrefs';
import { IconTile } from '@/ui/components';
import { Segmented, Sheet } from '@/ui/inputs';
import { Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { clampEarlier, earliestQuickLogDay, latestEarlierDay, QUICK_LOG_DAYS, quickLogDate, quickWorkout, type QuickLogDay } from './quickLogDate';

interface Item {
  key: string;
  icon: IconName;
  label: string;
  color: string;
  run: () => void;
}

type Form = { kind: 'weight' | 'steps' | 'sleep'; date: DayKey };

/** `date` is today (Home's day). */
export function QuickLogSheet({ visible, onClose, date: today }: { visible: boolean; onClose: () => void; date: DayKey }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const training = useTodayTraining(today);
  const [choice, setChoice] = useState<QuickLogDay>('today');
  const [earlier, setEarlier] = useState<DayKey>(() => clampEarlier(null, today));
  const [form, setForm] = useState<Form | null>(null);
  const glass = useQuickWater().ml;
  const plan = training.current;
  const date = quickLogDate(choice, today, earlier);
  // Each time the sheet opens it starts on today again, so yesterday's choice never carries over.
  useEffect(() => {
    if (!visible) {
      setChoice('today');
      setEarlier(clampEarlier(null, today));
    }
  }, [visible, today]);
  const then = (f: () => void) => () => {
    onClose();
    f();
  };
  const open = (kind: Form['kind']) => () => {
    onClose();
    setForm({ kind, date });
  };

  const action = quickWorkout({ date, today, inProgress: training.kind === 'in_progress', plannedTemplate: training.kind === 'planned' && !!plan?.template_id });
  const workout: Item =
    action === 'resume'
      ? { key: 'workout', icon: 'play', label: 'Resume workout', color: c.accent, run: then(() => router.push('/workout')) }
      : action === 'log_past'
        ? { key: 'workout', icon: 'create-outline', label: 'Log past workout', color: c.accent, run: then(() => logPastWorkout(date)) }
        : action === 'start_planned' && plan?.template_id
          ? {
              key: 'workout',
              icon: 'play',
              label: `Start ${plan.template_name ?? 'workout'}`,
              color: c.accent,
              run: then(() => void startTemplateFlow(plan.template_id!, { scheduledId: plan.id, programId: plan.program_id, deload: !!plan.is_deload })),
            }
          : { key: 'workout', icon: 'flash-outline', label: 'Freestyle workout', color: c.accent, run: then(startEmptyFlow) };

  const items: Item[] = [
    workout,
    { key: 'food', icon: 'restaurant-outline', label: 'Log food', color: c.protein, run: then(() => nutritionNav.search({ date })) },
    { key: 'scan', icon: 'barcode-outline', label: 'Scan barcode', color: c.protein, run: then(() => nutritionNav.scan({ date })) },
    {
      key: 'water',
      icon: 'water-outline',
      label: `+${formatFluid(glass, prefs.unit_fluid)} water`,
      color: c.info,
      run: then(() => addWater({ amountMl: glass, beverage: 'water', date }, prefs.unit_fluid)),
    },
    { key: 'weight', icon: 'scale-outline', label: 'Weigh-in', color: c.category.hypertrophy, run: open('weight') },
    { key: 'steps', icon: 'footsteps-outline', label: 'Steps', color: c.success, run: open('steps') },
    { key: 'sleep', icon: 'moon-outline', label: 'Sleep', color: c.category.recovery, run: open('sleep') },
    { key: 'cardio', icon: 'walk-outline', label: 'Cardio', color: c.category.cardio, run: then(() => router.push('/health/cardio')) },
    // The readiness check-in is about how you feel now: today only.
    ...(date === today ? [{ key: 'checkin', icon: 'pulse-outline' as IconName, label: 'Check-in', color: c.warning, run: then(() => router.push('/health/recovery')) }] : []),
  ];

  return (
    <>
      <Sheet visible={visible} onClose={onClose} title="Quick log">
        <View style={{ gap: space.sm }}>
          <Segmented options={[...QUICK_LOG_DAYS]} value={choice} onChange={setChoice} size="sm" accessibilityLabel="Day to log for" />
          {choice === 'earlier' && <DayStepper date={date} onChange={(d) => setEarlier(clampEarlier(d, today))} max={latestEarlierDay(today)} min={earliestQuickLogDay(today)} />}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingBottom: space.md }}>
          {items.map((it) => (
            <Pressable
              key={it.key}
              accessibilityRole="button"
              accessibilityLabel={date === today ? it.label : `${it.label}, ${dayPhrase(date, today)}`}
              onPress={it.run}
              style={({ pressed }) => ({
                flexBasis: '22%',
                flexGrow: 1,
                minWidth: 72,
                minHeight: 92,
                paddingVertical: space.md,
                paddingHorizontal: 4,
                gap: space.sm,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: radius.lg,
                backgroundColor: pressed ? c.surface3 : c.surface2,
              })}
              {...insetFocus}
            >
              <IconTile icon={it.icon} color={it.color} size={40} iconSize={20} />
              <Text variant="caption" weight="600" center numberOfLines={2}>
                {it.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Sheet>
      <WeightSheet visible={form?.kind === 'weight'} onClose={() => setForm(null)} date={form?.date ?? today} />
      <StepsSheet visible={form?.kind === 'steps'} onClose={() => setForm(null)} date={form?.date ?? today} />
      <SleepSheet visible={form?.kind === 'sleep'} onClose={() => setForm(null)} date={form?.date ?? today} />
    </>
  );
}
