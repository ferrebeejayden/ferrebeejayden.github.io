/**
 * Progress photo session: front, side and back (or the views you choose) in one go.
 *
 *   1. Set up: the day and the views, with tips for photos that compare well.
 *   2. Each view: take or choose a photo, then check it against the outline and a faint copy of
 *      your last photo of that view, and retake if it doesn't line up. The phone's camera
 *      (or the browser's picker) opens without the guides, so they are shown on this check.
 *   3. Check and save: all views together, with the weight and tape measurements you logged
 *      around that day. Nothing is saved until Save; leaving first deletes the new images.
 *   4. Done: links to the timeline, a comparison and the avatar builder ("Update my avatar"
 *      only opens the builder: photos are never read to change the avatar).
 */
import { router, usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';

import { formatDay, today, type DayKey } from '@/core/dates';
import { listPhotos } from '@/db/repos/body';
import { groupSessions, comparableViews, previousOfView } from '@/features/body/photoCompare';
import { measureText, tapeNear, weightNear, weightText } from '@/features/body/photoData';
import { describeDue, normalizePhotoSchedule, PHOTO_VIEWS, photoDue, VIEW_LABELS, type PhotoView } from '@/features/body/photoSchedule';
import { PhotoImage } from '@/features/body/PhotoImage';
import { commitProgressPhoto, discardPhotoDraft, PICK_MESSAGES, pickProgressPhoto, type PhotoDraft } from '@/features/body/photoStore';
import { GhostPhoto, PoseOutline } from '@/features/body/PoseGuide';
import { DayStepper } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { IconTile } from '@/ui/components';
import { confirm, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

type Step = 'setup' | 'capture' | 'review' | 'done';

const TIPS: Record<PhotoView, string> = {
  front: 'Face the camera, arms relaxed a little away from your sides, feet about hip-width apart.',
  side: 'Turn side-on (the same side each time), arms relaxed by your sides.',
  back: 'Turn your back to the camera and stand as you did for the front photo.',
};

const GHOST_LEVELS = [
  { value: 0.2, label: 'Faint' },
  { value: 0.35, label: 'Medium' },
  { value: 0.55, label: 'Strong' },
];

export default function PhotoSessionScreen() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const schedule = normalizePhotoSchedule(prefs.notifications.progress_photos);
  const { height: winH } = useWindowDimensions();
  const all = useLive(() => listPhotos(), [], ['progress_photos']);
  const [step, setStep] = useState<Step>('setup');
  const [date, setDate] = useState<DayKey>(today());
  const [views, setViews] = useState<PhotoView[]>(schedule.views);
  const [index, setIndex] = useState(0);
  const [drafts, setDrafts] = useState<Partial<Record<PhotoView, PhotoDraft>>>({});
  const [busy, setBusy] = useState(false);
  const [outline, setOutline] = useState(true);
  const [ghost, setGhost] = useState(true);
  const [ghostLevel, setGhostLevel] = useState(0.35);
  const [saved, setSaved] = useState<{ count: number; date: DayKey } | null>(null);
  const [width, setWidth] = useState(0);
  // Images taken in this visit and not saved yet: deleted if the screen closes without Save.
  const live = useRef(new Map<PhotoView, PhotoDraft>());
  useEffect(
    () => () => {
      for (const d of live.current.values()) discardPhotoDraft(d);
      live.current.clear();
    },
    [],
  );

  const pending = Object.keys(drafts).length > 0 && step !== 'done';
  usePreventRemove(pending, ({ repeat }) => {
    void confirm({ title: 'Discard these photos?', message: 'They haven’t been saved yet.', confirm: 'Discard', cancel: 'Keep going', destructive: true }).then((ok) => {
      if (!ok) return;
      for (const d of live.current.values()) discardPhotoDraft(d);
      live.current.clear();
      setDrafts({});
      repeat();
    });
  });

  const view = views[Math.min(index, views.length - 1)] ?? 'front';
  const draft = drafts[view] ?? null;
  const previous = previousOfView(all, view, date);
  // The frame is 3:4; on short phones it gets smaller so the buttons stay in view.
  const frameW = Math.min(width || 320, Math.round(winH * 0.46 * 0.75));

  const pick = async (v: PhotoView, source: 'camera' | 'library') => {
    // Busy only once a file is chosen, so a picker dismissed without a cancel event never locks the buttons.
    const r = await pickProgressPhoto(source, { onPicked: () => setBusy(true) });
    setBusy(false);
    if (!r.ok) {
      if (r.reason !== 'canceled') toast(r.reason === 'denied' ? PICK_MESSAGES.denied : (r.message ?? PICK_MESSAGES.error));
      return;
    }
    const old = live.current.get(v);
    if (old) discardPhotoDraft(old);
    live.current.set(v, r.draft);
    setDrafts((d) => ({ ...d, [v]: r.draft }));
  };

  const next = () => {
    if (index + 1 < views.length) setIndex(index + 1);
    else setStep('review');
  };

  const save = () => {
    const w = weightNear(date)?.kg ?? null;
    let count = 0;
    for (const v of views) {
      const d = drafts[v];
      if (!d) continue;
      commitProgressPhoto(d, { date, pose: v, weightKg: w });
      live.current.delete(v);
      count++;
    }
    setDrafts({});
    setSaved({ count, date });
    setStep('done');
    haptic('success');
  };

  const taken = views.filter((v) => drafts[v]);

  if (step === 'done' && saved) {
    const sessions = groupSessions(all);
    const canCompare = comparableViews(sessions).length > 0;
    const due = schedule.enabled ? photoDue(schedule, sessions[0]?.date ?? saved.date, today()) : null;
    return (
      <Screen back title="Photos saved" largeTitle={false} footer={<Button title="Done" full onPress={() => router.back()} />}>
        <Card style={{ gap: space.md, alignItems: 'center' }}>
          <IconTile icon="checkmark-circle" color={c.success} size={56} iconSize={30} />
          <Text variant="h2" center>
            {saved.count === 1 ? '1 photo' : `${saved.count} photos`} for {formatDay(saved.date, 'long')}
          </Text>
          <Text variant="small" tone="muted" center>
            Saved on this device only, never uploaded or synced. A backup includes them only if you choose to.
          </Text>
          {due && (
            <Text variant="small" center>
              Next photos: {formatDay(due.due, 'long')} ({describeDue(due).toLowerCase()})
            </Text>
          )}
        </Card>
        <Stack gap={space.sm}>
          {canCompare && <Button title="Compare with earlier photos" icon="git-compare-outline" variant="secondary" onPress={() => router.replace('/body/photo-compare')} />}
          <Button title="Update my avatar" icon="person-circle-outline" variant="secondary" onPress={() => router.push({ pathname: '/settings/avatar', params: { kind: 'figure' } })} />
          <Text variant="caption" tone="muted">
            Want your avatar to match how you look now? Change it yourself in the builder. Forge never reads your photos to change it.
          </Text>
        </Stack>
      </Screen>
    );
  }

  if (step === 'setup')
    return (
      <Screen back title="Photo session" subtitle="Private, on this device only" footer={<Button title={`Start: ${views.map((v) => VIEW_LABELS[v].toLowerCase()).join(', ')}`} full disabled={!views.length} onPress={() => setStep('capture')} />}>
        <Text variant="small" tone="muted">
          Take your views in one go. The same place, light, distance and stance each time make the photos easy to compare.
        </Text>
        <Stack gap={space.xs}>
          <Text variant="smallStrong" tone="muted">
            Day
          </Text>
          <DayStepper date={date} onChange={setDate} />
        </Stack>
        <Stack gap={space.xs}>
          <Text variant="smallStrong" tone="muted">
            Views
          </Text>
          <Row gap={space.xs} wrap>
            {PHOTO_VIEWS.map((v) => {
              const on = views.includes(v);
              return (
                <Chip
                  key={v}
                  label={VIEW_LABELS[v]}
                  icon={on ? 'checkmark' : undefined}
                  selected={on}
                  accessibilityLabel={`${VIEW_LABELS[v]} view`}
                  onPress={() => setViews(on ? views.filter((x) => x !== v) : PHOTO_VIEWS.filter((x) => x === v || views.includes(x)))}
                />
              );
            })}
          </Row>
        </Stack>
        <Card level={2} style={{ gap: space.sm }}>
          <Text variant="smallStrong">For photos that compare well</Text>
          {[
            'Same spot, same light, phone at chest height about 2 m away (a timer or a friend helps).',
            'Similar, fitted clothes each time.',
            'After taking each photo, line it up with the outline and your last photo, and retake if needed.',
          ].map((t) => (
            <Row key={t} gap={space.sm} align="flex-start">
              <Icon name="checkmark-circle-outline" size={18} color={c.accent} />
              <Text variant="small" tone="muted" style={{ flex: 1 }}>
                {t}
              </Text>
            </Row>
          ))}
        </Card>
      </Screen>
    );

  if (step === 'review') {
    const w = weightNear(date);
    const tape = tapeNear(date);
    return (
      <Screen
        back
        title="Check and save"
        largeTitle={false}
        footer={
          <Row gap={space.sm}>
            <Button title="Back" variant="secondary" onPress={() => setStep('capture')} />
            <Button title={taken.length === 1 ? 'Save photo' : `Save ${taken.length} photos`} style={{ flex: 1 }} disabled={!taken.length} onPress={save} />
          </Row>
        }
      >
        <Text variant="bodyStrong">{formatDay(date, 'long')}</Text>
        <Text variant="small" tone="muted">
          {[weightText(w, date, prefs.unit_weight) && `Weight ${weightText(w, date, prefs.unit_weight)}`, ...tape.map((m) => measureText(m, prefs.unit_length))].filter(Boolean).join(' · ') || 'No weight or measurements logged around this day.'}
        </Text>
        <Row gap={space.sm} align="flex-start">
          {views.map((v) => {
            const d = drafts[v];
            return (
              <View key={v} style={{ flex: 1, gap: 4 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={d ? `${VIEW_LABELS[v]} photo. Retake` : `No ${VIEW_LABELS[v].toLowerCase()} photo. Take one`}
                  onPress={() => {
                    setIndex(views.indexOf(v));
                    setStep('capture');
                  }}
                >
                  {d ? (
                    <PhotoImage uri={d.uri} />
                  ) : (
                    <View style={{ aspectRatio: 3 / 4, borderRadius: radius.md, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="camera-outline" size={22} color={c.textFaint} />
                    </View>
                  )}
                </Pressable>
                <Text variant="caption" tone="muted" center>
                  {VIEW_LABELS[v]}
                  {d ? '' : ' (skipped)'}
                </Text>
              </View>
            );
          })}
        </Row>
        <Text variant="caption" tone="faint">
          Tap a photo to retake it. Saved only on this device, never uploaded or synced; in a backup only if you choose.
        </Text>
      </Screen>
    );
  }

  // Capture: one view at a time.
  const ghostOn = ghost && !!previous;
  return (
    <Screen
      back
      title={`${VIEW_LABELS[view]} photo`}
      subtitle={`${index + 1} of ${views.length} · ${formatDay(date, 'long')}`}
      largeTitle={false}
      footer={
        draft ? (
          <Row gap={space.sm}>
            <Button title="Retake" icon="camera-reverse-outline" variant="secondary" disabled={busy} onPress={() => void pick(view, Platform.OS === 'web' ? 'library' : 'camera')} />
            <Button title={index + 1 < views.length ? 'Next view' : 'Check and save'} iconRight="arrow-forward" style={{ flex: 1 }} onPress={next} />
          </Row>
        ) : (
          <Stack gap={space.sm}>
            <Row gap={space.sm}>
              <Button title="Take photo" icon="camera-outline" style={{ flex: 1 }} disabled={busy} onPress={() => void pick(view, 'camera')} />
              <Button title="Choose" icon="images-outline" variant="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => void pick(view, 'library')} />
            </Row>
            <Button title={index + 1 < views.length ? `Skip ${VIEW_LABELS[view].toLowerCase()}` : taken.length ? 'Skip and check' : 'Skip'} variant="ghost" size="sm" onPress={next} />
          </Stack>
        )
      }
    >
      <View onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))} style={{ alignItems: 'center', gap: space.sm }}>
        <View
          style={{ width: frameW, aspectRatio: 3 / 4, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`${draft ? `Your new ${VIEW_LABELS[view].toLowerCase()} photo` : `No ${VIEW_LABELS[view].toLowerCase()} photo yet`}${outline ? ', with a body outline' : ''}${ghostOn ? ', over a faint copy of your last photo' : ''}`}
        >
          {draft ? (
            <PhotoImage uri={draft.uri} style={{ aspectRatio: undefined, height: '100%', borderRadius: 0 }} />
          ) : (
            !ghostOn && (
              <Text variant="small" tone="faint" center style={{ paddingHorizontal: space.lg }}>
                Stand where the outline shows
              </Text>
            )
          )}
          {ghostOn && previous && <GhostPhoto uri={previous.uri} opacity={draft ? ghostLevel : Math.max(0.5, ghostLevel)} />}
          {outline && <PoseOutline view={view} />}
        </View>
      </View>
      <Row gap={space.xs} wrap>
        <Chip label="Outline" icon={outline ? 'checkmark' : undefined} selected={outline} onPress={() => setOutline(!outline)} accessibilityLabel="Show the outline" />
        {previous ? (
          <Chip label="Last photo" icon={ghost ? 'checkmark' : undefined} selected={ghost} onPress={() => setGhost(!ghost)} accessibilityLabel={`Show your last ${VIEW_LABELS[view].toLowerCase()} photo, from ${formatDay(previous.date)}`} />
        ) : null}
        {ghostOn && draft
          ? GHOST_LEVELS.map((g) => <Chip key={g.value} label={g.label} selected={ghostLevel === g.value} onPress={() => setGhostLevel(g.value)} accessibilityLabel={`${g.label} last photo`} />)
          : null}
      </Row>
      <Text variant="small" tone="muted">
        {TIPS[view]}
      </Text>
      <Text variant="caption" tone="faint">
        {draft
          ? previous
            ? 'Check that you line up with the outline and your last photo. Retake if it’s far off.'
            : 'Check that you line up with the outline. Next time, your last photo is shown too.'
          : Platform.OS === 'web'
            ? 'Your browser’s camera or file picker opens without the guides; you can check the photo against them next.'
            : 'The camera opens without the guides; you can check the photo against them next.'}
      </Text>
    </Screen>
  );
}
