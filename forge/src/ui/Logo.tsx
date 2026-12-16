/**
 * The Forge mark: the app icon (a chamfered "F" with two strike shards, steel blue on graphite)
 * drawn as vector, so the welcome screen and About show exactly what is on the home screen.
 * Same geometry as scripts/pwa-icons.cjs. The tile is dark in every look, like the icon itself.
 */
import Svg, { Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { svgLabel } from './svgA11y';

const F_PATH = 'M392 232H720L680 342H472V452H640L604 552H472V792H352V272Z';
const SHARDS = 'M676 452H718L682 552H640Z M746 452H772L736 552H710Z';

export function Logo({ size = 72, label = 'Forge' }: { size?: number; label?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024" {...svgLabel(label)}>
      <Defs>
        <RadialGradient id="forge-logo-bg" cx="50%" cy="36%" r="78%">
          <Stop offset="0" stopColor="#1C1F25" />
          <Stop offset="0.55" stopColor="#111316" />
          <Stop offset="1" stopColor="#0B0C0E" />
        </RadialGradient>
        <LinearGradient id="forge-logo-mark" x1="0.15" y1="0" x2="0.85" y2="1">
          <Stop offset="0" stopColor="#E4ECFA" />
          <Stop offset="0.42" stopColor="#A9C0EA" />
          <Stop offset="1" stopColor="#6F8FCF" />
        </LinearGradient>
      </Defs>
      <Rect width={1024} height={1024} rx={228} fill="url(#forge-logo-bg)" />
      <Rect x={3} y={3} width={1018} height={1018} rx={225} fill="none" stroke="#FFFFFF" strokeOpacity={0.07} strokeWidth={6} />
      <G transform="translate(-50 0)">
        <Path d={F_PATH} fill="url(#forge-logo-mark)" />
        <Path d={SHARDS} fill="url(#forge-logo-mark)" opacity={0.92} />
        <Path d="M392 232H720L712 254H384L392 232Z" fill="#FFFFFF" opacity={0.22} />
      </G>
    </Svg>
  );
}
