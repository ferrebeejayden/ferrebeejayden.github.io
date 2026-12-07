import { useState } from 'react';
import { View } from 'react-native';

import { formatMinutes } from '@/core/dates';
import { MUSCLE_LABELS } from '@/core/types';
import { countOf, formatFluid, fromKg, trimNumber } from '@/core/units';
import { muscleGroupOf } from '@/features/analytics/summary';
import { useMetricColors } from '@/features/health/dashboard';
import { buildReport, periodBounds, reportCsv, reportText, shiftAnchor, type ReportPeriod } from '@/features/reports/report';
import { FactRow, PanelCard, tileIconColor } from '@/features/settings/ui';
import { prValueText } from '@/features/workout/format';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { saveAndShare } from '@/services/files';
import { shareMessage, shareText as shareTextOut } from '@/services/share';
import { FadeIn, HeroCard, IconTile, InfoButton } from '@/ui/components';
import { Segmented, toast } from '@/ui/inputs';
import { Masonry, Screen } from '@/ui/layout';
import { Button, Dot, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

const TABLES = [
  'workout_sessions',
  'sets',
  'personal_records',
  'scheduled_workouts',
  'food_entries',
  'nutrition_targets',
  'body_measurements',
  'sleep_records',
  'activity_days',
  'hydration_logs',
  'cardio_sessions',
  'habits',
  'habit_logs',
];

export default function ReportScreen() {
  const { c } = useTheme();
  const { wide } = useBreakpoint();
  const colors = useMetricColors();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const du = prefs.unit_distance;
  const day = useToday();
  const [period, setPeriod] = useState<ReportPeriod>('week');
  const [anchor, setAnchor] = useState(day);
  const r = useLive(() => buildReport(period, anchor, prefs.week_start), [period, anchor, prefs.week_start], TABLES);
  const isCurrent = periodBounds(period, day, prefs.week_start).from === r.from;
  const n = r.nutrition;
  const t = r.training;
  const [busy, setBusy] = useState(false);

  const shareText = async () => {
    const msg = shareMessage(await shareTextOut({ message: reportText(r, u, du, prefs.unit_fluid), title: `Forge report · ${r.label}`, filename: `forge-report-${r.from}.txt` }));
    if (msg) toast(msg);
  };
  const exportCsv = async () => {
    setBusy(true);
    try {
      const how = await saveAndShare(`forge-report-${r.from}.csv`, reportCsv(r, u), 'text/csv');
      if (how === 'downloaded') toast(`Downloaded forge-report-${r.from}.csv`);
      else if (how === 'saved') toast('Saved the CSV to the app folder');
    } catch {
      toast('Could not export the CSV. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const none = (s: string) => (
    <Text variant="small" tone="muted">
      {s}
    </Text>
  );

  return (
    <Screen back title="Reports" subtitle="Everything you logged, in one place" width="default">
      <View style={wide ? { flexDirection: 'row', gap: space.lg, alignItems: 'center' } : { gap: space.sm }}>
        <View style={wide ? { width: 280 } : undefined}>
          <Segmented
            options={[
              { value: 'week', label: 'Week' },
              { value: 'month', label: 'Month' },
            ]}
            value={period}
            onChange={(v) => (setPeriod(v), setAnchor(day))}
          />
        </View>
        <Row justify="space-between" style={{ flex: wide ? 1 : undefined, backgroundColor: c.surface2, borderRadius: radius.lg, paddingHorizontal: space.xs, minHeight: 48 }}>
          <IconButton name="chevron-back" label="Previous period" onPress={() => setAnchor(shiftAnchor(period, anchor, -1))} />
          <Stack gap={0} style={{ alignItems: 'center' }} accessibilityLiveRegion="polite">
            <Text variant="bodyStrong">{r.label}</Text>
            {isCurrent && (
              <Text variant="caption" tone="muted">
                In progress · through today
              </Text>
            )}
          </Stack>
          <IconButton name="chevron-forward" label="Next period" disabled={isCurrent} onPress={() => setAnchor(shiftAnchor(period, anchor, 1))} />
        </Row>
      </View>

      <FadeIn>
        <HeroCard color={c.category.strength}>
          <Row justify="space-between">
            <Row gap={space.sm}>
              <IconTile icon="barbell-outline" color={tileIconColor(c, c.category.strength)} size={36} iconSize={19} />
              <Text variant="overline" tone="muted">
                Training
              </Text>
            </Row>
            <InfoButton topic="report_logging" />
          </Row>
          <Row gap={8} align="flex-end">
            <Text variant="metricLarge">{t.workouts}</Text>
            <Text variant="h3" tone="muted" style={{ marginBottom: 8 }}>
              workout{t.workouts === 1 ? '' : 's'}
              {t.planned ? ` of ${t.planned} planned` : ''}
            </Text>
          </Row>
          <FactRow
            items={[
              { label: 'Time training', value: formatMinutes(t.minutes) },
              { label: 'Hard sets', value: String(t.hardSets) },
              { label: `Volume (${u})`, value: Math.round(fromKg(t.volumeKg, u)).toLocaleString() },
              t.cardio.sessions > 0 && { label: `Cardio · ${t.cardio.sessions}×`, value: formatMinutes(t.cardio.minutes) },
            ]}
          />
        </HeroCard>
      </FadeIn>

      <Masonry max={2}>
        <PanelCard title="Highlights" icon="trophy-outline" iconColor={c.gold}>
          {t.topMuscles.length > 0 && (
            <Stack gap={space.xs}>
              <Text variant="smallStrong" tone="muted">
                Most trained (sets)
              </Text>
              {t.topMuscles.map((m) => {
                const g = muscleGroupOf(m.muscle);
                return (
                  <Row key={m.muscle} justify="space-between">
                    <Row gap={6}>
                      <Dot color={g ? c.muscle[g] : c.textMuted} />
                      <Text variant="small">
                        {MUSCLE_LABELS[m.muscle] ?? m.muscle}
                        {g ? ` · ${g}` : ''}
                      </Text>
                    </Row>
                    <Text variant="small" tone="muted" tabular>
                      {trimNumber(m.sets, 1)}
                    </Text>
                  </Row>
                );
              })}
            </Stack>
          )}
          <Stack gap={space.xs}>
            <Text variant="smallStrong" tone="muted">
              {t.prs.length ? `${t.prs.length} personal record${t.prs.length === 1 ? '' : 's'}` : 'No personal records this period'}
            </Text>
            {t.prs.slice(0, 8).map((p, i) => (
              <Row key={i} gap={6} align="flex-start">
                <Icon name="trophy" size={14} color={c.gold} style={{ marginTop: 2 }} />
                <Text variant="small" style={{ flex: 1 }}>
                  {p.exercise} ·{' '}
                  <Text variant="small" tone="muted">
                    {prValueText(p as never, u, du)}
                  </Text>
                </Text>
              </Row>
            ))}
          </Stack>
        </PanelCard>

        <PanelCard title="Nutrition" icon="nutrition-outline" iconColor={c.protein}>
          {n.avg ? (
            <>
              <FactRow
                items={[
                  { label: n.target ? `Avg calories · target ${n.target.kcal.toLocaleString()}` : 'Avg calories (kcal)', value: Math.round(n.avg.kcal).toLocaleString() },
                  { label: n.target ? `Avg protein · target ${n.target.protein} g` : 'Avg protein', value: `${Math.round(n.avg.protein)} g` },
                ]}
              />
              <Text variant="small" tone="muted">
                Logged {n.loggedDays} of {n.days} day{n.days === 1 ? '' : 's'}
                {n.target ? ` · within 10% of target on ${n.daysNearTarget} day${n.daysNearTarget === 1 ? '' : 's'}` : ''}. On average: carbs {Math.round(n.avg.carbs)} g · fat {Math.round(n.avg.fat)} g · fiber{' '}
                {Math.round(n.avg.fiber)} g.
              </Text>
            </>
          ) : (
            none('Nothing logged this period.')
          )}
        </PanelCard>

        <PanelCard title="Body" icon="scale-outline" iconColor={colors.weight}>
          {r.body.weighIns ? (
            <FactRow
              items={[
                { label: `Trend weight, ${u} (est.)`, value: r.body.endTrendKg == null ? '—' : trimNumber(fromKg(r.body.endTrendKg, u), 1) },
                { label: `Change, ${u} · ${countOf(r.body.weighIns, 'weigh-in')}`, value: r.body.changeKg == null ? '—' : `${r.body.changeKg >= 0 ? '+' : '−'}${trimNumber(Math.abs(fromKg(r.body.changeKg, u)), 1)}` },
              ]}
            />
          ) : (
            none('No weigh-ins this period.')
          )}
        </PanelCard>

        <PanelCard title="Recovery & activity" icon="pulse-outline" iconColor={colors.recovery}>
          <Stack gap={space.sm}>
            <ActivityLine
              color={colors.sleep}
              icon="moon-outline"
              label="Avg sleep"
              value={r.sleep.avgMin == null ? null : formatMinutes(Math.round(r.sleep.avgMin))}
              sub={r.sleep.nights ? countOf(r.sleep.nights, 'night') : 'not logged'}
            />
            <ActivityLine
              color={colors.steps}
              icon="footsteps-outline"
              label="Avg steps"
              value={r.activity.avgSteps == null ? null : Math.round(r.activity.avgSteps).toLocaleString()}
              sub={r.activity.daysWithSteps ? countOf(r.activity.daysWithSteps, 'day') : 'not logged'}
            />
            <ActivityLine
              color={colors.water}
              icon="water-outline"
              label="Avg water"
              value={r.activity.avgWaterMl == null ? null : formatFluid(r.activity.avgWaterMl, prefs.unit_fluid)}
              sub={r.activity.waterDays ? countOf(r.activity.waterDays, 'day') : 'not logged'}
            />
          </Stack>
          {r.sleep.shortNights > 0 && (
            <Text variant="caption" tone="muted">
              {r.sleep.shortNights} night{r.sleep.shortNights > 1 ? 's' : ''} under 6 hours.
            </Text>
          )}
        </PanelCard>

        {r.habits.length > 0 && (
          <PanelCard title="Habits" icon="checkmark-done-outline" iconColor={colors.habits}>
            <Stack gap={space.xs}>
              {r.habits.map((h) => (
                <Row key={h.name} justify="space-between">
                  <Text variant="small">{h.name}</Text>
                  <Text variant="small" tone="muted" tabular>
                    {h.done}
                    {h.scheduled ? ` / ${h.scheduled}` : ''}
                  </Text>
                </Row>
              ))}
            </Stack>
          </PanelCard>
        )}
      </Masonry>

      <Row gap={space.sm}>
        <Button title="Share summary" icon="share-outline" onPress={shareText} style={{ flex: 1 }} />
        <Button title="CSV" icon="document-text-outline" variant="secondary" loading={busy} onPress={() => void exportCsv()} accessibilityLabel="Export this report as CSV" />
      </Row>
      <Text variant="caption" tone="faint">
        Days with nothing logged count as not logged, not as zero. Trend weight and calorie burn are estimates.
      </Text>
    </Screen>
  );
}

function ActivityLine({ color, icon, label, value, sub }: { color: string; icon: 'moon-outline' | 'footsteps-outline' | 'water-outline'; label: string; value: string | null; sub: string }) {
  return (
    <Row gap={space.md} accessible accessibilityLabel={`${label} ${value ?? 'not logged'}, ${sub}`}>
      <IconTile icon={icon} color={color} size={32} iconSize={16} />
      <View style={{ flex: 1 }}>
        <Text variant="smallStrong">{label}</Text>
        <Text variant="caption" tone="muted">
          {sub}
        </Text>
      </View>
      <Text variant="h3" tabular tone={value == null ? 'faint' : 'default'}>
        {value ?? '—'}
      </Text>
    </Row>
  );
}
