import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useEffect, useState } from 'react';

import { addDays, formatMinutes, today, weekday, WEEKDAY_LETTER, type DayKey } from '@/core/dates';
import { walkingKcalFromSteps } from '@/core/health/cardio';
import { goalPercent, hasGoal, NO_GOAL, STEP_GOAL_RANGE, suggestedStepGoal } from '@/core/health/goals';
import { pickDaily } from '@/core/health/dedupe';
import { normalizePriority, sourceDescription } from '@/core/health/source';
import { DEFAULT_STEPS_PER_MIN, monthlyBuckets, periodStats, seriesStart, stepAverages, walkingMinutesEstimate, weeklyBuckets } from '@/core/health/steps';
import { formatDistance } from '@/core/units';
import { latestWeightKg } from '@/db/repos/body';
import { goalAt, goalTimeline } from '@/db/repos/goalHistory';
import { listActivity, listCardio, setManualActivity, sourceLabel, stepsSeries } from '@/db/repos/health';
import { updatePreferences } from '@/db/repos/settings';
import { MetricHero, useMetricColors } from '@/features/health/dashboard';
import { formatSteps, shortDate } from '@/features/health/format';
import { savedStepsMessage, stepsForDay, stepsSourceLine } from '@/features/health/manualSteps';
import { DayStepper, Note, SourceBadge, SourceNote } from '@/features/health/ui';
import { DetailSplit, FactRow, InfoSection, PanelCard } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { backendConfigured } from '@/services/supabase';
import { BarChart, Ring } from '@/ui/charts';
import { NumberField, Segmented, Stepper, toast } from '@/ui/inputs';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Badge, Button, Card, IconButton, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['activity_days', 'preferences', 'body_measurements', 'goal_history'];
const WALKS = new Set(['walking', 'walking_pad', 'incline_walk', 'hiking']);
type Span = 7 | 30 | 'weeks' | 'months';

