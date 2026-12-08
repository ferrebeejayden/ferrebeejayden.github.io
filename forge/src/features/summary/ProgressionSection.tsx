/**
 * The summary's progression section: XP gained by source, the overall level before → after,
 * attributes and exercise mastery the workout moved (rank-ups with their badges), achievements it
 * earned, and the level-ups (also celebrated by the overlay when animations are on). Each part
 * follows its switch in Settings → Progression; the model (./progression.ts) leaves out what is
 * off, and the section renders nothing when nothing is left.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import type { Achievement, AchievementProgress } from '@/core/progression/achievements';
import { LEVEL_DISCLAIMER, type LevelProgress } from '@/core/progression/rules';
import { UpcomingRow } from '@/features/achievements/parts';
import { TextAction } from '@/ui/layout';
import { Divider, Icon, Row, Stack, Text } from '@/ui/primitives';
import { AchievementIcon, AttributeMeter, formatDelta, LevelBadge, RankBadge, SystemPanel, XpBar } from '@/ui/progression';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { levelUpText, type CompletionModel } from './progression';

const openAchievements = () => router.push('/progress/achievements');

/** XP into a level and the level's span, for an XpBar. */
const span = (p: LevelProgress) => ({ value: p.xp - p.levelXp, max: p.nextXp - p.levelXp, level: p.level });

