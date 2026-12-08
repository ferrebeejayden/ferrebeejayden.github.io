/**
 * Share sheet for a finished workout: choose what goes on the image, preview it, then share it
 * as an image or as text. Private details (start time, body weight, notes, gym) start off every
 * time the sheet opens.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { shareMessage, shareText } from '@/services/share';
import { mixColor } from '@/ui/color';
import { InfoButton } from '@/ui/components';
import { Sheet, SwitchRow, toast } from '@/ui/inputs';
import { Button, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { DEFAULT_SHARE_OPTIONS, PRIVATE_SHARE_FIELDS, SHARE_CARD_SIZE, SHARE_OPTION_LABELS, shareCardContent, shareCardSvg, shareCardText, shareProgressionLines, type ShareOptionKey, type ShareOptions, type ShareSource } from './shareCard';
import { nativePngFromSvgRef, shareFilename, shareImage, svgToPngFile, type PreparedImage } from './shareImage';

const PUBLIC_FIELDS: ShareOptionKey[] = ['date', 'duration', 'volume', 'prs', 'exercises', 'muscleMap'];

const IMAGE_MESSAGE: Partial<Record<string, string>> = { downloaded: 'Image saved to your downloads', failed: 'Could not share the image. Try “Share as text”.' };

export function ShareSheet({ visible, onClose, source, fullLogText }: { visible: boolean; onClose: () => void; source: ShareSource; fullLogText: (includeNotes: boolean) => string }) {
  const { c } = useTheme();
  const [opts, setOpts] = useState<ShareOptions>({ ...DEFAULT_SHARE_OPTIONS });
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState<PreparedImage | null>(null);
  const svgRef = useRef<{ toDataURL?: (cb: (b: string) => void, o?: object) => void } | null>(null);

  // The defaults are not remembered: private details are off each time the sheet opens.
  useEffect(() => {
    if (visible) setOpts({ ...DEFAULT_SHARE_OPTIONS });
  }, [visible]);

  const content = useMemo(() => shareCardContent(source, opts), [source, opts]);
  const svg = useMemo(
    () =>
      shareCardSvg(content, {
        bg: c.bg,
        surface: c.surface,
        border: c.border,
        text: c.text,
        textMuted: c.textMuted,
        accent: c.accent,
        gold: c.gold,
        muscleBase: c.surface3,
        muscleBody: mixColor(c.bg, c.surface3, 0.4),
      }),
    [content, c],
  );
  const filename = shareFilename(source.name, source.date);

  // Web: draw the PNG ahead of the tap, so sharing runs inside the user's gesture.
  useEffect(() => {
    if (Platform.OS !== 'web' || !visible) return;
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
  }, [svg, filename, visible]);

  const toggle = (k: ShareOptionKey) => (v: boolean) => setOpts((o) => ({ ...o, [k]: v }));

  const asText = async (message = shareCardText(content)) => {
    const msg = shareMessage(await shareText({ title: content.title, message, filename: filename.replace(/\.png$/, '.txt') }));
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
  const privateOn = PRIVATE_SHARE_FIELDS.filter((k) => opts[k]);
  const progression = shareProgressionLines(source.progression);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Share workout"
      footer={
        <Row gap={space.sm}>
          <Button title="Share as text" icon="document-text-outline" variant="secondary" onPress={() => asText()} />
          <Button title="Share image" icon="image-outline" onPress={asImage} loading={busy} disabled={busy} style={{ flex: 1 }} />
        </Row>
      }
    >
      <Stack gap={space.md}>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Preview of the image: ${shareCardText(content).replace(/\n+/g, '. ')}`}
          style={{ alignSelf: 'center', width: previewW, height: previewH, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: c.border }}
        >
          {Platform.OS === 'web' ? (
            <Image source={{ uri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` }} style={{ width: previewW, height: previewH }} resizeMode="contain" />
          ) : (
            <SvgXml xml={svg} width={previewW} height={previewH} override={{ ref: svgRef, width: previewW, height: previewH }} />
          )}
        </View>
        <Row gap={space.sm}>
          <Text variant="smallStrong" tone="muted" style={{ flex: 1 }}>
            Show on the image
          </Text>
          <InfoButton topic="summary_share" />
        </Row>
        <Stack gap={0}>
          {PUBLIC_FIELDS.map((k) => (
            <SwitchRow key={k} label={SHARE_OPTION_LABELS[k]} value={opts[k]} onChange={toggle(k)} />
          ))}
        </Stack>
        {progression && (
          <Stack gap={0}>
            <SwitchRow
              label="Include progression"
              hint={`Off each time you share. Adds ${[progression.line, progression.rankUps.length ? (progression.rankUps.length === 1 ? 'a rank-up' : `${progression.rankUps.length} rank-ups`) : ''].filter(Boolean).join(' and ')}.`}
              value={opts.progression}
              onChange={toggle('progression')}
            />
          </Stack>
        )}
        <Stack gap={2}>
          <Text variant="smallStrong" tone="muted">
            Private details
          </Text>
          <Text variant="caption" tone="faint">
            Off each time you share. {privateOn.length ? `Including: ${privateOn.map((k) => SHARE_OPTION_LABELS[k].toLowerCase()).join(', ')}.` : 'None included.'}
          </Text>
        </Stack>
        <Stack gap={0}>
          {PRIVATE_SHARE_FIELDS.map((k) => (
            <SwitchRow
              key={k}
              label={SHARE_OPTION_LABELS[k]}
              value={opts[k]}
              onChange={toggle(k)}
              disabled={(k === 'bodyweight' && !source.bodyweightKg) || (k === 'notes' && !source.notes?.trim()) || (k === 'gym' && !source.gymName)}
            />
          ))}
        </Stack>
        <Button title="Share the full set-by-set log as text" variant="ghost" size="sm" icon="list-outline" onPress={() => asText(fullLogText(opts.notes))} />
      </Stack>
    </Sheet>
  );
}
