import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView } from 'react-native';

import { dayKey, formatClock, parseDay } from '@/core/dates';
import { customChangeText, customFromStored, customTrend, customValueText } from '@/core/health/customMeasurements';
import { customKindId, customKindKey, type CustomMeasurementKind } from '@/core/health/prefs';
import { sourceDescription } from '@/core/health/source';
import { fromCm, trimNumber } from '@/core/units';
import { CIRCUMFERENCE_KINDS, listMeasurements, MEASUREMENT_LABELS, SIDED_KINDS, type Measurement, type MeasurementKind } from '@/db/repos/body';
import { lengthText, MeasurementSheet, sideLabel } from '@/features/body/MeasurementSheet';
import { CustomKindSheet, CustomReadingSheet } from '@/features/health/CustomMeasurementSheets';
import { listCustomReadings, listMeasurementKinds, restoreMeasurementKind, type CustomReading } from '@/db/repos/health';
import { useMetricColors } from '@/features/health/dashboard';
import { formatDelta, longDate, shortDate } from '@/features/health/format';
import { Note, SourceBadge, SourceNote } from '@/features/health/ui';
import { DetailSplit, InfoSection, PanelCard } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { LineChart } from '@/ui/charts';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Chip, IconButton, Row, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { space, touch } from '@/ui/tokens';

type Side = Measurement['side'];
const SIDES: Side[] = ['left', 'right', 'both'];

