/**
 * Shared presentation for progression screens and widgets: attribute icons and colours, the
 * routes to the progression and attribute screens, and the line that says what levels are.
 */
import { useSitemap, type Href, type SitemapType } from 'expo-router';
import { useMemo } from 'react';

import { parseDay, type DayKey } from '@/core/dates';
import { LEVEL_DISCLAIMER, type Attribute } from '@/core/progression/rules';
import { Icon, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, type Palette } from '@/ui/tokens';

export const ATTRIBUTE_ICONS: Record<Attribute, IconName> = {
  strength: 'barbell-outline',
  endurance: 'heart-outline',
  consistency: 'calendar-outline',
  mobility: 'accessibility-outline',
  recovery: 'moon-outline',
};

/** Each attribute's colour (the training category colours; always shown with its name). */
export function attributeColor(c: Palette, a: Attribute): string {
  switch (a) {
    case 'strength':
      return c.category.strength;
    case 'endurance':
      return c.category.cardio;
    case 'consistency':
      return c.accent;
    case 'mobility':
      return c.category.mobility;
    case 'recovery':
      return c.category.recovery;
  }
}

/** Attribute meters show the XP gained in the last 4 weeks as their green delta; this heads them. */
export const ATTRIBUTE_GAIN_NOTE = 'Gained in the last 4 weeks';
export const attributeGain = (last28Xp: number) => (last28Xp > 0 ? `+${Math.round(last28Xp).toLocaleString('en-GB')} XP` : null);

/** A week on a chart axis: "26/10" (day/month, short enough for 8 weeks across a phone). */
export function weekLabel(day: DayKey): string {
  const d = parseDay(day);
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

export const LEVEL_ROUTE = '/progress/level' satisfies Href;
export const attributeRoute = (key: Attribute) => ({ pathname: '/progress/attribute/[key]', params: { key } }) as const satisfies Href;

/**
 * The achievements collection (another 1.4 workstream adds the screen). Until that route exists
 * in the app, links to it are not shown (useRouteExists), so there is never a dead link; the
 * cast keeps typed routes compiling before and after it lands.
 */
export const ACHIEVEMENTS_PATH = '/progress/achievements';
export const achievementsHref = ACHIEVEMENTS_PATH as Href;

/** Whether the app has a screen at `path` (a static route), from Expo Router's route tree. */
export function useRouteExists(path: string): boolean {
  const map = useSitemap();
  return useMemo(() => {
    const walk = (n: SitemapType): boolean => (typeof n.href === 'string' && n.href === path) || n.children.some(walk);
    return !!map && walk(map);
  }, [map, path]);
}

/** "Levels reflect your practice…": shown wherever levels are explained. */
export function LevelDisclaimer({ style }: { style?: object }) {
  const { c } = useTheme();
  return (
    <Row gap={space.sm} align="flex-start" style={style}>
      <Icon name="information-circle-outline" size={16} color={c.textMuted} style={{ marginTop: 1 }} />
      <Text variant="caption" tone="muted" style={{ flex: 1 }}>
        {LEVEL_DISCLAIMER}
      </Text>
    </Row>
  );
}