export default function ActivityScreen() {
  const color = useMetricColors().steps;
  const prefs = usePrefs();
  const profile = useProfile();
  const t = today();
  // The Health tab's empty "Tap to add" tile opens this screen with the entry ready (?enter=1).
  const { enter } = useLocalSearchParams<{ enter?: string }>();
  const [date, setDate] = useState<DayKey>(t);
  const [span, setSpan] = useState<Span>(7);
  // The goal is optional (core/health/goals): without one, counts and averages only.
  const goal = hasGoal(prefs.step_goal) ? prefs.step_goal : null;
  const pr = normalizePriority(prefs.health_priority);
  const ws = prefs.week_start;

  const rows = useLive(() => listActivity(date, date), [date], TABLES);
  // One series covers every view: 12 calendar weeks, 12 calendar months and 90 days.
  const longSeries = useLive(() => stepsSeries(seriesStart(t, ws, 12, 12), t, pr), [t, ws, pr.join()], TABLES);
  const timeline = useLive(() => goalTimeline('step_goal'), [], TABLES);
  const goalFor = (d: DayKey) => goalAt(timeline, d, prefs.step_goal);
  const days = span === 7 || span === 30 ? span : span === 'weeks' ? 84 : 365;
  const series = longSeries.filter((s) => s.date > addDays(t, -days));
  const walks = useLive(() => listCardio({ from: date, to: date }).filter((r) => WALKS.has(r.activity)), [date], ['cardio_sessions', 'preferences']);
  const walkMin = walks.length ? Math.round(walks.reduce((a, r) => a + r.duration_sec, 0) / 60) : null;
  const picked = pickDaily(rows, 'steps', pr).get(date) ?? null;
  // "Apple Health · updated 7:42 am": where the day's count came from and when it last changed.
  const sourceLine = stepsSourceLine(stepsForDay(rows, date, pr));
  const energy = pickDaily(rows, 'active_kcal', pr).get(date) ?? null;
  const weightKg = useLive(() => latestWeightKg(date), [date], TABLES);
  const manual = rows.find((r) => r.source === 'manual');
  const [entry, setEntry] = useState<number | null>(manual?.steps ?? null);
  const [kcalEntry, setKcalEntry] = useState<number | null>(manual?.active_kcal ?? null);
  // The manual form is folded away until asked for.
  const [entryOpen, setEntryOpen] = useState(enter === '1');
  const [priorityOpen, setPriorityOpen] = useState(false);
  useEffect(() => setEntry(manual?.steps ?? null), [date, manual?.steps]);
  useEffect(() => setKcalEntry(manual?.active_kcal ?? null), [date, manual?.active_kcal]);
  const walkKcal = energy ? null : walkingKcalFromSteps(picked?.value, weightKg);
  const dirty = entry !== (manual?.steps ?? null) || kcalEntry !== (manual?.active_kcal ?? null);

  const period = periodStats(longSeries, addDays(t, -(days - 1)), t, goalFor);
  const averages = stepAverages(longSeries, t, ws, goalFor);
  const buckets = span === 'weeks' ? weeklyBuckets(longSeries, t, ws, 12, goalFor) : span === 'months' ? monthlyBuckets(longSeries, t, 12, goalFor) : null;
  const bars = buckets
    ? buckets.map((b, i) => ({ label: span === 'months' || i % 3 === 0 ? b.label : '', value: Math.round(b.avgPerDay ?? 0), missing: b.avgPerDay == null }))
    : series.map((s, i) => ({ label: days === 7 ? WEEKDAY_LETTER[weekday(s.date)] : i % 7 === 0 ? shortDate(s.date).split(' ')[1] : '', value: s.steps ?? 0, missing: s.steps == null }));
  const walkEstimate = walkingMinutesEstimate(picked?.value);
  const avgText = (p: { avgPerDay: number | null; daysWithData: number }) => (p.avgPerDay == null ? '—' : formatSteps(p.avgPerDay));
  const daysText = (n: number) => `${n} day${n === 1 ? '' : 's'} with data`;

  const save = () => {
    try {
      const before = { steps: manual?.steps ?? null, active_kcal: manual?.active_kcal ?? null };
      setManualActivity(date, { steps: entry, active_kcal: kcalEntry });
      setEntryOpen(false);
      const undo = { label: 'Undo', onPress: () => setManualActivity(date, before) };
      // Say which count the day uses when a device above Manual in Source priority has one.
      if (entry !== before.steps) toast(savedStepsMessage(date, entry, stepsForDay(listActivity(date, date), date, pr)), undo);
      else toast(entry == null && kcalEntry == null ? 'Manual entry cleared' : 'Saved', undo);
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

  const pct = picked && goal != null ? goalPercent(picked.value, goal) : 0;
  const caption = goal != null ? `${picked ? '' : 'Nothing logged · '}goal ${goal.toLocaleString()} steps` : picked ? 'No daily goal' : 'Nothing logged';

  const main = (
    <>
      <MetricHero
        metric="steps"
        label={`Steps · ${date === t ? 'today' : shortDate(date)}`}
        value={picked ? formatSteps(picked.value) : null}
        caption={caption}
        topic="health_steps_goal"
        badge={picked ? <SourceBadge hideManual source={picked.source} /> : undefined}
        accessibilityLabel={`${formatSteps(picked?.value)} steps${goal != null ? `, ${pct} percent of goal` : ''}${sourceLine ? `. ${sourceLine}` : ''}`}
        aside={
          goal != null ? (
            <Ring value={picked ? picked.value / goal : 0} size={84} stroke={9} color={color} accessibilityLabel={`${pct} percent of step goal`}>
              <Text variant="smallStrong" tabular>
                {picked ? `${pct}%` : '—'}
              </Text>
            </Ring>
          ) : undefined
        }
      >
        {sourceLine && (
          <Text variant="small" tone="muted" tabular>
            {sourceLine}
          </Text>
        )}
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
        ) : null}
        {walkMin != null && (
          <Text variant="small" tone="muted" tabular>
            {formatMinutes(walkMin)} of walks logged as cardio
          </Text>
        )}
        {(walkEstimate != null || walkKcal) && (
          <Text
            variant="small"
            tone="muted"
            tabular
            accessibilityLabel={`Rough estimates from steps: ${[walkKcal ? `about ${walkKcal} kilocalories from walking` : null, walkEstimate != null ? `about ${walkEstimate} minutes on your feet at ${DEFAULT_STEPS_PER_MIN} steps a minute` : null].filter(Boolean).join(', ')}`}
          >
            {[walkKcal ? `≈ ${walkKcal.toLocaleString()} kcal` : null, walkEstimate != null ? `≈ ${formatMinutes(walkEstimate)} on your feet` : null].filter(Boolean).join(' · ')} (estimates from steps)
          </Text>
        )}
      </MetricHero>
      {/* Entering steps by hand is the main thing to do here on the web, so it sits under the count. */}
      {!entryOpen ? (
        <Group>
          <ListRow
            title={manual?.steps != null ? `Your entry: ${formatSteps(manual.steps)} steps` : `Enter steps for ${date === t ? 'today' : shortDate(date)}`}
            subtitle={manual?.steps != null ? 'Tap to change or clear' : 'For days without a connected device'}
            icon="create-outline"
            iconColor={color}
            onPress={() => setEntryOpen(true)}
          />
        </Group>
      ) : (
        <PanelCard
          title="Enter manually"
          icon="create-outline"
          iconColor={color}
          action="Close"
          onAction={() => setEntryOpen(false)}
          hint="For days without a connected device. If several sources have a value for a day, the highest in your priority list is used."
        >
          <Row gap={space.sm} align="flex-start">
            <NumberField containerStyle={{ flex: 1 }} label={`Steps · ${shortDate(date)}`} autoFocus={enter === '1'} value={entry} onChangeValue={setEntry} decimals={0} plausible="steps" keyboardType="number-pad" inputMode="numeric" placeholder="e.g. 8400" />
            <NumberField
              containerStyle={{ flex: 1 }}
              label="Active energy"
              plausible="activityKcal"
              value={kcalEntry}
              onChangeValue={setKcalEntry}
              decimals={0}
              suffix="kcal"
              keyboardType="number-pad"
              inputMode="numeric"
              placeholder="Optional"
            />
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
      )}

      <PanelCard
        title="History"
        icon="bar-chart-outline"
        iconColor={color}
        hint={[
          buckets ? `Average a day for each ${span === 'weeks' ? 'week' : 'month'}, over days with a count.` : null,
          goal != null ? `Line = ${buckets ? "today's " : ''}goal (${goal.toLocaleString()} steps).` : null,
          'A hollow dot means no count.',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <Segmented
          size="sm"
          options={[
            { value: 7, label: '7 days' },
            { value: 30, label: '30 days' },
            { value: 'weeks', label: 'Weeks' },
            { value: 'months', label: 'Months' },
          ]}
          value={span}
          onChange={setSpan}
        />
        <BarChart bars={bars.map((b) => ({ ...b, color }))} goal={goal ?? undefined} />
        <FactRow
          items={[
            { label: `Average a day · ${daysText(period.daysWithData)}`, value: avgText(period) },
            // Days at goal use the goal in force each day, so earlier goals still count after it's removed.
            ...(goal != null || period.daysAtGoal > 0 ? [{ label: 'Days at goal', value: `${period.daysAtGoal}/${period.daysWithData}` }] : []),
          ]}
        />
        <SourceNote hideManual sources={series.map((s) => s.source)} />
      </PanelCard>
      <Card style={{ gap: space.sm }}>
        <Row justify="space-between" wrap gap={space.sm}>
          <Text variant="bodyStrong">Step goal</Text>
          {goal != null ? (
            <Stepper value={goal} onChange={(v) => updatePreferences({ step_goal: v })} step={500} min={STEP_GOAL_RANGE[0]} max={STEP_GOAL_RANGE[1]} format={(v) => v.toLocaleString()} label="Step goal" />
          ) : (
            <Button title="Set a goal" size="sm" variant="tonal" onPress={() => updatePreferences({ step_goal: suggestedStepGoal(profile.avg_steps) })} accessibilityLabel="Set a daily step goal" />
          )}
        </Row>
        {goal != null ? (
          <Button title="No goal" size="sm" variant="ghost" onPress={() => updatePreferences({ step_goal: NO_GOAL })} accessibilityLabel="Remove the step goal: show counts only" />
        ) : (
          <Text variant="small" tone="muted">
            Optional. Without one you see your counts and averages; nothing counts as missed.
          </Text>
        )}
      </Card>
    </>
  );

  const side = (
    <>
      <PanelCard title="Averages" icon="stats-chart-outline" iconColor={color} hint="Steps a day, over days with a count">
        <FactRow
          items={[
            { label: `This week · ${daysText(averages.week.daysWithData)}`, value: avgText(averages.week) },
            { label: `This month · ${daysText(averages.month.daysWithData)}`, value: avgText(averages.month) },
            { label: `90 days · ${daysText(averages.last90.daysWithData)}`, value: avgText(averages.last90) },
          ]}
        />
      </PanelCard>

      {/* One source you typed in yourself needs no breakdown. */}
      {(rows.length !== 1 || rows[0].source !== 'manual') && (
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
              <ListRow title="No activity data" subtitle="Enter steps or import a file. Live sync needs the iPhone or Android app." icon="link-outline" onPress={() => router.push('/health/connections')} />
            )}
          </Group>
        </InfoSection>
      )}

      {/* Steps from the iPhone Health app arrive through the account's Shortcut (Account › Apple Health). */}
      {backendConfigured() && (
        <Group>
          <ListRow
            title="Apple Health (Shortcuts)"
            subtitle="Bring in steps from your iPhone’s Health app"
            icon="heart-outline"
            onPress={() => router.push('/account/apple-health' as Href)}
          />
        </Group>
      )}

      <InfoSection title="Source priority" hint={priorityOpen ? 'When sources disagree, the first one with data wins. Applies to steps, sleep, heart rate and cardio.' : undefined}>
        <Group>
          {!priorityOpen && <ListRow title={`${sourceLabel(pr[0])} first`} subtitle="Which source wins when two record the same day" onPress={() => setPriorityOpen(true)} />}
          {priorityOpen &&
            pr.map((s, i) => (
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
      <Note>
        Steps are your whole day's count. Walks and runs you log under Cardio are separate sessions, and Forge never adds the two together. Days without a count are left out of averages, not counted as zero, and days at
        goal use the goal you had then. Step counts and active calories from phones and watches are estimates, and so are the walking time and energy Forge works out from steps.
      </Note>
    </>
  );

  return (
    <Screen title="Steps & activity" subtitle="Steps, active energy and data sources" back width="default">
      <DayStepper date={date} onChange={setDate} />
      <DetailSplit main={main} side={side} />
    </Screen>
  );
}