export function ProgressionSection({ model, next }: { model: CompletionModel; /** Shown when achievements are on and this workout earned none. */ next?: { achievement: Achievement; progress: AchievementProgress } | null }) {
  const { c, motion } = useTheme();
  // The bar starts where the workout began and fills to where it ended (full motion: animated; otherwise it simply shows the end).
  const [ended, setEnded] = useState(motion !== 'full');
  useEffect(() => {
    if (ended) return;
    const t = setTimeout(() => setEnded(true), 450);
    return () => clearTimeout(t);
  }, [ended]);
  const showNext = !model.achievements.length && !!next;
  if (!model.visible && !showNext) return null;
  const lv = model.level;
  const bar = lv ? span(ended ? lv.after : lv.before) : null;
  const toNext = lv ? lv.after.nextXp - lv.after.xp : 0;
  // The level block already says "Level 7 → 8": the chips list the other level-ups.
  const chips = lv?.up ? model.levelUps.filter((u) => u.kind !== 'overall') : model.levelUps;

  return (
    <SystemPanel
      title="Progression"
      right={model.achievements.length || showNext ? <TextAction label="Achievements" onPress={openAchievements} accessibilityLabel="Open achievements" /> : undefined}
      gap={space.md}
    >
      {chips.length > 0 && (
        <View accessible accessibilityLabel={`New: ${chips.map(levelUpText).join(', ')}`} style={{ gap: space.xs }}>
          <Text variant="overline" color={c.accent}>
            {chips.length === 1 ? (chips[0].kind === 'rank' ? 'New rank' : 'Level up') : 'Level-ups'}
          </Text>
          <Row gap={space.sm} wrap>
            {chips.map((u) => (
              <Row key={u.kind === 'rank' ? `r${u.exerciseId}` : u.kind === 'attribute' ? `a${u.attribute}` : 'o'} gap={6} style={{ paddingVertical: 4, paddingLeft: 4, paddingRight: 10, borderRadius: 999, backgroundColor: c.surface2, maxWidth: '100%' }}>
                {u.kind === 'rank' ? <RankBadge rank={u.rank} size="sm" /> : <LevelBadge level={u.level} size="sm" tone={u.kind === 'attribute' ? 'neutral' : 'accent'} caption={null} />}
                <Text variant="smallStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {levelUpText(u)}
                </Text>
              </Row>
            ))}
          </Row>
        </View>
      )}

      {lv && model.xp && bar && (
        <Stack gap={space.sm}>
          <Row gap={space.md}>
            <LevelBadge level={lv.after.level} size="md" />
            <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
              <Text variant="overline" color={lv.up ? c.accent : c.textMuted}>
                {lv.up ? 'Level up' : 'Overall level'}
              </Text>
              <Text variant="h2" tabular>
                {lv.up ? `Level ${lv.before.level} → ${lv.after.level}` : `Level ${lv.after.level}`}
              </Text>
            </Stack>
            <Stack gap={0} style={{ alignItems: 'flex-end' }}>
              <Text variant="h2" tabular color={model.xp.total > 0 ? c.success : c.textMuted}>
                {formatDelta(model.xp.total)}
              </Text>
              <Text variant="caption" tone="muted">
                this workout
              </Text>
            </Stack>
          </Row>
          <XpBar value={bar.value} max={bar.max} level={bar.level} segments={10} accessibilityLabel={`Level ${lv.after.level} experience`} />
          <Text variant="caption" tone="muted" tabular>
            {`${lv.before.xp.toLocaleString('en-GB')} → ${lv.after.xp.toLocaleString('en-GB')} XP · ${toNext.toLocaleString('en-GB')} to level ${lv.after.level + 1}`}
          </Text>
          {model.xp.lines.length > 0 && (
            <Stack gap={0} accessibilityLabel="XP by source">
              {model.xp.lines.map((l) => (
                <Row key={l.source} gap={space.sm} style={{ minHeight: 30 }}>
                  <Text variant="small" tone={l.xp < 0 ? 'muted' : 'default'} style={{ flex: 1 }} numberOfLines={1}>
                    {l.label}
                  </Text>
                  <Text variant="smallStrong" tabular color={l.xp < 0 ? c.textMuted : c.text}>
                    {formatDelta(l.xp)}
                  </Text>
                </Row>
              ))}
            </Stack>
          )}
          {model.xp.duplicate ? (
            <Text variant="caption" tone="faint">
              This workout has the same sets as another one saved today, so it counts once.
            </Text>
          ) : model.xp.lines.some((l) => l.xp < 0) ? (
            <Text variant="caption" tone="faint">
              A minus is what the workout changed elsewhere: a planned rest day that became a training day earns no rest-day XP.
            </Text>
          ) : model.xp.total === 0 ? (
            <Text variant="caption" tone="faint">
              No XP from this one: daily and weekly limits were already reached, or no working sets were completed.
            </Text>
          ) : null}
        </Stack>
      )}

      {model.attributes.length > 0 && (
        <Stack gap={space.xs}>
          {lv && <Divider />}
          <Text variant="overline" tone="muted" accessibilityRole="header" style={{ marginTop: lv ? space.xs : 0 }}>
            Attributes
          </Text>
          {model.attributes.map((a) => (
            <Stack key={a.key} gap={0}>
              <AttributeMeter label={a.label} level={a.levelAfter} value={a.progress.xp - a.progress.levelXp} max={a.progress.nextXp - a.progress.levelXp} delta={a.xp} />
              {a.levelAfter > a.levelBefore && (
                <Row gap={4}>
                  <Icon name="arrow-up" size={12} color={c.success} />
                  <Text variant="caption" tone="muted" tabular>{`Level ${a.levelBefore} → ${a.levelAfter}`}</Text>
                </Row>
              )}
            </Stack>
          ))}
        </Stack>
      )}

      {model.mastery.length > 0 && (
        <Stack gap={space.xs}>
          {(lv || model.attributes.length > 0) && <Divider />}
          <Text variant="overline" tone="muted" accessibilityRole="header" style={{ marginTop: lv || model.attributes.length ? space.xs : 0 }}>
            Exercise mastery
          </Text>
          {model.mastery.map((m) => (
            <Row
              key={m.exerciseId}
              gap={space.sm}
              style={{ minHeight: 40 }}
              accessible
              accessibilityLabel={`${m.name}: ${formatDelta(m.xp)} mastery, ${m.rankUp ? `rank ${m.rankBefore} to ${m.rankAfter}` : m.rankBefore ? `rank ${m.rankAfter}` : `new, rank ${m.rankAfter}`}, level ${m.levelAfter}`}
            >
              <Row gap={4}>
                {m.rankUp && m.rankBefore ? (
                  <>
                    <RankBadge rank={m.rankBefore} size="sm" />
                    <Icon name="arrow-forward" size={12} color={c.textMuted} />
                  </>
                ) : null}
                <RankBadge rank={m.rankAfter} size="sm" />
              </Row>
              <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                <Text variant="smallStrong" numberOfLines={1}>
                  {m.name}
                </Text>
                <Text variant="caption" tone="muted" tabular numberOfLines={1}>
                  {m.rankBefore == null ? `New · mastery level ${m.levelAfter}` : m.levelAfter > m.levelBefore ? `Mastery level ${m.levelBefore} → ${m.levelAfter}` : `Mastery level ${m.levelAfter}`}
                  {m.rankUp ? ` · rank ${m.rankBefore} → ${m.rankAfter}` : ''}
                </Text>
              </Stack>
              <Text variant="caption" weight="700" tabular color={c.success}>
                {formatDelta(m.xp)}
              </Text>
            </Row>
          ))}
          {model.moreMastery > 0 && (
            <Text variant="caption" tone="faint">
              {`and ${model.moreMastery} more exercise${model.moreMastery === 1 ? '' : 's'}`}
            </Text>
          )}
        </Stack>
      )}

      {model.achievements.length > 0 && (
        <Stack gap={space.sm}>
          {(lv || model.attributes.length > 0 || model.mastery.length > 0) && <Divider />}
          <Text variant="overline" tone="muted" accessibilityRole="header" style={{ marginTop: space.xs }}>
            {model.achievements.length === 1 ? 'Achievement earned' : `${model.achievements.length} achievements earned`}
          </Text>
          {model.achievements.map((a) => (
            <Row key={a.id} gap={space.md} accessible accessibilityLabel={`Achievement earned: ${a.title}. ${a.description}`}>
              <AchievementIcon icon={a.icon} tier={a.tier} earned size={48} celebrate decorative />
              <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                <Text variant="bodyStrong" numberOfLines={1}>
                  {a.title}
                </Text>
                <Text variant="caption" tone="muted" numberOfLines={2}>
                  {a.description}
                </Text>
              </Stack>
            </Row>
          ))}
        </Stack>
      )}

      {showNext && next && (
        <Stack gap={space.sm}>
          {(lv || model.attributes.length > 0 || model.mastery.length > 0) && <Divider />}
          <Text variant="overline" tone="muted" accessibilityRole="header" style={{ marginTop: space.xs }}>
            Next milestone
          </Text>
          <UpcomingRow achievement={next.achievement} progress={next.progress} onPress={openAchievements} compact />
        </Stack>
      )}

      {model.disclaimer && (
        <Text variant="caption" tone="faint">
          {LEVEL_DISCLAIMER}
        </Text>
      )}
    </SystemPanel>
  );
}
