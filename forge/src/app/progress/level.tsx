/**
 * Progression (Forge 1.4): the overall level and XP with where this week's, the last 4 weeks'
 * and all-time XP came from; every attribute (tap one for its history, basis and tips); exercise
 * mastery rankings filterable by rank and attribute; achievements; any recovery break; and how
 * levels work. Opened from the Home status window and from Progress.
 *
 * Everything comes from the user's own logs through the shared progression cache, and every part
 * follows its switch in Settings → Progression. With nothing logged it shows the real start
 * (Level 1, 0 of 50 XP, with levels on) and what earns XP, never a sample number. Levels describe practice in Forge, not health or fitness (LEVEL_DISCLAIMER).
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { formatDay } from '@/core/dates';
import { ongoingBreak } from '@/core/progression/breaks';
import { anyProgression, BREAK_REASON_LABELS } from '@/core/progression/prefs';
import { ATTRIBUTE_LABELS, ATTRIBUTES, attributeForCategory, RANKS, XP, type Attribute } from '@/core/progression/rules';
import type { ProgressionState } from '@/core/progression/types';
import { NextMilestoneList, RecentAchievementsList, useEarnedAchievements, useUpcomingAchievements } from '@/features/progression/AchievementBits';
import { hasProgress, startStatus, masteryRankings, rankCounts, rankSummaryText, rankSummary, xpWindows, type AttributeFilter, type RankFilter, type SourceXp, type XpWindow } from '@/features/progression/model';
import { StarterList, StartXpBar } from '@/features/progression/StartBits';
import { achievementsHref, ATTRIBUTE_GAIN_NOTE, ATTRIBUTE_ICONS, attributeColor, attributeGain, attributeRoute, LevelDisclaimer } from '@/features/progression/ui';
import { useProgressionWithEvents } from '@/features/progression/useProgression';
import { TileRow } from '@/features/settings/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { IconTile } from '@/ui/components';
import { Segmented } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { AttributeMeter, LevelBadge, RankBadge, SystemPanel, XpBar } from '@/ui/progression';
import { Button, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

const n = (v: number) => Math.round(v).toLocaleString('en-GB');
/** Rankings shown before "Show all". */
const RANKING_PAGE = 12;

export default function ProgressionScreen() {
  const prefs = usePrefs();
  const p = prefs.progression;
  const state = useProgressionWithEvents();
  const on = anyProgression(p);
  const brk = ongoingBreak(p);

  if (!on)
    return (
      <Screen back title="Progression" width="default">
        <EmptyState
          icon="toggle-outline"
          title="Progression is switched off"
          message="“Level and XP”, “Attributes”, “Exercise mastery” and “Achievements” are all off in Settings → Progression. Nothing was deleted: switch any of them back on and it returns as it was."
          action="Progression settings"
          onAction={() => router.push('/settings/progression')}
        />
      </Screen>
    );

  const started = hasProgress(state);
  return (
    <Screen back title="Progression" subtitle="Worked out from what you log" width="default">
      <Stack gap={space.lg}>
        {brk && <BreakNote reason={BREAK_REASON_LABELS[brk.reason]} from={brk.from} />}
        {!started ? (
          <StartPanels />
        ) : (
          <>
            {p.levels && <OverallPanel state={state} />}
            {p.levels && <XpSources state={state} weekStart={prefs.week_start} />}
            {p.attributes && <AttributesPanel state={state} />}
            {p.mastery && <RankingsPanel state={state} attributesOn={p.attributes} />}
          </>
        )}
        {p.achievements && <AchievementsPanel state={state} />}
        <Explore />
        <HowItWorks />
      </Stack>
    </Screen>
  );
}

