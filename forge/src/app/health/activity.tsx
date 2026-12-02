import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { addDays, today, weekday, WEEKDAY_LETTER, type DayKey } from '@/core/dates';
import { pickDaily } from '@/core/health/dedupe';
import { formatDistance } from '@/core/units';
import { listActivity, setManualSteps, sourceLabel, stepsSeries } from '@/db/repos/health';
import { updatePreferences } from '@/db/repos/settings';
import { formatSteps, shortDate } from '@/features/health/format';
import { DayStepper, Note } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { BarChart, Ring } from '@/ui/charts';
import { NumberField, Segmented, Stepper, toast } from '@/ui/inputs';
import { Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { Badge, Button, Card, IconButton, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['activity_days', 'preferences'];

export default function ActivityScreen() {
  const prefs = usePrefs();
  const t = today();
  const [date, setDate] = useState<DayKey>(t);
  const [days, setDays] = useState<7 | 30>(7);
  const goal = prefs.step_goal;
  const pr = prefs.health_priority;

  const rows = useLive(() => listActivity(date, date), [date], TABLES);
  const series = useLive(() => stepsSeries(addDays(t, -(days - 1)), t, pr), [t, days, pr.join()], TABLES);
  const picked = pickDaily(rows, 'steps', pr).get(date) ?? null;
  const manual = rows.find((r) => r.source === 'manual');
  const [entry, setEntry] = useState<number | null>(manual?.steps ?? null);
  useEffect(() => setEntry(manual?.steps ?? null), [date, manual?.steps]);

  const withData = series.filter((s) => s.steps != null);
  const avg = withData.length ? withData.reduce((a, s) => a + s.steps!, 0) / withData.length : null;
  const atGoal = withData.filter((s) => s.steps! >= goal).length;
  const bars = series.map((s, i) => ({ label: days === 7 ? WEEKDAY_LETTER[weekday(s.date)] : i % 7 === 0 ? shortDate(s.date).split(' ')[1] : '', value: s.steps ?? 0 }));

  const save = () => {
    try {
      setManualSteps(date, entry);
      toast(entry == null ? 'Manual steps cleared' : `Saved ${formatSteps(entry)} steps`);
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

  return (
    <Screen title="Steps & activity" back>
      <DayStepper date={date} onChange={setDate} />
      <Card style={{ gap: space.md }}>
        <Row gap={space.lg}>
          <Ring value={picked ? picked.value / goal : 0} size={88} stroke={9} accessibilityLabel={`${formatSteps(picked?.value)} steps, ${picked ? Math.round((picked.value / goal) * 100) : 0} percent of goal`}>
            <Text variant="smallStrong" tabular>
              {picked ? `${Math.round((picked.value / goal) * 100)}%` : '—'}
            </Text>
          </Ring>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="overline" tone="muted">
              Steps
            </Text>
            <Text variant="metric">{formatSteps(picked?.value)}</Text>
            <Text variant="small" tone="muted" tabular>
              of {goal.toLocaleString()} goal{picked ? ` · ${sourceLabel(picked.source)}` : ''}
            </Text>
          </View>
        </Row>
        {other && (other.distance_m || other.active_kcal || other.flights) ? (
          <Text variant="small" tone="muted" tabular>
            {[
              other.distance_m ? formatDistance(other.distance_m, prefs.unit_distance, 2) : null,
              other.active_kcal ? `${Math.round(other.active_kcal)} active kcal (device estimate)` : null,
              other.flights ? `${other.flights} floors` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        ) : null}
      </Card>

      <Section title="Enter steps manually" hint="Useful without a connected device. If several sources have steps for a day, the highest in your priority list is used.">
        <Card style={{ gap: space.md }}>
          <NumberField label={`Steps on ${shortDate(date)}`} value={entry} onChangeValue={setEntry} decimals={0} keyboardType="number-pad" placeholder="e.g. 8400" />
          <Row gap={space.sm}>
            {manual?.steps != null && (
              <Button
                title="Clear"
                variant="secondary"
                onPress={() => {
                  setEntry(null);
                  setManualSteps(date, null);
                }}
              />
            )}
            <Button title="Save" style={{ flex: 1 }} disabled={entry == null && manual?.steps == null} onPress={save} />
          </Row>
        </Card>
      </Section>

      <Section title="History">
        <Segmented
          options={[
            { value: 7, label: '7 days' },
            { value: 30, label: '30 days' },
          ]}
          value={days}
          onChange={setDays}
        />
        <Card style={{ gap: space.sm }}>
          <BarChart bars={bars} goal={goal} />
          <Text variant="caption" tone="faint" tabular>
            Line = goal ({goal.toLocaleString()} steps)
          </Text>
        </Card>
        <Row gap={space.sm}>
          <StatTile label="Daily average" value={avg == null ? '—' : formatSteps(avg)} sub={`${withData.length} day${withData.length === 1 ? '' : 's'} with data`} />
          <StatTile label="Days at goal" value={`${atGoal}/${days}`} />
        </Row>
        <Row justify="space-between" style={{ paddingHorizontal: 2 }}>
          <Text variant="bodyStrong">Step goal</Text>
          <Stepper value={goal} onChange={(v) => updatePreferences({ step_goal: v })} step={500} min={1000} max={50000} format={(v) => v.toLocaleString()} label="Step goal" />
        </Row>
      </Section>

      <Section title="Sources for this day">
        <Group>
          {rows.length ? (
            rows.map((r) => (
              <ListRow
                key={r.id}
                title={sourceLabel(r.source)}
                subtitle={
                  [r.steps != null ? `${formatSteps(r.steps)} steps` : null, r.resting_hr ? `resting HR ${Math.round(r.resting_hr)}` : null, r.hrv_ms ? `HRV ${Math.round(r.hrv_ms)} ms` : null]
                    .filter(Boolean)
                    .join(' · ') || 'No steps'
                }
                right={picked?.source === r.source ? <Badge label="Used" /> : undefined}
              />
            ))
          ) : (
            <ListRow title="No activity data" subtitle="Enter steps above or connect a health app" onPress={() => router.push('/health/connections')} />
          )}
        </Group>
      </Section>

      <Section title="Source priority" hint="When sources disagree, the first one with data wins. Applies to steps, sleep, heart rate and cardio.">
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
      </Section>
      <Note>Step counts and active calories come from your phone or watch and are estimates.</Note>
    </Screen>
  );
}
