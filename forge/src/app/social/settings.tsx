import { router } from 'expo-router';
import { useState } from 'react';

import { LEVEL_DISCLAIMER } from '@/core/progression/rules';
import { socialApi } from '@/features/social/api';
import { forgetSocialCache, rememberSettings, runProgressSync, unmarkPosted } from '@/features/social/autopost';
import { localFigure, useLocalProgression } from '@/features/social/progressionSource';
import { ProgressionOffNotice } from '@/features/social/progressUi';
import type { PublicProfile, SocialSettings } from '@/features/social/types';
import { Avatar, ErrorCard, ProfileForm, SocialGate, useResult } from '@/features/social/ui';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { usePrefs } from '@/hooks/usePrefs';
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
  const prefs = usePrefs().progression;
  const local = useLocalProgression();
  const s = settings.data;

  const set = async (patch: Partial<SocialSettings>) => {
    const r = await socialApi().updateSettings(patch);
    if (!r.ok) return toast(r.error);
    rememberSettings(userId, r.data);
    void settings.reload();
    // Send (or withdraw) progression right away; turning a switch off also clears it on the server.
    void runProgressSync({ force: true });
  };
  const progressOn = !!s && (s.share_level || s.share_mastery || s.share_streak || s.share_achievements || s.appear_on_leaderboards);
  // While progression on Friends is off here, switches can be turned off but not on.
  const lock = (v: boolean) => !prefs.social && !v;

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
              hint="Members of challenges you join see your name and totals from workouts you posted, or a weekly training summary for progress challenges."
              icon="people-outline"
            />
            <SwitchRow
              label="Share my drawn avatar"
              value={s.share_avatar_figure}
              onChange={(v) => void set({ share_avatar_figure: v })}
              hint={
                localFigure()
                  ? 'Friends see the avatar you built instead of your initials. Only its parts are shared, never a photo.'
                  : 'When your profile picture is a drawn avatar, friends see it instead of your initials. A photo is never shared.'
              }
              icon="happy-outline"
            />
          </Group>
        )}
        <Text variant="caption" tone="faint">
          Never shared, by design: body weight and measurements, nutrition, sleep, health data, progress photos, notes and gyms. The server has no place to store them.
        </Text>
      </InfoSection>

      <InfoSection icon="stats-chart-outline" iconColor={tone} title="Progression" hint="Everything starts off. Only friends see what you switch on. Progression works the same without any of this.">
        {s && (
          <>
            {!prefs.social && <ProgressionOffNotice />}
            {!prefs.social && progressOn && (
              <Button
                title="Turn these off too"
                variant="secondary"
                onPress={() => void set({ share_level: false, share_mastery: false, share_streak: false, share_achievements: false, appear_on_leaderboards: false })}
              />
            )}
            <Group>
              <SwitchRow
                label="Share level and attributes"
                value={s.share_level}
                disabled={lock(s.share_level)}
                onChange={(v) => void set({ share_level: v })}
                hint="Your overall level and attribute levels (strength, endurance, consistency, mobility, recovery). Not the XP behind them."
                icon="trending-up-outline"
              />
              <SwitchRow
                label="Share mastery ranks"
                value={s.share_mastery}
                disabled={lock(s.share_mastery)}
                onChange={(v) => void set({ share_mastery: v })}
                hint="Your top exercises by mastery, with rank and mastery level. The rank also shows on PRs you post."
                icon="medal-outline"
              />
              <SwitchRow
                label="Share streak"
                value={s.share_streak}
                disabled={lock(s.share_streak)}
                onChange={(v) => void set({ share_streak: v })}
                hint="How many weeks in a row you met your weekly target. Just the number."
                icon="calendar-outline"
              />
              <SwitchRow
                label="Share pinned achievements"
                value={s.share_achievements}
                disabled={lock(s.share_achievements)}
                onChange={(v) => void set({ share_achievements: v })}
                hint="Achievements you pin, with the day you earned them."
                icon="ribbon-outline"
              />
              <SwitchRow
                label="Appear on leaderboards"
                value={s.appear_on_leaderboards}
                disabled={lock(s.appear_on_leaderboards)}
                onChange={(v) => void set({ appear_on_leaderboards: v })}
                hint="Friends who also appear see a small weekly summary: training days, workouts, records, planned sessions done and mastery gained. Turning this off deletes your summaries."
                icon="podium-outline"
              />
            </Group>
            {prefs.social && !local && (s.share_level || s.share_mastery || s.share_streak || s.appear_on_leaderboards) && (
              <Text variant="caption" tone="muted">
                Your progression isn’t available on this device yet, so no level, ranks, streak or weekly summary is shared from here.
              </Text>
            )}
            <Text variant="caption" tone="faint">
              {LEVEL_DISCLAIMER}
            </Text>
          </>
        )}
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
