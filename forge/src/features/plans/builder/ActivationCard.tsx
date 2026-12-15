/**
 * The builder's last step (1.5.1): how long the plan runs and the day it starts. Activating is
 * the default (the footer's main button); saving as a draft is the alternative. Shows the first
 * workout the choice gives, and warns when another plan is active (the user is asked whether to
 * pause or replace it when they activate).
 */
import { useState } from 'react';

import { formatDay, relativeDay, type DayKey } from '@/core/dates';
import { isRecoverySession } from '@/core/training/planGenerator';
import type { PlanDraft } from '@/core/training/planTypes';
import { CUSTOM_WEEKS, draftStart, firstDayChoices, firstWorkout, LENGTH_CHOICES, lengthText, planLength, type LengthChoice } from '@/features/plans/activation';
import { InfoButton } from '@/ui/components';
import { NumberField } from '@/ui/inputs';
import { Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

/** "Today, Mon, Dec 14", "Tomorrow, Tue, Dec 15" or "Thu, Dec 17". */
export const whenLabel = (d: DayKey, today: DayKey) => {
  const rel = relativeDay(d, today);
  return rel === 'Today' || rel === 'Tomorrow' ? `${rel}, ${formatDay(d, 'short')}` : formatDay(d, 'short');
};

const LENGTH_LABEL = (l: LengthChoice) => (l === 'repeat' ? 'Repeat' : l === 'custom' ? 'Custom' : `${l} weeks`);

export function ActivationCard({
  draft,
  today,
  weekStart,
  length,
  onLength,
  custom,
  onCustom,
  firstDay,
  onFirstDay,
  activeName,
}: {
  draft: PlanDraft;
  today: DayKey;
  weekStart: number;
  length: LengthChoice;
  onLength: (l: LengthChoice) => void;
  custom: number | null;
  onCustom: (n: number | null) => void;
  firstDay: DayKey;
  onFirstDay: (d: DayKey) => void;
  /** The plan followed now, when there is one. */
  activeName: string | null;
}) {
  const { c } = useTheme();
  const [more, setMore] = useState(false);
  const days = firstDayChoices(today, weekStart);
  const len = planLength(length, custom, draft);
  const start = draftStart(draft, firstDay, weekStart);
  const hard = (k: string) => {
    const s = draft.sessions.find((x) => x.key === k);
    return !!s && !isRecoverySession(s);
  };
  const first = firstWorkout(draft, start, hard);
  const firstName = first ? (draft.sessions.find((s) => s.key === first.key)?.name ?? 'Workout') : null;
  const dayLabel = (d: DayKey) => {
    const rel = relativeDay(d, today);
    const nextWeek = d === days.quick[2];
    return rel === 'Today' || rel === 'Tomorrow' ? `${rel} · ${formatDay(d, 'short')}` : nextWeek ? `Next week · ${formatDay(d, 'short')}` : formatDay(d, 'short');
  };
  const chosenIsMore = !days.quick.includes(firstDay);
  return (
    <Card>
      <Stack gap={space.md}>
        <Stack gap={2}>
          <Row gap={4}>
            <Text variant="h3" accessibilityRole="header" style={{ flexShrink: 1 }}>
              Start your plan
            </Text>
            <InfoButton topic="plan_schedule" size={16} label="About how plans are scheduled" />
          </Row>
          <Text variant="small" tone="muted">
            Activating puts every workout on your calendar and shows today’s on Training and Home.
          </Text>
        </Stack>

        <Stack gap={space.xs}>
          <Text variant="small" weight="600">
            Plan length
          </Text>
          <Row gap={space.xs} wrap accessibilityRole="radiogroup" accessibilityLabel="Plan length">
            {LENGTH_CHOICES.map((l) => (
              <Chip key={String(l)} label={LENGTH_LABEL(l)} selected={length === l} onPress={() => onLength(l)} accessibilityLabel={l === 'repeat' ? 'Repeat until I stop it' : l === 'custom' ? 'Custom length' : `${l} weeks`} />
            ))}
          </Row>
          {length === 'custom' && (
            <NumberField
              label="Weeks"
              value={custom}
              onChangeValue={(v) => onCustom(v == null ? null : Math.max(CUSTOM_WEEKS.min, Math.min(CUSTOM_WEEKS.max, Math.round(v))))}
              decimals={0}
              hint={`${CUSTOM_WEEKS.min}–${CUSTOM_WEEKS.max} weeks`}
              containerStyle={{ maxWidth: 200 }}
            />
          )}
          <Text variant="caption" tone="muted">
            {lengthText(len, !!draft.deload)}
          </Text>
        </Stack>

        <Stack gap={space.xs}>
          <Text variant="small" weight="600">
            First day
          </Text>
          <Row gap={space.xs} wrap accessibilityRole="radiogroup" accessibilityLabel="First day">
            {days.quick.map((d) => (
              <Chip key={d} label={dayLabel(d)} selected={firstDay === d} onPress={() => onFirstDay(d)} accessibilityLabel={`Start ${formatDay(d, 'long')}`} />
            ))}
            <Chip label={chosenIsMore && !more ? formatDay(firstDay, 'short') : 'Another day'} icon="calendar-outline" selected={chosenIsMore} onPress={() => setMore(!more)} accessibilityLabel="Choose another day" />
          </Row>
          {more && (
            <Row gap={space.xs} wrap>
              {days.more.map((d) => (
                <Chip
                  key={d}
                  label={formatDay(d, 'short')}
                  selected={firstDay === d}
                  onPress={() => {
                    onFirstDay(d);
                    setMore(false);
                  }}
                  accessibilityLabel={`Start ${formatDay(d, 'long')}`}
                />
              ))}
            </Row>
          )}
          <Row gap={6} align="flex-start">
            <Icon name="play-circle-outline" size={16} color={c.accent} style={{ marginTop: 2 }} />
            <Text variant="small" style={{ flex: 1 }} accessibilityLabel={first ? `First workout: ${firstName}, ${formatDay(first.date, 'long')}` : 'No workout in the first two weeks'}>
              {first ? `First workout: ${firstName} · ${whenLabel(first.date, today)}` : 'No workout in the first two weeks'}
            </Text>
          </Row>
        </Stack>

        {activeName ? (
          <Row gap={6} align="flex-start">
            <Icon name="information-circle-outline" size={16} color={c.textMuted} style={{ marginTop: 2 }} />
            <Text variant="small" tone="muted" style={{ flex: 1 }}>
              You’re following {activeName}. When you activate this plan you choose whether to pause it or replace it; nothing changes before then.
            </Text>
          </Row>
        ) : null}
      </Stack>
    </Card>
  );
}
