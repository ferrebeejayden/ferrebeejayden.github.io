/**
 * Native: no embedded player (the app doesn't ship a web view), so video links always open in
 * the YouTube or Vimeo app or the browser from the card around this. The web build uses
 * `VideoEmbed.web.tsx`, which can embed YouTube and Vimeo after an explicit tap.
 */
import type { VideoLink } from '@/core/videoLinks';

/** True where an embedded player can be shown (web only). */
export const CAN_EMBED = false;

export function VideoPlayer(_props: { link: VideoLink; title: string }) {
  return null;
}
