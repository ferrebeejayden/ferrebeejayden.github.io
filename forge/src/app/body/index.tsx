import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { today } from '@/core/dates';
import { weightSummary } from '@/core/health/weight';
import { fromCm, fromKg, trimNumber } from '@/core/units';
import { BODY_FAT_METHOD_LABELS, CIRCUMFERENCE_KINDS, dailyWeighIns, latestByKind, listPhotos, MEASUREMENT_LABELS, type BodyFatMethod } from '@/db/repos/body';
import { lengthText, sideLabel } from '@/features/body/MeasurementSheet';
import { PhotoImage } from '@/features/body/PhotoImage';
import { migrateLegacyPhotos } from '@/features/body/photoStore';
import { WeightSheet } from '@/features/body/WeightSheet';
import { MetricHero, useMetricColors } from '@/features/health/dashboard';
import { formatDelta, formatKg, shortDate } from '@/features/health/format';
import { Note, SourceBadge } from '@/features/health/ui';
import { DetailSplit, FactRow, InfoSection, PanelCard, TileRow } from '@/features/settings/ui';
import { sourceDescription, sourceLabel } from '@/core/health/source';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { Sparkline } from '@/ui/charts';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const TABLES = ['body_measurements', 'progress_photos', 'preferences'];

export default function BodyScreen() {
  const { c } = useTheme();
  const colors = useMetricColors();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const lu = prefs.unit_length;
  const t = today();
  const [sheet, setSheet] = useState<'weight' | 'body_fat' | null>(null);
  const data = useLive(
    () => {
      const daily = dailyWeighIns(undefined, t);
      const w = daily.map((x) => ({ date: x.date, kg: x.kg }));
      return { summary: weightSummary(w, t), latest: latestByKind(), photos: listPhotos().slice(0, 4), weightSource: daily.length ? daily[daily.length - 1].source : null };
    },
    [t],
    TABLES,
  );
  const s = data.summary;
  const bf = data.latest.find((l) => l.kind === 'body_fat');
  const circ = data.latest.filter((l) => (CIRCUMFERENCE_KINDS as string[]).includes(l.kind));
  const spark = s.points.slice(-30).map((p) => p.trend);
  const d7 = s.avg7Kg != null && s.prevAvg7Kg != null ? s.avg7Kg - s.prevAvg7Kg : null;

  useEffect(() => {
    void migrateLegacyPhotos();
  }, []);

  const weightHero = (
    <MetricHero
      key="weight"
      metric="weight"
      label={`Weight${s.latestDate ? ` · ${shortDate(s.latestDate)}` : ''}`}
      value={s.latestKg == null ? null : trimNumber(fromKg(s.latestKg, u), 1)}
      unit={u}
      caption={s.latestKg == null ? 'No weigh-ins yet. Log a few mornings a week and the trend does the rest.' : s.trendKg != null ? `Trend ${formatKg(s.trendKg, u)} (est.)` : undefined}
      topic="weight_trend"
      badge={data.weightSource ? <SourceBadge source={data.weightSource} /> : undefined}
      accessibilityLabel={`Weight ${formatKg(s.latestKg, u)}${data.weightSource ? `, ${sourceDescription(data.weightSource)}` : ''}, trend ${formatKg(s.trendKg, u)} (estimate).`}
      aside={spark.length > 1 ? <Sparkline values={spark} width={120} height={48} color={colors.weight} /> : undefined}
    >
      {s.latestKg != null && (
        <FactRow
          items={[
            { label: d7 == null ? '7-day average' : `7-day average · ${formatDelta(fromKg(d7, u), u)} vs previous week`, value: formatKg(s.avg7Kg, u) },
            {
              label: s.rateKgPerWeek == null ? 'Rate of change · needs 7+ days of weigh-ins' : 'Rate of change · trend, last 2 weeks',
              value: s.rateKgPerWeek == null ? '—' : formatDelta(fromKg(s.rateKgPerWeek, u), `${u}/wk`),
            },
          ]}
        />
      )}
      <Row gap={space.sm} wrap>
        <Button title="Log weight" icon="add" onPress={() => setSheet('weight')} style={{ flexGrow: 1 }} />
        <Button title="Weight details" icon="stats-chart-outline" variant="secondary" onPress={() => router.push('/body/weight')} style={{ flexGrow: 1 }} />
      </Row>
    </MetricHero>
  );

  const bodyFat = (
    <PanelCard key="bf" title="Body fat" icon="body-outline" iconColor={colors.bodyFat}>
      <Row justify="space-between" gap={space.md}>
        <View style={{ gap: 2, flex: 1 }}>
          {bf ? (
            <Text variant="metric" tabular>
              {trimNumber(bf.latest.value, 1)}%
            </Text>
          ) : (
            <Text variant="h3" tone="muted">
              Not logged
            </Text>
          )}
          <Text variant="small" tone="muted" tabular>
            {bf
              ? [
                  shortDate(bf.latest.date),
                  bf.latest.method ? (BODY_FAT_METHOD_LABELS[bf.latest.method as BodyFatMethod] ?? bf.latest.method) : null,
                  sourceLabel(bf.latest.source),
                  bf.previous ? `${formatDelta(bf.latest.value - bf.previous.value, '%')} since ${shortDate(bf.previous.date)}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'From a smart scale, calipers or a scan'}
          </Text>
        </View>
        <Button title="Log" icon="add" variant="secondary" onPress={() => setSheet('body_fat')} accessibilityLabel="Log body fat" />
      </Row>
    </PanelCard>
  );

  const measurements = (
    <InfoSection key="m" title="Measurements" topic="body_measurements" action={circ.length ? 'All' : undefined} onAction={() => router.push('/body/measurements')}>
      {circ.length ? (
        <Group>
          {circ.map((l) => (
            <ListRow
              key={`${l.kind}:${l.side}`}
              title={`${MEASUREMENT_LABELS[l.kind]}${l.side !== 'both' ? ` · ${sideLabel(l.side)}` : ''}`}
              subtitle={l.previous ? `${formatDelta(fromCm(l.latest.value - l.previous.value, lu), lu)} since ${shortDate(l.previous.date)}` : shortDate(l.latest.date)}
              value={lengthText(l.latest.value, lu)}
              right={<SourceBadge source={l.latest.source} />}
              onPress={() => router.push({ pathname: '/body/measurements', params: { kind: l.kind } })}
              accessibilityLabel={`${MEASUREMENT_LABELS[l.kind]}${l.side !== 'both' ? ` ${sideLabel(l.side)}` : ''}, ${lengthText(l.latest.value, lu)}, ${sourceDescription(l.latest.source)}`}
            />
          ))}
        </Group>
      ) : (
        <Card padded={false}>
          <EmptyState
            compact
            icon="resize-outline"
            title="No measurements yet"
            message="Waist, hips, arms and more. Tape measurements show changes the scale can miss."
            action="Add measurements"
            onAction={() => router.push('/body/measurements')}
          />
        </Card>
      )}
    </InfoSection>
  );

  const photos = (
    <InfoSection key="p" title="Progress photos" action="Open" onAction={() => router.push('/body/photos')}>
      {data.photos.length ? (
        <Pressable onPress={() => router.push('/body/photos')} accessibilityRole="button" accessibilityLabel="Progress photos, recent photos. Open photos.">
          <Row gap={space.sm}>
            {data.photos.map((p) => (
              <View key={p.id} style={{ flex: 1 }}>
                <PhotoImage uri={p.uri} />
              </View>
            ))}
          </Row>
        </Pressable>
      ) : (
        <Card padded={false}>
          <EmptyState compact icon="camera-outline" title="No photos yet" message="Take photos in the same light and pose to compare over time." action="Add photos" onAction={() => router.push('/body/photos')} />
        </Card>
      )}
      <Note icon="lock-closed-outline">Photos stay on this device. They aren’t added to your photo library, uploaded or synced, and go in a backup only if you turn on “Include progress photos”.</Note>
    </InfoSection>
  );

  const more = (
    <Group key="more">
      <TileRow title="Import from a file" subtitle="Weight, body fat and tape measurements from a CSV" icon="document-outline" color={colors.import} onPress={() => router.push('/health/import')} />
      <TileRow title="Goal weight" subtitle="Change your goal and targets" icon="flag-outline" color={c.accent} onPress={() => router.push('/settings/goals')} />
    </Group>
  );

  return (
    <Screen title="Body" subtitle="Weight, body fat, measurements and photos" back width="default">
      <DetailSplit
        main={
          <>
            {weightHero}
            {measurements}
          </>
        }
        side={
          <>
            {bodyFat}
            {photos}
            {more}
          </>
        }
      />
      <WeightSheet visible={!!sheet} kind={sheet ?? 'weight'} onClose={() => setSheet(null)} />
    </Screen>
  );
}
