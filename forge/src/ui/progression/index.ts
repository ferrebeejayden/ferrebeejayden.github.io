/**
 * Progression UI kit (Forge 1.4): presentational, props-driven components for levels,
 * attributes, exercise mastery ranks and achievements. They draw only the values they are
 * given (nothing is invented) and suit every look; the System look (Appearance → Style: glass
 * panels, glow, display type, progression effects) makes them shine. See
 * docs/05-DESIGN-SYSTEM.md, "System look and progression components".
 */
export { AchievementIcon, type AchievementIconProps } from './AchievementIcon';
export { ACHIEVEMENT_GLYPHS, achievementBadgeSvg, achievementBadgeColors, TIER_HUES, TIER_SHAPES, tierFrame, type BadgeColors } from './achievementArt';
export { LevelBadge, RankBadge, type LevelBadgeProps, type RankBadgeProps } from './Badges';
export { LevelUpOverlay, type LevelUpOverlayProps } from './LevelUpOverlay';
export { AttributeMeter, ProgressRing, StatTile, type AttributeMeterProps, type ProgressRingProps, type StatTileProps } from './Meters';
export { PanelHeader, SystemPanel, type SystemPanelProps } from './SystemPanel';
export { XpBar, type XpBarProps } from './XpBar';
export { formatDelta, isRank, RANKS, rankLabel, segmentFills, xpFraction, xpValueText, type BadgeSize, type MasteryRank } from './model';
