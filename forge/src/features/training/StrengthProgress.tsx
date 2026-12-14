/**
 * Strength progress on the Training tab: the lifts the user picked (or, until they pick, their
 * most-trained main lifts), each with its latest top set, est. 1RM where it means something, a
 * trend line, the heaviest set on record and a record badge for the latest session. Ranks show
 * only with exercise mastery on: the rank part is a separate component that isn't mounted with
 * it off, so nothing about ranks is computed then (strength.ts → liftRanks).
 *
 * Choosing lifts edits only preferences.training_json; history and records are never touched.
 * All lifts load in a fixed number of queries (trainingTab.strengthData), not one per lift.
 */
import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { MAX_STRENGTH_LIFTS, setStrengthLifts, strengthData, STRENGTH_TABLES } from '@/db/repos/trainingTab';
import { openExercisePicker } from '@/features/exercises/picker';
import { ProgressionWaitsForPaint, useProgression } from '@/features/progression/useProgression';
import { InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { haptic } from '@/services/haptics';
import { Sparkline } from '@/ui/charts';
import { IconTile } from '@/ui/components';
import { Sheet, toast } from '@/ui/inputs';
import { Group, ListRow } from '@/ui/layout';
import { Button, Card, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { RankBadge } from '@/ui/progression';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { PrPill } from './history/SessionCard';
import { liftRanks, summarizeLifts, type LiftSummary } from './strength';

export function StrengthProgress() {
  const { c } = useTheme();
  const t = useToday();
  const prefs = usePrefs();
  const unit = prefs.unit_weight;
  const data = useLive(() => strengthData(t), [t], STRENGTH_TABLES);
  const lifts = useMemo(() => summarizeLifts(data, unit, t), [data, unit, t]);
  const [choosing, setChoosing] = useState(false);
  const mastery = prefs.progression.mastery;

  const rows = lifts.map((l, i) => (
    <View key={l.id} style={i ? { borderTopWidth: 1, borderTopColor: c.border } : undefined}>
      <LiftRow lift={l} rank={mastery ? <LiftRank id={l.id} ids={data.ids} /> : null} />
    </View>
  ));
  return (
    <InfoSection title="Strength progress" topic="training_strength_progress" action={lifts.length ? 'Choose lifts' : undefined} onAction={() => setChoosing(true)}>
      {lifts.length ? (
        <Card padded={false} style={{ overflow: 'hidden' }}>
          {rows}
        </Card>
      ) : (
        <Card>
          <Row gap={space.md} align="flex-start">
            <IconTile icon="trending-up-outline" color={c.accent} size={40} />
            <Stack gap={space.sm} style={{ flex: 1, minWidth: 0 }}>
              <Text variant="bodyStrong">{data.automatic ? 'Your lifts will show here' : 'No lifts chosen'}</Text>
              <Text variant="small" tone="muted">
                {data.automatic
                  ? 'Log a few workouts with weights and your main lifts appear here with their trend and best sets. Or pick the lifts you care about now.'
                  : 'Pick the lifts you want to follow, or go back to your most-trained lifts.'}
              </Text>
              <Button title="Choose lifts" icon="add" size="sm" variant="secondary" onPress={() => setChoosing(true)} style={{ alignSelf: 'flex-start' }} />
            </Stack>
          </Row>
        </Card>
      )}
      {data.automatic && lifts.length > 0 && (
        <Text variant="caption" tone="muted" style={{ paddingHorizontal: 2 }}>
          Your most-trained lifts. Change them with Choose lifts.
        </Text>
      )}
      <ChooseLiftsSheet visible={choosing} onClose={() => setChoosing(false)} ids={data.ids} automatic={data.automatic} names={new Map(lifts.map((l) => [l.id, l.name]))} />
    </InfoSection>
  );
}

function LiftRow({ lift: l, rank }: { lift: LiftSummary; rank: ReactNode }) {
  const { c } = useTheme();
  const line2 = [l.top, l.lastWhen].filter(Boolean).join(' · ');
  const line3 = [l.e1rm, l.best ? `Best ${l.best}` : null].filter(Boolean).join(' · ');
  const a11y = [
    l.name,
    l.top ? `Latest ${l.top}, ${l.lastWhen}` : 'No sessions in the last year',
    l.e1rm,
    l.best ? `Best ${l.best}` : null,
    l.prLatest ? 'Personal record in the latest session' : null,
    l.note,
  ]
    .filter(Boolean)
    .join('. ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityHint="Opens the exercise with its charts and records"
      onPress={() => {
        haptic('selection');
        router.push({ pathname: '/exercises/[id]', params: { id: l.id } });
      }}
      style={({ pressed }) => ({ minHeight: 64, paddingVertical: space.md, paddingHorizontal: space.lg, backgroundColor: pressed ? c.surface2 : 'transparent' })}
      {...insetFocus}
    >
      <Row gap={space.md} align="center">
        {rank}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Row gap={space.sm}>
            <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
              {l.name}
            </Text>
            {l.prLatest && <PrPill count={1} label="PR" />}
          </Row>
          <Text variant="small" tone={l.top ? 'default' : 'muted'} numberOfLines={1} tabular>
            {line2 || 'No sessions in the last year'}
          </Text>
          {!!line3 && (
            <Text variant="caption" tone="muted" numberOfLines={2} tabular>
              {line3}
            </Text>
          )}
          {!!l.note && (
            <Text variant="caption" tone="warning" numberOfLines={2}>
              {l.note}
            </Text>
          )}
        </View>
        {l.trend.length > 1 && (
          <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Sparkline values={l.trend} width={72} height={30} color={c.accent} />
          </View>
        )}
      </Row>
    </Pressable>
  );
}

/**
 * A lift's mastery rank. Mounted only with mastery on; it waits for the first paint like Home's
 * progression widgets, so opening Training never waits on progression.
 */
function LiftRank({ id, ids }: { id: string; ids: readonly string[] }) {
  return (
    <ProgressionWaitsForPaint.Provider value>
      <RankFor id={id} ids={ids} />
    </ProgressionWaitsForPaint.Provider>
  );
}

function RankFor({ id, ids }: { id: string; ids: readonly string[] }) {
  const state = useProgression();
  const rank = liftRanks(true, () => state, ids)?.get(id) ?? null;
  // Room is kept while it loads, so rows don't shift.
  return <View style={{ width: 28, alignItems: 'center' }}>{rank ? <RankBadge rank={rank} size="sm" /> : null}</View>;
}

function ChooseLiftsSheet({ visible, onClose, ids, automatic, names }: { visible: boolean; onClose: () => void; ids: readonly string[]; automatic: boolean; names: Map<string, string> }) {
  const { c } = useTheme();
  const full = ids.length >= MAX_STRENGTH_LIFTS;
  const save = (next: string[]) => setStrengthLifts(next);
  const add = () =>
    openExercisePicker({
      multi: true,
      title: 'Add lifts',
      onPick: ({ ids: picked }) => {
        const next = [...ids, ...picked.filter((p) => !ids.includes(p))];
        if (next.length > MAX_STRENGTH_LIFTS) toast(`Up to ${MAX_STRENGTH_LIFTS} lifts: the first ${MAX_STRENGTH_LIFTS} are kept`);
        save(next.slice(0, MAX_STRENGTH_LIFTS));
      },
    });
  const move = (i: number, d: -1 | 1) => {
    const next = [...ids];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    save(next);
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Choose lifts">
      <Stack gap={space.md}>
        <Text variant="small" tone="muted">
          {automatic ? 'Showing your most-trained main lifts. Add, remove or reorder to choose your own.' : `Up to ${MAX_STRENGTH_LIFTS} lifts, in this order. Your workout history and records don’t change.`}
        </Text>
        {ids.length > 0 && (
          <Group>
            {ids.map((id, i) => (
              <ListRow
                key={id}
                dense
                title={names.get(id) ?? 'Exercise'}
                right={
                  <Row gap={0}>
                    <IconButton name="arrow-up" size={18} label={`Move ${names.get(id) ?? 'lift'} up`} disabled={i === 0} onPress={() => move(i, -1)} />
                    <IconButton name="arrow-down" size={18} label={`Move ${names.get(id) ?? 'lift'} down`} disabled={i === ids.length - 1} onPress={() => move(i, 1)} />
                    <IconButton name="close" size={18} color={c.textMuted} label={`Remove ${names.get(id) ?? 'lift'}`} onPress={() => save(ids.filter((x) => x !== id))} />
                  </Row>
                }
              />
            ))}
          </Group>
        )}
        <Button title={full ? `${MAX_STRENGTH_LIFTS} lifts chosen` : 'Add lifts'} icon="add" variant="secondary" disabled={full} onPress={() => (onClose(), add())} />
        {!automatic && <Button title="Use my most-trained lifts" variant="ghost" onPress={() => (setStrengthLifts(null), onClose())} />}
      </Stack>
    </Sheet>
  );
}
