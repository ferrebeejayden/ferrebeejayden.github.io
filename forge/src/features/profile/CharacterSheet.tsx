/**
 * Profile's character sheet: the person as a character (avatar inside the level ring, level,
 * XP to the next level, highest rank and streak), their five attributes and their achievements
 * shelf. Every part follows the progression switches: with game features off it is the person,
 * their goal and Edit picture, nothing else.
 */
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { ACHIEVEMENTS } from '@/core/progression/achievements';
import { ATTRIBUTES } from '@/core/progression/rules';
import type { ProgressionState } from '@/core/progression/types';
import { listAchievements } from '@/db/repos/achievements';
import { useEarnedAchievements, useUpcomingAchievements } from '@/features/progression/AchievementBits';
import { achievementAllowed, hasProgress, rankSummary, startStatus } from '@/features/progression/model';
import { ACHIEVEMENTS_PATH, ATTRIBUTE_GAIN_NOTE, ATTRIBUTE_ICONS, attributeColor, attributeGain, attributeRoute, LEVEL_ROUTE } from '@/features/progression/ui';
import { resolvedAvatar } from '@/features/profile/AvatarEditor';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { Avatar } from '@/ui/Avatar';
import { withAlpha } from '@/ui/color';
import { AchievementIcon, AttributeMeter, ProgressRing, RankBadge, SystemPanel, XpBar } from '@/ui/progression';
import { Button, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

const RING = 124;

/** Avatar in the level ring, name, facts, level, XP, rank and streak, Customize. */
export function CharacterHero({ state, facts }: { state: ProgressionState | null; facts: string[] }) {
  const { c } = useTheme();
  const p = usePrefs().progression;
  const profile = useProfile();
  const name = profile.display_name || 'Athlete';
  const live = hasProgress(state);
  const rank = live && p.mastery ? rankSummary(state.mastery) : null;
  const streak = live && p.levels && state.streak.weeks > 0 ? state.streak.weeks : 0;
  // The level from the logs, or (levels on, nothing earned yet) the real start: Level 1 at 0 XP.
  const start = !live && p.levels ? startStatus(p).level : null;
  const o = live && p.levels ? { level: state.overall.level, into: state.overall.xp - state.overall.levelXp, span: state.overall.nextXp - state.overall.levelXp, toNext: state.overall.toNext } : start ? { level: start.level, into: start.xp, span: start.next, toNext: 0 } : null;
  const xpToGo = o ? Math.max(0, o.span - o.into) : 0;
  const avatar = <Avatar avatar={resolvedAvatar(profile.avatar)} name={profile.display_name} size={o ? RING - 26 : 96} />;
  return (
    <SystemPanel tone={o ? 'accent' : 'default'} style={{ alignItems: 'stretch' }}>
      <Stack gap={space.md} style={{ alignItems: 'center' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit profile picture"
          onPress={() => router.push('/settings/avatar')}
          style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1, borderRadius: RING / 2 })}
          {...insetFocus}
        >
          {o ? (
            <ProgressRing progress={o.toNext} size={RING} stroke={5} ticks={48} accessibilityLabel={`Level ${o.level}`} valueText={`${o.into.toLocaleString('en-GB')} of ${o.span.toLocaleString('en-GB')} XP`}>
              {avatar}
            </ProgressRing>
          ) : (
            avatar
          )}
          <View
            style={{ position: 'absolute', right: o ? 6 : -2, bottom: o ? 6 : -2, width: 28, height: 28, borderRadius: 14, backgroundColor: c.surface3, borderWidth: 2, borderColor: c.surface, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name="pencil" size={13} color={c.text} />
          </View>
        </Pressable>
        {o && (
          <View style={{ marginTop: -space.lg - 4, paddingHorizontal: 12, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: c.accent }}>
            <Text variant="overline" style={{ color: c.onAccent, letterSpacing: 1.2 }}>
              Level {o.level}
            </Text>
          </View>
        )}
        <Stack gap={2} style={{ alignItems: 'center', maxWidth: '100%' }}>
          <Text variant="title" accessibilityRole="header" numberOfLines={1} center>
            {name}
          </Text>
          {facts.length > 0 && (
            <Text variant="small" tone="muted" numberOfLines={2} center>
              {facts.join(' · ')}
            </Text>
          )}
        </Stack>
        {(rank || streak > 0) && (
          <Row gap={space.sm} wrap justify="center">
            {rank && (
              <Chip>
                <RankBadge rank={rank.rank} size="sm" accessibilityLabel={`Highest rank ${rank.rank}`} />
                <Text variant="caption" weight="600">
                  Highest rank {rank.rank}
                </Text>
              </Chip>
            )}
            {streak > 0 && (
              <Chip>
                <Icon name="flame" size={16} color={c.warning} />
                <Text variant="caption" weight="600">
                  {streak}-week streak
                </Text>
              </Chip>
            )}
          </Row>
        )}
      </Stack>
      {o && <XpBar value={o.into} max={o.span} level={o.level} label={`${xpToGo.toLocaleString('en-GB')} XP to level ${o.level + 1}`} showValue />}
      <Row gap={space.sm}>
        <Button title="Customize" icon="color-palette-outline" variant="secondary" onPress={() => router.push('/settings/avatar')} style={{ flex: 1 }} accessibilityHint="Avatar, photo or initials" />
        {o ? (
          <Button title="Progress" icon="stats-chart-outline" variant="secondary" onPress={() => router.push(LEVEL_ROUTE)} style={{ flex: 1 }} accessibilityHint="Levels, XP and where it came from" />
        ) : (
          <Button title="Goals" icon="flag-outline" variant="secondary" onPress={() => router.push('/settings/goals')} style={{ flex: 1 }} />
        )}
      </Row>
    </SystemPanel>
  );
}

function Chip({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  return <Row gap={6} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: withAlpha(c.surface3, 0.8), borderWidth: 1, borderColor: c.border }}>{children}</Row>;
}

/** The five attributes in a fixed order, each opening its own page; ones with no XP say how to start. */
export function AttributesPanel({ state }: { state: ProgressionState | null }) {
  const { c } = useTheme();
  const p = usePrefs().progression;
  if (!p.attributes || !hasProgress(state)) return null;
  const byKey = new Map(state.attributes.map((a) => [a.key, a]));
  return (
    <SystemPanel
      title="Attributes"
      right={
        <Text variant="caption" tone="faint" numberOfLines={1}>
          {ATTRIBUTE_GAIN_NOTE}
        </Text>
      }
      gap={space.sm}
    >
      {ATTRIBUTES.map((key) => {
        const a = byKey.get(key);
        if (!a) return null;
        const color = attributeColor(c, key);
        if (a.xp <= 0)
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={`${a.label}: nothing yet. ${START_HINT[key]}`}
              onPress={() => router.push(attributeRoute(key))}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, opacity: pressed ? 0.7 : 1 })}
              {...insetFocus}
            >
              <View style={{ width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: withAlpha(color, 0.12) }}>
                <Icon name={ATTRIBUTE_ICONS[key]} size={16} color={color} />
              </View>
              <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                <Text variant="bodyStrong">{a.label}</Text>
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {START_HINT[key]}
                </Text>
              </Stack>
              <Icon name="chevron-forward" size={16} color={c.textFaint} />
            </Pressable>
          );
        return (
          <AttributeMeter
            key={key}
            label={a.label}
            level={a.level}
            value={a.xp - a.levelXp}
            max={a.nextXp - a.levelXp}
            delta={attributeGain(a.last28Xp)}
            icon={ATTRIBUTE_ICONS[key]}
            color={color}
            onPress={() => router.push(attributeRoute(key))}
          />
        );
      })}
    </SystemPanel>
  );
}

