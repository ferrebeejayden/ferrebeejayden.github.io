import { router } from 'expo-router';
import { useState } from 'react';

import { today } from '@/core/dates';
import { socialApi } from '@/features/social/api';
import { rememberSettings, runProgressSync } from '@/features/social/autopost';
import { LEADERBOARD_INFO, leaderboardAccess, mondayOf, scoreText } from '@/features/social/progression';
import { ProgressionOffNotice } from '@/features/social/progressUi';
import { LEADERBOARD_METRICS, ok, type LeaderboardMetric } from '@/features/social/types';
import { Avatar, ErrorCard, SocialGate, useResult } from '@/features/social/ui';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { confirm, Segmented, toast } from '@/ui/inputs';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function LeaderboardScreen() {
  return (
    <Screen back title="Leaderboards" subtitle="Opt-in, among friends">
      <SocialGate>{(_me, account) => <Body userId={account.userId!} />}</SocialGate>
    </Screen>
  );
}

const WEEK_OPTIONS = [
  { value: 1, label: 'This week' },
  { value: 4, label: '4 weeks' },
  { value: 12, label: '12 weeks' },
];

function Body({ userId }: { userId: string }) {
  const { c } = useTheme();
  const prefs = usePrefs().progression;
  const settings = useResult(() => socialApi().getSettings(), []);
  const access = leaderboardAccess(prefs, settings.data);
  const [metric, setMetric] = useState<LeaderboardMetric>('consistency');
  const [weeks, setWeeks] = useState(4);
  const [busy, setBusy] = useState(false);
  const board = useResult(async () => {
    if (access !== 'ready') return ok([]);
    // Send this week's summary first, so your own row is current.
    await runProgressSync();
    return socialApi().progressLeaderboard(metric, weeks, mondayOf(today()));
  }, [access, metric, weeks]);

  const setAppear = async (on: boolean) => {
    setBusy(true);
    const r = await socialApi().updateSettings({ appear_on_leaderboards: on });
    setBusy(false);
    if (!r.ok) return toast(r.error);
    rememberSettings(userId, r.data);
    void runProgressSync({ force: true }).then(() => board.reload());
    void settings.reload();
  };

  if (settings.error) return <ErrorCard error={settings.error} onRetry={() => void settings.reload()} />;
  if (!settings.data) return null;
  if (access === 'hidden') return <ProgressionOffNotice what="Leaderboards are hidden" />;

  if (access === 'opt_in')
    return (
      <Card>
        <Stack gap={space.md}>
          <Text variant="h3">Leaderboards are opt-in</Text>
          <Text variant="small" tone="muted">
            Friends who also appear see a small weekly summary from you: training days, completed workouts, personal records, exercises that beat last time, planned sessions done and mastery levels gained. Nothing else,
            and no body weight, nutrition or health data. Turn it off any time and your summaries are deleted.
          </Text>
          <Button
            title="Appear on leaderboards"
            loading={busy}
            disabled={busy}
            onPress={async () => {
              const yes = await confirm({
                title: 'Appear on leaderboards?',
                message: 'Friends who also appear on leaderboards will see your weekly training summary. You can turn this off in Friends settings.',
                confirm: 'Turn on',
              });
              if (yes) await setAppear(true);
            }}
          />
          <Text variant="caption" tone="faint">
            Not interested? You don’t need leaderboards for anything else in Forge.
          </Text>
        </Stack>
      </Card>
    );

  const info = LEADERBOARD_INFO[metric];
  const rows = board.data ?? [];
  const scored = rows.filter((r) => r.score != null);
  // Friends with nothing shared for these weeks are left out, not listed as zero.
  const unscored = rows.filter((r) => r.score == null && r.is_me);
  const othersOn = rows.some((r) => !r.is_me);
  return (
    <Stack gap={space.lg}>
      <Row gap={space.xs} wrap>
        {LEADERBOARD_METRICS.map((m) => (
          <Chip key={m} label={LEADERBOARD_INFO[m].label} selected={metric === m} onPress={() => setMetric(m)} />
        ))}
      </Row>
      <Segmented value={weeks} onChange={setWeeks} options={WEEK_OPTIONS} accessibilityLabel="Weeks" />
      <InfoSection icon="podium-outline" iconColor={toneColor(c, 'gold')} title={info.label} hint={info.explain}>
        {board.error && <ErrorCard error={board.error} onRetry={() => void board.reload()} />}
        {board.data && !scored.some((r) => !r.is_me) && (
          <Text variant="small" tone="muted">
            {othersOn ? 'No summaries from friends for these weeks yet.' : 'No friends on leaderboards yet. Friends appear here once they turn on “Appear on leaderboards”.'}
          </Text>
        )}
        {!!rows.length && (
          <Group>
            {scored.map((r, i) => (
              <ListRow
                key={r.user_id}
                left={<Avatar profile={r} size={32} />}
                title={`${i + 1}. ${r.display_name}${r.is_me ? ' (you)' : ''}`}
                subtitle={scoreText(metric, r)}
                onPress={r.is_me ? undefined : () => router.push({ pathname: '/social/friend/[id]', params: { id: r.user_id } })}
              />
            ))}
            {unscored.map((r) => (
              <ListRow key={r.user_id} left={<Avatar profile={r} size={32} />} title={`${r.display_name}${r.is_me ? ' (you)' : ''}`} subtitle={scoreText(metric, r)} />
            ))}
          </Group>
        )}
      </InfoSection>
      <Text variant="caption" tone="faint">
        Worked out on the Friends server from the weekly summaries people chose to share. Weeks run Monday to Sunday. A quiet week is fine; rest is part of training.
      </Text>
      <Button title="Stop appearing on leaderboards" variant="secondary" loading={busy} disabled={busy} onPress={() => void setAppear(false)} />
    </Stack>
  );
}
