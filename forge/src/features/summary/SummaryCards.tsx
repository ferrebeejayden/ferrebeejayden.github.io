/**
 * Cards of the finished-workout summary: the hero (name, when, totals), personal records,
 * muscles trained, the comparison with last time, and the session rating.
 */
import { useState } from 'react';
import { Pressable, TextInput, View, type LayoutChangeEvent } from 'react-native';

import { formatDay, formatMinutes } from '@/core/dates';
import { METRIC_LABELS, type MetricDelta } from '@/core/training/compare';
import { PR_SHORT } from '@/core/training/prs';
import type { LoadType, MuscleGroup } from '@/core/types';
import { fromKg, type DistanceUnit, type WeightUnit } from '@/core/units';
import { deltaText } from '@/features/analytics/compareText';
import { prValueText } from '@/features/workout/format';
import { haptic } from '@/services/haptics';
import { mixColor } from '@/ui/color';
import { HeroCard, IconTile, InfoButton, MetaRow } from '@/ui/components';
import { StatTile } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Badge, Button, Card, Divider, Dot, Icon, ProgressBar, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space, touch, type, type BadgeTone, type MuscleGroupKey } from '@/ui/tokens';

import { effortText, notComparableText, sessionBasisText, signed, type ComparisonVerdict } from './comparison';
import type { PrGroup, SummaryComparison, SummaryTotals } from './data';
import { heatFills, setsText, type MuscleSummary } from './muscles';
import { RATING_LABELS, RATINGS, ratingA11y, type Rating } from './rating';
import { compactSets } from './setsText';

const two = (n: number) => String(n).padStart(2, '0');
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};

// ───────────────────────── Hero ─────────────────────────

/** Duration for a stat tile: short enough for a third of a small phone ("48 min", "1h 12m"). */
function heroDuration(sec: number | null): { value: string; sub?: string } {
  if (!sec) return { value: '—' };
  if (sec < 60) return { value: String(Math.round(sec)), sub: 'sec' };
  const min = Math.round(sec / 60);
  return min < 60 ? { value: String(min), sub: 'min' } : { value: formatMinutes(min) };
}

