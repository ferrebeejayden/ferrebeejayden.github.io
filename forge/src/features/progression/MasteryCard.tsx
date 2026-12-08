/**
 * Exercise mastery on an exercise's screen (Forge 1.4): its rank (E to S), mastery level, the
 * XP to the next level, days trained, working sets, days with a record, and the rank ladder with
 * the level each rank starts at. Works the same for every exercise type: mastery counts days with
 * a working set of the exercise, its working sets and its records (rules.ts → MASTERY).
 *
 * Hidden with Exercise mastery off. Before the exercise has a working set it says how mastery
 * starts and shows the thresholds, no numbers of the user's. Ranks describe practice in Forge,
 * not strength standards, and the card says so.
 */
import { View } from 'react-native';

import { useProgression } from '@/features/progression/useProgression';
import { usePrefs } from '@/hooks/usePrefs';
import { RankBadge, StatTile, SystemPanel, XpBar } from '@/ui/progression';
import { Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { masteryCard, rankLadder, type RankStep } from './model';

const n = (v: number) => Math.round(v).toLocaleString('en-GB');

export const MASTERY_NOTE = 'Mastery counts the days you train this exercise, its working sets and its records. Ranks describe your practice in Forge, not strength standards.';

export function MasteryCard({ exerciseId, name }: { exerciseId: string; name: string }) {
  const p = usePrefs().progression;
  const state = useProgression();
  if (!p.mastery || !state) return null;
  const m = state.mastery.find((x) => x.exerciseId === exerciseId) ?? null;
  const card = masteryCard(m);

  if (!card)
    return (
      <SystemPanel title="Mastery">
        <Text variant="bodyStrong">Not trained yet</Text>
        <Text variant="small" tone="muted">
          Log a working set of {name} and it gets a mastery level and a rank, from E at level 1 up to S.
        </Text>
        <Ladder steps={rankLadder(null)} />
        <Text variant="caption" tone="muted">
          {MASTERY_NOTE}
        </Text>
      </SystemPanel>
    );

  return (
    <SystemPanel title="Mastery">
      <Row gap={space.md}>
        <RankBadge rank={card.rank} size="md" />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text variant="h3">
            Rank {card.rank} · Level {card.level}
          </Text>
          <Text variant="caption" tone="muted">
            {n(card.toNextLevel)} XP to level {card.level + 1}
          </Text>
        </View>
      </Row>
      <XpBar value={card.into} max={card.span} level={card.level} size="sm" label={`To level ${card.level + 1}`} showValue accessibilityLabel={`${name} mastery to the next level`} />
      <Row gap={space.sm} align="stretch">
        <StatTile label="Days" value={n(card.sessions)} sub="trained" accessibilityLabel={`${n(card.sessions)} days trained`} />
        <StatTile label="Sets" value={n(card.workingSets)} sub="working sets" accessibilityLabel={`${n(card.workingSets)} working sets`} />
        <StatTile label="Records" value={n(card.recordDays)} unit={card.recordDays === 1 ? 'day' : 'days'} sub="with a PR" accessibilityLabel={`${n(card.recordDays)} ${card.recordDays === 1 ? "day" : "days"} with a personal record`} />
      </Row>
      <Ladder steps={card.ladder} />
      <Text variant="small" tone="muted">
        {card.nextRank ? `Rank ${card.nextRank.rank} starts at level ${card.nextRank.level}: ${n(card.nextRank.xpToGo)} XP to go.` : 'S is the top rank.'}
      </Text>
      <Text variant="caption" tone="muted">
        {MASTERY_NOTE}
      </Text>
    </SystemPanel>
  );
}

/** The six ranks and the mastery level each starts at; reached ranks in colour, the current one marked. */
function Ladder({ steps }: { steps: readonly RankStep[] }) {
  const { c, ui } = useTheme();
  return (
    <Stack gap={4}>
      <Text variant="overline" tone="muted">
        Ranks
      </Text>
      <Row gap={4} align="stretch" accessibilityRole="list">
        {steps.map((s) => (
          <View
            key={s.rank}
            accessible
            accessibilityRole="text"
            accessibilityLabel={`Rank ${s.rank} from level ${s.level}${s.current ? ', current rank' : s.reached ? ', reached' : ''}`}
            style={{
              flex: 1,
              minWidth: 0,
              alignItems: 'center',
              gap: 2,
              paddingVertical: 6,
              borderRadius: ui.controlRadius,
              borderWidth: s.current ? 1.5 : 1,
              borderColor: s.current ? c.accent : c.border,
              opacity: s.reached ? 1 : 0.55,
            }}
          >
            <RankBadge rank={s.rank} size="sm" accessibilityLabel="" />
            <Text variant="caption" tone={s.current ? 'default' : 'muted'} tabular numberOfLines={1}>
              Lv {s.level}
            </Text>
          </View>
        ))}
      </Row>
    </Stack>
  );
}
