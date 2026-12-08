/**
 * At most one quiet card at the top of Home:
 *   1. "What's new in X" once after an update (dismiss or open the notes: both mark it seen);
 *   2. otherwise "Review your targets" when the calculation now gives noticeably different
 *      numbers than the saved calculated targets (nothing changes until the person chooses;
 *      see features/nutrition/plan.ts → targetsReview);
 *   3. otherwise, for an arranged Home that has the status window hidden (upgrades from 1.3 add
 *      new widgets hidden), "Your status window is available" with Add to Home or Not now, once
 *      (features/home/progressionWidgets.ts → showStatusNotice);
 *   4. otherwise a backup reminder when one is due (see core/app/backupReminder.ts).
 */
import { router } from 'expo-router';
import { View } from 'react-native';

import { EVERY_DAYS } from '@/core/app/backupReminder';
import { kvGet, kvSet } from '@/db/helpers';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { addWidgetFirst } from '@/features/home/layout';
import { showStatusNotice, STATUS_NOTICE_KEY, statusNoticeText } from '@/features/home/progressionWidgets';
import { dismissTargetsReview, type TargetsReview } from '@/features/nutrition/plan';
import { useTargetsReview } from '@/features/nutrition/targetsUi';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { APP_VERSION } from '@/services/version';
import { Button, Card, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { BACKUP_AT_KEY, BACKUP_DATA_TABLES, BACKUP_SNOOZE_KEY, currentBackupReminder, markSeen, SEEN_KEY, snoozeBackupReminder, syncLooksOn, unseen } from './notices';

export function HomeNotices() {
  const prefs = usePrefs();
  const day = useToday();
  const releases = useLive(() => unseen(APP_VERSION), [], [`kv:${SEEN_KEY}`]);
  const reminder = useLive(
    () => currentBackupReminder({ syncOn: syncLooksOn(!!prefs.sync_enabled) }),
    [day, prefs.sync_enabled],
    [`kv:${BACKUP_AT_KEY}`, `kv:${BACKUP_SNOOZE_KEY}`, 'kv:sync.status', ...BACKUP_DATA_TABLES],
  );
  const review = useTargetsReview();
  const statusDismissed = useLive(() => kvGet<boolean>(STATUS_NOTICE_KEY, false), [], [`kv:${STATUS_NOTICE_KEY}`]);
  if (releases?.length) return <WhatsNew version={releases[0].version} title={releases[0].title} count={releases.length} />;
  if (review) return <TargetsReviewNotice review={review} />;
  if (showStatusNotice({ dashboard: prefs.dashboard, prefs: prefs.progression, dismissed: !!statusDismissed })) return <StatusNotice text={statusNoticeText(prefs.progression)} />;
  if (reminder?.show) return <BackupReminderCard daysSince={reminder.daysSince} />;
  return null;
}

function Badge({ icon }: { icon: 'sparkles-outline' | 'archive-outline' | 'refresh-outline' | 'person-circle-outline' }) {
  const { c } = useTheme();
  return (
    <View style={{ width: 36, height: 36, borderRadius: radius.md, backgroundColor: c.accentDim, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={20} color={c.accent} />
    </View>
  );
}

function WhatsNew({ version, title, count }: { version: string; title: string; count: number }) {
  return (
    <Card accessibilityLabel={`What's new in Forge ${version}`}>
      <Stack gap={space.md}>
        <Row gap={space.md} align="flex-start">
          <Badge icon="sparkles-outline" />
          <Stack gap={2} style={{ flex: 1 }}>
            <Text variant="bodyStrong">What’s new in {version}</Text>
            <Text variant="small" tone="muted">
              {title}
              {count > 1 ? ` (and ${count - 1} earlier update${count > 2 ? 's' : ''})` : ''}. Your data was kept.
            </Text>
          </Stack>
          <IconButton name="close" size={18} label="Dismiss what's new" onPress={() => markSeen(APP_VERSION)} />
        </Row>
        <Button
          title="See what changed"
          variant="secondary"
          size="sm"
          onPress={() => {
            markSeen(APP_VERSION);
            router.push('/settings/releases');
          }}
        />
      </Stack>
    </Card>
  );
}

function BackupReminderCard({ daysSince }: { daysSince: number | null }) {
  return (
    <Card accessibilityLabel="Backup reminder">
      <Stack gap={space.md}>
        <Row gap={space.md} align="flex-start">
          <Badge icon="archive-outline" />
          <Stack gap={2} style={{ flex: 1 }}>
            <Text variant="bodyStrong">{daysSince == null ? 'Back up your data' : `Last backup ${daysSince} days ago`}</Text>
            <Text variant="small" tone="muted">
              {daysSince == null
                ? 'Forge keeps everything on this phone. A backup file lets you get it back if the phone is lost or the app is deleted.'
                : `You’ve logged more since. A fresh backup every ${EVERY_DAYS} days or so keeps it safe.`}
            </Text>
          </Stack>
        </Row>
        <Row gap={space.sm}>
          <Button title="Back up now" icon="archive-outline" size="sm" style={{ flex: 1 }} onPress={() => router.push('/settings/data')} />
          <Button title="Not now" variant="ghost" size="sm" onPress={() => snoozeBackupReminder()} />
        </Row>
      </Stack>
    </Card>
  );
}

/** Short form of the Nutrition › Targets review: the full comparison and "Use new targets" live there. */
function TargetsReviewNotice({ review }: { review: TargetsReview }) {
  const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
  return (
    <Card accessibilityLabel="Review your calorie targets">
      <Stack gap={space.md}>
        <Row gap={space.md} align="flex-start">
          <Badge icon="refresh-outline" />
          <Stack gap={2} style={{ flex: 1 }}>
            <Text variant="bodyStrong">Review your targets</Text>
            <Text variant="small" tone="muted">
              {`Forge’s estimate now suggests about ${fmt(review.next.kcal)} kcal and ${fmt(review.next.protein)} g protein (you have ${fmt(review.saved.kcal)} kcal and ${fmt(review.saved.protein)} g). Nothing changes until you choose.`}
            </Text>
          </Stack>
        </Row>
        <Row gap={space.sm}>
          <Button title="Compare" icon="git-compare-outline" size="sm" style={{ flex: 1 }} onPress={() => router.push('/nutrition/targets')} />
          <Button title="Keep mine" variant="ghost" size="sm" onPress={() => dismissTargetsReview(review)} />
        </Row>
      </Stack>
    </Card>
  );
}

/** The status window is available (an arranged Home keeps it hidden until the user chooses). Either answer is final. */
function StatusNotice({ text }: { text: string }) {
  const answer = (add: boolean) => {
    kvSet(STATUS_NOTICE_KEY, true);
    if (add) updatePreferences({ dashboard: addWidgetFirst(getPreferences().dashboard, 'status') });
  };
  return (
    <Card accessibilityLabel="The status window is available">
      <Stack gap={space.md}>
        <Row gap={space.md} align="flex-start">
          <Badge icon="person-circle-outline" />
          <Stack gap={2} style={{ flex: 1 }}>
            <Text variant="bodyStrong">Your status window is available</Text>
            <Text variant="small" tone="muted">
              {text}
            </Text>
          </Stack>
        </Row>
        <Row gap={space.sm}>
          <Button title="Add to Home" icon="add" size="sm" style={{ flex: 1 }} onPress={() => answer(true)} />
          <Button title="Not now" variant="ghost" size="sm" onPress={() => answer(false)} />
        </Row>
      </Stack>
    </Card>
  );
}
