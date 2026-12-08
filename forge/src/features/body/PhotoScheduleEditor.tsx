/**
 * Progress photo schedule settings: how often (weekly, every 2 weeks, monthly or every N days),
 * which day, the reminder time and the views to take. Used on the photos screen and in
 * Settings › Notifications. Saving is the caller's (setPhotoSchedule).
 *
 * Reminders are local notifications on iOS and Android. The web app can't send them while it's
 * closed: there the schedule only drives the "due" card on the photos screen.
 */
import { Platform, View } from 'react-native';

import { formatDay, today, WEEKDAY_SHORT, weekdayOrder, type DayKey } from '@/core/dates';
import { TimeInput } from '@/features/settings/TimeInput';
import { usePrefs } from '@/hooks/usePrefs';
import { ensurePermission } from '@/services/notifications';
import { Stepper, SwitchRow, toast } from '@/ui/inputs';
import { Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { setPhotoSchedule } from './photoData';
import { CUSTOM_DAYS, describeDue, describePhotoSchedule, normalizePhotoSchedule, PHOTO_VIEWS, photoDue, SCHEDULE_KINDS, VIEW_LABELS, type PhotoSchedule } from './photoSchedule';

const ordinal = (n: number) => {
  const r10 = n % 10;
  const r100 = n % 100;
  return `${n}${r10 === 1 && r100 !== 11 ? 'st' : r10 === 2 && r100 !== 12 ? 'nd' : r10 === 3 && r100 !== 13 ? 'rd' : 'th'}`;
};

export const WEB_REMINDER_NOTE = 'The web app can’t send reminders while it’s closed. The photos screen shows when your next photos are due, and the iOS and Android apps remind you.';

/** The reminder switch plus the editor, saving as you go (photos screen). */
export function PhotoScheduleSettings({ last }: { last: DayKey | null }) {
  const prefs = usePrefs();
  const s = normalizePhotoSchedule(prefs.notifications.progress_photos);
  return (
    <Stack gap={space.md}>
      <SwitchRow
        label="Remind me"
        hint={Platform.OS === 'web' ? 'Saved for the iOS and Android apps.' : 'A notification on the day, at the time below.'}
        value={s.enabled}
        onChange={(v) => {
          setPhotoSchedule({ enabled: v });
          if (v && Platform.OS !== 'web')
            void ensurePermission().then((ok) => {
              if (!ok) toast('Notifications are off for Forge. Turn them on in system settings to get reminders.');
            });
        }}
      />
      <PhotoScheduleEditor value={s} onChange={setPhotoSchedule} weekStart={prefs.week_start} lastPhoto={last} today={today()} />
    </Stack>
  );
}

export function PhotoScheduleEditor({ value, onChange, weekStart, lastPhoto, today }: { value: PhotoSchedule; onChange: (patch: Partial<PhotoSchedule>) => void; weekStart: number; lastPhoto: DayKey | null; today: DayKey }) {
  const s = normalizePhotoSchedule(value);
  const due = photoDue(s, lastPhoto, today);
  const monthDay = s.monthDay ?? Number((lastPhoto ?? today).slice(8, 10));
  return (
    <Stack gap={space.md}>
      <Stack gap={space.xs}>
        <Text variant="smallStrong" tone="muted">
          How often
        </Text>
        <Row gap={space.xs} wrap>
          {SCHEDULE_KINDS.map((k) => (
            <Chip key={k.value} label={k.label} selected={s.schedule === k.value} onPress={() => onChange(k.value === 'monthly' && !s.monthDay ? { schedule: k.value, monthDay } : { schedule: k.value })} />
          ))}
        </Row>
      </Stack>

      {(s.schedule === 'weekly' || s.schedule === 'biweekly') && (
        <Stack gap={space.xs}>
          <Text variant="smallStrong" tone="muted">
            Day
          </Text>
          <Row gap={space.xs} wrap>
            {weekdayOrder(weekStart).map((i) => (
              <Chip key={i} label={WEEKDAY_SHORT[i]} selected={s.weekday === i} onPress={() => onChange({ weekday: i })} />
            ))}
          </Row>
        </Stack>
      )}
      {s.schedule === 'monthly' && (
        <Stepper
          showLabel
          label="Day of the month"
          hint={monthDay > 28 ? 'In shorter months, the last day of the month.' : undefined}
          value={monthDay}
          min={1}
          max={31}
          format={ordinal}
          onChange={(v) => onChange({ monthDay: v })}
        />
      )}
      {s.schedule === 'custom' && <Stepper showLabel label="Every" value={s.everyDays} min={CUSTOM_DAYS.min} max={CUSTOM_DAYS.max} format={(v) => `${v} days`} onChange={(v) => onChange({ everyDays: v })} />}

      <TimeInput label="Remind at" value={s.time} onChange={(v) => onChange({ time: v })} />

      <Stack gap={space.xs}>
        <Text variant="smallStrong" tone="muted">
          Views to take
        </Text>
        <Row gap={space.xs} wrap>
          {PHOTO_VIEWS.map((v) => {
            const on = s.views.includes(v);
            return (
              <Chip
                key={v}
                label={VIEW_LABELS[v]}
                icon={on ? 'checkmark' : undefined}
                selected={on}
                accessibilityLabel={`${VIEW_LABELS[v]} view`}
                onPress={() => {
                  const next = on ? s.views.filter((x) => x !== v) : PHOTO_VIEWS.filter((x) => x === v || s.views.includes(x));
                  if (next.length) onChange({ views: next });
                }}
              />
            );
          })}
        </Row>
      </Stack>

      <View style={{ gap: 2 }}>
        <Text variant="small">{describePhotoSchedule(s, lastPhoto)}</Text>
        <Text variant="caption" tone="muted">
          {due.state === 'first' ? describeDue(due) : `Next: ${formatDay(due.due, 'long')} · ${describeDue(due)}`}
        </Text>
      </View>
      {Platform.OS === 'web' && (
        <Text variant="caption" tone="faint">
          {WEB_REMINDER_NOTE}
        </Text>
      )}
    </Stack>
  );
}