const START_HINT: Record<(typeof ATTRIBUTES)[number], string> = {
  strength: 'Grows with strength training',
  endurance: 'Grows with cardio and longer sets',
  consistency: 'Grows with every planned week you train',
  mobility: 'Grows with mobility and stretching work',
  recovery: 'Grows with sleep, rest days and check-ins',
};

/** Recent and pinned medals on a shelf, the next one to aim for, and the collection count. */
export function AchievementsShelf({ state }: { state: ProgressionState | null }) {
  const { c } = useTheme();
  const p = usePrefs().progression;
  const earned = useEarnedAchievements(p, 4);
  // The hero's XP bar already shows the next level, so the shelf points at something else.
  const upcoming = useUpcomingAchievements(state, p, 4).filter((u) => u.achievement.category !== 'level').slice(0, 1);
  const stored = useLive(() => (p.achievements ? listAchievements() : []), [p.achievements], ['achievements']);
  if (!p.achievements) return null;
  const allowed = ACHIEVEMENTS.filter((a) => achievementAllowed(a.category, p));
  const count = stored.filter((s) => allowed.some((a) => a.id === s.id)).length;
  const next = upcoming[0];
  return (
    <SystemPanel
      title="Achievements"
      right={
        <Text variant="caption" tone="muted" tabular>
          {count} of {allowed.length}
        </Text>
      }
      onPress={() => router.push(ACHIEVEMENTS_PATH)}
      accessibilityLabel={`Achievements: ${count} of ${allowed.length} earned. Opens the collection`}
    >
      {earned.length ? (
        <Row gap={space.sm} align="flex-start">
          {earned.map(({ achievement: a }) => (
            <Stack key={a.id} gap={6} style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
              <AchievementIcon icon={a.icon} tier={a.tier} earned size={52} decorative />
              <Text variant="caption" weight="600" center numberOfLines={2}>
                {a.title}
              </Text>
            </Stack>
          ))}
          {Array.from({ length: Math.max(0, 4 - earned.length) }, (_, i) => (
            <View key={`empty${i}`} style={{ flex: 1, alignItems: 'center' }}>
              <View style={{ width: 52, height: 52, borderRadius: 26, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.border }} />
            </View>
          ))}
        </Row>
      ) : (
        <Text variant="small" tone="muted">
          Your first medal comes with your first workout. They’re for showing up and steady progress, never for overdoing it.
        </Text>
      )}
      {next && (
        <Row gap={space.md} style={{ paddingTop: space.sm, borderTopWidth: 1, borderTopColor: c.border }}>
          <AchievementIcon icon={next.achievement.icon} tier={next.achievement.tier} earned={false} size={32} decorative />
          <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
            <Row justify="space-between" gap={space.sm}>
              <Text variant="smallStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                Next: {next.achievement.title}
              </Text>
              <Text variant="caption" tone="muted" tabular>
                {next.progress.value.toLocaleString('en-GB')} / {next.progress.target.toLocaleString('en-GB')}
              </Text>
            </Row>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surface3, overflow: 'hidden' }}>
              <View style={{ width: `${Math.round(Math.min(1, next.progress.value / Math.max(1, next.progress.target)) * 100)}%`, height: 6, borderRadius: 3, backgroundColor: c.gold }} />
            </View>
          </Stack>
        </Row>
      )}
    </SystemPanel>
  );
}
