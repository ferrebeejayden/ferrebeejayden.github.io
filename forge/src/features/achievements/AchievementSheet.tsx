/**
 * One achievement in detail: the badge, what it takes, the day it was earned or the progress so
 * far, pin / unpin (up to MAX_PINNED), and for an earned one a share card (the same image path
 * as the workout share: features/summary/shareImage). The card shows only the achievement: no
 * health, body weight, food or photos.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { MAX_PINNED, setPinned } from '@/db/repos/achievements';
import { nativePngFromSvgRef, shareImage, svgToPngFile, type PreparedImage } from '@/features/summary/shareImage';
import { SHARE_CARD_SIZE } from '@/features/summary/shareCard';
import { shareMessage, shareText } from '@/services/share';
import { Sheet, toast } from '@/ui/inputs';
import { Button, Icon, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { AchievementIcon, achievementBadgeColors } from '@/ui/progression';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { earnedDate, hasProgressBar, progressShare, progressText, tierText, type BoardEntry } from './model';
import { achievementCardContent, achievementCardSvg, achievementCardText, achievementFilename } from './shareCard';

const IMAGE_MESSAGE: Partial<Record<string, string>> = { downloaded: 'Image saved to your downloads', failed: 'Could not share the image. Try “Share as text”.' };

export function AchievementSheet({
  entry,
  onClose,
  pinnedCount,
  detailText,
  initialMode = 'detail',
}: {
  entry: BoardEntry | null;
  onClose: () => void;
  pinnedCount: number;
  /** Extra line for an earned one, e.g. "On Barbell Bench Press" for a rank. */
  detailText?: string | null;
  initialMode?: 'detail' | 'share';
}) {
  const [mode, setMode] = useState<'detail' | 'share'>(initialMode);
  const id = entry?.achievement.id;
  useEffect(() => {
    if (id) setMode(initialMode);
  }, [id, initialMode]);
  if (!entry) return null;
  return mode === 'share' && entry.earned ? (
    <ShareMode entry={entry as BoardEntry & { earned: NonNullable<BoardEntry['earned']> }} onClose={onClose} onBack={() => setMode('detail')} />
  ) : (
    <DetailMode entry={entry} onClose={onClose} pinnedCount={pinnedCount} detailText={detailText} onShare={() => setMode('share')} />
  );
}

function DetailMode({ entry, onClose, pinnedCount, detailText, onShare }: { entry: BoardEntry; onClose: () => void; pinnedCount: number; detailText?: string | null; onShare: () => void }) {
  const { c } = useTheme();
  const a = entry.achievement;
  const earned = !!entry.earned;
  const pinned = entry.earned?.pinnedAt != null;
  const full = !pinned && pinnedCount >= MAX_PINNED;
  const togglePin = () => {
    const ok = setPinned(a.id, !pinned);
    if (!ok) toast(`You can pin up to ${MAX_PINNED}. Unpin one first.`);
    else toast(pinned ? 'Unpinned' : 'Pinned');
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Achievement"
      footer={
        earned ? (
          <Row gap={space.sm}>
            <Button
              title={pinned ? 'Unpin' : 'Pin'}
              icon={pinned ? 'remove-circle-outline' : 'pin-outline'}
              variant="secondary"
              onPress={togglePin}
              disabled={full}
              accessibilityHint={full ? `Up to ${MAX_PINNED} can be pinned` : undefined}
            />
            <Button title="Share" icon="share-outline" onPress={onShare} style={{ flex: 1 }} />
          </Row>
        ) : undefined
      }
    >
      <Stack gap={space.md} style={{ alignItems: 'center' }}>
        <AchievementIcon icon={a.icon} tier={a.tier} earned={earned} size={104} title={a.title} />
        <Stack gap={2} style={{ alignItems: 'center' }}>
          <Text variant="h1" center>
            {a.title}
          </Text>
          <Text variant="caption" tone="muted" center>
            {tierText(a.tier)}
          </Text>
        </Stack>
      </Stack>
      <Stack gap={4}>
        <Text variant="overline" tone="muted" accessibilityRole="header">
          How it’s earned
        </Text>
        <Text variant="body">{a.description}</Text>
      </Stack>
      <Stack gap={6}>
        <Text variant="overline" tone="muted" accessibilityRole="header">
          {earned ? 'Earned' : 'Progress'}
        </Text>
        {earned ? (
          <Row gap={space.sm}>
            <Icon name="checkmark-circle" size={18} color={c.success} />
            <Text variant="bodyStrong" style={{ flex: 1 }}>
              {earnedDate(entry.earned!.earnedOn, 'full')}
            </Text>
          </Row>
        ) : (
          <>
            <Text variant="bodyStrong" tabular>
              {progressText(entry)}
            </Text>
            {hasProgressBar(a) && <ProgressBar value={progressShare(entry.progress)} color={c.accent} height={6} />}
          </>
        )}
        {earned && detailText ? (
          <Text variant="small" tone="muted">
            {detailText}
          </Text>
        ) : null}
        {earned ? (
          <Text variant="caption" tone="faint">
            {pinned ? 'Pinned achievements show first in your collection.' : full ? `${MAX_PINNED} achievements are pinned. Unpin one to pin this.` : `Pin up to ${MAX_PINNED} to show them first.`} Achievements stay in your collection even if the workout behind them is edited or deleted.
          </Text>
        ) : (
          <Text variant="caption" tone="faint">
            Progress comes from what you’ve logged in Forge.
          </Text>
        )}
      </Stack>
    </Sheet>
  );
}