export function SummaryHero({
  name,
  onChangeName,
  onCommitName,
  date,
  startedAt,
  endedAt,
  durationSec,
  gymName,
  totals,
  volumeKg,
  unit,
  prCount,
  deload,
  xpGained = null,
}: {
  name: string;
  onChangeName: (v: string) => void;
  onCommitName: () => void;
  date: string;
  startedAt: number;
  /** When it ended (start + duration when unknown). Paused time makes the two differ. */
  endedAt?: number | null;
  durationSec: number | null;
  gymName: string | null;
  totals: SummaryTotals;
  volumeKg: number;
  unit: WeightUnit;
  prCount: number;
  deload: boolean;
  /** XP this workout earned (levels on); shown beside the PR badge so the reward is seen first. */
  xpGained?: number | null;
}) {
  const { c } = useTheme();
  const { wide, desktop } = useBreakpoint();
  const [focus, setFocus] = useState(false);
  const end = endedAt ?? (durationSec ? startedAt + durationSec * 1000 : null);
  // Paused time: the clock span minus the duration, shown when it is at least a minute.
  const pausedMin = end && durationSec != null ? Math.round((end - startedAt) / 60000 - durationSec / 60) : 0;
  const stats: { label: string; value: string; sub?: string }[] = [
    { label: 'Duration', ...heroDuration(durationSec) },
    { label: 'Volume', value: Math.round(fromKg(volumeKg, unit)).toLocaleString(), sub: unit },
    // Short labels on a phone keep the three tiles in a row on one line, so the numbers line up.
    wide ? { label: 'Working sets', value: String(totals.workingSets) } : { label: 'Sets', value: String(totals.workingSets), sub: 'working' },
    { label: 'Reps', value: totals.reps.toLocaleString() },
    { label: 'Exercises', value: String(totals.exercisesCompleted), sub: totals.exercisesLogged > totals.exercisesCompleted ? `of ${totals.exercisesLogged}` : undefined },
    { label: wide ? 'Warm-up sets' : 'Warm-ups', value: String(totals.warmupSets) },
  ];
  // Six across only where each tile has room for its label on one line.
  const perRow = desktop ? 6 : 3;
  const rows: (typeof stats)[] = [];
  for (let i = 0; i < stats.length; i += perRow) rows.push(stats.slice(i, i + perRow));
  return (
    <HeroCard color={prCount ? c.gold : c.accent}>
      <Row gap={space.sm} wrap>
        <Icon name="checkmark-circle" size={18} color={c.success} />
        {/* Short on phones so the PR and XP badges stay on the same line. */}
        <Text variant="overline" tone="muted" accessibilityLabel="Saved to workout history">
          {wide ? 'Saved to workout history' : 'Saved'}
        </Text>
        {deload && <Badge label="Deload" tone="info" />}
        {prCount > 0 && <Badge label={prCount === 1 ? '1 PR' : `${prCount} PRs`} tone="gold" />}
        {xpGained != null && xpGained > 0 && <Badge label={`+${xpGained.toLocaleString('en-GB')} XP`} tone="accent" />}
      </Row>
      <Row gap={space.sm} style={{ borderBottomWidth: 1, borderColor: focus ? c.accent : c.border, minHeight: touch.min }}>
        <TextInput
          value={name}
          onChangeText={onChangeName}
          onFocus={() => setFocus(true)}
          onBlur={() => {
            setFocus(false);
            onCommitName();
          }}
          onSubmitEditing={onCommitName}
          returnKeyType="done"
          maxLength={80}
          placeholder="Workout name"
          placeholderTextColor={c.textFaint}
          selectionColor={c.accent}
          accessibilityLabel="Workout name"
          accessibilityHint="Edit to rename this workout in your history"
          style={[type.h1, { flex: 1, color: c.text, paddingVertical: space.xs, minWidth: 0, minHeight: touch.min }]}
        />
        <Icon name="pencil" size={16} color={c.textFaint} />
      </Row>
      <MetaRow
        items={[
          { icon: 'calendar-outline', label: formatDay(date, 'long') },
          { icon: 'time-outline', label: end ? `${clock(startedAt)}–${clock(end)}${pausedMin >= 1 ? ` · ${pausedMin} min paused` : ''}` : clock(startedAt) },
          !!gymName && { icon: 'location-outline', label: gymName },
        ]}
      />
      <Stack gap={space.sm}>
        {rows.map((r, i) => (
          <Row key={i} gap={space.sm} align="stretch">
            {r.map((s) => (
              <StatTile key={s.label} label={s.label} value={s.value} sub={s.sub} style={{ flex: 1, minHeight: 76 }} />
            ))}
          </Row>
        ))}
      </Stack>
    </HeroCard>
  );
}

// ───────────────────────── Records ─────────────────────────

export function PrCard({ groups, previous, unit, distanceUnit }: { groups: PrGroup[]; previous?: Map<string, number | null>; unit: WeightUnit; distanceUnit: DistanceUnit }) {
  const { c } = useTheme();
  const [all, setAll] = useState(false);
  const total = groups.reduce((n, g) => n + g.hits.length, 0);
  if (!total) return null;
  const shown = all ? groups : groups.slice(0, 5);
  return (
    <View
      style={{
        backgroundColor: mixColor(c.surface, c.gold, c.mode === 'light' ? 0.07 : 0.09),
        borderColor: mixColor(c.border, c.gold, 0.45),
        borderWidth: 1,
        borderRadius: radius.xl,
        padding: space.lg,
        gap: space.md,
      }}
    >
      <Row gap={space.md}>
        <IconTile icon="trophy" color={c.gold} size={40} />
        <Stack gap={0} style={{ flex: 1 }}>
          <Text variant="h2">{total === 1 ? '1 personal record' : `${total} personal records`}</Text>
          <Text variant="small" tone="muted">
            {groups.length === 1 ? groups[0].name : `${groups.length} exercises`} · working sets only
          </Text>
        </Stack>
        <InfoButton topic="summary_prs" />
      </Row>
      {shown.map((g, gi) => (
        <Stack key={g.exerciseId} gap={space.xs}>
          {gi > 0 && <Divider />}
          <Text variant="bodyStrong" numberOfLines={1} style={{ marginTop: gi > 0 ? space.xs : 0 }}>
            {g.name}
          </Text>
          {g.hits.map((p) => {
            const prev = previous?.get(`${p.exercise_id}|${p.kind}`);
            return (
              <Row key={p.id} gap={space.sm} wrap>
                <Badge label={PR_SHORT[p.kind]} tone="gold" />
                <Text variant="smallStrong" tabular>
                  {prValueText(p, unit, distanceUnit)}
                </Text>
                {prev != null && (
                  <Text variant="small" tone="muted" tabular>
                    was {prValueText({ kind: p.kind, value: prev, reps: null, weight_kg: null }, unit, distanceUnit)}
                  </Text>
                )}
              </Row>
            );
          })}
        </Stack>
      ))}
      {groups.length > shown.length && <Button title={`Show all ${groups.length} exercises`} variant="ghost" size="sm" onPress={() => setAll(true)} />}
    </View>
  );
}

