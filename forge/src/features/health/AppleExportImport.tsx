/**
 * Import screen card for an Apple Health export file (HH-16). Web only: browsers can't read
 * Apple Health directly, but they can read the export the Health app makes. On iPhone the app
 * syncs with Apple Health instead, so this card points there.
 */
import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import { dayKey, MONTHS_SHORT, parseDay, type DayKey } from '@/core/dates';
import { dayRange, readAppleExport, type AppleExportData } from '@/core/health/appleExport';
import { appleHealthEntryCount, applyAppleExport, previewAppleExport, type AppleImportResult, type AppleImportSection } from '@/db/repos/health';
import { useMetricColors } from '@/features/health/dashboard';
import { pickAppleExport } from '@/features/health/appleExportPicker';
import { Note } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { removeImportedData } from '@/services/health/sync';
import { IconTile } from '@/ui/components';
import { confirm, SwitchRow, toast } from '@/ui/inputs';
import { Group, ListRow, Section } from '@/ui/layout';
import { Button, Card, ProgressBar, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['activity_days', 'sleep_records', 'body_measurements', 'cardio_sessions'];

/** "Dec 14, 2026", "Mar 2, 2019 – Dec 14, 2026" or "Dec 1 – 14, 2026": exports often span years. */
function rangeText(from: DayKey, to: DayKey): string {
  const a = parseDay(from);
  const b = parseDay(to);
  const md = (d: Date) => `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
  if (from === to) return `${md(b)}, ${b.getFullYear()}`;
  if (a.getFullYear() !== b.getFullYear()) return `${md(a)}, ${a.getFullYear()} – ${md(b)}, ${b.getFullYear()}`;
  return a.getMonth() === b.getMonth() ? `${md(a)} – ${b.getDate()}, ${b.getFullYear()}` : `${md(a)} – ${md(b)}, ${b.getFullYear()}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function sizeText(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

export function AppleExportCard() {
  if (Platform.OS === 'ios') return <OnIphone />;
  if (Platform.OS !== 'web') return null;
  return <WebAppleExport />;
}

function OnIphone() {
  const color = useMetricColors().import;
  return (
    <Card style={{ gap: space.sm }}>
      <Row gap={space.md}>
        <IconTile icon="heart-outline" color={color} size={40} iconSize={20} />
        <Text variant="h3" style={{ flex: 1 }}>
          Apple Health
        </Text>
      </Row>
      <Text variant="small" tone="muted">
        On iPhone, Forge can read Apple Health directly and keep it up to date, so there’s no need to import an export file.
      </Text>
      <Button title="Health connections" icon="link-outline" variant="secondary" onPress={() => router.push('/health/connections')} />
    </Card>
  );
}

type Phase = { kind: 'idle' } | { kind: 'reading'; progress: number } | { kind: 'error'; message: string } | { kind: 'ready'; data: AppleExportData } | { kind: 'done'; data: AppleExportData; result: AppleImportResult };

function WebAppleExport() {
  const color = useMetricColors().import;
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [workouts, setWorkouts] = useState(true);
  const [busy, setBusy] = useState(false);
  const cancel = useRef<{ aborted: boolean } | null>(null);
  const existing = useLive(() => appleHealthEntryCount(), [], TABLES);

  const choose = async () => {
    let picked: Awaited<ReturnType<typeof pickAppleExport>>;
    try {
      picked = await pickAppleExport();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not open that file');
      return;
    }
    if (!picked) return;
    setFile({ name: picked.name, size: picked.size });
    const signal = { aborted: false };
    cancel.current = signal;
    setPhase({ kind: 'reading', progress: 0 });
    try {
      const data = await readAppleExport(picked.file, { signal, onProgress: (p) => !signal.aborted && setPhase({ kind: 'reading', progress: p }) });
      if (!signal.aborted) setPhase({ kind: 'ready', data });
    } catch (e) {
      if (signal.aborted) return;
      setPhase({ kind: 'error', message: e instanceof Error ? e.message : 'The file couldn’t be read.' });
    }
  };

  const stop = () => {
    if (cancel.current) cancel.current.aborted = true;
    setPhase({ kind: 'idle' });
    setFile(null);
  };

  const removeAll = async () => {
    const ok = await confirm({
      title: 'Remove Apple Health data?',
      message: `Deletes the ${plural(existing, 'entry', 'entries')} labelled Apple Health: steps, resting heart rate, weigh-ins, sleep and workouts. Entries you made in Forge are kept. You can import the file again later.`,
      confirm: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    const n = removeImportedData('apple_health');
    toast(`Removed ${plural(n, 'entry', 'entries')}`);
    if (phase.kind === 'done') setPhase({ kind: 'ready', data: phase.data });
  };

  return (
    <>
      <Card style={{ gap: space.sm }}>
        <Row gap={space.md}>
          <IconTile icon="heart-outline" color={color} size={40} iconSize={20} />
          <Text variant="h3" style={{ flex: 1 }}>
            From an Apple Health export
          </Text>
        </Row>
        <Text variant="small" tone="muted">
          In Health on your iPhone, tap your picture, then Export All Health Data. Move the export.zip to this device and choose it here.
        </Text>
        <Text variant="small" tone="muted">
          Adds steps, resting heart rate, weigh-ins, sleep and workouts. A one-time copy, not a live sync: import a newer export to add more. Nothing is added twice.
        </Text>
        {phase.kind === 'reading' ? (
          <View style={{ gap: space.sm }}>
            <Text variant="small" tabular accessibilityLiveRegion="polite">
              Reading {file?.name} · {Math.round(phase.progress * 100)}%
            </Text>
            <ProgressBar value={phase.progress} color={color} />
            <Button title="Cancel" variant="secondary" icon="close" onPress={stop} />
          </View>
        ) : (
          <Button title={file ? 'Choose another file' : 'Choose export.zip'} icon="document-outline" onPress={choose} />
        )}
        <Text variant="caption" tone="faint">
          Large exports take a few minutes; keep this tab open. The export.xml inside the zip works too.
        </Text>
      </Card>

      {phase.kind === 'error' && (
        <Card style={{ gap: space.xs }}>
          <Text variant="bodyStrong" tone="danger">
            Couldn’t read {file?.name ?? 'the file'}
          </Text>
          <Text variant="small" tone="muted">
            {phase.message}
          </Text>
        </Card>
      )}

      {(phase.kind === 'ready' || phase.kind === 'done') && file && (
        <Preview
          key={file.name}
          file={file}
          data={phase.data}
          workouts={workouts}
          setWorkouts={setWorkouts}
          result={phase.kind === 'done' ? phase.result : null}
          busy={busy}
          onImport={() => {
            setBusy(true);
            try {
              const result = applyAppleExport(phase.data, { workouts });
              haptic('success');
              toast(`Imported · ${result.added} new, ${result.updated} updated`);
              setPhase({ kind: 'done', data: phase.data, result });
            } catch (e) {
              toast(e instanceof Error ? e.message : 'Import failed');
            } finally {
              setBusy(false);
            }
          }}
        />
      )}

      {existing > 0 && phase.kind !== 'reading' && (
        <Group>
          <ListRow title="Remove Apple Health data" subtitle={`${plural(existing, 'entry', 'entries')} labelled Apple Health`} icon="trash-outline" destructive onPress={removeAll} />
        </Group>
      )}
    </>
  );
}

const SECTIONS: { key: AppleImportSection; title: string; unit: [string, string] }[] = [
  { key: 'steps', title: 'Daily steps', unit: ['day', 'days'] },
  { key: 'restingHr', title: 'Resting heart rate', unit: ['day', 'days'] },
  { key: 'weight', title: 'Weigh-ins', unit: ['weigh-in', 'weigh-ins'] },
  { key: 'sleep', title: 'Sleep', unit: ['night or nap', 'nights and naps'] },
  { key: 'workouts', title: 'Workouts', unit: ['workout', 'workouts'] },
];

function daysOf(data: AppleExportData, key: AppleImportSection): DayKey[] {
  switch (key) {
    case 'steps':
      return data.steps.map((d) => d.date);
    case 'restingHr':
      return data.restingHr.map((d) => d.date);
    case 'weight':
      return data.weights.map((w) => dayKey(w.at));
    case 'sleep':
      return data.sleep.map((s) => dayKey(s.end));
    case 'workouts':
      return data.workouts.map((w) => dayKey(w.start));
  }
}

function Preview({
  file,
  data,
  workouts,
  setWorkouts,
  result,
  busy,
  onImport,
}: {
  file: { name: string; size: number };
  data: AppleExportData;
  workouts: boolean;
  setWorkouts: (v: boolean) => void;
  result: AppleImportResult | null;
  busy: boolean;
  onImport: () => void;
}) {
  // A dry run: the import inside a transaction that is rolled back, so the counts are exact.
  const preview = useMemo(() => previewAppleExport(data, { workouts }), [data, workouts, result]);
  const total = preview.added + preview.updated;
  const s = data.skipped;
  const skipped = [
    s.strength ? `${plural(s.strength, 'strength workout')} (log those in Forge)` : null,
    s.fromForge ? `${plural(s.fromForge, 'entry', 'entries')} Forge’s iPhone app wrote` : null,
    s.unreadable ? `${plural(s.unreadable, 'unreadable reading')} (missing date, unknown unit or implausible value)` : null,
  ].filter((x): x is string => !!x);

  return (
    <Section title="What’s in the export" hint={`${file.name} · ${sizeText(file.size)}`}>
      <Group>
        {SECTIONS.map(({ key, title, unit }) => {
          const days = daysOf(data, key);
          const range = dayRange(days);
          const c = preview.sections[key];
          const off = key === 'workouts' && !workouts;
          const counts = off
            ? 'Not imported'
            : [c.added ? `${c.added.toLocaleString()} new` : null, c.updated ? `${c.updated.toLocaleString()} updated` : null, c.skipped ? `${c.skipped.toLocaleString()} already in Forge or deleted` : null]
                .filter(Boolean)
                .join(' · ');
          return (
            <ListRow
              key={key}
              title={title}
              subtitle={days.length ? `${plural(days.length, unit[0], unit[1])}${range ? ` · ${rangeText(range.from, range.to)}` : ''}\n${counts || 'Nothing new'}` : 'None in this file'}
              subtitleLines={4}
              accessibilityLabel={`${title}: ${plural(days.length, unit[0], unit[1])} in the file. ${counts || 'Nothing to import'}`}
            />
          );
        })}
      </Group>
      <Group>
        <SwitchRow label="Include workouts" hint="As cardio sessions. Yoga and stretching go to Mobility. Strength workouts are skipped." value={workouts} onChange={setWorkouts} />
      </Group>
      {skipped.length > 0 && (
        <Text variant="small" tone="muted">
          Skipped: {skipped.join('; ')}.
        </Text>
      )}
      <Note>
        Steps are approximate: the export lists each device’s counts separately, so for each day Forge uses the highest total from a single device (for example your phone or your watch). It can differ a little from what
        Apple Health shows.
      </Note>
      {result ? (
        <Card style={{ gap: space.sm }}>
          <Text variant="bodyStrong">
            Done: {result.added.toLocaleString()} added, {result.updated.toLocaleString()} updated, {result.skipped.toLocaleString()} skipped
          </Text>
          <Row gap={space.sm} wrap>
            <Button title="Activity" variant="secondary" style={{ flexGrow: 1 }} onPress={() => router.push('/health/activity')} />
            <Button title="Sleep" variant="secondary" style={{ flexGrow: 1 }} onPress={() => router.push('/health/sleep')} />
            <Button title="Weight" variant="secondary" style={{ flexGrow: 1 }} onPress={() => router.push('/body/weight')} />
            <Button title="Cardio" variant="secondary" style={{ flexGrow: 1 }} onPress={() => router.push('/health/cardio')} />
          </Row>
        </Card>
      ) : (
        <Button title={total ? `Import ${plural(total, 'entry', 'entries')}` : 'Nothing new to import'} icon="download-outline" disabled={!total || busy} loading={busy} onPress={onImport} />
      )}
    </Section>
  );
}
