import { useEffect, useState } from 'react';
import { Linking } from 'react-native';

import { WEEKDAY_SHORT } from '@/core/dates';
import { updatePreferences, type NotificationPrefs } from '@/db/repos/settings';
import { intervalTimes } from '@/features/settings/reminders';
import { TimeInput } from '@/features/settings/TimeInput';
import { usePrefs } from '@/hooks/usePrefs';
import { ensurePermission, hasPermission } from '@/services/notifications';
import { Stepper, SwitchRow } from '@/ui/inputs';
import { Group, Screen, Section } from '@/ui/layout';
import { Button, Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export default function NotificationSettings() {
  const p = usePrefs();
  const n = p.notifications;
  const [granted, setGranted] = useState<boolean | null>(null);
  useEffect(() => {
    void hasPermission().then(setGranted);
  }, []);
  const set = <K extends keyof NotificationPrefs>(k: K, patch: Partial<NotificationPrefs[K]>) => updatePreferences({ notifications: { ...n, [k]: { ...n[k], ...patch } } });

  return (
    <Screen back title="Notifications">
      {granted === false && (
        <Card>
          <Stack gap={space.sm}>
            <Text variant="smallStrong">Notifications are off for Forge</Text>
            <Text variant="small" tone="muted">
              Reminders and the rest-timer alert need permission. Everything else works without it.
            </Text>
            <Row gap={space.sm}>
              <Button title="Allow" size="sm" onPress={async () => setGranted(await ensurePermission())} />
              <Button title="Open settings" size="sm" variant="secondary" onPress={() => void Linking.openSettings()} />
            </Row>
          </Stack>
        </Card>
      )}

      <Section title="Quiet hours" hint="No reminders during these hours. The rest timer still alerts during a workout.">
        <SwitchRow label="Quiet hours" value={n.quiet_hours.enabled} onChange={(v) => set('quiet_hours', { enabled: v })} />
        {n.quiet_hours.enabled && (
          <Row gap={space.sm}>
            <TimeInput label="From" value={p.quiet_start} onChange={(v) => updatePreferences({ quiet_start: v })} />
            <TimeInput label="Until" value={p.quiet_end} onChange={(v) => updatePreferences({ quiet_end: v })} />
          </Row>
        )}
      </Section>

      <Section title="Training">
        <Group>
          <SwitchRow label="Rest timer finished" value={n.rest_timer.enabled} onChange={(v) => set('rest_timer', { enabled: v })} />
          <SwitchRow label="Workout reminders" hint="Only on days with a planned workout — never on rest days." value={n.workouts.enabled} onChange={(v) => set('workouts', { enabled: v })} />
        </Group>
        {n.workouts.enabled && <TimeInput label="Remind at" value={n.workouts.time} onChange={(v) => set('workouts', { time: v })} />}
      </Section>

      <Section title="Nutrition">
        <SwitchRow label="Meal logging reminders" value={n.meals.enabled} onChange={(v) => set('meals', { enabled: v })} />
        {n.meals.enabled && (
          <Row gap={space.sm}>
            {n.meals.times.map((t, i) => (
              <TimeInput key={i} label={['Breakfast', 'Lunch', 'Dinner', 'Snack'][i] ?? `Meal ${i + 1}`} value={t} onChange={(v) => set('meals', { times: n.meals.times.map((x, j) => (j === i ? v : x)) })} />
            ))}
          </Row>
        )}
        <SwitchRow label="Weekly check-in" hint="Review weight trend and nutrition targets." value={n.weekly_checkin.enabled} onChange={(v) => set('weekly_checkin', { enabled: v })} />
        {n.weekly_checkin.enabled && (
          <Stack gap={space.sm}>
            <Row gap={space.xs} wrap>
              {WEEKDAY_SHORT.map((d, i) => (
                <Chip key={d} label={d} selected={n.weekly_checkin.weekday === i} onPress={() => set('weekly_checkin', { weekday: i })} />
              ))}
            </Row>
            <TimeInput label="Time" value={n.weekly_checkin.time} onChange={(v) => set('weekly_checkin', { time: v })} />
          </Stack>
        )}
      </Section>

      <Section title="Health">
        <SwitchRow label="Water reminders" value={n.water.enabled} onChange={(v) => set('water', { enabled: v })} />
        {n.water.enabled && (
          <Stack gap={space.sm}>
            <Row gap={space.sm}>
              <TimeInput label="From" value={n.water.start} onChange={(v) => set('water', { start: v })} />
              <TimeInput label="Until" value={n.water.end} onChange={(v) => set('water', { end: v })} />
            </Row>
            <Stepper label="Every" value={n.water.everyMin} step={30} min={30} max={360} format={(v) => (v % 60 ? `${Math.floor(v / 60)}h ${v % 60}m` : `${v / 60}h`)} onChange={(v) => set('water', { everyMin: v })} />
            <Text variant="caption" tone="faint">
              {intervalTimes(n.water.start, n.water.end, n.water.everyMin).join(' · ')}
            </Text>
          </Stack>
        )}
        <SwitchRow label="Morning weigh-in" value={n.weigh_in.enabled} onChange={(v) => set('weigh_in', { enabled: v })} />
        {n.weigh_in.enabled && <TimeInput label="Time" value={n.weigh_in.time} onChange={(v) => set('weigh_in', { time: v })} />}
        <SwitchRow label="Step check" value={n.steps.enabled} onChange={(v) => set('steps', { enabled: v })} />
        {n.steps.enabled && <TimeInput label="Time" value={n.steps.time} onChange={(v) => set('steps', { time: v })} />}
        <SwitchRow label="Bedtime wind-down" hint="Uses the bedtime from your sleep schedule." value={n.bedtime.enabled} onChange={(v) => set('bedtime', { enabled: v })} />
        {n.bedtime.enabled && <Stepper label="Minutes before bedtime" value={n.bedtime.minutesBefore} step={15} min={0} max={120} onChange={(v) => set('bedtime', { minutesBefore: v })} />}
        <SwitchRow label="Supplement & habit reminders" hint="Set times on each supplement or habit." value={n.supplements.enabled} onChange={(v) => set('supplements', { enabled: v })} />
      </Section>
    </Screen>
  );
}
