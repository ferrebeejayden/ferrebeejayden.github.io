/**
 * Positioning guides for progress photos: a plain outline of a standing person (front, side or
 * back) with eye-line and floor-line marks, and a faint copy of your last photo of the same
 * view underneath. Both sit over a photo in the same 3:4 frame, so you can see whether a new
 * photo lines up with the last one. Purely visual: nothing is measured or estimated.
 */
import { View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';

import type { PhotoPose } from '@/db/repos/body';
import { ellipse, smoothClosed, symmetric, type Pt } from '@/features/avatar/geometry';

import { PhotoImage } from './PhotoImage';

/** Guide drawing in a 300 × 400 frame (3:4, like the photos). */
const W = 300;
const H = 400;
const CX = 150;

const FRONT_LEFT: Pt[] = [
  [CX, 99],
  [139, 101],
  [137, 113],
  [113, 119],
  [90, 127],
  [79, 142],
  [75, 168],
  [71, 202],
  [67, 236],
  [64, 262],
  [61, 282],
  [69, 294],
  [78, 285],
  [82, 258],
  [88, 218],
  [96, 178],
  [99, 160],
  [104, 205],
  [101, 246],
  [103, 290],
  [108, 330],
  [110, 360],
  [112, 380],
  [103, 391],
  [131, 394],
  [134, 378],
  [136, 338],
  [141, 292],
  [CX, 264],
];

const SIDE: Pt[] = [
  [141, 98],
  [134, 112],
  [127, 132],
  [124, 170],
  [128, 208],
  [121, 246],
  [126, 290],
  [130, 340],
  [131, 372],
  [128, 391],
  [178, 394],
  [158, 380],
  [159, 340],
  [163, 298],
  [168, 258],
  [173, 214],
  [176, 168],
  [170, 128],
  [160, 112],
  [158, 98],
];

const ARM_SIDE: Pt[] = [
  [144, 124],
  [138, 160],
  [140, 200],
  [146, 240],
  [152, 262],
  [160, 258],
  [158, 236],
  [156, 198],
  [158, 160],
  [158, 128],
];

const shapes = (view: PhotoPose): string[] => {
  const head = ellipse(CX + (view === 'side' ? 4 : 0), 60, view === 'side' ? 29 : 30, 38);
  if (view === 'side') return [head, smoothClosed(SIDE, 0.9), smoothClosed(ARM_SIDE, 0.9)];
  return [head, smoothClosed(symmetric(FRONT_LEFT, CX), 0.85)];
};

/** The outline and level marks, filling its parent (absolute). */
export function PoseOutline({ view, color = '#FFFFFF' }: { view: PhotoPose; color?: string }) {
  const paths = shapes(view === 'other' ? 'front' : view);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">
        {/* A dark copy under the dashed line keeps it visible on light and dark photos. */}
        {paths.map((d, i) => (
          <Path key={`s${i}`} d={d} fill="none" stroke="#000000" strokeOpacity={0.35} strokeWidth={4.5} strokeLinejoin="round" />
        ))}
        {paths.map((d, i) => (
          <Path key={`l${i}`} d={d} fill="none" stroke={color} strokeWidth={2.2} strokeDasharray="7 6" strokeLinejoin="round" strokeLinecap="round" />
        ))}
        <Line x1={16} y1={56} x2={46} y2={56} stroke={color} strokeWidth={2} strokeLinecap="round" />
        <Line x1={W - 46} y1={56} x2={W - 16} y2={56} stroke={color} strokeWidth={2} strokeLinecap="round" />
        <Line x1={16} y1={394} x2={W - 16} y2={394} stroke={color} strokeOpacity={0.7} strokeWidth={2} strokeDasharray="3 7" strokeLinecap="round" />
      </Svg>
    </View>
  );
}

/** A faint copy of an earlier photo, filling its parent (absolute). */
export function GhostPhoto({ uri, opacity }: { uri: string; opacity: number }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, opacity }} accessible={false} importantForAccessibility="no-hide-descendants">
      <PhotoImage uri={uri} style={{ aspectRatio: undefined, height: '100%', borderRadius: 0 }} />
    </View>
  );
}

/** Raw outline paths (tests). */
export const guidePaths = shapes;
