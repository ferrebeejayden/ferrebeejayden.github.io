/**
 * Small reusable nutrition controls (1.6): the weekly check-in questions and "Was this day fully
 * logged?". Neutral wording only: an incomplete day is a logging fact, never a judgement.
 */
import { addDays, today, type DayKey } from '@/core/dates';
import { CHECKIN_QUESTION_TEXT, CHECKIN_SCALE_QUESTIONS, type CheckinAnswers } from '@/core/nutrition/checkinDecision';
import { dayKind, referenceDayKcal, type DayKind } from '@/core/nutrition/days';
import type { DayStatus } from '@/core/nutrition/days';
import { DAY_STATUS_TABLES, getDayStatus, loggedDays, setDayStatus } from '@/db/repos/nutrition';
import { useLive } from '@/hooks/useLive';
import { Segmented, SwitchRow } from '@/ui/inputs';
import { Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

/** One-tap 1–5 answers plus "my goal changed". Every answer is optional. */
export function CheckinQuestions({ value, onChange }: { value: CheckinAnswers; onChange: (v: CheckinAnswers) => void }) {
  return (
    <Card>
      <Stack gap={space.md}>
        <Stack gap={2}>
          <Text variant="bodyStrong">How was this week?</Text>
          <Text variant="caption" tone="muted">
            Optional. Your answers can hold back or ease a change; they never make it stricter.
          </Text>
        </Stack>
        {CHECKIN_SCALE_QUESTIONS.map((q) => {
          const t = CHECKIN_QUESTION_TEXT[q];
          const v = value[q] ?? null;
          return (
            <Stack key={q} gap={space.xs}>
              <Text variant="smallStrong">{t.title}</Text>
              <Row gap={space.xs} wrap>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Chip
                    key={n}
                    label={String(n)}
                    selected={v === n}
                    onPress={() => onChange({ ...value, [q]: v === n ? null : n })}
                    accessibilityLabel={`${t.title}: ${n} of 5${n === 1 ? `, ${t.low}` : n === 5 ? `, ${t.high}` : ''}${v === n ? ', selected' : ''}`}
                  />
                ))}
              </Row>
              <Row justify="space-between">
                <Text variant="caption" tone="faint">{`1 · ${t.low}`}</Text>
                <Text variant="caption" tone="faint">{`5 · ${t.high}`}</Text>
              </Row>
            </Stack>
          );
        })}
        <SwitchRow label="My goal changed" hint="Forge holds calories and points you to your targets" value={!!value.goalChanged} onChange={(b) => onChange({ ...value, goalChanged: b })} />
      </Stack>
    </Card>
  );
}

type DayChoice = 'auto' | DayStatus;

const AUTO_TEXT: Record<DayKind, string> = {
  complete: 'Marked complete.',
  fasting: 'Marked as a fasting day.',
  auto: 'Looks complete, so it counts (close to your usual day, 3+ meals).',
  incomplete: 'Marked not fully logged: left out of averages and the check-in.',
  partial: 'Looks partly logged, so it’s left out unless you mark it complete.',
  unlogged: 'Nothing logged yet.',
};

/**
 * "Was this day fully logged?" Yes / Not fully / Fasting, or leave it to Forge. Complete and
 * fasting days count in the check-in and Insights; the rest are left out, not counted as low intake.
 */
export function DayLoggedControl({ date, title = 'Was this day fully logged?' }: { date: DayKey; title?: string }) {
  const status = useLive(() => getDayStatus(date), [date], [...DAY_STATUS_TABLES]);
  const kind = useLive(
    () => {
      const days = loggedDays(addDays(date, -27), date);
      const d = days[days.length - 1];
      return d ? dayKind(d, referenceDayKcal(days)) : 'unlogged';
    },
    [date],
    ['food_entries', ...DAY_STATUS_TABLES],
  );
  const choice: DayChoice = status ?? 'auto';
  const isToday = date === today();
  return (
    <Stack gap={space.xs}>
      <Text variant="smallStrong">{title}</Text>
      <Segmented<DayChoice>
        size="sm"
        accessibilityLabel={title}
        value={choice}
        onChange={(v) => setDayStatus(date, v === 'auto' ? null : v)}
        options={[
          { value: 'complete', label: 'Yes' },
          { value: 'incomplete', label: 'Not fully' },
          { value: 'fasting', label: 'Fasted' },
          { value: 'auto', label: 'Let Forge tell' },
        ]}
      />
      <Text variant="caption" tone="muted">
        {isToday && choice === 'auto' ? 'Today is still going, so it isn’t counted yet.' : AUTO_TEXT[kind]}
      </Text>
    </Stack>
  );
}
