import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView } from 'react-native';

import { dayKey, formatClock, parseDay } from '@/core/dates';
import { sourceDescription } from '@/core/health/source';
import { fromCm, trimNumber } from '@/core/units';
import { CIRCUMFERENCE_KINDS, listMeasurements, MEASUREMENT_LABELS, SIDED_KINDS, type Measurement, type MeasurementKind } from '@/db/repos/body';
import { lengthText, MeasurementSheet, sideLabel } from '@/features/body/MeasurementSheet';
import { formatDelta, longDate, shortDate } from '@/features/health/format';
import { Note, SourceBadge, SourceNote } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { LineChart } from '@/ui/charts';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Button, Card, Chip, IconButton, Row, Text } from '@/ui/primitives';
import { space, touch } from '@/ui/tokens';

type Side = Measurement['side'];
const SIDES: Side[] = ['left', 'right', 'both'];

export default function MeasurementsScreen() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const lu = usePrefs().unit_length;
  const [kind, setKind] = useState<Exclude<MeasurementKind, 'weight' | 'body_fat'>>(
    (CIRCUMFERENCE_KINDS as string[]).includes(params.kind ?? '') ? (params.kind as Exclude<MeasurementKind, 'weight' | 'body_fat'>) : 'waist',
  );
  const [sheet, setSheet] = useState<{ entry: Measurement | null; only?: MeasurementKind } | null>(null);
  const rows = useLive(() => listMeasurements(kind, { limit: 500 }), [kind], ['body_measurements']);
  const bySide = useMemo(() => {
    const m = new Map<Side, Measurement[]>();
    for (const r of [...rows].reverse()) m.set(r.side, [...(m.get(r.side) ?? []), r]);
    return SIDES.filter((s) => m.has(s)).map((s) => ({ side: s, rows: m.get(s)! }));
  }, [rows]);

  return (
    <Screen title="Measurements" back right={<IconButton name="add" label="Log measurements" onPress={() => setSheet({ entry: null })} />}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingRight: space.lg }} style={{ marginHorizontal: -space.lg, paddingLeft: space.lg, flexGrow: 0 }}>
        {CIRCUMFERENCE_KINDS.map((k) => (
          <Chip key={k} label={MEASUREMENT_LABELS[k]} selected={kind === k} onPress={() => setKind(k)} style={{ minHeight: touch.min }} />
        ))}
      </ScrollView>

      {bySide.length ? (
        bySide.map(({ side, rows: rs }) => {
          const first = rs[0];
          const last = rs[rs.length - 1];
          return (
            <Card key={side} style={{ gap: space.sm }}>
              <Row justify="space-between">
                <Text variant="overline" tone="muted">
                  {MEASUREMENT_LABELS[kind]}
                  {side !== 'both' ? ` · ${sideLabel(side)}` : SIDED_KINDS.has(kind) ? ' · side not set' : ''}
                </Text>
                <Text variant="smallStrong" tabular>
                  {lengthText(last.value, lu)}
                </Text>
              </Row>
              <LineChart
                series={[{ points: rs.map((r) => ({ x: parseDay(r.date).getTime(), y: Number(fromCm(r.value, lu).toFixed(2)), label: shortDate(r.date) })), name: sideLabel(side) || MEASUREMENT_LABELS[kind] }]}
                height={130}
                formatY={(v) => trimNumber(v, 1)}
                formatX={(x) => shortDate(dayKey(x))}
                emptyText="Add another reading to see a trend"
              />
              {rs.length > 1 && (
                <Text variant="caption" tone="faint" tabular>
                  {formatDelta(fromCm(last.value - first.value, lu), lu)} since {shortDate(first.date)} ({rs.length} readings)
                </Text>
              )}
              <SourceNote sources={rs.map((r) => r.source)} />
            </Card>
          );
        })
      ) : (
        <EmptyState
          icon="resize-outline"
          title={`No ${MEASUREMENT_LABELS[kind].toLowerCase()} readings`}
          message={SIDED_KINDS.has(kind) ? 'Measure left and right separately at the widest point.' : 'Measure at the same spot each time, relaxed, without pulling the tape tight.'}
          action={`Log ${MEASUREMENT_LABELS[kind].toLowerCase()}`}
          onAction={() => setSheet({ entry: null, only: kind })}
        />
      )}

      <Row gap={space.sm}>
        <Button title={`Log ${MEASUREMENT_LABELS[kind].toLowerCase()}`} variant="secondary" style={{ flex: 1 }} onPress={() => setSheet({ entry: null, only: kind })} />
        <Button title="Log all" icon="add" style={{ flex: 1 }} onPress={() => setSheet({ entry: null })} />
      </Row>

      {rows.length > 0 && (
        <Section title="History">
          <Group>
            {rows.map((r) => (
              <ListRow
                key={r.id}
                title={lengthText(r.value, lu)}
                subtitle={[`${longDate(r.date)} · ${formatClock(r.measured_at)}`, r.side !== 'both' ? sideLabel(r.side) : null, r.notes].filter(Boolean).join(' · ')}
                right={<SourceBadge source={r.source} />}
                onPress={() => setSheet({ entry: r })}
                accessibilityLabel={`${lengthText(r.value, lu)}, ${longDate(r.date)}${r.side !== 'both' ? `, ${sideLabel(r.side)}` : ''}, ${sourceDescription(r.source)}. Edit`}
              />
            ))}
          </Group>
        </Section>
      )}
      <Note>Measure first thing in the morning, before eating, for the most comparable numbers.</Note>
      <MeasurementSheet visible={!!sheet} entry={sheet?.entry} only={sheet?.only} onClose={() => setSheet(null)} />
    </Screen>
  );
}
