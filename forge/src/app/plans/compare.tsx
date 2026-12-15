/**
 * Compare versions of one kind of workout (1.5.1): Push, Pull, Legs, Upper, Lower or Full body,
 * filtered by focus (balanced, chest, shoulders, triceps…), as cards with the same facts in the
 * same order so they read side by side. Each version opens for a full preview and edits, or is
 * saved straight to My workouts.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { SESSION_KIND_LABELS, type SessionKind } from '@/core/training/planTypes';
import { durationLabel } from '@/core/training/templateStats';
import { saveSessionCopy, savedSources } from '@/db/repos/premade';
import { usePlanLookup, useUserEquipment, useVariationPrefs } from '@/features/plans/hooks';
import { COMPARE_KINDS, compareVariations, differences, focusOptions, withFocus, type VariationFacts, type VariationFocus } from '@/features/plans/variations';
import { useLive } from '@/hooks/useLive';
import { InfoButton } from '@/ui/components';
import { toast } from '@/ui/inputs';
import { EmptyState, Screen } from '@/ui/layout';
import { Badge, Button, Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

const CARD = 280;

function Fact({ label, value, lines = 2 }: { label: string; value: string; lines?: number }) {
  return (
    <Stack gap={1}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="small" numberOfLines={lines}>
        {value}
      </Text>
    </Stack>
  );
}

function Metric({ value, label }: { value: string; label: string }) {
  return (
    <Stack gap={0} style={{ minWidth: 64 }}>
      <Text variant="bodyStrong" tabular>
        {value}
      </Text>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </Stack>
  );
}

function VersionCard({ f, saved, highlight, width, onSave }: { f: VariationFacts; saved: boolean; highlight: boolean; width: number | null; onSave: () => void }) {
  const { c } = useTheme();
  return (
    <Card style={[width ? { width } : { flex: 1, minWidth: CARD }, highlight ? { borderWidth: 2, borderColor: c.accent } : null]} accessibilityLabel={`${f.label} version: ${f.name}`}>
      <Stack gap={space.md}>
        <Stack gap={4}>
          <Row gap={space.xs} wrap>
            <Badge label={f.label} tone="accent" />
            {f.best && <Badge label="Best match for you" tone="success" />}
            {saved && <Badge label="In My workouts" tone="muted" />}
          </Row>
          <Text variant="h3" numberOfLines={2} accessibilityRole="header">
            {f.name}
          </Text>
        </Stack>
        <Fact label="Focus" value={f.focusLabel} />
        <Fact label="Main muscles" value={f.musclesLabel || '—'} />
        <Row gap={space.md} wrap>
          <Metric value={f.minutes ? `~${durationLabel(f.minutes)}` : '—'} label="estimated" />
          <Metric value={String(f.workingSets)} label="working sets" />
          <Metric value={f.levelLabel} label="level" />
        </Row>
        <Fact label="Equipment" value={f.equipmentLabel} />
        <Stack gap={2}>
          <Text variant="caption" tone="muted">
            {`${f.exercises} exercises`}
          </Text>
          {f.preview.map((n, i) => (
            <Text key={`${n}-${i}`} variant="small" numberOfLines={1}>
              {`${i + 1}. ${n}`}
            </Text>
          ))}
          {f.more > 0 && (
            <Text variant="caption" tone="muted">
              {`+${f.more} more`}
            </Text>
          )}
        </Stack>
        <Stack gap={2}>
          <Text variant="caption" tone="muted">
            Why it may suit you
          </Text>
          {f.reasons.length ? (
            f.reasons.slice(0, 3).map((r) => (
              <Row key={r} gap={6} align="flex-start">
                <Icon name="checkmark" size={14} color={c.accent} />
                <Text variant="small" style={{ flex: 1 }}>
                  {r}
                </Text>
              </Row>
            ))
          ) : (
            <Text variant="small" tone="muted">
              {f.fits ? 'Nothing in your settings points to it, but it works with your equipment.' : `Written for ${f.placeLabel.toLowerCase()}; exercises are adjusted to your equipment where possible.`}
            </Text>
          )}
        </Stack>
        <Stack gap={space.sm}>
          <Button title="Preview and customise" icon="eye-outline" variant="secondary" size="sm" full onPress={() => router.push({ pathname: '/plans/session/[id]', params: { id: f.id } })} />
          <Button title={saved ? 'Save another copy' : 'Save as my workout'} icon="bookmark-outline" size="sm" full onPress={onSave} accessibilityLabel={`Save ${f.name} to My workouts`} />
        </Stack>
      </Stack>
    </Card>
  );
}

export default function CompareVersions() {
  const params = useLocalSearchParams<{ kind?: string; focus?: string; highlight?: string }>();
  const { c } = useTheme();
  const { wide } = useBreakpoint();
  const lookup = usePlanLookup();
  const user = useUserEquipment();
  const prefs = useVariationPrefs();
  const [kind, setKind] = useState<SessionKind>(() => (COMPARE_KINDS.includes(params.kind as SessionKind) ? (params.kind as SessionKind) : 'push'));
  const [focus, setFocus] = useState<VariationFocus | 'all'>(() => (params.focus as VariationFocus | undefined) ?? 'all');
  const saved = useLive(() => savedSources().sessions, [], ['workout_templates']);

  const all = useMemo(() => compareVariations(kind, { ctx: user, lookup, prefs }), [kind, user, lookup, prefs]);
  const options = focusOptions(all);
  const active = options.some((o) => o.value === focus) ? focus : 'all';
  const shown = withFocus(all, active);
  const diff = differences(shown);

  const save = (f: VariationFacts) => {
    try {
      const id = saveSessionCopy(f.session, lookup);
      toast(`${f.name} saved to My workouts`, { label: 'Open', onPress: () => router.push({ pathname: '/templates/[id]', params: { id } }) });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save this workout');
    }
  };

  const cards = shown.map((f) => <VersionCard key={f.id} f={f} saved={saved.has(f.id)} highlight={f.id === params.highlight} width={wide ? null : CARD} onSave={() => save(f)} />);

  return (
    <Screen title="Compare versions" subtitle="The same kind of workout with a different focus or style, side by side." back width="wide">
      <Stack gap={space.sm}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 2 }} accessibilityLabel="Kind of workout">
          {COMPARE_KINDS.map((k) => (
            <Chip key={k} label={SESSION_KIND_LABELS[k]} selected={k === kind} onPress={() => (setKind(k), setFocus('all'))} accessibilityLabel={`${SESSION_KIND_LABELS[k]} versions`} />
          ))}
        </ScrollView>
        <Row gap={space.xs} align="center">
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>
            Focus
          </Text>
          <InfoButton topic="premade_versions" size={16} label="About workout versions" />
        </Row>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 2 }} accessibilityLabel="Focus">
          {options.map((o) => (
            <Chip key={o.value} label={`${o.label} (${o.count})`} selected={o.value === active} onPress={() => setFocus(o.value)} accessibilityLabel={`${o.label}: ${o.count} version${o.count === 1 ? '' : 's'}`} />
          ))}
        </ScrollView>
        <Text variant="caption" tone="muted" accessibilityLiveRegion="polite">
          {`${shown.length} ${SESSION_KIND_LABELS[kind].toLowerCase()} version${shown.length === 1 ? '' : 's'}${diff.length ? `. They differ in ${diff.join(', ')}` : ''}.${wide ? '' : ' Swipe to compare.'}`}
        </Text>
      </Stack>
      {shown.length === 0 ? (
        <EmptyState icon="search-outline" title="No versions with this focus" message="Try another focus." action="Show all" onAction={() => setFocus('all')} />
      ) : wide ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'stretch' }}>{cards}</View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator
          snapToInterval={CARD + space.md}
          decelerationRate="fast"
          contentContainerStyle={{ gap: space.md, paddingVertical: space.xs, alignItems: 'stretch' }}
          style={{ marginHorizontal: -space.lg }}
          accessibilityLabel={`${SESSION_KIND_LABELS[kind]} versions`}
        >
          <View style={{ width: space.lg - space.md }} />
          {cards}
          <View style={{ width: space.lg - space.md }} />
        </ScrollView>
      )}
      <View style={{ borderRadius: radius.md, backgroundColor: c.surface2, padding: space.md }}>
        <Text variant="caption" tone="muted">
          Saved versions go to My workouts, where you can edit them. Already on a training plan? Open the plan and use Switch version on a workout to change it for your coming days.
        </Text>
      </View>
    </Screen>
  );
}