/** Nothing earned yet: Level 1 at 0 XP (levels on), then what earns XP, each a link to log it. */
function StartPanels() {
  const p = usePrefs().progression;
  const start = startStatus(p);
  return (
    <>
      <SystemPanel title={start.level ? 'Level' : 'Status'} tone={start.level ? 'accent' : 'default'}>
        <Row gap={space.lg}>
          {start.level && <LevelBadge level={start.level.level} size="lg" />}
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Text variant="h2">{start.level ? `Level ${start.level.level}` : start.title}</Text>
            <Text variant="small" tone="muted">
              {start.level ? `${start.level.xp} XP so far. ${start.message}` : start.message}
            </Text>
          </View>
        </Row>
        <StartXpBar start={start} size="lg" />
        {start.level && <LevelDisclaimer />}
        {!start.starters.length && <Button title="Progression settings" size="sm" variant="tonal" onPress={() => router.push('/settings/progression')} style={{ alignSelf: 'flex-start' }} />}
      </SystemPanel>
      {start.starters.length > 0 && (
        <Stack gap={space.sm}>
          <Text variant="overline" tone="muted" accessibilityRole="header">
            {start.showXp ? 'What earns XP' : 'Start with'}
          </Text>
          <StarterList start={start} />
        </Stack>
      )}
    </>
  );
}

function BreakNote({ reason, from }: { reason: string; from: string }) {
  const { c } = useTheme();
  return (
    <SystemPanel>
      <Row gap={space.md} align="flex-start">
        <Icon name="bandage-outline" size={20} color={c.category.recovery} style={{ marginTop: 2 }} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text variant="bodyStrong">
            {reason} break since {formatDay(from, 'long')}
          </Text>
          <Text variant="small" tone="muted">
            Weeks during the break don’t break your streak. Workouts you log still count.
          </Text>
        </View>
      </Row>
      <Button title="Manage break" size="sm" variant="tonal" onPress={() => router.push('/settings/progression')} style={{ alignSelf: 'flex-start' }} />
    </SystemPanel>
  );
}

function OverallPanel({ state }: { state: ProgressionState }) {
  const o = state.overall;
  const into = o.xp - o.levelXp;
  const span = o.nextXp - o.levelXp;
  return (
    <SystemPanel title="Level" tone="accent">
      <Row gap={space.lg}>
        <LevelBadge level={o.level} size="lg" />
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text variant="h2">Level {o.level}</Text>
          <Text variant="small" tone="muted">
            {n(o.xp)} XP in total
          </Text>
          {o.levelSince && (
            <Text variant="caption" tone="muted">
              Reached {formatDay(o.levelSince, 'long')}
            </Text>
          )}
        </View>
      </Row>
      <XpBar value={into} max={span} level={o.level} segments={10} size="lg" label={`To level ${o.level + 1}`} showValue accessibilityLabel="Experience to the next level" />
      <Text variant="caption" tone="muted">
        {n(Math.max(0, o.nextXp - o.xp))} XP to level {o.level + 1}
        {state.last28Xp > 0 ? ` · ${n(state.last28Xp)} XP in the last 4 weeks` : ''}
      </Text>
      <LevelDisclaimer />
    </SystemPanel>
  );
}

/** Where XP came from: this week, the last 4 weeks or all time. */
function XpSources({ state, weekStart }: { state: ProgressionState; weekStart: number }) {
  const today = useToday();
  const windows = xpWindows(state, state.events, today, weekStart);
  const [key, setKey] = useState<XpWindow['key']>('week');
  const w = windows.find((x) => x.key === key) ?? windows[0];
  return (
    <SystemPanel title="XP by source">
      <Segmented size="sm" options={windows.map((x) => ({ value: x.key, label: x.label }))} value={key} onChange={setKey} accessibilityLabel="Period" />
      <Text variant="h3" accessibilityLiveRegion="polite">
        {w.total > 0 ? `${n(w.total)} XP` : key === 'week' ? 'No XP yet this week' : 'No XP in the last 4 weeks'}
      </Text>
      {w.sources.length > 0 ? (
        <SourceBars sources={w.sources} />
      ) : (
        <Text variant="small" tone="muted">
          Log a workout, cardio, sleep or a habit and it shows here.
        </Text>
      )}
    </SystemPanel>
  );
}

function SourceBars({ sources }: { sources: readonly SourceXp[] }) {
  const { c } = useTheme();
  const max = Math.max(1, ...sources.map((s) => s.xp));
  return (
    <Stack gap={10}>
      {sources.map((s) => (
        <View key={s.source} accessible accessibilityLabel={`${s.label}, ${n(s.xp)} XP`} style={{ gap: 4 }}>
          <Row gap={space.sm}>
            <Text variant="small" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
              {s.label}
            </Text>
            <Text variant="smallStrong" tabular>
              {n(s.xp)} XP
            </Text>
          </Row>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surface3, overflow: 'hidden' }}>
            <View style={{ width: `${(s.xp / max) * 100}%`, height: 6, borderRadius: 3, backgroundColor: c.accent }} />
          </View>
        </View>
      ))}
    </Stack>
  );
}

