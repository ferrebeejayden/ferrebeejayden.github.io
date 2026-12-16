import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { formatDay } from '@/core/dates';
import { IMPORT_KIND_LABELS, parseHealthCsv } from '@/core/health/importCsv';
import type { LengthUnit, WeightUnit } from '@/core/units';
import { applyHealthImport, previewHealthImport, type HealthImportResult } from '@/db/repos/health';
import { AppleExportCard } from '@/features/health/AppleExportImport';
import { useMetricColors } from '@/features/health/dashboard';
import { Note } from '@/features/health/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { pickTextFile } from '@/services/files';
import { Segmented, toast } from '@/ui/inputs';
import { IconTile } from '@/ui/components';
import { Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const EXAMPLES = ['Date, Weight (kg), Body fat (%)', 'Date, Steps, Active energy, Resting heart rate, HRV', 'Date, Sleep (hours), Waist (cm)', 'Forge’s own body export (Date, Time, Measurement, Value, Unit…)'];

export default function HealthImportScreen() {
  const color = useMetricColors().import;
  const prefs = usePrefs();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(prefs.unit_weight);
  const [lengthUnit, setLengthUnit] = useState<LengthUnit>(prefs.unit_length);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<HealthImportResult | null>(null);

  const parsed = useMemo(() => (file ? parseHealthCsv(file.text, { weightUnit, lengthUnit }) : null), [file, weightUnit, lengthUnit]);
  const ok = parsed && !('error' in parsed) ? parsed : null;
  // Re-computed after an import so the counts show everything as already present.
  const preview = useMemo(() => (ok ? previewHealthImport(ok.readings) : null), [ok, done]);
  const needsWeight = !!ok?.columns.some((c) => c.kind === 'weight') || ok?.layout === 'long';
  const needsLength = !!ok?.columns.some((c) => c.kind !== 'weight' && c.kind !== 'body_fat' && (c.unit === 'cm' || c.unit === 'in'));

  const choose = async () => {
    try {
      const f = await pickTextFile(['text/csv', 'text/comma-separated-values', 'text/plain', 'text/tab-separated-values', '*/*']);
      if (!f) return;
      setFile(f);
      setDone(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not read that file');
    }
  };
  const run = () => {
    if (!ok) return;
    setBusy(true);
    try {
      const r = applyHealthImport(ok.readings);
      setDone(r);
      haptic('success');
      toast(`Imported · ${r.added} new, ${r.updated} updated`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Import health data" subtitle="Weight, steps, sleep and more from a file" back>
      <AppleExportCard />
      <Card style={{ gap: space.sm }}>
        <Row gap={space.md}>
          <IconTile icon="document-text-outline" color={color} size={40} iconSize={20} />
          <Text variant="h3" style={{ flex: 1 }}>
            From a CSV file
          </Text>
        </Row>
        <Text variant="small" tone="muted">
          Works offline, with no account. Use an export from a smart scale, step tracker, sleep app or a spreadsheet. The first row must name the columns, for example:
        </Text>
        {EXAMPLES.map((e) => (
          <Row key={e} gap={space.sm} align="flex-start">
            <Text variant="small" tone="muted">
              •
            </Text>
            <Text variant="small" tone="muted" style={{ flex: 1 }}>
              {e}
            </Text>
          </Row>
        ))}
        <Text variant="caption" tone="faint">
          Dates like 2026-03-31, 31.03.2026 or 3/31/2026 (month first). Values with a comma decimal (80,5) work in semicolon-separated files.
        </Text>
        <Button title={file ? 'Choose another file' : 'Choose CSV file'} icon="document-outline" onPress={choose} />
      </Card>

      {parsed && 'error' in parsed && (
        <Card style={{ gap: space.xs }}>
          <Text variant="bodyStrong" tone="danger">
            Couldn’t read {file?.name}
          </Text>
          <Text variant="small" tone="muted">
            {parsed.error}
          </Text>
        </Card>
      )}

      {ok && preview && (
        <Section title="Preview" hint={`${file?.name} · ${ok.readings.length} reading${ok.readings.length === 1 ? '' : 's'}${preview.from ? ` · ${formatDay(preview.from)} – ${formatDay(preview.to!)}` : ''}`}>
          {(needsWeight || needsLength) && (
            <Card style={{ gap: space.sm }}>
              <Text variant="smallStrong" tone="muted">
                Columns without a unit are read as
              </Text>
              {needsWeight && (
                <Segmented
                  options={[
                    { value: 'kg', label: 'Kilograms' },
                    { value: 'lb', label: 'Pounds' },
                  ]}
                  value={weightUnit}
                  onChange={setWeightUnit}
                />
              )}
              {needsLength && (
                <Segmented
                  options={[
                    { value: 'cm', label: 'Centimetres' },
                    { value: 'in', label: 'Inches' },
                  ]}
                  value={lengthUnit}
                  onChange={setLengthUnit}
                />
              )}
            </Card>
          )}
          <Group>
            {preview.kinds.map((k) => (
              <ListRow
                key={k.kind}
                title={IMPORT_KIND_LABELS[k.kind]}
                subtitle={k.skip ? `${k.skip} already in Forge or deleted — skipped` : undefined}
                value={`${k.add} to add`}
                accessibilityLabel={`${IMPORT_KIND_LABELS[k.kind]}: ${k.add} to add, ${k.skip} skipped`}
              />
            ))}
            {!preview.kinds.length && <ListRow title="Nothing to import" subtitle="No readings with a date and a plausible value were found." />}
          </Group>
          {ok.columns.length > 0 && (
            <Text variant="caption" tone="faint">
              Columns used: {ok.columns.map((c) => `“${c.header}” → ${IMPORT_KIND_LABELS[c.kind]}${c.unit ? ` (${c.unit})` : ''}`).join(', ')}
            </Text>
          )}
          {[...ok.warnings, ...(ok.skippedRows ? [`${ok.skippedRows} row${ok.skippedRows === 1 ? '' : 's'} without a usable date or value were skipped.`] : [])].map((w) => (
            <Text key={w} variant="small" tone="warning">
              {w}
            </Text>
          ))}
          {done ? (
            <Card style={{ gap: space.sm }}>
              <Row gap={space.sm}>
                <Badge label="File import" tone="muted" />
                <Text variant="bodyStrong" style={{ flex: 1 }}>
                  Done — {done.added} added, {done.updated} updated, {done.skipped} skipped
                </Text>
              </Row>
              <Row gap={space.sm} wrap>
                <Button title="Body" variant="secondary" style={{ flexGrow: 1 }} onPress={() => router.push('/body')} />
                <Button title="Sleep" variant="secondary" style={{ flexGrow: 1 }} onPress={() => router.push('/health/sleep')} />
                <Button title="Activity" variant="secondary" style={{ flexGrow: 1 }} onPress={() => router.push('/health/activity')} />
              </Row>
            </Card>
          ) : (
            <Button title={preview.add ? `Import ${preview.add} reading${preview.add === 1 ? '' : 's'}` : 'Nothing new to import'} icon="download-outline" disabled={!preview.add || busy} loading={busy} onPress={run} />
          )}
        </Section>
      )}

      <View style={{ gap: space.sm }}>
        <Note>
          Values from a CSV file are labelled “File import”, and values from an Apple Health export “Apple Health”, everywhere they appear. Importing the same file again doesn’t create duplicates, readings already in
          Forge are skipped, and anything you delete stays deleted.
        </Note>
        <Note>When a day has both a manual value and an imported one, the source priority on Steps &amp; activity decides which is used. Manual entries win by default.</Note>
        <Note icon="lock-closed-outline">The file is read on this device only; nothing is uploaded.</Note>
      </View>
    </Screen>
  );
}
