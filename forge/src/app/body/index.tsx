import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { today } from '@/core/dates';
import { weightSummary } from '@/core/health/weight';
import { fromCm, fromKg, trimNumber } from '@/core/units';
import { BODY_FAT_METHOD_LABELS, CIRCUMFERENCE_KINDS, latestByKind, listPhotos, MEASUREMENT_LABELS, weighIns, type BodyFatMethod } from '@/db/repos/body';
import { lengthText, sideLabel } from '@/features/body/MeasurementSheet';
import { resolvePhotoUri } from '@/features/body/photoStore';
import { WeightSheet } from '@/features/body/WeightSheet';
import { formatDelta, formatKg, shortDate } from '@/features/health/format';
import { Note } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { Sparkline } from '@/ui/charts';
import { EmptyState, Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { Button, Card, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

const TABLES = ['body_measurements', 'progress_photos'];

export default function BodyScreen() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const lu = prefs.unit_length;
  const t = today();
  const [sheet, setSheet] = useState<'weight' | 'body_fat' | null>(null);
  const data = useLive(
    () => {
      const w = weighIns(undefined, t);
      return { summary: weightSummary(w, t), latest: latestByKind(), photos: listPhotos().slice(0, 4) };
    },
    [t],
    TABLES,
  );
  const s = data.summary;
  const bf = data.latest.find((l) => l.kind === 'body_fat');
  const circ = data.latest.filter((l) => (CIRCUMFERENCE_KINDS as string[]).includes(l.kind));
  const spark = s.points.slice(-30).map((p) => p.trend);
  const d7 = s.avg7Kg != null && s.prevAvg7Kg != null ? s.avg7Kg - s.prevAvg7Kg : null;

  return (
    <Screen title="Body" back>
      <Card onPress={() => router.push('/body/weight')} accessibilityLabel={`Weight ${formatKg(s.latestKg, u)}, trend ${formatKg(s.trendKg, u)}. Open weight details.`} style={{ gap: space.md }}>
        <Row justify="space-between" align="flex-start">
          <View style={{ gap: 2 }}>
            <Text variant="overline" tone="muted">
              Weight{s.latestDate ? ` · ${shortDate(s.latestDate)}` : ''}
            </Text>
            <Text variant="metricLarge">{s.latestKg == null ? '—' : trimNumber(fromKg(s.latestKg, u), 1)}</Text>
            <Text variant="small" tone="muted" tabular>
              {u}
              {s.trendKg != null ? ` · trend ${formatKg(s.trendKg, u)} (estimate)` : ''}
            </Text>
          </View>
          <Sparkline values={spark} width={120} height={48} />
        </Row>
        <Row gap={space.sm}>
          <StatTile label="7-day average" value={formatKg(s.avg7Kg, u)} sub={d7 == null ? 'vs previous week —' : `${formatDelta(fromKg(d7, u), u)} vs previous week`} />
          <StatTile
            label="Rate of change"
            value={s.rateKgPerWeek == null ? '—' : formatDelta(fromKg(s.rateKgPerWeek, u), `${u}/wk`)}
            sub={s.rateKgPerWeek == null ? 'Needs 7+ days of weigh-ins' : 'Trend, last 2 weeks'}
          />
        </Row>
        <Button title="Log weight" icon="add" onPress={() => setSheet('weight')} />
      </Card>

      <Section title="Body fat">
        <Card style={{ gap: space.sm }}>
          <Row justify="space-between">
            <View style={{ gap: 2, flex: 1 }}>
              <Text variant="metric">{bf ? `${trimNumber(bf.latest.value, 1)}%` : '—'}</Text>
              <Text variant="small" tone="muted" tabular>
                {bf
                  ? [
                      shortDate(bf.latest.date),
                      bf.latest.method ? (BODY_FAT_METHOD_LABELS[bf.latest.method as BodyFatMethod] ?? bf.latest.method) : null,
                      bf.previous ? `${formatDelta(bf.latest.value - bf.previous.value, '%')} since ${shortDate(bf.previous.date)}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'No readings yet'}
              </Text>
            </View>
            <Button title="Log" icon="add" variant="secondary" onPress={() => setSheet('body_fat')} />
          </Row>
        </Card>
      </Section>

      <Section title="Measurements" action="All" onAction={() => router.push('/body/measurements')}>
        {circ.length ? (
          <Group>
            {circ.map((l) => (
              <ListRow
                key={`${l.kind}:${l.side}`}
                title={`${MEASUREMENT_LABELS[l.kind]}${l.side !== 'both' ? ` · ${sideLabel(l.side)}` : ''}`}
                subtitle={l.previous ? `${formatDelta(fromCm(l.latest.value - l.previous.value, lu), lu)} since ${shortDate(l.previous.date)}` : shortDate(l.latest.date)}
                value={lengthText(l.latest.value, lu)}
                onPress={() => router.push({ pathname: '/body/measurements', params: { kind: l.kind } })}
              />
            ))}
          </Group>
        ) : (
          <EmptyState
            icon="resize-outline"
            title="No measurements yet"
            message="Waist, hips, arms and more — tape measurements show changes the scale can miss."
            action="Add measurements"
            onAction={() => router.push('/body/measurements')}
          />
        )}
      </Section>

      <Section title="Progress photos" action="Open" onAction={() => router.push('/body/photos')}>
        <Pressable onPress={() => router.push('/body/photos')} accessibilityRole="button" accessibilityLabel={`Progress photos, ${data.photos.length ? 'recent photos' : 'none yet'}. Open photos.`}>
          {data.photos.length ? (
            <Row gap={space.sm}>
              {data.photos.map((p) => (
                <Image
                  key={p.id}
                  source={{ uri: resolvePhotoUri(p.uri) }}
                  contentFit="cover"
                  style={{ flex: 1, aspectRatio: 3 / 4, borderRadius: radius.md, backgroundColor: c.surface2 }}
                  accessibilityIgnoresInvertColors
                />
              ))}
            </Row>
          ) : (
            <Card>
              <Text variant="small" tone="muted">
                Take photos in the same light and pose to compare over time.
              </Text>
            </Card>
          )}
        </Pressable>
        <Note icon="lock-closed-outline">Photos stay on this device. They aren’t added to your camera roll or uploaded anywhere.</Note>
      </Section>

      <WeightSheet visible={!!sheet} kind={sheet ?? 'weight'} onClose={() => setSheet(null)} />
    </Screen>
  );
}