// ───────────────────────── Muscles ─────────────────────────

export function MuscleHeatCard({ muscles }: { muscles: MuscleSummary }) {
  const { c } = useTheme();
  const { wide } = useBreakpoint();
  const [w, setW] = useState(0);
  const colorOf = (g: MuscleGroup) => c.muscle[g as MuscleGroupKey] ?? c.accent;
  const fills = heatFills(muscles, colorOf, c.surface3);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const mapW = Math.max(0, Math.min(wide ? 300 : w, 270));
  const maxDirect = Math.max(1, muscles.maxDirect);
  const legendStrong = mixColor(c.surface3, c.textMuted, 1);
  const legendLight = mixColor(c.surface3, c.textMuted, 0.3);
  return (
    <Card style={{ gap: space.md }}>
      <Row gap={space.sm}>
        <Text variant="h2" style={{ flex: 1 }}>
          Muscles trained
        </Text>
        <InfoButton topic="summary_muscles" />
      </Row>
      {!muscles.muscles.length ? (
        <Text variant="small" tone="muted">
          No strength sets to map. Cardio and mobility work isn’t counted here.
        </Text>
      ) : (
        <>
          <View onLayout={onLayout} style={{ alignItems: 'center' }}>
            {mapW > 0 && (
              <MuscleMap
                fills={fills}
                width={mapW}
                colors={{ base: c.surface3, outline: c.surface, accent: c.accent, background: c.surface, label: c.textMuted }}
                accessibilityLabel={`Muscles trained: ${muscles.groups.map((g) => g.group).join(', ')}`}
              />
            )}
          </View>
          <Row gap={space.lg} wrap accessibilityRole="text" accessibilityLabel="Legend: strong shade means direct sets, light shade means secondary sets only">
            <Row gap={6}>
              <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: legendStrong }} />
              <Text variant="caption" tone="muted">
                Strong shade · direct sets
              </Text>
            </Row>
            <Row gap={6}>
              <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: legendLight }} />
              <Text variant="caption" tone="muted">
                Light shade · secondary only
              </Text>
            </Row>
          </Row>
          <Stack gap={space.sm}>
            {muscles.groups.map((g) => {
              const parts = muscles.muscles.filter((m) => m.group === g.group);
              return (
                <Stack key={g.group} gap={4} accessible accessibilityLabel={`${g.group}: ${setsText(g)} sets`}>
                  <Row gap={space.sm}>
                    <Dot color={colorOf(g.group)} size={10} />
                    <Text variant="smallStrong" style={{ flex: 1 }}>
                      {g.group}
                    </Text>
                    <Text variant="caption" tone="muted" tabular>
                      {setsText(g)}
                    </Text>
                  </Row>
                  <ProgressBar value={g.direct / maxDirect} color={colorOf(g.group)} height={4} />
                  <Text variant="caption" tone="faint" numberOfLines={2}>
                    {parts.map((m) => `${m.label} ${m.direct > 0 ? fmtSets(m.direct) : `(${fmtSets(m.secondary)})`}`).join(' · ')}
                  </Text>
                </Stack>
              );
            })}
            <Text variant="caption" tone="faint">
              Numbers are working sets; secondary sets are in brackets.
            </Text>
          </Stack>
        </>
      )}
    </Card>
  );
}

const fmtSets = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

// ───────────────────────── Comparison ─────────────────────────

