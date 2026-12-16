import { useEffect, useState, type ReactNode } from 'react';
import { Linking, Platform, View } from 'react-native';

import { today, WEEKDAY_SHORT, weekdayOrder } from '@/core/dates';
import { describeRecurrence, REMINDER_PLATFORM_LABELS, REMINDER_SUPPORT, reminderSummary } from '@/core/health/reminders';
import { formatHmText } from '@/core/timeFormat';
import { photoDates } from '@/db/repos/body';
import { updatePreferences, type NotificationPrefs } from '@/db/repos/settings';
import { setPhotoSchedule } from '@/features/body/photoData';
import { describePhotoSchedule, normalizePhotoSchedule } from '@/features/body/photoSchedule';
import { PhotoScheduleEditor } from '@/features/body/PhotoScheduleEditor';
import { useLive } from '@/hooks/useLive';
import { useReminderPlatform } from '@/features/health/DueNow';
import { calendarReminders, exportRemindersCalendar, getExtraReminders, intervalTimes, setExtraReminder } from '@/features/settings/reminders';
import { TimeInput } from '@/features/settings/TimeInput';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { ensurePermission, hasPermission } from '@/services/notifications';
import { Stepper, SwitchRow, toast } from '@/ui/inputs';
import { Group, Screen } from '@/ui/layout';
import { Button, Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

/** Settings revealed under a switch, inside the same group. */
function Detail({ children }: { children: ReactNode }) {
  return <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm }}>{children}</View>;
}

