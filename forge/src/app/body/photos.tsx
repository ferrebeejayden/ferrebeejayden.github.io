/**
 * Progress photos: when the next photos are due (your schedule), a photo session for front,
 * side and back, a private timeline grouped by day with the weight and tape measurements you
 * logged, and a comparison of any two days. Photos stay on this device: never uploaded or
 * synced, and in a backup only when "Include progress photos" is on (photoBackup.ts).
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { formatDay, relativeDay, today } from '@/core/dates';
import { displayWeight } from '@/core/units';
import { listPhotos, PHOTO_POSES, updatePhoto, type PhotoPose, type ProgressPhoto } from '@/db/repos/body';
import { comparableViews, groupSessions, type PhotoSession } from '@/features/body/photoCompare';
import { measureText, tapeNear, weightNear, weightText } from '@/features/body/photoData';
import { PhotoImage } from '@/features/body/PhotoImage';
import { describeDue, describePhotoSchedule, normalizePhotoSchedule, photoDue } from '@/features/body/photoSchedule';
import { PhotoScheduleSettings } from '@/features/body/PhotoScheduleEditor';
import { migrateLegacyPhotos, PHOTO_PRIVACY_TEXT, removeProgressPhoto, sweepPhotoDrafts } from '@/features/body/photoStore';
import { useMetricColors } from '@/features/health/dashboard';
import { longDate } from '@/features/health/format';
import { tileIconColor } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { IconTile } from '@/ui/components';
import { confirm, Sheet, TextField, toast } from '@/ui/inputs';
import { EmptyState, Screen } from '@/ui/layout';
import { Button, Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';

const POSE_LABELS: Record<PhotoPose, string> = { front: 'Front', side: 'Side', back: 'Back', other: 'Other' };

export default function PhotosScreen() {
  const { c } = useTheme();
  const color = useMetricColors().photos;
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const [filter, setFilter] = useState<PhotoPose | 'all'>('all');
  const [open, setOpen] = useState<ProgressPhoto | null>(null);
  const [editSchedule, setEditSchedule] = useState(false);
  const all = useLive(() => listPhotos(), [], ['progress_photos']);
  const sessions = groupSessions(all);
  const shown = filter === 'all' ? sessions : sessions.filter((s) => s.views[filter]);
  const canCompare = comparableViews(sessions).length > 0;
  const schedule = normalizePhotoSchedule(prefs.notifications.progress_photos);
  const t = today();
  const last = sessions[0]?.date ?? null;
  const due = photoDue(schedule, last, t);

  useEffect(() => {
    void migrateLegacyPhotos().then((r) => {
      if (r.failed) toast(`${r.failed} older photo${r.failed === 1 ? '' : 's'} couldn’t be moved to photo storage yet; ${r.failed === 1 ? 'it is' : 'they are'} still shown and will be retried.`);
      // Images from a session that was closed without saving.
      void sweepPhotoDrafts();
    });
  }, []);

  return (
    <Screen title="Progress photos" subtitle="Private, on this device only" back width="default">
      <Card style={{ gap: space.md }}>
        <Row gap={space.sm} align="flex-start">
          <IconTile icon="calendar-outline" color={tileIconColor(c, color)} size={36} iconSize={19} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong">{schedule.enabled ? describeDue(due) : last ? `Last photos: ${relativeDay(last, t)}` : 'No photos yet'}</Text>
            <Text variant="small" tone="muted">
              {schedule.enabled
                ? `${describePhotoSchedule(schedule, last)}${due.state === 'first' ? '' : ` · next ${formatDay(due.due)}`}${Platform.OS === 'web' ? ' · no reminders in the web app' : ''}`
                : 'Set a schedule to be reminded (weekly, every 2 weeks, monthly or your own).'}
            </Text>
          </View>
        </Row>
        <Button title="Start photo session" icon="camera-outline" onPress={() => router.push('/body/photo-session')} />
        <Row gap={space.sm}>
          <Button title={schedule.enabled ? 'Schedule' : 'Set a schedule'} icon="alarm-outline" variant="secondary" style={{ flex: 1 }} onPress={() => setEditSchedule(true)} />
          {canCompare && <Button title="Compare" icon="git-compare-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/body/photo-compare', params: filter === 'all' ? {} : { view: filter } })} />}
        </Row>
      </Card>

      <Row gap={space.sm} align="flex-start" style={{ paddingHorizontal: 2 }}>
        <IconTile icon="lock-closed-outline" color={tileIconColor(c, c.success)} size={28} iconSize={15} />
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          {PHOTO_PRIVACY_TEXT}
        </Text>
      </Row>

      {sessions.length > 0 && (
        <Stack gap={space.sm}>
          <Text variant="h2" accessibilityRole="header">
            Timeline
          </Text>
          <Row gap={6} wrap>
            {(['all', ...PHOTO_POSES] as const)
              .filter((p) => p === 'all' || sessions.some((s) => s.views[p]))
              .map((p) => (
                <Chip key={p} label={p === 'all' ? 'All' : POSE_LABELS[p]} selected={filter === p} onPress={() => setFilter(p)} style={{ minHeight: touch.min }} accessibilityLabel={`Show ${p === 'all' ? 'all views' : POSE_LABELS[p]}`} />
              ))}
          </Row>
        </Stack>
      )}

      {shown.length ? (
        shown.map((s) => <SessionCard key={s.date} session={s} filter={filter} onOpen={setOpen} />)
      ) : (
        <Card padded={false}>
          <EmptyState
            icon="images-outline"
            title={all.length ? 'No photos for this view' : 'No photos yet'}
            message="Progress photos often show changes that the scale and tape don’t. Start a session to take front, side and back photos in one go."
          />
        </Card>
      )}

      <PhotoSheet photo={open} onClose={() => setOpen(null)} unit={u} />
      <Sheet visible={editSchedule} onClose={() => setEditSchedule(false)} title="Photo schedule" footer={<Button title="Done" onPress={() => setEditSchedule(false)} />}>
        <PhotoScheduleSettings last={last} />
      </Sheet>
    </Screen>
  );
}

function SessionCard({ session, filter, onOpen }: { session: PhotoSession; filter: PhotoPose | 'all'; onOpen: (p: ProgressPhoto) => void }) {
  const prefs = usePrefs();
  const t = today();
  const photos = (filter === 'all' ? PHOTO_POSES.map((p) => session.views[p]).filter((p): p is ProgressPhoto => !!p) : [session.views[filter]!]).filter(Boolean);
  const w = session.weightKg != null ? { kg: session.weightKg, date: session.date } : weightNear(session.date);
  const facts = [weightText(w, session.date, prefs.unit_weight), ...tapeNear(session.date).map((m) => measureText(m, prefs.unit_length))].filter(Boolean);
  const rel = relativeDay(session.date, t);
  return (
    <Card style={{ gap: space.sm }}>
      <Row justify="space-between" align="flex-start">
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="bodyStrong">{longDate(session.date)}</Text>
          <Text variant="caption" tone="muted" tabular>
            {rel === formatDay(session.date) ? '' : `${rel} · `}
            {facts.length ? facts.join(' · ') : 'No weight logged around this day'}
          </Text>
        </View>
      </Row>
      <Row gap={space.sm} align="flex-start">
        {photos.map((p) => (
          <Pressable key={p.id} onPress={() => onOpen(p)} accessibilityRole="button" accessibilityLabel={`${POSE_LABELS[p.pose]} photo, ${longDate(p.date)}`} style={{ flex: 1, maxWidth: '33%', gap: 4 }}>
            <PhotoImage uri={p.uri} />
            <Text variant="caption" tone="muted" center>
              {POSE_LABELS[p.pose]}
            </Text>
          </Pressable>
        ))}
        {/* Keep thumbnails the same size when a day has fewer views. */}
        {photos.length < 3 && Array.from({ length: 3 - photos.length }, (_, i) => <View key={i} style={{ flex: 1, maxWidth: '33%' }} />)}
      </Row>
    </Card>
  );
}