function AttributesPanel({ state }: { state: ProgressionState }) {
  const { c } = useTheme();
  return (
    <SystemPanel
      title="Attributes"
      right={
        <Text variant="caption" tone="muted">
          {ATTRIBUTE_GAIN_NOTE}
        </Text>
      }
    >
      <Stack gap={space.xs}>
        {ATTRIBUTES.map((key) => {
          const a = state.attributes.find((x) => x.key === key);
          if (!a || a.xp <= 0)
            return <NoAttributeYet key={key} attribute={key} />;
          return (
            <AttributeMeter
              key={key}
              label={a.label}
              level={a.level}
              value={a.xp - a.levelXp}
              max={a.nextXp - a.levelXp}
              delta={attributeGain(a.last28Xp)}
              icon={ATTRIBUTE_ICONS[key]}
              color={attributeColor(c, key)}
              onPress={() => router.push(attributeRoute(key))}
            />
          );
        })}
      </Stack>
      <Text variant="caption" tone="muted">
        Tap an attribute to see what counts toward it, its history and how to raise it.
      </Text>
    </SystemPanel>
  );
}

/** An attribute nothing has counted toward: no level or bar (it would only show zeros), just its name and what to do. */
function NoAttributeYet({ attribute }: { attribute: Attribute }) {
  const { c } = useTheme();
  const label = ATTRIBUTE_LABELS[attribute];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: nothing counted toward it yet. Opens what counts.`}
      onPress={() => router.push(attributeRoute(attribute))}
      style={({ pressed }) => [{ minHeight: 44, paddingVertical: 4, justifyContent: 'center' }, pressed && { opacity: 0.8 }]}
      {...insetFocus}
    >
      <Row gap={10}>
        <IconTile icon={ATTRIBUTE_ICONS[attribute]} color={attributeColor(c, attribute)} size={30} iconSize={16} />
        <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
          {label}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>
          Nothing counted yet
        </Text>
        <Icon name="chevron-forward" size={16} color={c.textFaint} />
      </Row>
    </Pressable>
  );
}

/** Exercise mastery: every trained exercise by level, filterable by rank and attribute. */
function RankingsPanel({ state, attributesOn }: { state: ProgressionState; attributesOn: boolean }) {
  const [rank, setRank] = useState<RankFilter>('all');
  const [attr, setAttr] = useState<AttributeFilter>('all');
  const [all, setAll] = useState(false);
  const counts = rankCounts(state.mastery);
  const summary = rankSummary(state.mastery);
  // Only the attributes some trained exercise counts toward (strength, endurance, mobility).
  const attrs = ATTRIBUTES.filter((a) => state.mastery.some((m) => attributeForCategory(m.category) === a));
  const list = masteryRankings(state.mastery, { rank, attribute: attributesOn ? attr : 'all' });
  const shown = all ? list : list.slice(0, RANKING_PAGE);

  return (
    <SystemPanel
      title="Exercise ranks"
      right={
        summary ? (
          <Text variant="caption" tone="muted">
            {rankSummaryText(summary)}
          </Text>
        ) : undefined
      }
    >
      {!state.mastery.length ? (
        <Text variant="small" tone="muted">
          Train an exercise and it gets a mastery level and rank here.
        </Text>
      ) : (
        <>
          <Row gap={space.xs} wrap accessibilityRole="radiogroup" accessibilityLabel="Rank">
            <Chip label="All ranks" selected={rank === 'all'} onPress={() => setRank('all')} />
            {RANKS.filter((r) => counts[r] > 0 || rank === r).map((r) => (
              <Chip key={r} label={`${r} · ${counts[r]}`} selected={rank === r} onPress={() => setRank(r)} accessibilityLabel={`Rank ${r}, ${counts[r]} ${counts[r] === 1 ? 'exercise' : 'exercises'}`} />
            ))}
          </Row>
          {attributesOn && attrs.length > 1 && (
            <Row gap={space.xs} wrap accessibilityRole="radiogroup" accessibilityLabel="Attribute">
              <Chip label="Every attribute" selected={attr === 'all'} onPress={() => setAttr('all')} />
              {attrs.map((a: Attribute) => (
                <Chip key={a} label={ATTRIBUTE_LABELS[a]} selected={attr === a} onPress={() => setAttr(a)} />
              ))}
            </Row>
          )}
          {shown.length ? (
            <Group>
              {shown.map((m, i) => (
                <ListRow
                  key={m.exerciseId}
                  left={<RankBadge rank={m.rank} size="sm" accessibilityLabel="" />}
                  title={m.name}
                  subtitle={`Level ${m.level} · ${m.days} ${m.days === 1 ? 'day' : 'days'} trained`}
                  value={`#${i + 1}`}
                  onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: m.exerciseId } })}
                  accessibilityLabel={`${i + 1}. ${m.name}, rank ${m.rank}, level ${m.level}, ${m.days} ${m.days === 1 ? 'day' : 'days'} trained`}
                  dense
                />
              ))}
            </Group>
          ) : (
            <Text variant="small" tone="muted">
              No exercises match these filters.
            </Text>
          )}
          {list.length > RANKING_PAGE && <Button title={all ? 'Show fewer' : `Show all ${list.length}`} size="sm" variant="ghost" onPress={() => setAll(!all)} style={{ alignSelf: 'flex-start' }} />}
        </>
      )}
      <Text variant="caption" tone="muted">
        Ranks show how long and how regularly you’ve practised each exercise in Forge (E from level 1, D 5, C 10, B 15, A 20, S 25). They aren’t strength standards.
      </Text>
    </SystemPanel>
  );
}

