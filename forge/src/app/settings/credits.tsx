/**
 * Demonstration credits: every illustration and video link shown for a built-in exercise, with
 * its source, licence, original files and how it was checked. Built entirely from the
 * demonstration manifest (data/exercises/demoManifest.json), so it lists exactly what ships.
 * Opened from About & privacy.
 */
import { router } from 'expo-router';
import { Linking } from 'react-native';

import manifestJson from '@/data/exercises/demoManifest.json';
import { byName, creditsSummary, formatManifestDate, imageCreditLine, STATUS_LABELS, videoCreditLine, type DemoManifest, type DemoStatus } from '@/features/exercises/demoCredits';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Card, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const manifest = manifestJson as unknown as DemoManifest;
const EK = manifest.sources.everkinetic;
const YT = manifest.sources.youtube;
const SUMMARY = creditsSummary(manifest);
const IMAGES = byName(manifest.images);
const VIDEOS = byName(manifest.videos);
const HELD_BACK = byName(manifest.notShipped);
const STATUSES = Object.keys(STATUS_LABELS) as DemoStatus[];

const open = (url: string) => () => void Linking.openURL(url).catch(() => undefined);
const openExercise = (id: string) => () => router.push({ pathname: '/exercises/[id]', params: { id } });

export default function Credits() {
  const { c } = useTheme();
  const tone = toneColor(c, 'muted');
  return (
    <Screen back title="Demonstration credits" subtitle="Where the exercise illustrations and video links come from, and how each was checked">
      <Card testID="credits-summary">
        <Stack gap={space.xs}>
          <Text variant="small">
            {SUMMARY.illustrated} exercises have a line illustration ({SUMMARY.files} image files, shown in the web app). {SUMMARY.videoLinks} have a video link that Forge has not reviewed.
          </Text>
          {SUMMARY.licences.map((l) => (
            <Text key={l.licence} variant="caption" tone="muted">
              {l.licence}: {l.count} {l.count === 1 ? 'item' : 'items'}
            </Text>
          ))}
        </Stack>
      </Card>

      <InfoSection icon="checkmark-done-outline" iconColor={tone} title="How each item was checked">
        <Stack gap={space.sm}>
          {STATUSES.map((s) => (
            <Text key={s} variant="small">
              <Text variant="smallStrong">{STATUS_LABELS[s]}</Text> ({SUMMARY.byStatus[s]}): {manifest.statuses[s]}
            </Text>
          ))}
        </Stack>
      </InfoSection>

      <InfoSection icon="image-outline" iconColor={tone} title="Illustrations">
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            {EK.name} by {EK.author}, {EK.licence}. Changes: {EK.changes} {EK.notice}
          </Text>
          <Group>
            <ListRow
              subtitleLines={0}
              title="Original files"
              subtitle={`${EK.repository.replace(/^https:\/\//, '')}, version ${EK.commit.slice(0, 7)}`}
              onPress={open(EK.sourceUrl)}
              accessibilityLabel={`Original files on ${EK.name} (opens in your browser)`}
            />
            <ListRow title={`Licence: ${EK.licence}`} subtitle="Creative Commons Attribution-ShareAlike 4.0" onPress={open(EK.licenceUrl)} accessibilityLabel={`${EK.licence} licence (opens in your browser)`} />
          </Group>
          <Text variant="overline" tone="muted" accessibilityRole="header">
            {IMAGES.length} illustrated exercises
          </Text>
          <Group>
            {IMAGES.map((e) => (
              <ListRow
                key={e.exerciseId}
                dense
                subtitleLines={0}
                title={e.exerciseName}
                subtitle={imageCreditLine(e)}
                onPress={openExercise(e.exerciseId)}
                accessibilityLabel={`${e.exerciseName}: ${imageCreditLine(e)}. Opens the exercise.`}
              />
            ))}
          </Group>
        </Stack>
      </InfoSection>

      <InfoSection icon="logo-youtube" iconColor={tone} title="Video links (not reviewed by Forge)">
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            {manifest.methods['video-link']} {YT.notice}
          </Text>
          <Group>
            <ListRow
              subtitleLines={0}
              title="Where the links were found"
              subtitle={`${YT.leads.name} (${YT.leads.licence})`}
              onPress={open(`${YT.leads.repository}/tree/${YT.leads.commit}`)}
              accessibilityLabel={`${YT.leads.name} on GitHub (opens in your browser)`}
            />
            <ListRow title="YouTube Terms of Service" subtitle={YT.licence} onPress={open(YT.licenceUrl)} accessibilityLabel="YouTube Terms of Service (opens in your browser)" />
          </Group>
          <Text variant="overline" tone="muted" accessibilityRole="header">
            {VIDEOS.length} video links
          </Text>
          <Group>
            {VIDEOS.map((v) => (
              <ListRow
                key={v.exerciseId}
                dense
                subtitleLines={0}
                title={v.exerciseName}
                subtitle={videoCreditLine(v)}
                onPress={openExercise(v.exerciseId)}
                accessibilityLabel={`${v.exerciseName}: ${videoCreditLine(v)}. Opens the exercise.`}
              />
            ))}
          </Group>
        </Stack>
      </InfoSection>

      {HELD_BACK.length > 0 && (
        <InfoSection icon="eye-off-outline" iconColor={tone} title="Checked but not shipped">
          <Stack gap={space.sm}>
            {HELD_BACK.map((e) => (
              <Text key={e.exerciseId} variant="small" tone="muted">
                <Text variant="smallStrong">{e.exerciseName}</Text> ({STATUS_LABELS[e.verification.status]}, {formatManifestDate(e.verification.date)}): {e.verification.notes}
              </Text>
            ))}
          </Stack>
        </InfoSection>
      )}

      <Text variant="caption" tone="muted" style={{ paddingHorizontal: space.xs }}>
        Written instructions are Forge’s own and always work offline. Illustrations and videos show one way to do a movement; they are not medical or physiotherapy advice.
      </Text>
    </Screen>
  );
}
