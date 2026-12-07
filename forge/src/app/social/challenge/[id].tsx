import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { socialApi } from '@/features/social/api';
import { rememberSettings } from '@/features/social/autopost';
import { Avatar, challengeDates, ErrorCard, METRIC_LABEL, SocialGate, useResult, volumeText } from '@/features/social/ui';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { confirm, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function ChallengeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen back title="Challenge">
      <SocialGate>{(me, account) => <ChallengeBody id={String(id)} meId={me.id} userId={account.userId} />}</SocialGate>
    </Screen>
  );
}

function ChallengeBody({ id, meId, userId }: { id: string; meId: string; userId: string | null }) {
  const { c } = useTheme();
  const tone = toneColor(c, 'gold');
  const prefs = usePrefs();
  const list = useResult(() => socialApi().challenges(), [id]);
  const ch = list.data?.find((c) => c.id === id);
  const board = useResult(async () => (ch?.joined ? socialApi().leaderboard(id) : { ok: true as const, data: [] }), [id, ch?.joined]);
  const [busy, setBusy] = useState(false);

  if (list.error) return <ErrorCard error={list.error} onRetry={() => void list.reload()} />;
  if (!list.data) return null;
  if (!ch) return <EmptyState icon="trophy-outline" title="Challenge not found" message="It may have been deleted, or you are no longer friends with its creator." />;

  const join = async () => {
    setBusy(true);
    let r = await socialApi().joinChallenge(id);
    if (!r.ok && /appear in challenges/i.test(r.error)) {
      setBusy(false);
      const yes = await confirm({
        title: 'Appear in challenges?',
        message: 'Members of challenges you join will see your name and your totals from workouts you post. You can turn this off any time in Friends settings.',
        confirm: 'Turn on',
      });
      if (!yes) return;
      setBusy(true);
      const s = await socialApi().updateSettings({ appear_in_challenges: true });
      if (s.ok && userId) rememberSettings(userId, s.data);
      r = s.ok ? await socialApi().joinChallenge(id) : s;
    }
    setBusy(false);
    if (!r.ok) return toast(r.error);
    toast('Joined');
    void list.reload();
  };

  const score = (row: { workouts: number; sets: number; volume_kg: number }) =>
    ch.metric === 'workouts' ? `${row.workouts} workouts` : ch.metric === 'sets' ? `${row.sets} sets` : volumeText(row.volume_kg, prefs.unit_weight);

  return (
    <Stack gap={space.lg}>
      <Card>
        <Stack gap={space.xs}>
          <Text variant="h2">{ch.title}</Text>
          <Text variant="small" tone="muted">
            {METRIC_LABEL[ch.metric]} · {challengeDates(ch)}
          </Text>
          <Text variant="small" tone="muted">
            Started by {ch.owner_id === meId ? 'you' : (ch.owner?.display_name ?? 'a friend')} · {ch.members} joined
          </Text>
        </Stack>
      </Card>
      {ch.joined ? (
        <InfoSection icon="podium-outline" iconColor={tone} title="Leaderboard" hint="From workouts members posted to Friends. Volume counts weight on the bar only.">
          {board.error && <ErrorCard error={board.error} onRetry={() => void board.reload()} />}
          {board.data && !board.data.length && <Text tone="muted">No posted workouts in this date range yet.</Text>}
          {!!board.data?.length && (
            <Group>
              {board.data.map((r, i) => (
                <ListRow key={r.user_id} left={<Avatar profile={r} size={32} />} title={`${i + 1}. ${r.display_name}${r.is_me ? ' (you)' : ''}`} subtitle={`@${r.handle}`} value={score(r)} />
              ))}
            </Group>
          )}
        </InfoSection>
      ) : (
        <Button title="Join challenge" icon="enter-outline" loading={busy} disabled={busy} onPress={() => void join()} />
      )}
      {ch.joined && (
        <Button
          title="Leave challenge"
          variant="secondary"
          onPress={async () => {
            const r = await socialApi().leaveChallenge(id);
            toast(r.ok ? 'Left the challenge' : r.error);
            void list.reload();
          }}
        />
      )}
      {ch.owner_id === meId && (
        <Button
          title="Delete challenge"
          variant="danger"
          onPress={async () => {
            if (!(await confirm({ title: 'Delete this challenge?', message: 'It disappears for every member. Posts are not affected.', confirm: 'Delete', destructive: true }))) return;
            const r = await socialApi().deleteChallenge(id);
            if (!r.ok) return toast(r.error);
            toast('Challenge deleted');
            router.back();
          }}
        />
      )}
    </Stack>
  );
}