export default function MeasurementsScreen() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const lu = usePrefs().unit_length;
  const { desktop } = useBreakpoint();
  const color = useMetricColors().measurements;
  const kinds = useLive(() => listMeasurementKinds(true), [], ['preferences']);
  const live = kinds.filter((k) => !k.archived);
  const archived = kinds.filter((k) => k.archived);
  // A built-in site, or `custom:<id>` for one the user added.
  const [sel, setSel] = useState<string>((CIRCUMFERENCE_KINDS as string[]).includes(params.kind ?? '') || customKindId(params.kind ?? '') ? params.kind! : 'waist');
  const custom = live.find((k) => customKindKey(k.id) === sel) ?? null;
  const kind = (custom ? 'waist' : (CIRCUMFERENCE_KINDS as string[]).includes(sel) ? sel : 'waist') as Exclude<MeasurementKind, 'weight' | 'body_fat'>;
  const [sheet, setSheet] = useState<{ entry: Measurement | null; only?: MeasurementKind } | null>(null);
  const [kindSheet, setKindSheet] = useState<{ kind: CustomMeasurementKind | null } | null>(null);
  const [readingSheet, setReadingSheet] = useState<{ entry: CustomReading | null } | null>(null);
  const rows = useLive(() => listMeasurements(kind, { limit: 500 }), [kind], ['body_measurements']);
  const customRows = useLive(() => (custom ? listCustomReadings(custom.id, { limit: 500 }) : []), [custom?.id], ['body_measurements']);
  const bySide = useMemo(() => {
    const m = new Map<Side, Measurement[]>();
    for (const r of [...rows].reverse()) m.set(r.side, [...(m.get(r.side) ?? []), r]);
    return SIDES.filter((s) => m.has(s)).map((s) => ({ side: s, rows: m.get(s)! }));
  }, [rows]);
  const label = MEASUREMENT_LABELS[kind];

  const chips = [
    ...CIRCUMFERENCE_KINDS.map((k) => <Chip key={k} label={MEASUREMENT_LABELS[k]} selected={!custom && kind === k} onPress={() => setSel(k)} style={{ minHeight: touch.min }} />),
    ...live.map((k) => <Chip key={k.id} label={k.name} selected={custom?.id === k.id} onPress={() => setSel(customKindKey(k.id))} style={{ minHeight: touch.min }} />),
    <Chip key="+add" label="Add your own" icon="add" onPress={() => setKindSheet({ kind: null })} style={{ minHeight: touch.min }} accessibilityLabel="Add your own measurement" />,
  ];

  const main = custom ? (
    <CustomPanels kind={custom} rows={customRows} color={color} onLog={() => setReadingSheet({ entry: null })} onEdit={() => setKindSheet({ kind: custom })} />
  ) : (
    <>
      {bySide.length ? (
        bySide.map(({ side, rows: rs }) => {
          const first = rs[0];
          const last = rs[rs.length - 1];
          const title = `${label}${side !== 'both' ? ` · ${sideLabel(side)}` : SIDED_KINDS.has(kind) ? ' · side not set' : ''}`;
          return (
            <PanelCard key={side} title={title} topic="body_measurements" icon="resize-outline" iconColor={color}>
              <Row justify="space-between" align="flex-end">
                <Text variant="metric" tabular>
                  {lengthText(last.value, lu)}
                </Text>
                {rs.length > 1 && (
                  <Text variant="small" tone="muted" tabular style={{ marginBottom: 4 }}>
                    {formatDelta(fromCm(last.value - first.value, lu), lu)} since {shortDate(first.date)}
                  </Text>
                )}
              </Row>
              <LineChart
                series={[{ points: rs.map((r) => ({ x: parseDay(r.date).getTime(), y: Number(fromCm(r.value, lu).toFixed(2)), label: shortDate(r.date) })), name: sideLabel(side) || label, color }]}
                height={desktop ? 170 : 130}
                formatY={(v) => trimNumber(v, 1)}
                formatX={(x) => shortDate(dayKey(x))}
                emptyText="Add another reading to see a trend"
              />
              <Text variant="caption" tone="faint" tabular>
                {rs.length} reading{rs.length === 1 ? '' : 's'}
              </Text>
              <SourceNote hideManual sources={rs.map((r) => r.source)} />
            </PanelCard>
          );
        })
      ) : (
        <Card padded={false}>
          <EmptyState
            icon="resize-outline"
            title={`No ${label.toLowerCase()} readings`}
            message={SIDED_KINDS.has(kind) ? 'Measure left and right separately at the widest point.' : 'Measure at the same spot each time, relaxed, without pulling the tape tight.'}
            action={`Log ${label.toLowerCase()}`}
            onAction={() => setSheet({ entry: null, only: kind })}
          />
        </Card>
      )}
      <Row gap={space.sm}>
        <Button title={`Log ${label.toLowerCase()}`} variant="secondary" style={{ flex: 1 }} onPress={() => setSheet({ entry: null, only: kind })} />
        <Button title="Log all" icon="add" style={{ flex: 1 }} onPress={() => setSheet({ entry: null })} />
      </Row>
    </>
  );

  const side = custom ? (
    <>
      {customRows.length > 0 && (
        <InfoSection title="History" hint="Tap a reading to edit or delete it.">
          <Group>
            {customRows.map((r) => (
              <ListRow
                key={r.id}
                title={customValueText(custom, r.value, lu)}
                subtitle={[`${longDate(r.date)} · ${formatClock(r.measured_at)}`, r.side !== 'both' ? sideLabel(r.side) : null, r.notes].filter(Boolean).join(' · ')}
                onPress={() => setReadingSheet({ entry: r })}
                accessibilityLabel={`${customValueText(custom, r.value, lu)}, ${longDate(r.date)}${r.side !== 'both' ? `, ${sideLabel(r.side)}` : ''}. Edit`}
              />
            ))}
          </Group>
        </InfoSection>
      )}
      <ArchivedKinds kinds={archived} />
      <Note>Your own measurement. Use the same spot and conditions each time so readings compare.</Note>
    </>
  ) : (
    <>
      {rows.length > 0 && (
        <InfoSection title="History" hint="Tap a reading to edit or delete it.">
          <Group>
            {rows.map((r) => (
              <ListRow
                key={r.id}
                title={lengthText(r.value, lu)}
                subtitle={[`${longDate(r.date)} · ${formatClock(r.measured_at)}`, r.side !== 'both' ? sideLabel(r.side) : null, r.notes].filter(Boolean).join(' · ')}
                right={<SourceBadge hideManual source={r.source} />}
                onPress={() => setSheet({ entry: r })}
                accessibilityLabel={`${lengthText(r.value, lu)}, ${longDate(r.date)}${r.side !== 'both' ? `, ${sideLabel(r.side)}` : ''}, ${sourceDescription(r.source)}. Edit`}
              />
            ))}
          </Group>
        </InfoSection>
      )}
      <ArchivedKinds kinds={archived} />
      <Note>Measure first thing in the morning, before eating, for the most comparable numbers.</Note>
    </>
  );

  return (
    <Screen title="Measurements" subtitle="Tape and your own measurements over time" back width="default" right={<IconButton name="add" label="Log measurements" onPress={() => setSheet({ entry: null })} />}>
      {desktop ? (
        <Row gap={6} wrap>
          {chips}
        </Row>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingRight: space.lg }} style={{ marginHorizontal: -space.lg, paddingLeft: space.lg, flexGrow: 0 }}>
          {chips}
        </ScrollView>
      )}
      <DetailSplit main={main} side={side} />
      <MeasurementSheet visible={!!sheet} entry={sheet?.entry} only={sheet?.only} onClose={() => setSheet(null)} />
      <CustomKindSheet visible={!!kindSheet} kind={kindSheet?.kind} onClose={() => setKindSheet(null)} onSaved={(k) => setSel(customKindKey(k.id))} />
      {readingSheet && <CustomReadingSheet kind={custom} entry={readingSheet.entry} onClose={() => setReadingSheet(null)} />}
    </Screen>
  );
}