export default function NotificationSettings() {
  const { c } = useTheme();
  const tone = toneColor(c, 'warning');
  const p = usePrefs();
  const n = p.notifications;
  const web = Platform.OS === 'web';
  const [granted, setGranted] = useState<boolean | null>(null);
  useEffect(() => {
    if (!web) void hasPermission().then(setGranted);
  }, [web]);
  const set = <K extends keyof NotificationPrefs>(k: K, patch: Partial<NotificationPrefs[K]>) => updatePreferences({ notifications: { ...n, [k]: { ...n[k], ...patch } } });
  const mealTimes = n.meals.times;
  const photos = normalizePhotoSchedule(n.progress_photos);
  const lastPhoto = useLive(() => photoDates()[0] ?? null, [], ['progress_photos']);
  const platform = useReminderPlatform();
  const support = REMINDER_SUPPORT[platform];
  const extra = useLive(getExtraReminders, [], ['preferences']);
  const calendar = useLive(calendarReminders, [], ['preferences', 'profile']);
  const exportCalendar = async () => {
    try {
      const r = await exportRemindersCalendar();
      if (r === 'downloaded' || r === 'saved') toast('Calendar file saved. Open it to add the reminders to your calendar.');
    } catch {
      toast('Could not create the calendar file');
    }
  };

  return (
    <Screen back title="Notifications" subtitle="Reminders, alerts and quiet hours">
      <InfoSection icon="information-circle-outline" iconColor={c.info} title="What reminders do here" hint={REMINDER_PLATFORM_LABELS[platform]}>
        <Card level={2}>
          <Stack gap={space.sm}>
            <Text variant="small">{reminderSummary(platform)}</Text>
            {(
              [
                ['Forge open', support.open],
                ['In the background', support.background],
                ['Forge closed', support.closed],
              ] as const
            ).map(([k, v]) => (
              <Row key={k} gap={space.sm} align="flex-start">
                <Icon name={support.scheduled ? 'checkmark-circle-outline' : 'remove-circle-outline'} size={16} color={support.scheduled ? c.success : c.textMuted} />
                <Text variant="small" tone="muted" style={{ flex: 1 }}>
                  <Text variant="smallStrong">{k}: </Text>
                  {v}
                </Text>
              </Row>
            ))}
            {!support.scheduled && (
              <Text variant="caption" tone="faint">
                In the iPhone and Android apps, reminders are scheduled on the phone and arrive even when Forge is closed.
              </Text>
            )}
          </Stack>
        </Card>
      </InfoSection>

      {!web && granted === false && (
        <Card>
          <Stack gap={space.sm}>
            <Text variant="smallStrong">Notifications are off for Forge</Text>
            <Text variant="small" tone="muted">
              Reminders and the rest-timer alert need permission. Until then, what’s due shows in the app: health reminders on Health, today’s workout on Training. Everything else works without it.
            </Text>
            <Row gap={space.sm}>
              <Button
                title="Allow"
                size="sm"
                onPress={async () => {
                  const ok = await ensurePermission();
                  setGranted(ok);
                  if (!ok) toast('Permission was not granted. Use “Open settings” to turn notifications on.');
                }}
              />
              <Button title="Open settings" size="sm" variant="secondary" onPress={() => void Linking.openSettings().catch(() => toast('Could not open system settings'))} />
            </Row>
          </Stack>
        </Card>
      )}

      <InfoSection icon="calendar-outline" iconColor={tone} title="Add to your calendar" hint="Optional. Your calendar app then reminds you, on any device. Export again after changing times.">
        <Card>
          <Stack gap={space.sm}>
            {calendar.length ? (
              calendar.slice(0, 6).map((r) => (
                <Row key={r.key} justify="space-between" gap={space.sm}>
                  <Text variant="small" style={{ flexShrink: 1 }}>
                    {r.title}
                  </Text>
                  <Text variant="caption" tone="muted" style={{ textAlign: 'right', flexShrink: 1 }}>
                    {describeRecurrence(r)}
                  </Text>
                </Row>
              ))
            ) : (
              <Text variant="small" tone="muted">
                Turn on a reminder below to add it to a calendar.
              </Text>
            )}
            {calendar.length > 6 && (
              <Text variant="caption" tone="muted">
                and {calendar.length - 6} more
              </Text>
            )}
            <Button title={`Save calendar file${calendar.length ? ` (${calendar.length})` : ''}`} icon="download-outline" variant="secondary" disabled={!calendar.length} onPress={() => void exportCalendar()} />
            <Text variant="caption" tone="faint">
              The file holds reminder names and times only, no health data. Workout, photo, habit and supplement reminders aren’t included: they change with your plan, or their names are private.
            </Text>
          </Stack>
        </Card>
      </InfoSection>

      <InfoSection icon="moon-outline" iconColor={tone} title="Quiet hours" hint="No reminders during these hours. The rest timer still alerts during a workout.">
        <Group>
          <SwitchRow label="Quiet hours" value={n.quiet_hours.enabled} onChange={(v) => set('quiet_hours', { enabled: v })} />
          {n.quiet_hours.enabled && (
            <Detail>
              <Row gap={space.sm} align="flex-start">
                <TimeInput label="From" value={p.quiet_start} onChange={(v) => updatePreferences({ quiet_start: v })} />
                <TimeInput label="Until" value={p.quiet_end} onChange={(v) => updatePreferences({ quiet_end: v })} />
              </Row>
            </Detail>
          )}
        </Group>
      </InfoSection>

      <InfoSection icon="barbell-outline" iconColor={tone} title="Training">
        <Group>
          <SwitchRow
            label="Rest timer finished"
            hint={web ? 'Beeps, vibrates where supported and can show a notification while Forge is running. A paused or closed web app can’t alert.' : undefined}
            value={n.rest_timer.enabled}
            onChange={(v) => set('rest_timer', { enabled: v })}
          />
          <SwitchRow label="Workout reminders" hint="Only on days with a planned workout, never on rest days." value={n.workouts.enabled} onChange={(v) => set('workouts', { enabled: v })} />
          {n.workouts.enabled && (
            <Detail>
              <TimeInput label="Remind at" value={n.workouts.time} onChange={(v) => set('workouts', { time: v })} />
            </Detail>
          )}
        </Group>
      </InfoSection>

      <InfoSection icon="nutrition-outline" iconColor={tone} title="Nutrition">
        <Group>
          <SwitchRow label="Meal logging reminders" value={n.meals.enabled} onChange={(v) => set('meals', { enabled: v })} />
          {n.meals.enabled && (
            // Two per row: four HH:MM fields don't fit side by side on a phone.
            <Detail>
              {Array.from({ length: Math.ceil(mealTimes.length / 2) }, (_, r) => (
                <Row key={r} gap={space.sm} align="flex-start">
                  {mealTimes.slice(r * 2, r * 2 + 2).map((t, k) => {
                    const i = r * 2 + k;
                    return <TimeInput key={i} label={['Breakfast', 'Lunch', 'Dinner', 'Snack'][i] ?? `Meal ${i + 1}`} value={t} onChange={(v) => set('meals', { times: mealTimes.map((x, j) => (j === i ? v : x)) })} />;
                  })}
                  {mealTimes.length % 2 === 1 && r === Math.floor(mealTimes.length / 2) && <View style={{ flex: 1 }} />}
                </Row>
              ))}
            </Detail>
          )}
          <SwitchRow label="Weekly check-in" hint="Review weight trend and nutrition targets." value={n.weekly_checkin.enabled} onChange={(v) => set('weekly_checkin', { enabled: v })} />
          {n.weekly_checkin.enabled && (
            <Detail>
              <Row gap={space.xs} wrap>
                {weekdayOrder(p.week_start).map((i) => (
                  <Chip key={i} label={WEEKDAY_SHORT[i]} selected={n.weekly_checkin.weekday === i} onPress={() => set('weekly_checkin', { weekday: i })} />
                ))}
              </Row>
              <TimeInput label="Time" value={n.weekly_checkin.time} onChange={(v) => set('weekly_checkin', { time: v })} />
            </Detail>
          )}
        </Group>
      </InfoSection>

      <InfoSection icon="heart-outline" iconColor={tone} title="Health">
        <Group>
          <SwitchRow label="Water reminders" hint="A nudge to log a drink. Forge doesn’t reward drinking more than your goal." value={n.water.enabled} onChange={(v) => set('water', { enabled: v })} />
          {n.water.enabled && (
            <Detail>
              <Row gap={space.sm} align="flex-start">
                <TimeInput label="From" value={n.water.start} onChange={(v) => set('water', { start: v })} />
                <TimeInput label="Until" value={n.water.end} onChange={(v) => set('water', { end: v })} />
              </Row>
              <Stepper
                showLabel
                label="Every"
                value={n.water.everyMin}
                step={30}
                min={30}
                max={360}
                format={(v) => (v % 60 ? `${Math.floor(v / 60)}h ${v % 60}m` : `${v / 60}h`)}
                onChange={(v) => set('water', { everyMin: v })}
              />
              <Text variant="caption" tone="faint">
                {intervalTimes(n.water.start, n.water.end, n.water.everyMin)
                  .map((t) => formatHmText(t))
                  .join(' · ')}
              </Text>
            </Detail>
          )}
          <SwitchRow label="Morning weigh-in" value={n.weigh_in.enabled} onChange={(v) => set('weigh_in', { enabled: v })} />
          {n.weigh_in.enabled && (
            <Detail>
              <TimeInput label="Time" value={n.weigh_in.time} onChange={(v) => set('weigh_in', { time: v })} />
            </Detail>
          )}
          <SwitchRow label="Step check" value={n.steps.enabled} onChange={(v) => set('steps', { enabled: v })} />
          {n.steps.enabled && (
            <Detail>
              <TimeInput label="Time" value={n.steps.time} onChange={(v) => set('steps', { time: v })} />
            </Detail>
          )}
          <SwitchRow label="Readiness check-in" hint="Daily: how you slept and how you feel. Optional." value={extra.readiness_checkin.enabled} onChange={(v) => setExtraReminder('readiness_checkin', { enabled: v })} />
          {extra.readiness_checkin.enabled && (
            <Detail>
              <TimeInput label="Time" value={extra.readiness_checkin.time} onChange={(v) => setExtraReminder('readiness_checkin', { time: v })} />
            </Detail>
          )}
          <SwitchRow label="Bedtime wind-down" hint="Uses the bedtime from your sleep schedule." value={n.bedtime.enabled} onChange={(v) => set('bedtime', { enabled: v })} />
          {n.bedtime.enabled && (
            <Detail>
              <Stepper showLabel label="Minutes before bedtime" value={n.bedtime.minutesBefore} step={15} min={0} max={120} format={(v) => `${v} min`} onChange={(v) => set('bedtime', { minutesBefore: v })} />
            </Detail>
          )}
          <SwitchRow label="Supplement & habit reminders" hint="Set times on each supplement or habit." value={n.supplements.enabled} onChange={(v) => set('supplements', { enabled: v })} />
        </Group>
      </InfoSection>

      <InfoSection icon="cloud-download-outline" iconColor={tone} title="Backups" hint="Forge keeps your data on this device. A backup file protects it if the device or browser data is lost.">
        <Group>
          <SwitchRow label="Backup reminder" value={extra.backup.enabled} onChange={(v) => setExtraReminder('backup', { enabled: v })} />
          {extra.backup.enabled && (
            <Detail>
              <Row gap={space.xs} wrap>
                {([1, 2, 4] as const).map((w) => (
                  <Chip key={w} label={w === 1 ? 'Every week' : `Every ${w} weeks`} selected={extra.backup.everyWeeks === w} onPress={() => setExtraReminder('backup', { everyWeeks: w })} />
                ))}
              </Row>
              <Row gap={space.xs} wrap>
                {weekdayOrder(p.week_start).map((i) => (
                  <Chip key={i} label={WEEKDAY_SHORT[i]} selected={extra.backup.weekday === i} onPress={() => setExtraReminder('backup', { weekday: i })} />
                ))}
              </Row>
              <TimeInput label="Time" value={extra.backup.time} onChange={(v) => setExtraReminder('backup', { time: v })} />
              <Text variant="caption" tone="faint">
                Counted from your last backup. Home also shows a reminder when a backup is due, on every device.
              </Text>
            </Detail>
          )}
        </Group>
      </InfoSection>

      <InfoSection icon="camera-outline" iconColor={tone} title="Progress photos" hint="Photos stay on this device. The reminder only opens Forge’s photo screen.">
        <Group>
          <SwitchRow label="Progress photo reminders" hint={describePhotoSchedule(photos, lastPhoto)} value={photos.enabled} onChange={(v) => setPhotoSchedule({ enabled: v })} />
          {photos.enabled && (
            <Detail>
              <PhotoScheduleEditor value={photos} onChange={setPhotoSchedule} weekStart={p.week_start} lastPhoto={lastPhoto} today={today()} />
            </Detail>
          )}
        </Group>
      </InfoSection>
    </Screen>
  );
}