function PhotoSheet({ photo, onClose, unit }: { photo: ProgressPhoto | null; onClose: () => void; unit: 'kg' | 'lb' }) {
  return photo ? <PhotoDetail key={photo.id} photo={photo} onClose={onClose} unit={unit} /> : null;
}

function PhotoDetail({ photo, onClose, unit }: { photo: ProgressPhoto; onClose: () => void; unit: 'kg' | 'lb' }) {
  const [pose, setPose] = useState<PhotoPose>(photo.pose);
  const [notes, setNotes] = useState(photo.notes ?? '');
  const save = () => {
    updatePhoto(photo.id, { pose, notes: notes.trim() || null });
    onClose();
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Delete this photo?', message: 'The image is removed from this device.', confirm: 'Delete', destructive: true }))) return;
    removeProgressPhoto(photo.id);
    onClose();
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title={longDate(photo.date)}
      footer={
        <Row gap={space.sm}>
          <Button title="Delete" variant="secondary" icon="trash-outline" onPress={remove} />
          <Button title="Save" style={{ flex: 1 }} onPress={save} />
        </Row>
      }
    >
      <PhotoImage uri={photo.uri} fit="contain" accessibilityLabel={`${POSE_LABELS[photo.pose]} photo`} />
      {photo.weight_kg != null && (
        <Text variant="small" tone="muted" tabular>
          Weight that day: {displayWeight(photo.weight_kg, unit, 1)} {unit}
        </Text>
      )}
      <Row gap={6} wrap>
        {PHOTO_POSES.map((p) => (
          <Chip key={p} label={POSE_LABELS[p]} selected={pose === p} onPress={() => setPose(p)} style={{ minHeight: touch.min }} />
        ))}
      </Row>
      <TextField label="Notes" value={notes} onChangeText={setNotes} placeholder="Lighting, time of day…" />
    </Sheet>
  );
}