/** One panel per side for a custom measurement: latest value, change (from two readings) and chart. */
function CustomPanels({ kind, rows, color, onLog, onEdit }: { kind: CustomMeasurementKind; rows: CustomReading[]; color: string; onLog: () => void; onEdit: () => void }) {
  const lu = usePrefs().unit_length;
  const { desktop } = useBreakpoint();
  const groups = useMemo(() => {
    const m = new Map<Side, CustomReading[]>();
    for (const r of [...rows].reverse()) m.set(r.side, [...(m.get(r.side) ?? []), r]);
    return SIDES.filter((s) => m.has(s)).map((s) => ({ side: s, rows: m.get(s)! }));
  }, [rows]);
  return (
    <>
      {groups.length ? (
        groups.map(({ side, rows: rs }) => {
          const last = rs[rs.length - 1];
          const trend = customTrend(kind, rs, lu);
          const title = `${kind.name}${side !== 'both' ? ` · ${sideLabel(side)}` : kind.sided ? ' · side not set' : ''}`;
          return (
            <PanelCard key={side} title={title} icon="resize-outline" iconColor={color} action="Edit" onAction={onEdit}>
              <Row justify="space-between" align="flex-end">
                <Text variant="metric" tabular>
                  {customValueText(kind, last.value, lu)}
                </Text>
                {trend.change != null && (
                  <Text variant="small" tone="muted" tabular style={{ marginBottom: 4 }}>
                    {customChangeText(kind, trend.change, lu)} since {shortDate(trend.firstDate!)}
                  </Text>
                )}
              </Row>
              <LineChart
                series={[{ points: rs.map((r) => ({ x: parseDay(r.date).getTime(), y: Number(customFromStored(kind, r.value, lu).toFixed(2)), label: shortDate(r.date) })), name: sideLabel(side) || kind.name, color }]}
                height={desktop ? 170 : 130}
                formatY={(v) => trimNumber(v, 1)}
                formatX={(x) => shortDate(dayKey(x))}
                emptyText="Add another reading to see a trend"
              />
              <Text variant="caption" tone="faint" tabular>
                {rs.length} reading{rs.length === 1 ? '' : 's'}
              </Text>
            </PanelCard>
          );
        })
      ) : (
        <Card padded={false}>
          <EmptyState
            icon="resize-outline"
            title={`No ${kind.name.toLowerCase()} readings`}
            message={kind.sided ? 'Measure left and right separately, at the same spot each time.' : 'Measure at the same spot and in the same conditions each time.'}
            action={`Log ${kind.name.toLowerCase()}`}
            onAction={onLog}
          />
        </Card>
      )}
      <Row gap={space.sm}>
        <Button title="Edit measurement" icon="create-outline" variant="secondary" style={{ flex: 1 }} onPress={onEdit} />
        <Button title={`Log ${kind.name.toLowerCase()}`} icon="add" style={{ flex: 1 }} onPress={onLog} />
      </Row>
    </>
  );
}

/** Measurements the user removed: readings kept, one tap to bring each back. */
function ArchivedKinds({ kinds }: { kinds: CustomMeasurementKind[] }) {
  if (!kinds.length) return null;
  return (
    <InfoSection title="Removed" hint="Readings are kept. Restore to see them again.">
      <Group>
        {kinds.map((k) => (
          <ListRow
            key={k.id}
            title={k.name}
            subtitle="Hidden · readings kept"
            right={<Button title="Restore" size="sm" variant="secondary" onPress={() => restoreMeasurementKind(k.id)} accessibilityLabel={`Restore ${k.name}`} />}
          />
        ))}
      </Group>
    </InfoSection>
  );
}
