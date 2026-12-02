import { useState } from 'react';
import { View } from 'react-native';

import { addDays, dayKey, formatDay, parseDay, startOfDayMs, today, weekday, WEEKDAY_LETTER } from '@/core/dates';
import { KCAL_TOLERANCE, PROTEIN_MIN_FRACTION } from '@/core/nutrition/adherence';
import { formatKcal } from '@/core/nutrition/servings';
import { displayWeight, fromKg } from '@/core/units';
import { COMPLETE_DAYS_TABLE } from '@/db/repos/nutrition';
import { KeyValue, MacroBars } from '@/features/nutrition/components';
import { intakeSummary, weightTrend } from '@/features/nutrition/analytics';
import { nutritionNav } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { BarChart, LineChart, Legend } from '@/ui/charts';
import { Segmented } from '@/ui/inputs';
import { EmptyState, Screen, Section, StatTile } from '@/ui/layout';
import { Card, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

type Period = '7' | '30' | '90';
const PERIODS: { value: Period; label: string }[] = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
];

const shortDate = (d: string) => {
  const x = parseDay(d);
  return `${x.getMonth() + 1}/${x.getDate()}`;
};

export default function InsightsScreen() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const [period, setPeriod] = useState<Period>('7');
  const n = Number(period);
  const to = today();
  const from = addDays(to, -(n - 1));
  const s = useLive(() => intakeSummary(from, to, prefs.week_start), [from, to, prefs.week_start], ['food_entries', 'nutrition_targets', 'profile', COMPLETE_DAYS_TABLE]);
  const trend = useLive(() => weightTrend(from, to), [from, to], ['body_measurements']);

  const target = s.avgTarget;
  const daily = n === 7;
  const bars = daily
    ? s.days.map((d) => ({ label: d.date === to ? 'Today' : WEEKDAY_LETTER[weekday(d.date)], value: Math.round(d.kcal) }))
    : [...s.weeks].reverse().map((w) => ({ label: shortDate(w.weekStart), value: Math.round(w.kcal) }));
  const a = s.adherence;
  const judged = a.days.filter((d) => d.kcalRatio != null).length;
  const trendPts = trend.map((p) => ({ x: startOfDayMs(p.date), y: Number(fromKg(p.trend, u).toFixed(2)), label: formatDay(p.date) }));
  const rawPts = trend.filter((p) => p.raw != null).map((p) => ({ x: startOfDayMs(p.date), y: Number(fromKg(p.raw!, u).toFixed(2)), label: formatDay(p.date) }));
  const change = trend.length >= 2 ? trend[trend.length - 1].trend - trend[0].trend : null;

  return (
    <Screen back title="Nutrition insights" largeTitle={false}>
      <Segmented options={PERIODS} value={period} onChange={setPeriod} />

      {s.averages.days === 0 ? (
        <Card>
          <EmptyState icon="stats-chart-outline" title="Nothing logged in this period" message="Log a few days of food to see averages and trends." action="Log food" onAction={() => nutritionNav.search()} />
        </Card>
      ) : (
        <>
          <Row gap={space.sm}>
            <StatTile label="Avg calories" value={formatKcal(s.averages.kcal)} sub={target ? `Target ${formatKcal(target.kcal)}` : 'kcal / day'} />
            <StatTile label="On target" value={a.rate != null ? `${Math.round(a.rate * 100)}%` : '—'} sub={judged ? `${a.onTarget} of ${judged} days` : 'Set targets first'} />
          </Row>

          <Section title="Calories" hint={daily ? 'Per day.' : 'Weekly average per logged day.'}>
            <Card>
              <Stack gap={space.sm}>
                <BarChart bars={bars} goal={target?.kcal} formatValue={(v) => formatKcal(v)} height={160} />
                <Legend items={[{ label: daily ? 'Calories eaten' : 'Avg calories', color: c.accent }, ...(target ? [{ label: `Target (≈ ${formatKcal(target.kcal)})`, color: c.textFaint }] : [])]} />
              </Stack>
            </Card>
          </Section>

          <Section title="Average macros" hint={`Over ${s.averages.days} logged day${s.averages.days === 1 ? '' : 's'}.`}>
            <Card>
              <MacroBars totals={s.averages} target={target} />
            </Card>
          </Section>

          <Section title="Adherence">
            <Card>
              <KeyValue label="Days logged" value={`${a.logged} of ${n}`} />
              <KeyValue label="Calories within target" value={judged ? `${a.kcalOk} of ${judged}` : '—'} />
              <KeyValue label="Protein target reached" value={judged ? `${a.proteinOk} of ${judged}` : '—'} />
              <KeyValue label="Both (on target)" value={judged ? `${a.onTarget} of ${judged}` : '—'} strong />
            </Card>
            <Text variant="caption" tone="muted">
              {`A day counts as on target when calories are within ±${Math.round(KCAL_TOLERANCE * 100)}% of the day’s target and protein reaches at least ${Math.round(PROTEIN_MIN_FRACTION * 100)}% of its target. Days with nothing logged are left out rather than counted as misses.`}
            </Text>
          </Section>
        </>
      )}

      <Section title="Weight trend" hint="The smoothed trend filters out day-to-day water swings.">
        <Card>
          {trendPts.length >= 2 ? (
            <Stack gap={space.sm}>
              <LineChart
                series={[
                  { points: trendPts, color: c.accent, name: 'Trend' },
                  { points: rawPts, color: c.textMuted, dotsOnly: true, name: 'Weigh-ins' },
                ]}
                height={170}
                formatX={(x) => shortDate(dayKey(x))}
                formatY={(v) => v.toFixed(1)}
                formatTooltip={(p) => `${p.label ?? ''} · ${p.y != null ? p.y.toFixed(1) : ''} ${u}`}
              />
              <Legend
                items={[
                  { label: 'Trend', color: c.accent },
                  { label: 'Weigh-ins', color: c.textMuted },
                ]}
              />
              {change != null && (
                <Text variant="small" tone="muted" tabular>
                  {`Trend ${displayWeight(trend[trend.length - 1].trend, u, 1)} · ${change >= 0 ? '+' : '−'}${Math.abs(fromKg(change, u)).toFixed(1)} ${u} over this period`}
                </Text>
              )}
            </Stack>
          ) : (
            <View style={{ paddingVertical: space.md }}>
              <Text variant="small" tone="muted" center>
                Weigh in a few times to see your trend.
              </Text>
            </View>
          )}
        </Card>
      </Section>

      {!daily && s.weeks.length > 0 && (
        <Section title="Weekly averages">
          <Card>
            {s.weeks.map((w) => (
              <KeyValue key={w.weekStart} label={`Week of ${formatDay(w.weekStart)}`} hint={`${w.days} day${w.days === 1 ? '' : 's'} logged`} value={w.days ? `${formatKcal(w.kcal)} kcal · P ${Math.round(w.protein)} g` : '—'} />
            ))}
          </Card>
        </Section>
      )}

      <Text variant="caption" tone="faint">
        Averages use only days with food logged. All values are estimates based on what you logged.
      </Text>
    </Screen>
  );
}