function ShareMode({ entry, onClose, onBack }: { entry: BoardEntry & { earned: NonNullable<BoardEntry['earned']> }; onClose: () => void; onBack: () => void }) {
  const { c } = useTheme();
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState<PreparedImage | null>(null);
  const svgRef = useRef<{ toDataURL?: (cb: (b: string) => void, o?: object) => void } | null>(null);
  const content = useMemo(() => achievementCardContent(entry.achievement, entry.earned.earnedOn), [entry]);
  const svg = useMemo(
    () => achievementCardSvg(content, { bg: c.bg, surface: c.surface, border: c.border, text: c.text, textMuted: c.textMuted, accent: c.accent, badge: achievementBadgeColors(c, content.tier, true) }),
    [content, c],
  );
  const filename = achievementFilename(content.title);

  // Web: draw the PNG ahead of the tap, so sharing runs inside the user's gesture.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let live = true;
    setPrepared(null);
    const t = setTimeout(() => {
      svgToPngFile(svg, filename)
        .then((file) => live && setPrepared({ kind: 'web', file }))
        .catch(() => live && setPrepared(null));
    }, 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [svg, filename]);

  const asText = async () => {
    const msg = shareMessage(await shareText({ title: content.title, message: achievementCardText(content), filename: filename.replace(/\.png$/, '.txt') }));
    if (msg) toast(msg);
  };
  const asImage = async () => {
    setBusy(true);
    try {
      let img = prepared;
      if (!img && Platform.OS === 'web') img = { kind: 'web', file: await svgToPngFile(svg, filename) };
      if (!img && Platform.OS !== 'web') {
        const base64 = await nativePngFromSvgRef(svgRef.current);
        if (base64) img = { kind: 'native', base64 };
      }
      if (!img) {
        toast('Could not make the image, so it was shared as text.');
        await asText();
        return;
      }
      const outcome = await shareImage(img, { title: content.title, filename });
      if (outcome === 'failed' && Platform.OS !== 'web') {
        toast('Image sharing isn’t available here, so it was shared as text.');
        await asText();
        return;
      }
      const msg = IMAGE_MESSAGE[outcome];
      if (msg) toast(msg);
    } catch {
      toast('Could not share the image. Try “Share as text”.');
    } finally {
      setBusy(false);
    }
  };

  const previewW = 240;
  const previewH = Math.round((previewW * SHARE_CARD_SIZE.height) / SHARE_CARD_SIZE.width);
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Share achievement"
      footer={
        <Row gap={space.sm}>
          <Button title="Share as text" icon="document-text-outline" variant="secondary" onPress={asText} />
          <Button title="Share image" icon="image-outline" onPress={asImage} loading={busy} disabled={busy} style={{ flex: 1 }} />
        </Row>
      }
    >
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`Preview of the image: ${achievementCardText(content).replace(/\.?\n+/g, '. ')}`}
        style={{ alignSelf: 'center', width: previewW, height: previewH, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: c.border }}
      >
        {Platform.OS === 'web' ? (
          <Image source={{ uri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` }} style={{ width: previewW, height: previewH }} resizeMode="contain" />
        ) : (
          <SvgXml xml={svg} width={previewW} height={previewH} override={{ ref: svgRef, width: previewW, height: previewH }} />
        )}
      </View>
      <Text variant="caption" tone="faint" center>
        Only the achievement, its tier and the day you earned it are on the image.
      </Text>
      <Button title="Back to the achievement" variant="ghost" size="sm" icon="chevron-back" onPress={onBack} />
    </Sheet>
  );
}
