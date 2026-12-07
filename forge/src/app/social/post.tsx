import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';

import { relativeDay } from '@/core/dates';
import { db } from '@/db/driver';
import { socialApi } from '@/features/social/api';
import { isPosted, markPosted, rememberSettings } from '@/features/social/autopost';
import { prPost, prSourceId, sessionPrs, workoutPost } from '@/features/social/summary';
import type { FeedItem, PublicProfile } from '@/features/social/types';
import { ErrorCard, PostCard, prLabel, prLine, SocialGate, useResult } from '@/features/social/ui';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { SwitchRow, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function PostScreen() {
  const { session } = useLocalSearchParams<{ session?: string }>();
  return (
    <Screen back title="Post to friends" subtitle="Share a finished workout">
      <SocialGate>{(me, account) => <Body me={me} userId={account.userId!} initial={session ? String(session) : null} />}</SocialGate>
    </Screen>
  );
}

function Body({ me, userId, initial }: { me: PublicProfile; userId: string; initial: string | null }) {
  const { c } = useTheme();
  const tone = toneColor(c, 'info');
  const prefs = usePrefs();
  const settings = useResult(() => socialApi().getSettings(), []);
  const recent = useLive(
    () => db().all<{ id: string; name: string; date: string }>(`SELECT id, name, date FROM workout_sessions WHERE deleted_at IS NULL AND ended_at IS NOT NULL ORDER BY ended_at DESC LIMIT 15`),
    [],
    ['workout_sessions', 'kv:social.posted'],
  );
  const [picked, setPicked] = useState<string | null>(initial);
  const id = picked ?? recent[0]?.id ?? null;
  const post = useMemo(() => (id ? workoutPost(id) : null), [id]);
  const prs = useMemo(() => (id ? sessionPrs(id) : []), [id]);
  const [withWorkout, setWithWorkout] = useState(true);
  const [prPick, setPrPick] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const s = settings.data;

  if (settings.error) return <ErrorCard error={settings.error} onRetry={() => void settings.reload()} />;
  if (!s) return null;
  if (!s.share_workouts && !s.share_prs)
    return (
      <Card>
        <Stack gap={space.md}>
          <Text variant="h3">Sharing is off</Text>
          <Text variant="small" tone="muted">
            Turn on workout sharing to post a finished workout: its name, date, duration, exercises, sets, reps and volume. Body weight, notes and gyms are never included.
          </Text>
          <Button
            title="Turn on workout sharing"
            onPress={async () => {
              const r = await socialApi().updateSettings({ share_workouts: true });
              if (!r.ok) return toast(r.error);
              rememberSettings(userId, r.data);
              void settings.reload();
            }}
          />
          <Button title="All privacy settings" variant="ghost" onPress={() => router.push('/social/settings')} />
        </Stack>
      </Card>
    );
  if (!recent.length) return <EmptyState icon="barbell-outline" title="No finished workouts yet" message="Finish a workout, then come back to share it." />;

  const preview: FeedItem | null = post ? { post: { ...post, id: 'preview', author_id: me.id, created_at: new Date().toISOString() }, author: me, kudos: 0, kudosByMe: false, mine: true } : null;
  const postedWorkout = !!id && isPosted('workout', id);
  const chosenPrs = prs.filter((p) => s.share_prs && (prPick[p.id] ?? false) && !isPosted('pr', prSourceId(p)));
  const sendWorkout = s.share_workouts && withWorkout && !!post && !postedWorkout;

  return (
    <Stack gap={space.lg}>
      <InfoSection icon="barbell-outline" iconColor={tone} title="Workout">
        <Group>
          {recent.slice(0, 6).map((w) => (
            <ListRow
              key={w.id}
              icon={w.id === id ? 'radio-button-on' : 'radio-button-off'}
              title={w.name}
              subtitle={`${relativeDay(w.date)}${isPosted('workout', w.id) ? ' · posted' : ''}`}
              onPress={() => (setPicked(w.id), setPrPick({}))}
              chevron={false}
            />
          ))}
        </Group>
      </InfoSection>
      {s.share_workouts && preview && (
        <InfoSection icon="eye-outline" iconColor={tone} title="Friends will see">
          <PostCard item={preview} unit={prefs.unit_weight} />
          <SwitchRow label={postedWorkout ? 'Already posted' : 'Post this workout'} value={withWorkout && !postedWorkout} onChange={setWithWorkout} />
        </InfoSection>
      )}
      {s.share_workouts && !post && id && <Text tone="muted">This workout has no completed working sets to share.</Text>}
      {s.share_prs && !!prs.length && (
        <InfoSection icon="trophy-outline" iconColor={tone} title="PRs in this workout" hint="Pick the ones to share. PRs that depend on body weight are left out.">
          <Group>
            {prs.map((p) => {
              const done = isPosted('pr', prSourceId(p));
              return (
                <SwitchRow
                  key={p.id}
                  label={`${p.exercise_name}: ${prLabel(p.kind)}`}
                  hint={done ? 'Already shared' : prLine({ pr_kind: p.kind, pr_value: p.value, pr_weight_kg: p.weight_kg, pr_reps: p.reps }, prefs.unit_weight)}
                  value={done || !!prPick[p.id]}
                  onChange={(v) => !done && setPrPick((x) => ({ ...x, [p.id]: v }))}
                />
              );
            })}
          </Group>
        </InfoSection>
      )}
      <Button
        title={busy ? 'Posting…' : 'Post'}
        icon="send-outline"
        disabled={busy || (!sendWorkout && !chosenPrs.length)}
        loading={busy}
        onPress={async () => {
          setBusy(true);
          let failed: string | null = null;
          if (sendWorkout && post) {
            const r = await socialApi().post(post);
            if (r.ok) markPosted('workout', post.source_id);
            else failed = r.error;
          }
          for (const p of chosenPrs) {
            const body = prPost(p, p.exercise_name);
            if (!body) continue;
            const r = await socialApi().post(body);
            if (r.ok) markPosted('pr', body.source_id);
            else failed = r.error;
          }
          setBusy(false);
          if (failed) return toast(failed);
          toast('Posted to friends');
          router.back();
        }}
      />
    </Stack>
  );
}
