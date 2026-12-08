/**
 * Compare two days of progress photos for one view: side by side, or one over the other with
 * a slider. Choose the days, swap them, and see the weight and tape measurements you logged
 * around each day. Nothing is estimated from the photos (no body fat, muscle or health).
 */
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { PanResponder, ScrollView, View } from 'react-native';

import { formatDay, type DayKey } from '@/core/dates';
import { fromCm, fromKg, trimNumber } from '@/core/units';
import { listPhotos, type PhotoPose } from '@/db/repos/body';
import { comparableViews, compareStats, datesWithView, groupSessions, pickPair, stepSlider, swapPair, type ComparePair } from '@/features/body/photoCompare';
import { measureLabel, tapeNear, weightNear, weightText } from '@/features/body/photoData';
import { PhotoImage } from '@/features/body/PhotoImage';
import { formatDelta, shortDate } from '@/features/health/format';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { Segmented } from '@/ui/inputs';
import { EmptyState, Screen } from '@/ui/layout';
import { Card, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

const VIEW_LABELS: Record<PhotoPose, string> = { front: 'Front', side: 'Side', back: 'Back', other: 'Other' };

export default function PhotoCompareScreen() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const params = useLocalSearchParams<{ view?: string }>();
  const all = useLive(() => listPhotos(), [], ['progress_photos']);
  const sessions = groupSessions(all);
  const views = comparableViews(sessions);
  const [view, setView] = useState<PhotoPose>(() => (views.includes(params.view as PhotoPose) ? (params.view as PhotoPose) : (views[0] ?? 'front')));
  const [want, setWant] = useState<Partial<ComparePair>>({});
  const [swapped, setSwapped] = useState(false);
  const [mode, setMode] = useState<'side' | 'slider'>('side');
  const v = views.includes(view) ? view : (views[0] ?? 'front');
  const pair = pickPair(sessions, v, want);

  if (!pair)
    return (
      <Screen back title="Compare photos">
        <Card padded={false}>
          <EmptyState icon="git-compare-outline" title="Nothing to compare yet" message="Take the same view on two different days, then compare them here." />
        </Card>
      </Screen>
    );

  const shown = swapped ? swapPair(pair) : pair;
  const photoOn = (d: DayKey) => sessions.find((s) => s.date === d)?.views[v] ?? null;
  const left = photoOn(shown.before);
  const right = photoOn(shown.after);
  const dates = datesWithView(sessions, v);
  const wBefore = weightNear(pair.before);
  const wAfter = weightNear(pair.after);
  const stats = compareStats(pair, { before: wBefore?.kg ?? null, after: wAfter?.kg ?? null }, tapeNear);
  const u = prefs.unit_weight;
  const lu = prefs.unit_length;
  const label = (d: DayKey) => (d === pair.before ? 'Before' : 'After');

  const picker = (which: 'before' | 'after') => (
    <Stack gap={4}>
      <Text variant="smallStrong" tone="muted">
        {which === 'before' ? 'Before' : 'After'}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs, paddingVertical: 4 }} accessibilityLabel={`${which === 'before' ? 'Before' : 'After'} day`}>
        {dates.map((d) => (
          <Chip key={d} label={shortDate(d)} selected={pair[which] === d} onPress={() => setWant({ ...pair, [which]: d })} accessibilityLabel={`${which === 'before' ? 'Before' : 'After'}: ${formatDay(d, 'long')}`} />
        ))}
      </ScrollView>
    </Stack>
  );

  return (
    <Screen back title="Compare photos" subtitle="Private, on this device only" width="default">
      {views.length > 1 && (
        <Row gap={space.xs} wrap>
          {views.map((x) => (
            <Chip key={x} label={VIEW_LABELS[x]} selected={v === x} onPress={() => setView(x)} accessibilityLabel={`${VIEW_LABELS[x]} view`} />
          ))}
        </Row>
      )}
      {picker('before')}
      {picker('after')}
      <Row gap={space.sm}>
        <Segmented
          style={{ flex: 1 }}
          accessibilityLabel="How to compare"
          options={[
            { value: 'side', label: 'Side by side' },
            { value: 'slider', label: 'Slider' },
          ]}
          value={mode}
          onChange={(m) => setMode(m)}
        />
        <IconButton name="swap-horizontal" label="Swap the photos" bg={c.surface2} onPress={() => setSwapped(!swapped)} />
      </Row>

      {mode === 'side' ? (
        <Row gap={space.sm} align="flex-start">
          {[shown.before, shown.after].map((d, i) => {
            const p = i === 0 ? left : right;
            const w = d === pair.before ? wBefore : wAfter;
            return (
              <View key={`${d}-${i}`} style={{ flex: 1, gap: 4 }}>
                {p ? <PhotoImage uri={p.uri} accessibilityLabel={`${label(d)}: ${VIEW_LABELS[v].toLowerCase()} photo, ${formatDay(d, 'long')}`} /> : null}
                <Text variant="smallStrong">
                  {label(d)} · {shortDate(d)}
                </Text>
                {w ? (
                  <Text variant="caption" tone="muted" tabular>
                    {weightText(w, d, u)}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </Row>
      ) : (
        left &&
        right && (
          <SliderCompare
            leftUri={left.uri}
            rightUri={right.uri}
            leftLabel={`${label(shown.before)} · ${shortDate(shown.before)}`}
            rightLabel={`${label(shown.after)} · ${shortDate(shown.after)}`}
          />
        )
      )}

      <Card style={{ gap: space.sm }}>
        <Text variant="bodyStrong">
          {stats.days === 1 ? '1 day' : `${stats.days} days`} apart
        </Text>
        <StatRow label="Weight" before={wBefore ? weightText(wBefore, pair.before, u) : null} after={wAfter ? weightText(wAfter, pair.after, u) : null} delta={stats.weightDeltaKg != null ? formatDelta(fromKg(stats.weightDeltaKg, u), u) : null} />
        {stats.measures.map((m) => (
          <StatRow
            key={m.kind}
            label={measureLabel(m.kind)}
            before={`${trimNumber(fromCm(m.before.value, lu), 1)} ${lu}`}
            after={`${trimNumber(fromCm(m.after.value, lu), 1)} ${lu}`}
            delta={formatDelta(fromCm(m.delta, lu), lu)}
          />
        ))}
        {!stats.measures.length && (
          <Text variant="caption" tone="muted">
            Log tape measurements around your photo days to see them here.
          </Text>
        )}
        <Text variant="caption" tone="faint">
          Values are the ones you logged (the latest within three weeks before each day). Forge doesn’t estimate body fat, muscle or health from photos.
        </Text>
      </Card>
    </Screen>
  );
}

function StatRow({ label, before, after, delta }: { label: string; before: string | null; after: string | null; delta: string | null }) {
  return (
    <Row gap={space.sm} align="flex-start" accessible accessibilityLabel={`${label}: before ${before ?? 'not logged'}, after ${after ?? 'not logged'}${delta ? `, change ${delta}` : ''}`}>
      <Text variant="small" style={{ width: 80 }}>
        {label}
      </Text>
      <Text variant="small" tone="muted" tabular style={{ flex: 1 }}>
        {before ?? '—'} → {after ?? '—'}
      </Text>
      <Text variant="smallStrong" tabular>
        {delta ?? ''}
      </Text>
    </Row>
  );
}

/** One photo over the other; drag (or use the buttons / screen reader adjust) to move the split. */
function SliderCompare({ leftUri, rightUri, leftLabel, rightLabel }: { leftUri: string; rightUri: string; leftLabel: string; rightLabel: string }) {
  const { c } = useTheme();
  const [pos, setPos] = useState(0.5);
  const [w, setW] = useState(0);
  const width = useRef(0);
  const start = useRef(0.5);
  const posRef = useRef(0.5);
  const move = (p: number) => {
    posRef.current = p;
    setPos(p);
  };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const x = e.nativeEvent.locationX;
        const p = width.current ? stepSlider(x / width.current, 0) : posRef.current;
        start.current = p;
        move(p);
      },
      onPanResponderMove: (_, g) => {
        if (width.current) move(stepSlider(start.current, g.dx / width.current));
      },
    }),
  ).current;
  const pct = Math.round(pos * 100);
  return (
    <Stack gap={space.sm}>
      <View
        onLayout={(e) => {
          width.current = e.nativeEvent.layout.width;
          setW(e.nativeEvent.layout.width);
        }}
        style={{ width: '100%', aspectRatio: 3 / 4, borderRadius: radius.md, overflow: 'hidden', backgroundColor: c.surface2 }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`Photo slider: ${leftLabel} on the left, ${rightLabel} on the right`}
        accessibilityValue={{ min: 0, max: 100, now: pct, text: `${pct}% of the left photo shown` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => move(stepSlider(pos, e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))}
        {...pan.panHandlers}
      >
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, right: 0 }} pointerEvents="none">
          <PhotoImage uri={rightUri} style={{ aspectRatio: undefined, height: '100%', borderRadius: 0 }} />
        </View>
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, overflow: 'hidden' }} pointerEvents="none">
          <View style={{ width: w || '100%', height: '100%' }}>
            <PhotoImage uri={leftUri} style={{ aspectRatio: undefined, height: '100%', borderRadius: 0 }} />
          </View>
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct}%`, width: 3, marginLeft: -1.5, backgroundColor: '#FFFFFF' }} />
        <View pointerEvents="none" style={{ position: 'absolute', top: '50%', left: `${pct}%`, width: 36, height: 36, marginLeft: -18, marginTop: -18, borderRadius: 18, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="smallStrong" color="#14171C">
            ‹ ›
          </Text>
        </View>
        <SliderTag text={leftLabel} side="left" />
        <SliderTag text={rightLabel} side="right" />
      </View>
      <Row justify="space-between">
        <IconButton name="chevron-back" label="Show more of the right photo" bg={c.surface2} disabled={pos <= 0} onPress={() => move(stepSlider(pos, -0.1))} />
        <Text variant="caption" tone="muted">
          Drag across the photo to compare
        </Text>
        <IconButton name="chevron-forward" label="Show more of the left photo" bg={c.surface2} disabled={pos >= 1} onPress={() => move(stepSlider(pos, 0.1))} />
      </Row>
    </Stack>
  );
}

function SliderTag({ text, side }: { text: string; side: 'left' | 'right' }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 8, [side]: 8, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
      <Text variant="caption" color="#FFFFFF">
        {text}
      </Text>
    </View>
  );
}
