/**
 * Preview: the workout as it will read when you start it, set by set —
 * "Incline MTS Press · Warm-up 40 lb per side × 10 · Set 1 70 lb per side × 6–8 at 1 RIR …".
 * Read-only; includes unsaved edits.
 */
import { View } from 'react-native';

import { pastSetText, restText, setLines, type BuilderDefaults } from '@/core/training/builder';
import { getSlot } from '@/core/training/slots';
import { EQUIPMENT_LABELS, type LoadType } from '@/core/types';
import type { WeightUnit } from '@/core/units';
import type { TemplateExercise } from '@/db/repos/templates';
import { Badge, Card, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import type { LastPerformance } from './data';
import type { ExerciseInfo } from './hooks';

export function BuilderPreview({
  exercises,
  info,
  defaults,
  unit,
  defaultRestSec,
  last,
  machineName,
  notes,
  warmupNotes,
}: {
  exercises: readonly TemplateExercise[];
  info: Map<string, ExerciseInfo>;
  defaults: BuilderDefaults | undefined;
  unit: WeightUnit;
  defaultRestSec: number;
  last: Map<string, LastPerformance | null>;
  machineName: (id: string | null | undefined) => string | null;
  notes: string | null;
  warmupNotes: string | null;
}) {
  const { c } = useTheme();
  if (!exercises.length)
    return (
      <Card>
        <Text variant="small" tone="muted">
          Nothing to preview yet. Add exercises first.
        </Text>
      </Card>
    );
  return (
    <Stack gap={space.md}>
      {warmupNotes ? (
        <Card level={2} padded={space.md}>
          <Text variant="overline" tone="muted">
            Warm-up
          </Text>
          <Text variant="small">{warmupNotes}</Text>
        </Card>
      ) : null}
      {exercises.map((e, i) => {
        const inf = info.get(e.exerciseId);
        const lt: LoadType = e.loadType ?? inf?.loadType ?? 'total';
        const lines = setLines(e, lt, unit, defaults);
        const rest = e.restSec ?? defaults?.restSec ?? null;
        const ss = e.supersetGroup != null && exercises[i - 1]?.supersetGroup !== e.supersetGroup ? `Superset ${e.supersetGroup}` : null;
        const machine = machineName(e.equipmentId);
        const slot = getSlot(e.slot);
        const prev = last.get(e.id);
        return (
          <Card key={e.id} padded={space.lg} style={e.supersetGroup != null ? { borderLeftWidth: 3, borderLeftColor: c.accent } : undefined}>
            <Stack gap={space.sm}>
              {ss && <Badge label={ss} />}
              <View style={{ gap: 2 }}>
                <Text variant="h3" accessibilityRole="header">
                  {i + 1}. {inf?.name ?? e.name}
                </Text>
                <Text variant="caption" tone="muted">
                  {[inf ? EQUIPMENT_LABELS[inf.equipment] : null, machine, slot?.label, e.unilateral ? 'One side at a time' : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <View style={{ borderRadius: radius.md, overflow: 'hidden' }}>
                {lines.map((l, k) => (
                  <Row key={k} gap={space.md} style={{ paddingVertical: 6, paddingHorizontal: space.sm, backgroundColor: k % 2 ? 'transparent' : c.surface2 }}>
                    <Text variant="smallStrong" tone={l.warmup ? 'muted' : 'default'} style={{ width: 96 }}>
                      {l.label}
                    </Text>
                    <Text variant="small" tabular style={{ flex: 1 }}>
                      {l.text}
                    </Text>
                  </Row>
                ))}
              </View>
              <Text variant="small" tone="muted">
                {[`Rest ${restText(rest ?? defaultRestSec)}${rest == null ? ' (your default)' : ''}`, e.tempo ? `Tempo ${e.tempo}` : null].filter(Boolean).join(' · ')}
              </Text>
              {prev?.top ? (
                <Text variant="caption" tone="faint">
                  Last: {pastSetText(prev.top, unit)}
                </Text>
              ) : null}
              {e.notes ? (
                <Text variant="small" tone="muted" style={{ fontStyle: 'italic' }}>
                  {e.notes}
                </Text>
              ) : null}
            </Stack>
          </Card>
        );
      })}
      {notes ? (
        <Card level={2} padded={space.md}>
          <Text variant="overline" tone="muted">
            Notes
          </Text>
          <Text variant="small">{notes}</Text>
        </Card>
      ) : null}
    </Stack>
  );
}