const VERDICT: Record<ComparisonVerdict, { label: string; tone: BadgeTone; icon: IconName }> = {
  improved: { label: 'Improved', tone: 'success', icon: 'trending-up' },
  matched: { label: 'Matched', tone: 'muted', icon: 'remove' },
  lower: { label: 'Below last time', tone: 'warning', icon: 'trending-down' },
  lighter_by_plan: { label: 'Lighter by plan', tone: 'info', icon: 'leaf-outline' },
  first_time: { label: 'First time', tone: 'accent', icon: 'sparkles-outline' },
  not_comparable: { label: 'Different machine', tone: 'muted', icon: 'swap-horizontal' },
};

function Change({ text, dir, neutral }: { text: string; dir: 'up' | 'down' | 'same' | null; neutral?: boolean }) {
  const { c } = useTheme();
  const color = neutral || dir == null || dir === 'same' ? c.textMuted : dir === 'up' ? c.success : c.warning;
  const icon: IconName = dir === 'up' ? 'arrow-up' : dir === 'down' ? 'arrow-down' : 'remove';
  return (
    <Row gap={2} style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: c.surface2 }}>
      <Icon name={icon} size={12} color={color} />
      <Text variant="caption" color={color} tabular>
        {text}
      </Text>
    </Row>
  );
}

function SessionDeltas({ deltas, unit, deload }: { deltas: MetricDelta[]; unit: WeightUnit; deload: boolean }) {
  return (
    <Row gap={space.xs} wrap>
      {deltas.map((d) => (
        <Change key={d.key} text={`${METRIC_LABELS[d.key]} ${deltaText(d, unit)}`} dir={d.direction} neutral={deload || d.key === 'duration'} />
      ))}
    </Row>
  );
}

export function ComparisonCard({ cmp, unit }: { cmp: SummaryComparison; unit: WeightUnit }) {
  const { c } = useTheme();
  const [all, setAll] = useState(false);
  const { summary } = cmp;
  const toneColor = summary.tone === 'positive' ? c.success : summary.tone === 'caution' ? c.warning : c.textMuted;
  const toneIcon: IconName = summary.tone === 'positive' ? 'trending-up' : summary.tone === 'caution' ? 'alert-circle-outline' : cmp.deload ? 'leaf-outline' : 'analytics-outline';
  const rows = all ? cmp.rows : cmp.rows.slice(0, 6);
  return (
    <Card style={{ gap: space.md }}>
      <Row gap={space.sm}>
        <Text variant="h2" style={{ flex: 1 }}>
          Compared with last time
        </Text>
        <InfoButton topic="summary_comparison" />
      </Row>
      <Row gap={space.sm} align="flex-start">
        <Icon name={toneIcon} size={18} color={toneColor} style={{ marginTop: 1 }} />
        <Text variant="small" style={{ flex: 1 }}>
          {summary.headline}
        </Text>
      </Row>
      {cmp.session && cmp.session.deltas.length > 0 && (
        <Stack gap={space.xs}>
          <Text variant="caption" tone="muted">
            Whole workout vs {sessionBasisText(cmp.session.ref.basis)}: {cmp.session.ref.name} · {formatDay(cmp.session.ref.date)}
          </Text>
          <SessionDeltas deltas={cmp.session.deltas} unit={unit} deload={cmp.deload} />
        </Stack>
      )}
      {rows.map((r) => {
        const nc = r.verdict === 'not_comparable' ? notComparableText(r) : null;
        const v = nc ? { ...VERDICT.not_comparable, label: nc.badge } : VERDICT[r.verdict];
        const effort = effortText(r.rirDiff);
        const lt = r.current.loadType as LoadType;
        const neutral = r.verdict === 'lighter_by_plan';
        return (
          <Stack key={r.exerciseId} gap={6}>
            <Divider />
            <Row gap={space.sm} style={{ marginTop: space.xs }}>
              <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
                {r.name}
              </Text>
              <Row gap={4}>
                <Icon name={v.icon} size={14} color={v.tone === 'success' ? c.success : v.tone === 'warning' ? c.warning : v.tone === 'info' ? c.info : c.textMuted} />
                <Badge label={v.label} tone={v.tone} />
              </Row>
            </Row>
            {r.previousSets.length > 0 && (
              <Text variant="small" tone="muted" tabular>
                {r.previousDate ? formatDay(r.previousDate) : 'Last time'}: {compactSets(r.previousSets, (r.previous?.loadType as LoadType | undefined) ?? lt, unit)}
              </Text>
            )}
            <Text variant="small" tabular>
              Today: {compactSets(r.currentSets, lt, unit)}
            </Text>
            {(r.weightDiffKg != null || r.repsDiff != null || r.volumePct != null || effort) && r.verdict !== 'not_comparable' && (
              <Row gap={space.xs} wrap>
                {r.weightDiffKg != null && Math.abs(r.weightDiffKg) >= 0.05 && (
                  <Change text={`${signed(fromKg(r.weightDiffKg, unit), 1)} ${unit}${lt === 'assisted' ? ' assist' : ''}`} dir={r.weightBetter ? 'up' : 'down'} neutral={neutral} />
                )}
                {r.repsDiff != null && r.repsDiff !== 0 && <Change text={`${signed(r.repsDiff, 0)} rep${Math.abs(r.repsDiff) === 1 ? '' : 's'} top set`} dir={r.repsDiff > 0 ? 'up' : 'down'} neutral={neutral} />}
                {r.volumePct != null && Math.abs(r.volumePct) >= 0.005 && <Change text={`Volume ${signed(r.volumePct * 100, 0)}%`} dir={r.volumePct > 0 ? 'up' : 'down'} neutral={neutral} />}
                {effort && <Change text={`Effort: ${effort}`} dir={null} neutral />}
              </Row>
            )}
            {nc && (
              <Text variant="caption" tone="faint">
                {nc.text}
              </Text>
            )}
          </Stack>
        );
      })}
      {cmp.rows.length > rows.length && <Button title={`Show all ${cmp.rows.length} exercises`} variant="ghost" size="sm" onPress={() => setAll(true)} />}
    </Card>
  );
}

