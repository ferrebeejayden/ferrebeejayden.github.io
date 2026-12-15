/**
 * Training preferences (style, sets, reps, equipment, priority muscles, schedule). Used folded
 * away in onboarding and in full on Settings › Training preferences. Every field is optional.
 */
import { Platform, Pressable, View } from 'react-native';

import { TRAINING_STYLE_LABELS } from '@/core/nutrition/goals';
import { MUSCLE_GROUPS, MUSCLE_LABELS, type EquipmentPreference, type MuscleId, type TrainingPrefs, type TrainingStyle } from '@/core/types';
import { useMuscleColor } from '@/ui/components';
import { Segmented, Stepper } from '@/ui/inputs';
import { Chip, Dot, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

const STYLES: TrainingStyle[] = ['hypertrophy', 'strength', 'powerbuilding', 'general', 'athletic', 'endurance'];
export const REP_RANGES: [number, number][] = [
  [3, 6],
  [5, 10],
  [6, 10],
  [8, 12],
  [10, 15],
  [12, 20],
];
const EQUIPMENT_PREFS: { value: EquipmentPreference; label: string }[] = [
  { value: 'mixed', label: 'Mixed' },
  { value: 'free_weights', label: 'Free weights' },
  { value: 'machines', label: 'Machines' },
  { value: 'cables', label: 'Cables' },
];
export const MAX_PRIORITY_MUSCLES = 4;

const sameRange = (a?: [number, number], b?: [number, number]) => !!a && !!b && a[0] === b[0] && a[1] === b[1];

function MuscleToggle({ muscle, selected, onPress, disabled }: { muscle: MuscleId; selected: boolean; onPress: () => void; disabled?: boolean }) {
  const { c } = useTheme();
  const muscleColor = useMuscleColor();
  const group = (Object.keys(MUSCLE_GROUPS) as (keyof typeof MUSCLE_GROUPS)[]).find((g) => (MUSCLE_GROUPS[g] as readonly MuscleId[]).includes(muscle)) ?? 'Core';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Priority: ${MUSCLE_LABELS[muscle]}`}
      {...(Platform.OS === 'web' ? { 'aria-pressed': selected } : { accessibilityState: { selected, disabled } })}
      onPress={onPress}
      style={{ minHeight: touch.min, justifyContent: 'center' }}
    >
      {({ pressed }) => (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            minHeight: 36,
            minWidth: touch.min,
            paddingHorizontal: 12,
            borderRadius: radius.pill,
            backgroundColor: selected ? c.accentDim : c.surface2,
            borderWidth: 1,
            borderColor: selected ? c.accent : c.border,
            opacity: pressed ? 0.8 : disabled && !selected ? 0.5 : 1,
          }}
        >
          <Dot color={muscleColor(group)} />
          <Text variant="smallStrong">{MUSCLE_LABELS[muscle]}</Text>
          {selected && <Icon name="checkmark" size={14} color={c.accent} />}
        </View>
      )}
    </Pressable>
  );
}

export function TrainingPrefsFields({
  value,
  onChange,
  suggested,
  hideSetsReps,
}: {
  value: TrainingPrefs;
  onChange: (p: TrainingPrefs) => void;
  suggested?: Pick<TrainingPrefs, 'style' | 'workingSets' | 'repRange'>;
  /** Sets and reps are edited elsewhere (Settings › Training preferences has a fuller section). */
  hideSetsReps?: boolean;
}) {
  const style = value.style ?? suggested?.style;
  const sets = value.workingSets ?? suggested?.workingSets ?? 3;
  const reps = value.repRange ?? suggested?.repRange;
  const priority = value.priorityMuscles ?? [];
  const set = <K extends keyof TrainingPrefs>(k: K, v: TrainingPrefs[K]) => onChange({ ...value, [k]: v });
  return (
    <Stack gap={space.lg}>
      <Stack gap={space.xs}>
        <Text variant="smallStrong">Training style</Text>
        <Row gap={space.xs} wrap>
          {STYLES.map((s) => (
            <Chip key={s} label={TRAINING_STYLE_LABELS[s].label} selected={style === s} accessibilityLabel={`Style: ${TRAINING_STYLE_LABELS[s].label}`} onPress={() => set('style', s)} />
          ))}
        </Row>
        {style && (
          <Text variant="caption" tone="muted">
            {`${TRAINING_STYLE_LABELS[style].hint}${!value.style && suggested?.style === style ? ' · suggested for your goals' : ''}`}
          </Text>
        )}
      </Stack>

      {!hideSetsReps && (
        <>
          <Stepper showLabel label="Working sets per exercise" hint="Hard sets, not counting warm-ups" value={sets} min={1} max={6} onChange={(v) => set('workingSets', v)} />

          <Stack gap={space.xs}>
            <Text variant="smallStrong">Usual rep range</Text>
            <Row gap={space.xs} wrap>
              {REP_RANGES.map((r) => (
                <Chip key={r.join('-')} label={`${r[0]}–${r[1]}`} accessibilityLabel={`${r[0]} to ${r[1]} reps`} selected={sameRange(reps, r)} onPress={() => set('repRange', r)} />
              ))}
            </Row>
          </Stack>
        </>
      )}

      <Stack gap={space.xs}>
        <Text variant="smallStrong">Equipment you prefer</Text>
        <Segmented options={EQUIPMENT_PREFS} value={value.equipmentPref ?? 'mixed'} onChange={(v) => set('equipmentPref', v)} accessibilityLabel="Equipment you prefer" />
      </Stack>

      <Stack gap={space.xs}>
        <Text variant="smallStrong">Priority muscles (optional)</Text>
        <Text variant="caption" tone="muted">
          {`Up to ${MAX_PRIORITY_MUSCLES}. They get a little more weekly volume.${priority.length ? ` ${priority.length} chosen.` : ''}`}
        </Text>
        {(Object.keys(MUSCLE_GROUPS) as (keyof typeof MUSCLE_GROUPS)[]).map((g) => (
          <Row key={g} gap={space.xs} wrap>
            {(MUSCLE_GROUPS[g] as readonly MuscleId[])
              .filter((m) => m !== 'hip_flexors' && m !== 'neck')
              .map((m) => {
                const sel = priority.includes(m);
                const full = !sel && priority.length >= MAX_PRIORITY_MUSCLES;
                return <MuscleToggle key={m} muscle={m} selected={sel} disabled={full} onPress={() => (sel ? set('priorityMuscles', priority.filter((x) => x !== m)) : full ? undefined : set('priorityMuscles', [...priority, m]))} />;
              })}
          </Row>
        ))}
      </Stack>

      <Stack gap={space.xs}>
        <Text variant="smallStrong">Schedule</Text>
        <Segmented
          options={[
            { value: 'weekdays', label: 'Fixed weekdays' },
            { value: 'rotation', label: 'Rotation' },
          ]}
          value={value.schedule ?? 'weekdays'}
          onChange={(v) => set('schedule', v as 'weekdays' | 'rotation')}
          accessibilityLabel="Schedule"
        />
        <Text variant="caption" tone="muted">
          {(value.schedule ?? 'weekdays') === 'weekdays' ? 'Workouts belong to set days of the week.' : 'Your next workout moves on after each one you finish, whatever the day.'}
        </Text>
      </Stack>
    </Stack>
  );
}