function AchievementsPanel({ state }: { state: ProgressionState | null }) {
  const p = usePrefs().progression;
  const recent = useEarnedAchievements(p, 3);
  const next = useUpcomingAchievements(state, p, 3);
  return (
    <SystemPanel title="Achievements" tone="gold">
      {recent.length > 0 && (
        <Stack gap={space.xs}>
          <Text variant="overline" tone="muted">
            Recently earned
          </Text>
          <RecentAchievementsList items={recent} />
        </Stack>
      )}
      {next.length > 0 && (
        <Stack gap={space.xs}>
          <Text variant="overline" tone="muted">
            Next to aim for
          </Text>
          <NextMilestoneList items={next} />
        </Stack>
      )}
      {!recent.length && !next.length && (
        <Text variant="small" tone="muted">
          Nothing earned yet.
        </Text>
      )}
      <Button title="All achievements" icon="ribbon-outline" size="sm" variant="tonal" onPress={() => router.push(achievementsHref)} style={{ alignSelf: 'flex-start' }} />
    </SystemPanel>
  );
}

function Explore() {
  const { c } = useTheme();
  return (
    <Group>
      <TileRow
        icon="body-outline"
        color={c.category.cardio}
        title="Muscle map"
        subtitle="Hard sets per muscle: training activity, not muscle growth"
        onPress={() => router.push('/progress/muscles')}
      />
      <TileRow icon="options-outline" color={c.textMuted} title="Progression settings" subtitle="What to show, the status window and recovery breaks" onPress={() => router.push('/settings/progression')} />
    </Group>
  );
}

function HowItWorks() {
  return (
    <SystemPanel title="How levels work">
      <Text variant="small" tone="muted">
        XP comes from training days, working sets, following your plan, personal records, beating your last performance, cardio, reaching your weekly training target, streaks, habits, your step and sleep goals, recovery
        check-ins and planned rest days. Daily and weekly limits mean more training isn’t worth more than enough training. Food, water, body weight and games never count.
      </Text>
      <Text variant="small" tone="muted">
        Each day counts against the step and sleep goals you had that day, so changing a goal never changes past XP. Step XP needs at least {n(XP.steps.minSteps)} steps and sleep XP at least {XP.sleep.minGoalMin / 60} hours (with {XP.sleep.graceMin} minutes’ grace), whatever the goal.
      </Text>
      <Text variant="small" tone="muted">
        Most XP also counts toward one attribute. Each exercise you train has its own mastery level and rank from its sessions, working sets and records.
      </Text>
      <LevelDisclaimer />
    </SystemPanel>
  );
}