// ───────────────────────── Rating ─────────────────────────

const RATING_ICONS: IconName[] = ['sad-outline', 'cloudy-outline', 'remove-circle-outline', 'thumbs-up-outline', 'flame-outline'];

export function RatingPicker({ value, onChange }: { value: Rating | null; onChange: (r: Rating) => void }) {
  const { c } = useTheme();
  const [rowW, setRowW] = useState(0);
  // Below ~64 pt a button can't fit "Excellent" on one line: show icons in the row and the scale underneath.
  const compact = rowW > 0 && (rowW - space.xs * 4) / 5 < 64;
  return (
    <Stack gap={space.sm}>
      <Row gap={space.sm}>
        <Text variant="h3" style={{ flex: 1 }}>
          How did it feel?
        </Text>
        <InfoButton topic="summary_rating" />
      </Row>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Session rating"
        onLayout={(e) => setRowW(Math.round(e.nativeEvent.layout.width))}
        style={{ flexDirection: 'row', gap: space.xs }}
      >
        {RATINGS.map((r) => {
          const sel = value === r;
          return (
            <Pressable
              key={r}
              accessibilityRole="radio"
              aria-checked={sel}
              accessibilityState={{ checked: sel }}
              accessibilityLabel={ratingA11y(r)}
              onPress={() => {
                haptic('selection');
                onChange(r);
              }}
              style={({ pressed }) => ({
                flex: 1,
                minHeight: touch.large + 12,
                borderRadius: radius.lg,
                paddingVertical: space.sm,
                paddingHorizontal: 2,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                backgroundColor: sel ? c.accentDim : c.surface2,
                borderWidth: 1.5,
                borderColor: sel ? c.accent : 'transparent',
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <Icon name={RATING_ICONS[r - 1]} size={compact ? 22 : 20} color={sel ? c.accent : c.textMuted} />
              {!compact && (
                <Text variant="caption" weight={sel ? '700' : '500'} color={sel ? c.text : c.textMuted} center numberOfLines={2}>
                  {RATING_LABELS[r - 1]}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
      {compact && (
        <Row gap={space.sm} aria-hidden>
          <Text variant="caption" tone="faint" style={{ flex: 1 }}>
            {RATING_LABELS[0]}
          </Text>
          <Text variant="caption" weight="700" color={value ? c.text : c.textFaint} center style={{ flex: 1 }}>
            {value ? RATING_LABELS[value - 1] : 'Tap to rate'}
          </Text>
          <Text variant="caption" tone="faint" style={{ flex: 1, textAlign: 'right' }}>
            {RATING_LABELS[4]}
          </Text>
        </Row>
      )}
    </Stack>
  );
}
