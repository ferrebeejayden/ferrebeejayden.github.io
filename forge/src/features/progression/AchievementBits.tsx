/**
 * Small achievement lists for the status window, the Home achievement widgets and the
 * progression screens: recently earned (pinned first) and the next ones to aim for, from the
 * stored achievements (src/db/repos/achievements.ts) and the catalogue. Kept deliberately small;
 * the achievements screens have the full collection.
 *
 * Level and rank achievements follow the Level and XP / Exercise mastery switches, since they
 * reveal those numbers (model.ts → achievementAllowed).
 */
import { View } from 'react-native';

import { formatDay, type DayKey } from '@/core/dates';
import { achievementById, type Achievement, type AchievementIcon, type AchievementProgress } from '@/core/progression/achievements';
import type { ProgressionPrefs } from '@/core/progression/prefs';
import type { ProgressionState } from '@/core/progression/types';
import { listAchievements, upcomingAchievements } from '@/db/repos/achievements';
import { useLive } from '@/hooks/useLive';
import { mixColor } from '@/ui/color';
import { Icon, ProgressBar, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { achievementAllowed, hasProgress } from './model';

/** Ionicons for the catalogue's badge keys (a stand-in until the achievements screens' own icons). */
export const ACHIEVEMENT_ICON: Record<AchievementIcon, IconName> = {
  workout: 'barbell-outline',
  record: 'trophy-outline',
  streak: 'flame-outline',
  target: 'checkmark-circle-outline',
  plan: 'map-outline',
  rank: 'podium-outline',
  level: 'trending-up-outline',
  cardio: 'walk-outline',
  mobility: 'accessibility-outline',
  checkin: 'pulse-outline',
  sleep: 'moon-outline',
  rest: 'bed-outline',
  groups: 'body-outline',
  comeback: 'refresh-outline',
};

export interface EarnedItem {
  achievement: Achievement;
  earnedOn: DayKey;
  pinned: boolean;
}

type Switches = Pick<ProgressionPrefs, 'levels' | 'mastery'>;

/** Pinned achievements first (in pin order), then the most recently earned; unknown ids skipped. */
export function useEarnedAchievements(prefs: Switches, limit: number): EarnedItem[] {
  const stored = useLive(() => listAchievements(), [], ['achievements']);
  const pinned = stored.filter((s) => s.pinnedAt != null).sort((a, b) => (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0));
  const rest = stored.filter((s) => s.pinnedAt == null);
  const out: EarnedItem[] = [];
  for (const s of [...pinned, ...rest]) {
    const a = achievementById(s.id);
    if (!a || !achievementAllowed(a.category, prefs)) continue;
    out.push({ achievement: a, earnedOn: s.earnedOn, pinned: s.pinnedAt != null });
    if (out.length >= limit) break;
  }
  return out;
}

export interface UpcomingItem {
  achievement: Achievement;
  progress: AchievementProgress;
}

/**
 * The next achievements to aim for (most of the way there first), allowed by the switches. None
 * before anything is logged, and no rank achievements before an exercise is trained: their
 * progress would start at level 1 ("1 / 5") although nothing has been done.
 */
export function useUpcomingAchievements(state: ProgressionState | null, prefs: Switches, limit: number): UpcomingItem[] {
  const all = useLive(() => (hasProgress(state) ? upcomingAchievements(state, 40) : []), [state], ['achievements']);
  return all.filter((u) => achievementAllowed(u.achievement.category, prefs) && (u.achievement.category !== 'mastery' || !!state?.mastery.length)).slice(0, limit);
}

function Medal({ icon, gold, size = 32 }: { icon: AchievementIcon; gold: boolean; size?: number }) {
  const { c } = useTheme();
  const tint = gold ? c.gold : c.textMuted;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius.md,
        backgroundColor: mixColor(c.surface, tint, c.mode === 'light' ? 0.12 : 0.16),
        borderWidth: 1,
        borderColor: mixColor(c.surface, tint, 0.45),
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={ACHIEVEMENT_ICON[icon]} size={Math.round(size * 0.5)} color={tint} />
    </View>
  );
}

const amount = (n: number) => n.toLocaleString('en-GB');

/** Earned achievements: medal, title, and when it was earned (or Pinned). */
export function RecentAchievementsList({ items, dense }: { items: readonly EarnedItem[]; dense?: boolean }) {
  return (
    <Stack gap={dense ? space.sm : space.md}>
      {items.map(({ achievement: a, earnedOn, pinned }) => (
        <Row key={a.id} gap={space.md} accessible accessibilityLabel={`${a.title}, earned ${formatDay(earnedOn, 'long')}${pinned ? ', pinned' : ''}. ${a.description}`}>
          <Medal icon={a.icon} gold size={dense ? 28 : 32} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="smallStrong" numberOfLines={1}>
              {a.title}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {pinned ? 'Pinned · ' : ''}
              {formatDay(earnedOn, 'short')}
            </Text>
          </View>
        </Row>
      ))}
    </Stack>
  );
}

/** Achievements to aim for: medal, title, what it takes and a progress bar with "7 / 10". */
export function NextMilestoneList({ items, dense }: { items: readonly UpcomingItem[]; dense?: boolean }) {
  const { c } = useTheme();
  return (
    <Stack gap={dense ? space.sm : space.md}>
      {items.map(({ achievement: a, progress: p }) => (
        <Row key={a.id} gap={space.md} align="flex-start" accessible accessibilityLabel={`${a.title}: ${a.description} ${amount(p.value)} of ${amount(p.target)}.`}>
          <Medal icon={a.icon} gold={false} size={dense ? 28 : 32} />
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Row justify="space-between" gap={space.sm}>
              <Text variant="smallStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                {a.title}
              </Text>
              <Text variant="caption" tone="muted" tabular>
                {amount(p.value)} / {amount(p.target)}
              </Text>
            </Row>
            {!dense && (
              <Text variant="caption" tone="muted" numberOfLines={2}>
                {a.description}
              </Text>
            )}
            <ProgressBar value={p.target > 0 ? p.value / p.target : 0} height={4} color={c.gold} />
          </View>
        </Row>
      ))}
    </Stack>
  );
}
