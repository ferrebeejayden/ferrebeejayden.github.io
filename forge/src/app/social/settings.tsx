import { router } from 'expo-router';
import { useState } from 'react';

import { socialApi } from '@/features/social/api';
import { forgetSocialCache, rememberSettings, unmarkPosted } from '@/features/social/autopost';
import type { PublicProfile, SocialSettings } from '@/features/social/types';
import { Avatar, ErrorCard, ProfileForm, SocialGate, useResult } from '@/features/social/ui';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { confirm, Sheet, SwitchRow, toast } from '@/ui/inputs';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Button, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function FriendsSettings() {
  return (
    <Screen back title="Friends settings" subtitle="Privacy, posts and what you have shared">
      <SocialGate>{(me, account, refresh) => <Body me={me} userId={account.userId!} refresh={refresh} />}</SocialGate>
    </Screen>
  );
}

function Body({ me, userId, refresh }: { me: PublicProfile; userId: string; refresh: () => void }) {
  const { c } = useTheme();
  const tone = toneColor(c, 'info');
  const settings = useResult(() => socialApi().getSettings(), []);
  const blocked = useResult(() => socialApi().blocked(), []);
  const posts = useResult(() => socialApi().myPosts(), []);
  const shares = useResult(() => socialApi().myShares(), []);
  const [editing, setEditing] = useState(false);
  const s = settings.data;

  const set = async (patch: Partial<SocialSettings>) => {
    const r = await socialApi().updateSettings(patch);
    if (!r.ok) return toast(r.error);
    rememberSettings(userId, r.data);
    void settings.reload();
  };

  return (
    <Stack gap={space.lg}>
      <Group>
        <ListRow left={<Avatar profile={me} size={40} />} title={me.display_name} subtitle={`@${me.handle}`} value="Edit" onPress={() => setEditing(true)} />
      </Group>

      <InfoSection icon="eye-outline" iconColor={tone} title="What friends can see" hint="Everything starts off. Only friends (people you accepted through an invite) ever see what you share.">
        {settings.error && <ErrorCard error={settings.error} onRetry={() => void settings.reload()} />}
        {s && (
          <Group>
            <SwitchRow
              label="Share workouts"
              value={s.share_workouts}
              onChange={(v) => void set(v ? { share_workouts: true } : { share_workouts: false, auto_post_workouts: false })}
              hint="Lets you post finished workouts: name, date, duration, exercises, sets, reps and volume."
              icon="barbell-outline"
            />
            {s.share_workouts && (
              <SwitchRow
                label="Post my workouts automatically"
                value={s.auto_post_workouts}
                onChange={(v) => void set({ auto_post_workouts: v })}
                hint="Only workouts you finish from now on. Earlier ones are never posted automatically."
                icon="flash-outline"
              />
            )}
            <SwitchRow
              label="Share PRs"
              value={s.share_prs}
              onChange={(v) => void set(v ? { share_prs: true } : { share_prs: false, auto_share_prs: false })}
              hint="Lets you post personal records. Records that would reveal your body weight are never shared."
              icon="trophy-outline"
            />
            {s.share_prs && (
              <SwitchRow
                label="Share new PRs automatically"
                value={s.auto_share_prs}
                onChange={(v) => void set({ auto_share_prs: v })}
                hint="Otherwise you pick PRs one by one when posting a workout."
                icon="flash-outline"
              />
            )}
            <SwitchRow
              label="Appear in challenges"
              value={s.appear_in_challenges}
              onChange={(v) => void set({ appear_in_challenges: v })}
              hint="Members of challenges you join see your name and totals from workouts you posted."
              icon="people-outline"
            />
          </Group>
        )}
        <Text variant="caption" tone="faint">
          Never shared, by design: body weight and measurements, nutrition, sleep, health data, progress photos, notes and gyms. The server has no place to store them.
        </Text>
      </InfoSection>

      <InfoSection icon="newspaper-outline" iconColor={tone} title="My posts" hint={posts.data ? `${posts.data.length} posted` : undefined}>
        {!!posts.data?.length && (
          <Group>
            {posts.data.slice(0, 20).map((p) => (
              <ListRow
                key={p.id}
                icon={p.kind === 'pr' ? 'trophy-outline' : 'barbell-outline'}
                title={p.title}
                subtitle={p.performed_on}
                right={
                  <Button
                    title="Delete"
                    variant="ghost"
                    size="sm"
                    accessibilityLabel={`Delete post ${p.title}`}
                    onPress={async () => {
                      const r = await socialApi().deletePost(p.id);
                      if (!r.ok) return toast(r.error);
                      unmarkPosted(p.kind, p.source_id);
                      void posts.reload();
                    }}
                  />
                }
              />
            ))}
          </Group>
        )}
        {!!posts.data?.length && (
          <Button
            title="Delete all my posts"
            variant="secondary"
            onPress={async () => {
              if (!(await confirm({ title: 'Delete all your posts?', message: 'Removes every workout and PR you posted, with their kudos. Your training log is not affected.', confirm: 'Delete all', destructive: true })))
                return;
              const r = await socialApi().deleteAllPosts();
              toast(r.ok ? 'All posts deleted' : r.error);
              void posts.reload();
            }}
          />
        )}
        {posts.data && !posts.data.length && <Text tone="muted">You haven’t posted anything.</Text>}
      </InfoSection>

      <InfoSection icon="share-social-outline" iconColor={tone} title="Shared by me">
        {shares.data && !shares.data.length && <Text tone="muted">Workouts and training plans you share appear here. Deleting one removes it for everyone you sent it to; copies they imported stay theirs.</Text>}
        {!!shares.data?.length && (
          <Group>
            {shares.data.map((it) => (
              <ListRow
                key={it.id}
                icon={it.kind === 'program' ? 'calendar-outline' : 'document-text-outline'}
                title={it.title}
                subtitle={`${it.recipients?.length ?? 0} recipients`}
                right={
                  <Button
                    title="Unshare"
                    variant="ghost"
                    size="sm"
                    accessibilityLabel={`Unshare ${it.title}`}
                    onPress={async () => {
                      const r = await socialApi().deleteShared(it.id);
                      if (!r.ok) return toast(r.error);
                      void shares.reload();
                    }}
                  />
                }
              />
            ))}
          </Group>
        )}
      </InfoSection>

      <InfoSection icon="hand-left-outline" iconColor={tone} title="Blocked">
        {blocked.data && !blocked.data.length && <Text tone="muted">Nobody is blocked.</Text>}
        {!!blocked.data?.length && (
          <Group>
            {blocked.data.map((b) => (
              <ListRow
                key={b.id}
                left={<Avatar profile={b} size={32} />}
                title={b.display_name}
                subtitle={`@${b.handle}`}
                right={
                  <Button
                    title="Unblock"
                    variant="ghost"
                    size="sm"
                    accessibilityLabel={`Unblock ${b.display_name}`}
                    onPress={async () => {
                      const r = await socialApi().unblock(b.id);
                      toast(r.ok ? 'Unblocked. Send a new invite to be friends again.' : r.error);
                      void blocked.reload();
                    }}
                  />
                }
              />
            ))}
          </Group>
        )}
      </InfoSection>

      <InfoSection icon="exit-outline" iconColor={tone} title="Leave Friends">
        <Text variant="small" tone="muted">
          Deletes your Friends profile and everything you shared: posts, kudos, shared workouts and training plans, invites, friendships and challenges. Your training data on this device is not touched.
        </Text>
        <Button
          title="Leave Friends"
          variant="danger"
          onPress={async () => {
            if (!(await confirm({ title: 'Leave Friends?', message: 'Your profile and everything you shared is deleted from the server. This can’t be undone.', confirm: 'Leave', destructive: true }))) return;
            const r = await socialApi().leave();
            if (!r.ok) return toast(r.error);
            forgetSocialCache();
            toast('You left Friends. Your data on this device is untouched.');
            router.back();
          }}
        />
      </InfoSection>

      <Sheet visible={editing} onClose={() => setEditing(false)} title="Edit profile">
        <ProfileForm
          initial={me}
          submitLabel="Save"
          onSaved={() => {
            setEditing(false);
            toast('Profile saved');
            refresh();
          }}
        />
      </Sheet>
    </Stack>
  );
}
