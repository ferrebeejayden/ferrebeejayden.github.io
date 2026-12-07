/**
 * Workout-wide defaults: working and warm-up sets, rep range, effort and rest. Exercises that
 * follow a default change with it; exercises with their own value keep it. Each default can be
 * left to the exercises ("Each exercise").
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { countInherited, isInherited, restText, type BuilderDefaults, type InheritableField } from '@/core/training/builder';
import type { TemplateExercise } from '@/db/repos/templates';
import { InfoButton } from '@/ui/components';
import { Sheet, Stepper } from '@/ui/inputs';
import { Button, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

export function DefaultsSheet({
  visible,
  onClose,
  defaults: d,
  exercises,
  onChange,
}: {
  visible: boolean;
  onClose: () => void;
  defaults: BuilderDefaults;
  exercises: readonly TemplateExercise[];
  onChange: (next: BuilderDefaults) => void;
}) {
  const n = exercises.length;
  const following = (field: InheritableField) => exercises.filter((e) => isInherited(e, d, field)).length;
  const followingCount = (kind: 'working' | 'warmup') => exercises.filter((e) => countInherited(e, d, kind)).length;
  const note = (k: number) => (n ? `${k} of ${n} exercise${n === 1 ? '' : 's'} follow it` : 'New exercises start with it');
  const set = (p: Partial<BuilderDefaults>) => onChange({ ...d, ...p });
  return (
    <Sheet visible={visible} onClose={onClose} title="Workout defaults" footer={<Button title="Done" onPress={onClose} full />}>
      <Row gap={space.xs}>
        <Text variant="small" tone="muted" style={{ flex: 1 }}>
          New exercises start with these. Changing one updates every exercise that follows it; exercises with their own value keep it.
        </Text>
        <InfoButton topic="builder_defaults" />
      </Row>
      <DefaultRow label="Working sets" note={note(followingCount('working'))} value={d.workingSets ?? null} fallback={3} min={1} max={10} onChange={(v) => set({ workingSets: v })} />
      <DefaultRow label="Warm-up sets" note={note(followingCount('warmup'))} value={d.warmupSets ?? null} fallback={1} min={0} max={5} onChange={(v) => set({ warmupSets: v })} />
      <RangeRow min={d.repMin ?? null} max={d.repMax ?? null} note={note(Math.min(following('repMin'), following('repMax')))} onChange={(repMin, repMax) => set({ repMin, repMax })} />
      <DefaultRow label="Effort (RIR)" note={note(following('targetRir'))} value={d.targetRir ?? null} fallback={2} min={0} max={5} step={0.5} onChange={(v) => set({ targetRir: v })} />
      <DefaultRow label="Rest" note={note(following('restSec'))} value={d.restSec ?? null} fallback={120} min={0} max={900} step={15} format={restText} onChange={(v) => set({ restSec: v })} />
    </Sheet>
  );
}

function Shell({ label, note, value, onClear, onSet, children }: { label: string; note: string; value: boolean; onClear: () => void; onSet: () => void; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ backgroundColor: c.surface2, borderRadius: radius.lg, padding: space.md, gap: space.sm }}>
      <Row justify="space-between">
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="bodyStrong">{label}</Text>
          <Text variant="caption" tone="muted">
            {value ? note : 'Each exercise uses its own'}
          </Text>
        </View>
        {value ? (
          <Button title="Clear" size="sm" variant="ghost" onPress={onClear} accessibilityLabel={`Clear the ${label.toLowerCase()} default`} />
        ) : (
          <Button title="Set" size="sm" variant="secondary" onPress={onSet} accessibilityLabel={`Set a ${label.toLowerCase()} default`} />
        )}
      </Row>
      {value && children}
    </View>
  );
}

function DefaultRow({
  label,
  note,
  value,
  fallback,
  min,
  max,
  step = 1,
  format,
  onChange,
}: {
  label: string;
  note: string;
  value: number | null;
  fallback: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number | null) => void;
}) {
  return (
    <Shell label={label} note={note} value={value != null} onClear={() => onChange(null)} onSet={() => onChange(fallback)}>
      <Row justify="center">
        <Stepper label={label} value={value ?? fallback} min={min} max={max} step={step} format={format} onChange={onChange} />
      </Row>
    </Shell>
  );
}

function RangeRow({ min, max, note, onChange }: { min: number | null; max: number | null; note: string; onChange: (min: number | null, max: number | null) => void }) {
  const on = min != null && max != null;
  return (
    <Shell label="Rep range" note={note} value={on} onClear={() => onChange(null, null)} onSet={() => onChange(8, 12)}>
      <Row gap={space.md}>
        <Stack gap={4} style={{ flex: 1, alignItems: 'center' }}>
          <Text variant="caption" tone="muted">
            Min reps
          </Text>
          <Stepper label="Default min reps" value={min ?? 8} min={1} max={100} onChange={(v) => onChange(v, Math.max(v, max ?? v))} />
        </Stack>
        <Stack gap={4} style={{ flex: 1, alignItems: 'center' }}>
          <Text variant="caption" tone="muted">
            Max reps
          </Text>
          <Stepper label="Default max reps" value={max ?? 12} min={1} max={100} onChange={(v) => onChange(Math.min(v, min ?? v), v)} />
        </Stack>
      </Row>
    </Shell>
  );
}
