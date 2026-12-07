import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { addDays, today, weekday, WEEKDAY_LETTER, type DayKey } from '@/core/dates';
import { walkingKcalFromSteps } from '@/core/health/cardio';
import { pickDaily } from '@/core/health/dedupe';
import { normalizePriority, sourceDescription } from '@/core/health/source';
import { formatDistance } from '@/core/units';
import { latestWeightKg } from '@/db/repos/body';
import { listActivity, setManualActivity, sourceLabel, stepsSeries } from '@/db/repos/health';
import { updatePreferences } from '@/db/repos/settings';
import { MetricHero, useMetricColors } from '@/features/health/dashboard';
import { formatSteps, shortDate } from '@/features/health/format';
import { DayStepper, Note, SourceBadge, SourceNote } from '@/features/health/ui';
import { DetailSplit, FactRow, InfoSection, PanelCard } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { BarChart, Ring } from '@/ui/charts';
import { NumberField, Segmented, Stepper, toast } from '@/ui/inputs';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Badge, Button, IconButton, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['activity_days', 'preferences', 'body_measurements'];

export default function ActivityScreen() {
  const color = useMetricColors().steps;
  const prefs = usePrefs();
  const t = today();
  const [date, setDate] = useState<DayKey>(t);
  const [days, setDays] = useState<7 | 30>(7);
  const goal = prefs.step_goal;
  const pr = normalizePriority(prefs.health_priority);

  const rows = useLive(() => listActivity(date, date), [date], TABLES);
  const series = useLive(() => stepsSeries(addDays(t, -(days - 1)), t, pr), [t, days, pr.join()], TABLES);
  const picked = pickDaily(rows, 'steps', pr).get(date) ?? null;
  const energy = pickDaily(rows, 'active_kcal', pr).get(date) ?? null;
  const weightKg = useLive(() => latestWeightKg(date), [date], TABLES);
  const manual = rows.find((r) => r.source === 'manual');
  const [entry, setEntry] = useState<number | null>(manual?.steps ?? null);
  const [kcalEntry, setKcalEntry] = useState<number | null>(manual?.active_kcal ?? null);
  useEffect(() => setEntry(manual?.steps ?? null), [date, manual?.steps]);
  useEffect(() => setKcalEntry(manual?.active_kcal ?? null), [date, manual?.active_kcal]);
  const walkKcal = energy ? null : walkingKcalFromSteps(picked?.value, weightKg);
  const dirty = entry !== (manual?.steps ?? null) || kcalEntry !== (manual?.active_kcal ?? null);

  const withData = series.filter((s) => s.steps != null);
  const avg = withData.length ? withData.reduce((a, s) => a + s.steps!, 0) / withData.length : null;
  const atGoal = withData.filter((s) => s.steps! >= goal).length;
  const bars = series.map((s, i) => ({ label: days === 7 ? WEEKDAY_LETTER[weekday(s.date)] : i % 7 === 0 ? shortDate(s.date).split(' ')[1] : '', value: s.steps ?? 0 }));

  const save = () => {
    try {
      setManualActivity(date, { steps: entry, active_kcal: kcalEntry });
      toast(entry == null && kcalEntry == null ? 'Manual entry cleared' : 'Saved');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    }
  };
  const move = (i: number, d: -1 | 1) => {
    const next = [...pr];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    updatePreferences({ health_priority: next });
  };
  const other = rows.find((r) => r.source === picked?.source) ?? rows[0];

  const pct = picked ? Math.round((picked.value / goal) * 100) : 0;

  const main = (
    <>
      <MetricHero
        metric="steps"
        label={`Steps · ${date === t ? 'today' : shortDate(date)}`}
        value={picked ? formatSteps(picked.value) : null}
        caption={`${picked ? '' : 'Nothing logged · '}goal ${goal.toLocaleString()} steps`}
        topic="health_steps_goal"
        badge={picked ? <SourceBadge source={picked.source} /> : undefined}
        accessibilityLabel={`${formatSteps(picked?.value)} steps, ${pct} percent of goal`}
        aside={
          <Ring value={picked ? picked.value / goal : 0} size={84} stroke={9} color={color} accessibilityLabel={`${pct} percent of step goal`}>
            <Text variant="smallStrong" tabular>
              {picked ? `${pct}%` : '—'}
            </Text>
          </Ring>
        }
      >
        {other && (other.distance_m || other.flights) ? (
          <Text variant="small" tone="muted" tabular>
            {[other.distance_m ? formatDistance(other.distance_m, prefs.unit_distance, 2) : null, other.flights ? `${other.flights} floors` : null].filter(Boolean).join(' · ')}
            {` · ${sourceLabel(other.source)}`}
          </Text>
        ) : null}
        {energy ? (
          <Text variant="small" tone="muted" tabular accessibilityLabel={`${Math.round(energy.value)} active kilocalories, estimate, ${sourceDescription(energy.source)}`}>
            {Math.round(energy.value).toLocaleString()} active kcal (est.) · {sourceLabel(energy.source)}
          </Text>
        ) : walkKcal ? (
          <Text variant="small" tone="muted" tabular>
            ≈ {walkKcal.toLocaleString()} kcal from walking (est., from steps and your weight)
          </Text>
        ) : null}
      </MetricHero>

      <PanelCard title="Enter manually" icon="create-outline" iconColor={color} hint="For days without a connected device. If several sources have a value for a day, the highest in your priority list is used.">
        <Row gap={space.sm} align="flex-start">
          <NumberField containerStyle={{ flex: 1 }} label={`Steps · ${shortDate(date)}`} value={entry} onChangeValue={setEntry} decimals={0} keyboardType="number-pad" inputMode="numeric" placeholder="e.g. 8400" />
          <NumberField containerStyle={{ flex: 1 }} label="Active energy" value={kcalEntry} onChangeValue={setKcalEntry} decimals={0} suffix="kcal" keyboardType="number-pad" inputMode="numeric" placeholder="Optional" />
        </Row>
        <Text variant="caption" tone="faint">
          Active energy is what your watch or tracker reports (an estimate). Resting heart rate and HRV are under Recovery.
        </Text>
        <Row gap={space.sm}>
          {(manual?.steps != null || manual?.active_kcal != null) && (
            <Button
              title="Clear"
              variant="secondary"
              onPress={() => {
                setEntry(null);
                setKcalEntry(null);
                setManualActivity(date, { steps: null, active_kcal: null });
              }}
            />
          )}
          <Button title="Save" style={{ flex: 1 }} disabled={!dirty} onPress={save} />
        </Row>
      </PanelCard>

      <PanelCard title="History" icon="bar-chart-outline" iconColor={color} hint={`Line = goal (${goal.toLocaleString()} steps)`}>
        <Segmented
          size="sm"
          options={[
            { value: 7, label: '7 days' },
            { value: 30, label: '30 days' },
          ]}
          value={days}
          onChange={setDays}
        />
        <BarChart bars={bars.map((b) => ({ ...b, color }))} goal={goal} />
        <FactRow
          items={[
            { label: `Daily average · ${withData.length} day${withData.length === 1 ? '' : 's'} with data`, value: avg == null ? '—' : formatSteps(avg) },
            { label: 'Days at goal', value: `${atGoal}/${days}` },
          ]}
        />
        <SourceNote sources={series.map((s) => s.source)} />
        <Row justify="space-between" style={{ paddingTop: space.xs }}>
          <Text variant="bodyStrong">Step goal</Text>
          <Stepper value={goal} onChange={(v) => updatePreferences({ step_goal: v })} step={500} min={1000} max={50000} format={(v) => v.toLocaleString()} label="Step goal" />
        </Row>
      </PanelCard>
    </>
  );

  const side = (
    <>
      <InfoSection title="Sources for this day">
        <Group>
          {rows.length ? (
            rows.map((r) => (
              <ListRow
                key={r.id}
                title={sourceLabel(r.source)}
                subtitle={
                  [
                    r.steps != null ? `${formatSteps(r.steps)} steps` : null,
                    r.active_kcal != null ? `${Math.round(r.active_kcal)} kcal (est.)` : null,
                    r.resting_hr ? `resting HR ${Math.round(r.resting_hr)}` : null,
                    r.hrv_ms ? `HRV ${Math.round(r.hrv_ms)} ms` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'No steps'
                }
                right={picked?.source === r.source ? <Badge label="Used for steps" /> : undefined}
              />
            ))
          ) : (
            <ListRow title="No activity data" subtitle="Enter steps, import a file, or connect a health app (native app only)" icon="link-outline" onPress={() => router.push('/health/connections')} />
          )}
        </Group>
      </InfoSection>

      <InfoSection title="Source priority" hint="When sources disagree, the first one with data wins. Applies to steps, sleep, heart rate and cardio.">
        <Group>
          {pr.map((s, i) => (
            <ListRow
              key={s}
              title={`${i + 1}. ${sourceLabel(s)}`}
              right={
                <Row gap={0}>
                  <IconButton name="arrow-up" label={`Move ${sourceLabel(s)} up`} disabled={i === 0} onPress={() => move(i, -1)} />
                  <IconButton name="arrow-down" label={`Move ${sourceLabel(s)} down`} disabled={i === pr.length - 1} onPress={() => move(i, 1)} />
                </Row>
              }
            />
          ))}
        </Group>
      </InfoSection>
      <Note>Step counts and active calories from phones and watches are estimates, and so is the walking energy Forge works out from steps.</Note>
    </>
  );

  return (
    <Screen title="Steps & activity" subtitle="Steps, active energy and data sources" back width="default">
      <DayStepper date={date} onChange={setDate} />
      <DetailSplit main={main} side={side} />
    </Screen>
  );
}
