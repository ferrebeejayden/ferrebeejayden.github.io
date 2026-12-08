/**
 * Web: an embedded YouTube or Vimeo player, loaded only after an explicit "Load video" tap.
 * Nothing is fetched from the video site before that tap, so the page works offline and no
 * third party sees the visit until the person asks. YouTube uses its privacy-enhanced
 * (youtube-nocookie.com) player and Vimeo its "do not track" option. Other links have no
 * player; the card around this opens them in the browser.
 */
import { createElement, useEffect, useState } from 'react';
import { View } from 'react-native';

import { embedHostFor, embedUrlFor, videoSiteName, type VideoLink } from '@/core/videoLinks';
import { Button, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** True where an embedded player can be shown (web only). */
export const CAN_EMBED = true;

export function VideoPlayer({ link, title }: { link: VideoLink; title: string }) {
  const { c } = useTheme();
  const online = useOnline();
  const [loaded, setLoaded] = useState(false);
  const src = embedUrlFor(link);
  const host = embedHostFor(link);
  if (!src || !host) return null;
  if (loaded)
    return (
      <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#000' }}>
        {createElement('iframe', {
          src,
          title: `${title} (${videoSiteName(link)} video)`,
          allow: 'encrypted-media; picture-in-picture; fullscreen',
          allowFullScreen: true,
          referrerPolicy: 'strict-origin-when-cross-origin',
          sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups',
          style: { border: 0, width: '100%', height: '100%' },
        })}
      </View>
    );
  return (
    <Stack gap={space.sm} style={{ padding: space.md, borderRadius: radius.md, backgroundColor: c.surface2, borderWidth: 1, borderColor: c.border }}>
      <Row gap={space.sm} align="flex-start">
        <Icon name="shield-checkmark-outline" size={18} color={c.textMuted} />
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          {online
            ? `The player loads from ${host} only when you tap Load video. ${videoSiteName(link)} can then see your IP address and may store data on this device.`
            : 'You’re offline. The video needs a connection; everything else on this page works offline.'}
        </Text>
      </Row>
      <Button size="sm" variant="tonal" icon="play-circle-outline" title="Load video" disabled={!online} accessibilityLabel={`Load the ${videoSiteName(link)} video here`} onPress={() => setLoaded(true)} style={{ alignSelf: 'flex-start' }} />
    </Stack>
  );
}
