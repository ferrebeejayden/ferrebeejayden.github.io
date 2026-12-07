import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { diffDays, today, type DayKey } from '@/core/dates';
import { displayWeight, fromKg } from '@/core/units';
import { latestWeightKg, listPhotos, PHOTO_POSES, updatePhoto, type PhotoPose, type ProgressPhoto } from '@/db/repos/body';
import { PhotoImage } from '@/features/body/PhotoImage';
import { addProgressPhoto, migrateLegacyPhotos, PHOTO_PRIVACY_TEXT, PICK_MESSAGES, removeProgressPhoto } from '@/features/body/photoStore';
import { useMetricColors } from '@/features/health/dashboard';
import { formatDelta, longDate, shortDate } from '@/features/health/format';
import { PanelCard, tileIconColor } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { confirm, Sheet, TextField, toast } from '@/ui/inputs';
import { IconTile } from '@/ui/components';
import { EmptyState, Screen } from '@/ui/layout';
import { Button, Card, Chip, Row, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

const POSE_LABELS: Record<PhotoPose, string> = { front: 'Front', side: 'Side', back: 'Back', other: 'Other' };

export default function PhotosScreen() {
  const { c } = useTheme();
  const color = useMetricColors().photos;
  const { bp } = useBreakpoint();
  const tileWidth = bp === 'desktop' ? '23.5%' : bp === 'tablet' ? '23.5%' : '31.5%';
  const u = usePrefs().unit_weight;
  const [pose, setPose] = useState<PhotoPose>('front');
  const [filter, setFilter] = useState<PhotoPose | 'all'>('all');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<ProgressPhoto | null>(null);
  const [compare, setCompare] = useState(false);
  const all = useLive(() => listPhotos(), [], ['progress_photos']);
  const shown = filter === 'all' ? all : all.filter((p) => p.pose === filter);

  useEffect(() => {
    void migrateLegacyPhotos().then((r) => {
      if (r.failed) toast(`${r.failed} older photo${r.failed === 1 ? '' : 's'} couldn’t be moved to photo storage yet; ${r.failed === 1 ? 'it is' : 'they are'} still shown and will be retried.`);
    });
  }, []);

  const add = async (source: 'camera' | 'library') => {
    const t = today();
    // Busy only once a file is chosen, so a picker dismissed without a cancel event never locks the buttons.
    const r = await addProgressPhoto(source, { date: t, pose, weightKg: latestWeightKg(t) }, { onPicked: () => setBusy(true) });
    setBusy(false);
    if (r.ok) toast('Photo saved on this device');
    else if (r.reason !== 'canceled') toast(r.reason === 'denied' ? PICK_MESSAGES.denied : (r.message ?? PICK_MESSAGES.error));
  };

  return (
    <Screen title="Progress photos" subtitle="Private, on this device only" back width="default">
      <Card style={{ gap: space.sm }}>
        <Row gap={space.sm}>
          <IconTile icon="lock-closed-outline" color={tileIconColor(c, c.success)} size={32} iconSize={17} />
          <Text variant="bodyStrong" style={{ flex: 1 }}>
            Photos stay on this device
          </Text>
        </Row>
        <Text variant="small" tone="muted">
          {PHOTO_PRIVACY_TEXT}
        </Text>
      </Card>

      <PanelCard title="Add a photo" icon="camera-outline" iconColor={color} hint="Same light, distance and pose each time makes comparisons meaningful.">
        <Row gap={6} wrap>
          {PHOTO_POSES.map((p) => (
            <Chip key={p} label={POSE_LABELS[p]} selected={pose === p} onPress={() => setPose(p)} style={{ minHeight: touch.min }} accessibilityLabel={`Pose ${POSE_LABELS[p]}`} />
          ))}
        </Row>
        <Row gap={space.sm}>
          <Button title="Take photo" icon="camera-outline" style={{ flex: 1 }} disabled={busy} onPress={() => add('camera')} />
          <Button title="Library" icon="images-outline" variant="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => add('library')} />
        </Row>
      </PanelCard>

      {all.length > 0 && (
        <>
          <Row gap={6} wrap>
            {(['all', ...PHOTO_POSES] as const).map((p) => (
              <Chip
                key={p}
                label={p === 'all' ? 'All' : POSE_LABELS[p]}
                selected={filter === p}
                onPress={() => setFilter(p)}
                style={{ minHeight: touch.min }}
                accessibilityLabel={`Show ${p === 'all' ? 'all poses' : POSE_LABELS[p]}`}
              />
            ))}
          </Row>
          <Button title={compare ? 'Hide comparison' : 'Compare two dates'} icon="git-compare-outline" variant="tonal" onPress={() => setCompare(!compare)} />
          {compare && <Compare photos={shown} unit={u} />}
        </>
      )}

      {shown.length ? (
        <Row gap={space.sm} wrap align="flex-start">
          {shown.map((p) => (
            <Pressable key={p.id} onPress={() => setOpen(p)} accessibilityRole="button" accessibilityLabel={`${POSE_LABELS[p.pose]} photo, ${longDate(p.date)}`} style={{ width: tileWidth, gap: 4 }}>
              <PhotoImage uri={p.uri} />
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {shortDate(p.date)} · {POSE_LABELS[p.pose]}
              </Text>
            </Pressable>
          ))}
        </Row>
      ) : (
        <Card padded={false}>
          <EmptyState
            icon="images-outline"
            title={all.length ? 'No photos for this pose' : 'No photos yet'}
            message="Progress photos often show changes that the scale and tape don’t. Pick a pose above, then take a photo."
          />
        </Card>
      )}

      <PhotoSheet photo={open} onClose={() => setOpen(null)} unit={u} />
    </Screen>
  );
}

/** Side-by-side compare of two dates (first photo of the filtered pose on each date). */
function Compare({ photos, unit }: { photos: ProgressPhoto[]; unit: 'kg' | 'lb' }) {
  const { c } = useTheme();
  const dates = useMemo(() => [...new Set(photos.map((p) => p.date))].sort(), [photos]);
  const [a, setA] = useState<DayKey | null>(dates[0] ?? null);
  const [b, setB] = useState<DayKey | null>(dates[dates.length - 1] ?? null);
  if (dates.length < 2)
    return (
      <Text variant="small" tone="muted">
        Add photos on at least two different days to compare.
      </Text>
    );
  const pick = (d: DayKey | null) => (d ? (photos.find((p) => p.date === d) ?? null) : null);
  const pa = pick(a);
  const pb = pick(b);
  const wa = pa?.weight_kg ?? (a ? latestWeightKg(a) : null);
  const wb = pb?.weight_kg ?? (b ? latestWeightKg(b) : null);
  const picker = (label: string, value: DayKey | null, set: (d: DayKey) => void) => (
    <View style={{ gap: 6 }}>
      <Text variant="smallStrong" tone="muted">
        {label}
      </Text>
      <Row gap={6} wrap>
        {dates.map((d) => (
          <Chip key={d} label={shortDate(d)} selected={value === d} onPress={() => set(d)} style={{ minHeight: touch.min }} accessibilityLabel={`${label}: ${longDate(d)}`} />
        ))}
      </Row>
    </View>
  );
  return (
    <Card style={{ gap: space.md }}>
      {picker('Before', a, setA)}
      {picker('After', b, setB)}
      <Row gap={space.sm} align="flex-start">
        {[
          { p: pa, d: a, w: wa, label: 'Before' },
          { p: pb, d: b, w: wb, label: 'After' },
        ].map((x) => (
          <View key={x.label} style={{ flex: 1, gap: 4 }}>
            {x.p ? <PhotoImage uri={x.p.uri} accessibilityLabel={`${x.label} photo, ${x.d ? longDate(x.d) : ''}`} /> : <View style={{ aspectRatio: 3 / 4, borderRadius: radius.md, backgroundColor: c.surface2 }} />}
            <Text variant="smallStrong">{x.label}</Text>
            <Text variant="caption" tone="muted" tabular>
              {x.d ? shortDate(x.d) : '—'}
              {x.w != null ? ` · ${displayWeight(x.w, unit, 1)} ${unit}` : ''}
            </Text>
          </View>
        ))}
      </Row>
      {a && b && (
        <Text variant="small" tone="muted" tabular>
          {Math.abs(diffDays(a, b))} days apart{wa != null && wb != null ? ` · ${formatDelta(fromKg(wb - wa, unit), unit)}` : ''}
        </Text>
      )}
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
