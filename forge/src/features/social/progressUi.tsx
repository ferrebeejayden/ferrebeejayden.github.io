/** Building blocks for progression on Friends: a friend's shared progression, and notices. */
import { useState } from 'react';
import { View } from 'react-native';

import { formatDay } from '@/core/dates';
import { LEVEL_DISCLAIMER } from '@/core/progression/rules';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { Group, ListRow } from '@/ui/layout';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import type { FriendProgressView } from './progression';
import { RankBadge } from './ui';

const weeksText = (n: number) => `${n} ${n === 1 ? 'week' : 'weeks'}`;

/** Shown wherever friends' progression would appear while "Progression on Friends" is off here. */
export function ProgressionOffNotice({ what = 'Friends’ progression, comparisons and leaderboards are hidden' }: { what?: string }) {
  return (
    <Card>
      <Stack gap={space.xs}>
        <Text variant="bodyStrong">Progression on Friends is off</Text>
        <Text variant="small" tone="muted">
          {what} on this device, and nothing about your progression is shared. You can turn it back on in your progression settings.
        </Text>
      </Stack>
    </Card>
  );
}

/** What someone shares, as this device shows it. Fields they don't share are simply absent. */
export function SharedProgressView({ view, name, asOf }: { view: FriendProgressView; name: string; asOf?: string | null }) {
  const { c } = useTheme();
  const tone = toneColor(c, 'info');
  const [allMastery, setAllMastery] = useState(false);
  if (view.empty)
    return (
      <Text variant="small" tone="muted">
        {name} isn’t sharing any progression.
      </Text>
    );
  const mastery = allMastery ? view.mastery : view.mastery.slice(0, 5);
  return (
    <Stack gap={space.lg}>
      {(view.level != null || view.streakWeeks != null) && (
        <Row gap={space.md}>
          {view.level != null && <Stat label="Level" value={String(view.level)} />}
          {view.streakWeeks != null && <Stat label="Weekly streak" value={weeksText(view.streakWeeks)} />}
        </Row>
      )}
      {!!view.attributes.length && (
        <InfoSection icon="body-outline" iconColor={tone} title="Attributes">
          <Group>
            {view.attributes.map((a) => (
              <ListRow key={a.key} dense title={a.label} value={`Level ${a.level}`} />
            ))}
          </Group>
        </InfoSection>
      )}
      {!!view.mastery.length && (
        <InfoSection icon="medal-outline" iconColor={tone} title="Top mastery ranks">
          <Group>
            {mastery.map((m) => (
              <ListRow key={m.exercise_id} dense title={m.name} subtitle={`Mastery level ${m.level}`} right={<RankBadge rank={m.rank} />} accessibilityLabel={`${m.name}, rank ${m.rank}, mastery level ${m.level}`} />
            ))}
          </Group>
          {view.mastery.length > 5 && <Button title={allMastery ? 'Show fewer' : `Show all ${view.mastery.length}`} variant="ghost" size="sm" onPress={() => setAllMastery(!allMastery)} />}
        </InfoSection>
      )}
      {!!view.achievements.length && (
        <InfoSection icon="ribbon-outline" iconColor={tone} title="Pinned achievements">
          <Group>
            {view.achievements.map((a) => (
              <ListRow key={a.id} dense title={a.title} subtitle={`Earned ${formatDay(a.earned_on)}`} />
            ))}
          </Group>
        </InfoSection>
      )}
      <Text variant="caption" tone="faint">
        {asOf ? `As of ${formatDay(asOf)}. ` : ''}
        {LEVEL_DISCLAIMER}
      </Text>
    </Stack>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card style={{ flex: 1 }}>
      <View accessible accessibilityLabel={`${label}: ${value}`}>
        <Text variant="caption" tone="muted">
          {label}
        </Text>
        <Text variant="h2">{value}</Text>
      </View>
    </Card>
  );
}
