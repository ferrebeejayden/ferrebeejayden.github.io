/**
 * LevelBadge (a level number on a chamfered plate) and RankBadge (an exercise mastery rank,
 * E to S, each with its own outline). Sizes sm 28, md 44, lg 76 pt. Both read as one image
 * to screen readers ("Level 12", "Rank B").
 */
import type { StyleProp, ViewStyle } from 'react-native';

import { useTheme } from '../theme';
import { Emblem } from './Emblem';
import { EMBLEM_SIZES, emblemColors, levelPlatePath, RANK_SHAPES, rankColors, rankLabel, rankPath, type BadgeSize, type MasteryRank } from './model';

export interface LevelBadgeProps {
  level: number;
  size?: BadgeSize;
  /** Word under the number on the large badge (default "Level"; null for none). */
  caption?: string | null;
  /** Accent (default), gold for milestones, or neutral. */
  tone?: 'accent' | 'gold' | 'neutral';
  /** Read instead of "Level 12". */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function LevelBadge({ level, size = 'md', caption = 'Level', tone = 'accent', accessibilityLabel, style }: LevelBadgeProps) {
  const { c } = useTheme();
  const dims = EMBLEM_SIZES[size];
  const hue = tone === 'gold' ? c.gold : tone === 'neutral' ? c.textMuted : c.accent;
  const n = Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0;
  const label = String(n);
  // Long numbers shrink to fit the plate.
  const font = label.length >= 4 ? dims.font * 0.72 : label.length === 3 ? dims.font * 0.86 : dims.font;
  return (
    <Emblem
      path={levelPlatePath(dims.box, 1.5)}
      box={dims.box}
      colors={emblemColors(c, hue)}
      label={label}
      font={font}
      caption={size === 'lg' && caption ? caption.toUpperCase() : undefined}
      captionSize={dims.caption}
      pulseKey={n}
      accessibilityLabel={accessibilityLabel ?? `Level ${n}`}
      style={style}
    />
  );
}

export interface RankBadgeProps {
  rank: MasteryRank;
  size?: BadgeSize;
  /** Read instead of "Rank B". */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function RankBadge({ rank, size = 'md', accessibilityLabel, style }: RankBadgeProps) {
  const { c } = useTheme();
  const dims = EMBLEM_SIZES[size];
  const shape = RANK_SHAPES[rank];
  // Letters sit a little lower in the shield (its centre of mass is above the middle) and smaller in the diamond.
  const font = shape === 'diamond' ? dims.font * 0.86 : shape === 'shield' ? dims.font * 0.9 : dims.font;
  return (
    <Emblem
      path={rankPath(shape, dims.box, 1.5)}
      box={dims.box}
      colors={rankColors(c, rank)}
      label={rank}
      font={font}
      holo={rank === 'S'}
      pulseKey={rank}
      accessibilityLabel={accessibilityLabel ?? rankLabel(rank)}
      style={[shape === 'shield' ? { paddingBottom: dims.box * 0.08 } : null, style]}
    />
  );
}
