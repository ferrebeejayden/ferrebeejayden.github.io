/**
 * Quick log (Home's "+"): the things people log every day, one tap each. Training starts what is
 * planned (or resumes the open workout); water adds one glass with Undo; the rest open the screen
 * where that entry is made.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { formatFluid } from '@/core/units';
import type { DayKey } from '@/core/dates';
import { WeightSheet } from '@/features/body/WeightSheet';
import { useQuickWater } from '@/features/health/healthPrefs';
import { addWater } from '@/features/health/WaterQuickAdd';
import { nutritionNav } from '@/features/nutrition/nav';
import { useTodayTraining } from '@/features/training/useTodayTraining';
import { startEmptyFlow, startTemplateFlow } from '@/features/workout/start';
import { usePrefs } from '@/hooks/usePrefs';
import { IconTile } from '@/ui/components';
import { Sheet } from '@/ui/inputs';
import { Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

interface Item {
  key: string;
  icon: IconName;
  label: string;
  color: string;
  run: () => void;
}

export function QuickLogSheet({ visible, onClose, date }: { visible: boolean; onClose: () => void; date: DayKey }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const training = useTodayTraining(date);
  const [weight, setWeight] = useState(false);
  const glass = useQuickWater().ml;
  const plan = training.current;
  const then = (f: () => void) => () => {
    onClose();
    f();
  };

  const workout: Item =
    training.kind === 'in_progress'
      ? { key: 'workout', icon: 'play', label: 'Resume workout', color: c.accent, run: then(() => router.push('/workout')) }
      : training.kind === 'planned' && plan?.template_id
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
    { key: 'weight', icon: 'scale-outline', label: 'Weigh-in', color: c.category.hypertrophy, run: () => (onClose(), setWeight(true)) },
    { key: 'sleep', icon: 'moon-outline', label: 'Sleep', color: c.category.recovery, run: then(() => router.push('/health/sleep')) },
    { key: 'cardio', icon: 'walk-outline', label: 'Cardio', color: c.category.cardio, run: then(() => router.push('/health/cardio')) },
    { key: 'checkin', icon: 'pulse-outline', label: 'Check-in', color: c.warning, run: then(() => router.push('/health/recovery')) },
  ];

  return (
    <>
      <Sheet visible={visible} onClose={onClose} title="Quick log">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingBottom: space.md }}>
          {items.map((it) => (
            <Pressable
              key={it.key}
              accessibilityRole="button"
              accessibilityLabel={it.label}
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
      <WeightSheet visible={weight} onClose={() => setWeight(false)} date={date} />
    </>
  );
}
