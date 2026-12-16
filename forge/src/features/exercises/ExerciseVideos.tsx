/**
 * Video links on the exercise detail and the machine screen.
 *
 * - A verified video (none ship yet; see `data/exercises/videos.ts`) is embedded behind a tap.
 * - Some built-ins have a YouTube link whose title names the same exercise and which YouTube
 *   reported as available on the date shown; it is labelled "not reviewed by Forge" because no
 *   one at Forge has watched it (data/exercises/demoManifest.json).
 * - The person's own link for an exercise (`exercise_prefs.video_url`) or a machine
 *   (`equipment.video_url`): add, edit, remove; YouTube and Vimeo play here on the web after a
 *   "Load video" tap, everything else opens in the browser.
 * - Every exercise gets a clearly labelled YouTube search for "<name> form". The results are
 *   YouTube's own and are not reviewed by Forge; the copy says so.
 *
 * Nothing here loads anything from the network until the person taps.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';

import { formatDuration } from '@/core/dates';
import { parseVideoLink, safeVideoUrl, validateVideoUrl, videoSearchQuery, videoSiteName, VIDEO_URL_MAX, youtubeSearchUrl, type VideoLink } from '@/core/videoLinks';
import { unreviewedVideoFor, verifiedVideoFor } from '@/data/exercises/videos';
import type { Exercise } from '@/db/repos/exercises';
import type { MachineVideo } from '@/db/repos/gyms';
import { confirm, Sheet, TextField, toast } from '@/ui/inputs';
import { Button, Card, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { formatManifestDate } from './demoCredits';
import { CAN_EMBED, VideoPlayer } from './VideoEmbed';

const ICONS: Record<VideoLink['kind'], IconName> = { youtube: 'logo-youtube', vimeo: 'logo-vimeo', link: 'link-outline' };

/** A link as a short line of text: host and path, without the scheme. */
export function shortUrl(url: string, max = 48): string {
  const s = url.replace(/^https:\/\//, '').replace(/^www\./, '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function openLink(url: string) {
  // Re-checked here too: a link from a backup, sync or an older version may not be https (AW-3).
  const safe = safeVideoUrl(url);
  if (!safe) return toast('That link can’t be opened safely.');
  Linking.openURL(safe).catch(() => toast('Couldn’t open that link.'));
}

/** One saved link: what it is, an embedded player where possible, and Open / Edit / Remove. */
export function VideoLinkCard({ url, title, heading, note, onEdit, onRemove }: { url: string; title: string; heading: string; note?: string; onEdit?: () => void; onRemove?: () => void }) {
  const { c } = useTheme();
  // Not a secure web link (e.g. restored from a damaged backup): no player and no Open button.
  const unsafe = !safeVideoUrl(url);
  const link = unsafe ? ({ kind: 'link', host: 'unsafe', url } as const) : (parseVideoLink(url) ?? ({ kind: 'link', host: shortUrl(url), url } as const));
  const site = videoSiteName(link);
  const embeddable = CAN_EMBED && link.kind !== 'link' && !unsafe;
  return (
    <Stack gap={space.sm} style={{ padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
      <Row gap={space.sm} align="flex-start">
        <Icon name={ICONS[link.kind]} size={20} color={link.kind === 'link' ? c.textMuted : c.text} />
        <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
          <Text variant="smallStrong" numberOfLines={2}>
            {heading}
          </Text>
          <Text variant="caption" tone={unsafe ? 'warning' : 'muted'} numberOfLines={unsafe ? 2 : 1}>
            {unsafe ? 'This link isn’t a secure web address, so it can’t be opened.' : link.kind === 'link' ? shortUrl(url) : `${site} · ${shortUrl(url, 36)}`}
          </Text>
          {note ? (
            <Text variant="caption" tone="muted">
              {note}
            </Text>
          ) : null}
        </Stack>
      </Row>
      {embeddable && <VideoPlayer link={link} title={title} />}
      <Row gap={space.xs} wrap>
        {!unsafe && <Button size="sm" variant="secondary" icon="open-outline" title={link.kind === 'link' ? 'Open link' : `Open in ${site}`} accessibilityLabel={`Open ${heading} in ${link.kind === 'link' ? 'the browser' : site}`} onPress={() => openLink(url)} />}
        {onEdit && <Button size="sm" variant="ghost" title="Edit" accessibilityLabel={`Edit ${heading}`} onPress={onEdit} />}
        {onRemove && <Button size="sm" variant="ghost" title="Remove" accessibilityLabel={`Remove ${heading}`} onPress={onRemove} />}
      </Row>
    </Stack>
  );
}

/** What a typed link was recognised as ("YouTube video, starting at 1:05."). */
function linkHint(link: VideoLink): string {
  if (link.kind === 'link') return `Link to ${link.host}; it will open in your browser.`;
  const start = link.kind === 'youtube' && link.startSec ? `, starting at ${formatDuration(link.startSec).replace(/^0(?=\d:)/, '')}` : '';
  return `${videoSiteName(link)} video${start}.`;
}

/** Sheet to add or edit a video link, with the validation message under the field. */
export function VideoLinkSheet({ visible, initial, subject, onClose, onSave }: { visible: boolean; initial: string | null; subject: string; onClose: () => void; onSave: (url: string | null) => void }) {
  const [value, setValue] = useState(initial ?? '');
  const [error, setError] = useState<string | null>(null);
  const [lastInitial, setLastInitial] = useState(initial);
  // Reset the field when the sheet opens for a different saved link.
  if (lastInitial !== initial) {
    setLastInitial(initial);
    setValue(initial ?? '');
    setError(null);
  }
  const check = value.trim() ? validateVideoUrl(value) : null;
  const kind = check?.ok ? parseVideoLink(check.url) : null;
  const save = () => {
    if (!value.trim()) return onSave(null);
    const r = validateVideoUrl(value);
    if (!r.ok) return setError(r.error);
    onSave(r.url);
  };
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={initial ? 'Edit video link' : 'Add a video link'}
      footer={
        <Row gap={space.sm}>
          <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
          <Button title="Save" onPress={save} style={{ flex: 1 }} />
        </Row>
      }
    >
      <Stack gap={space.md}>
        <Text variant="small" tone="muted">
          A link to a video you trust for {subject}. YouTube and Vimeo links can play here on the web after you tap Load video; other links open in your browser.
        </Text>
        <TextField
          label="Video link"
          value={value}
          onChangeText={(v) => {
            setValue(v);
            if (error) setError(null);
          }}
          onSubmitEditing={save}
          placeholder="https://www.youtube.com/watch?v=…"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          inputMode="url"
          returnKeyType="done"
          maxLength={VIDEO_URL_MAX + 100}
          error={error}
          hint={kind ? linkHint(kind) : 'https links only. Leave empty and save to remove the link.'}
        />
      </Stack>
    </Sheet>
  );
}

function SearchRow({ name }: { name: string }) {
  const { c } = useTheme();
  const q = videoSearchQuery(name);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Search YouTube for ${q}. Results not checked by Forge. Opens YouTube.`}
      onPress={() => openLink(youtubeSearchUrl(name))}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, padding: space.md, borderRadius: radius.md, backgroundColor: c.surface2, opacity: pressed ? 0.8 : 1 })}
    >
      <Icon name="logo-youtube" size={22} color={c.text} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text variant="smallStrong">Search YouTube — results not checked by Forge</Text>
        <Text variant="caption" tone="muted">
          Searches for “{q}” and opens YouTube.
        </Text>
      </View>
      <Icon name="open-outline" size={18} color={c.textFaint} />
    </Pressable>
  );
}

/** The "Videos" card on an exercise's About tab. */
export function ExerciseVideos({ ex, userUrl, machines, onSave }: { ex: Exercise; userUrl: string | null; machines: MachineVideo[]; onSave: (url: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const verified = verifiedVideoFor(ex.id);
  const lead = ex.isBuiltin ? unreviewedVideoFor(ex.id) : null;
  return (
    <Card style={{ gap: space.md }}>
      <Stack gap={2}>
        <Text variant="h3">Videos</Text>
        <Text variant="caption" tone="muted">
          {CAN_EMBED ? 'Videos load only when you tap, and need a connection.' : 'Videos open in YouTube, Vimeo or your browser, and need a connection.'}
        </Text>
      </Stack>
      {verified && (
        <VideoLinkCard
          url={`https://www.youtube.com/watch?v=${verified.videoId}${verified.startSec ? `&t=${Math.round(verified.startSec)}s` : ''}`}
          title={verified.title}
          heading={verified.title}
          note={[verified.attribution ?? verified.channel, verified.licence, `checked by Forge on ${verified.verifiedOn}`].filter(Boolean).join(' · ')}
        />
      )}
      {lead && (
        <View testID="video-unreviewed">
          <VideoLinkCard
            url={lead.url}
            title={lead.title}
            heading="Video link (not reviewed by Forge)"
            note={`“${lead.title}” by ${lead.channel}. The link was checked on ${formatManifestDate(lead.checkedOn)}, but Forge has not watched the video. If it differs from the written steps, follow the steps.`}
          />
        </View>
      )}
      {userUrl ? (
        <VideoLinkCard
          url={userUrl}
          title={`${ex.name}: your video`}
          heading="Your video"
          onEdit={() => setEditing(true)}
          onRemove={async () => {
            if (await confirm({ title: 'Remove video link?', message: 'Only the link is removed; nothing else changes.', confirm: 'Remove', destructive: true })) onSave(null);
          }}
        />
      ) : (
        <Button variant="tonal" icon="add" title="Add your own video link" accessibilityLabel={`Add a video link for ${ex.name}`} onPress={() => setEditing(true)} style={{ alignSelf: 'flex-start' }} />
      )}
      {machines.map((m) => (
        <VideoLinkCard
          key={m.equipmentId}
          url={m.videoUrl}
          title={`${m.name} (machine video)`}
          heading={`Machine: ${m.name}`}
          note={m.gymName ? `At ${m.gymName}. Edit it on the machine screen.` : 'Edit it on the machine screen.'}
          onEdit={m.gymId ? () => router.push({ pathname: '/gyms/[id]', params: { id: m.gymId!, machine: m.equipmentId } }) : undefined}
        />
      ))}
      <SearchRow name={ex.name} />
      <VideoLinkSheet
        visible={editing}
        initial={userUrl}
        subject={ex.name}
        onClose={() => setEditing(false)}
        onSave={(url) => {
          onSave(url);
          setEditing(false);
        }}
      />
    </Card>
  );
}
