/**
 * Home widgets for progression (Forge 1.4), all hidden until added and each following its switch
 * in Settings → Progression (see ../progressionWidgets.ts): avatar, one per attribute, exercise
 * ranks, achievements, next milestone, XP this week, muscle activity and challenges. Each has an
 * honest empty state: nothing is invented before there is data. Progression comes from the shared
 * cache (useProgression / useProgressionWithEvents), never recomputed per widget.
 */
import { router } from 'expo-router';
import { ActivityIndicator, View, type StyleProp, type ViewStyle } from 'react-native';

import { formatDay, startOfWeek, type DayKey } from '@/core/dates';
import { ATTRIBUTE_TIPS, type Attribute } from '@/core/progression/rules';
import { MUSCLE_GROUPS, MUSCLE_LABELS } from '@/core/types';
import { muscleActivityOverview } from '@/db/repos/muscleActivity';
import { AvatarFigureView } from '@/features/avatar/AvatarFigureView';
import { NextMilestoneList, RecentAchievementsList, useEarnedAchievements, useUpcomingAchievements } from '@/features/progression/AchievementBits';
import { attributeHistory, hasProgress, masteryRankings, muscleGroupActivity, rankSummary, setsDelta, xpBySource } from '@/features/progression/model';
import { attributeColor, attributeRoute, LEVEL_ROUTE, weekLabel } from '@/features/progression/ui';
import { useProgression, useProgressionWithEvents } from '@/features/progression/useProgression';
import { socialApi } from '@/features/social/api';
import { challengeDates, METRIC_LABEL, useResult } from '@/features/social/ui';
import type { Challenge } from '@/features/social/types';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { BarChart } from '@/ui/charts';
import { LevelBadge, RankBadge, XpBar } from '@/ui/progression';
import { ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { ATTRIBUTE_WIDGETS } from '../progressionWidgets';
import { CompactTile, WidgetCard, WidgetEmpty } from '../WidgetCard';
import type { WidgetSize } from '@/db/repos/settings';

interface P {
  date: DayKey;
  size: WidgetSize;
  style?: StyleProp<ViewStyle>;
}

const n = (v: number) => Math.round(v).toLocaleString('en-GB');
const startWorkout = () => router.push('/training');

// ───────────────────────── Avatar ─────────────────────────

/** The custom avatar (kind "figure" only; photos and initials stay in the header) with the level. */
export function AvatarWidget({ size, style }: P) {
  const p = usePrefs().progression;
  const profile = useProfile();
  const state = useProgression();
  const figure = profile.avatar?.kind === 'figure' ? (profile.avatar.figure ?? null) : null;
  const level = p.levels && hasProgress(state) ? state.overall.level : null;
  const top = p.mastery && state ? rankSummary(state.mastery) : null;
  const name = profile.display_name?.trim() || 'You';
  const edit = () => router.push('/settings/avatar');
  if (!figure)
    return size === 'compact' ? (
      <CompactTile id="avatar" onPress={edit} accessibilityLabel="Avatar. No custom avatar yet. Make one." empty={{ message: 'No custom avatar yet', action: 'Make one', onAction: edit, icon: 'brush-outline' }} style={style} />
    ) : (
      <WidgetCard id="avatar" style={style}>
        <WidgetEmpty icon="happy-outline" title="No custom avatar yet" message="Build a figure in Settings › Avatar and it shows here with your level." action="Make your avatar" onAction={edit} />
      </WidgetCard>
    );
  const label = `${name}’s avatar${level ? `, level ${level}` : ''}${top ? `, highest rank ${top.rank}` : ''}. Opens your progression.`;
  const open = () => router.push(LEVEL_ROUTE);
  if (size === 'compact')
    return (
      <WidgetCard id="avatar" small onPress={open} accessibilityLabel={label} gap={space.xs} style={style}>
        <Row gap={space.sm} style={{ flex: 1 }}>
          <AvatarFigureView figure={figure} variant="bust" size={56} backdrop radius={12} accessibilityLabel="" />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text variant="smallStrong" numberOfLines={1}>
              {name}
            </Text>
            {level ? (
              <Text variant="caption" tone="muted">
                Level {level}
              </Text>
            ) : null}
          </View>
        </Row>
      </WidgetCard>
    );
  return (
    <WidgetCard id="avatar" onPress={open} accessibilityLabel={label} style={style}>
      <Row gap={space.lg} align="flex-end">
        <AvatarFigureView figure={figure} size={170} radius={16} accessibilityLabel="" />
        <Stack gap={space.sm} style={{ flex: 1, minWidth: 0, paddingBottom: space.xs }}>
          <Text variant="h2" numberOfLines={2}>
            {name}
          </Text>
          {level ? (
            <Row gap={space.sm}>
              <LevelBadge level={level} size="sm" />
              <Text variant="small" tone="muted">
                Level {level}
              </Text>
            </Row>
          ) : null}
          {top ? (
            <Row gap={space.sm}>
              <RankBadge rank={top.rank} size="sm" accessibilityLabel="" />
              <Text variant="small" tone="muted" numberOfLines={2} style={{ flex: 1 }}>
                Highest rank {top.rank}
              </Text>
            </Row>
          ) : null}
          {!level && !top ? (
            <Text variant="small" tone="muted">
              Log a workout to start your level.
            </Text>
          ) : null}
        </Stack>
      </Row>
    </WidgetCard>
  );
}

// ───────────────────────── Attributes ─────────────────────────

export function AttributeWidget({ attribute, size, style }: P & { attribute: Attribute }) {
  const { c } = useTheme();
  const state = useProgression();
  const a = state?.attributes.find((x) => x.key === attribute) ?? null;
  const id = ATTRIBUTE_WIDGETS[attribute];
  const color = attributeColor(c, attribute);
  const open = () => router.push(attributeRoute(attribute));
  if (!a || a.xp <= 0)
    return size === 'compact' ? (
      <CompactTile id={id} onPress={open} accessibilityLabel={`${a?.label ?? 'Attribute'}: nothing counted toward it yet. Opens how it works.`} empty={{ message: 'Nothing counted toward it yet' }} style={style} />
    ) : (
      <WidgetCard id={id} action="How it works" onAction={open} style={style}>
        <WidgetEmpty title="Nothing counted toward it yet" message={ATTRIBUTE_TIPS[attribute][0]} />
      </WidgetCard>
    );
  const into = a.xp - a.levelXp;
  const span = a.nextXp - a.levelXp;
  const toGo = a.nextXp - a.xp;
  const label = `${a.label}, level ${a.level}, ${n(toGo)} XP to level ${a.level + 1}. Opens details.`;
  if (size === 'compact')
    return <CompactTile id={id} value={`Level ${a.level}`} sub={`${n(toGo)} XP to level ${a.level + 1}`} progress={a.toNext} progressColor={color} onPress={open} accessibilityLabel={label} style={style} />;
  const weeks = attributeHistory(a).slice(-8);
  return (
    <WidgetCard id={id} onPress={open} accessibilityLabel={label} style={style}>
      <Row gap={space.md}>
        <LevelBadge level={a.level} size="sm" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="smallStrong">Level {a.level}</Text>
          <Text variant="caption" tone="muted">
            {a.last28Xp > 0 ? `+${n(a.last28Xp)} XP in the last 4 weeks` : 'No XP in the last 4 weeks'}
          </Text>
        </View>
      </Row>
      <XpBar value={into} max={span} level={a.level} size="sm" color={color} label={`To level ${a.level + 1}`} showValue accessibilityLabel={`${a.label} experience`} />
      <BarChart bars={weeks.map((w) => ({ label: weekLabel(w.week), value: w.xp, color }))} height={72} formatValue={(v) => `${n(v)}`} />
      <Text variant="caption" tone="faint">
        XP each week, last 8 weeks
      </Text>
    </WidgetCard>
  );
}

// ───────────────────────── Exercise ranks ─────────────────────────

export function ExerciseRanksWidget({ size, style }: P) {
  const { c } = useTheme();
  const state = useProgression();
  const top = state ? masteryRankings(state.mastery, {}, size === 'compact' ? 1 : 5) : [];
  const open = () => router.push(LEVEL_ROUTE);
  if (!top.length)
    return size === 'compact' ? (
      <CompactTile id="exercise_ranks" onPress={startWorkout} accessibilityLabel="Exercise ranks: none yet. Train an exercise to rank it." empty={{ message: 'Train an exercise to rank it' }} style={style} />
    ) : (
      <WidgetCard id="exercise_ranks" style={style}>
        <WidgetEmpty title="No exercise ranks yet" message="Every exercise you train gets a mastery level and a rank from E to S, from how often you practise it. Ranks aren’t strength standards." action="Start a workout" onAction={startWorkout} />
      </WidgetCard>
    );
  if (size === 'compact') {
    const m = top[0];
    return (
      <WidgetCard id="exercise_ranks" small onPress={open} accessibilityLabel={`Top exercise: ${m.name}, rank ${m.rank}, mastery level ${m.level}. Opens your rankings.`} gap={space.xs} style={style}>
        <Row gap={space.sm} style={{ flex: 1 }}>
          <RankBadge rank={m.rank} size="md" accessibilityLabel="" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="smallStrong" numberOfLines={2}>
              {m.name}
            </Text>
            <Text variant="caption" tone="muted">
              Mastery {m.level}
            </Text>
          </View>
        </Row>
      </WidgetCard>
    );
  }
  return (
    <WidgetCard id="exercise_ranks" action="All" onAction={open} style={style}>
      <Stack gap={space.md}>
        {top.map((m) => (
          <Row key={m.exerciseId} gap={space.md} accessible accessibilityLabel={`${m.name}, rank ${m.rank}, mastery level ${m.level}`}>
            <RankBadge rank={m.rank} size="sm" accessibilityLabel="" />
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Row justify="space-between" gap={space.sm}>
                <Text variant="smallStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {m.name}
                </Text>
                <Text variant="caption" tone="muted" tabular numberOfLines={1} style={{ flexShrink: 0 }}>
                  Mastery {m.level}
                </Text>
              </Row>
              <ProgressBar value={m.toNext} height={4} color={c.gold} />
            </View>
          </Row>
        ))}
      </Stack>
      <Text variant="caption" tone="faint">
        Ranks show how long and how regularly you’ve practised each exercise in Forge.
      </Text>
    </WidgetCard>
  );
}

// ───────────────────────── Achievements ─────────────────────────

export function AchievementsWidget({ size, style }: P) {
  const p = usePrefs().progression;
  const items = useEarnedAchievements(p, size === 'compact' ? 1 : 4);
  const open = () => router.push(LEVEL_ROUTE);
  if (!items.length)
    return size === 'compact' ? (
      <CompactTile id="achievements" onPress={open} accessibilityLabel="Achievements: none yet. Your first workout earns the first one." empty={{ message: 'Your first workout earns the first one' }} style={style} />
    ) : (
      <WidgetCard id="achievements" style={style}>
        <WidgetEmpty title="No achievements yet" message="Your first workout earns the first one. Achievements mark workouts, records, streaks and habits; none reward weight change or skipping rest." />
      </WidgetCard>
    );
  if (size === 'compact') {
    const it = items[0];
    return (
      <WidgetCard id="achievements" small onPress={open} accessibilityLabel={`Latest achievement: ${it.achievement.title}, ${formatDay(it.earnedOn, 'long')}`} gap={space.xs} style={style}>
        <RecentAchievementsList items={items} dense />
      </WidgetCard>
    );
  }
  return (
    <WidgetCard id="achievements" style={style}>
      <RecentAchievementsList items={items} />
    </WidgetCard>
  );
}

export function NextMilestoneWidget({ size, style }: P) {
  const p = usePrefs().progression;
  const state = useProgression();
  const items = useUpcomingAchievements(state, p, size === 'compact' ? 1 : 3);
  if (!items.length)
    return size === 'compact' ? (
      <CompactTile id="next_milestone" onPress={() => router.push(LEVEL_ROUTE)} accessibilityLabel="Next milestone: nothing to show yet" empty={{ message: 'Nothing to aim for yet' }} style={style} />
    ) : (
      <WidgetCard id="next_milestone" style={style}>
        <WidgetEmpty title="Nothing to aim for yet" message="Milestones appear here once Forge has your data." />
      </WidgetCard>
    );
  return (
    <WidgetCard id="next_milestone" small={size === 'compact'} onPress={() => router.push(LEVEL_ROUTE)} accessibilityLabel={`Next milestone: ${items.map((i) => `${i.achievement.title}, ${n(i.progress.value)} of ${n(i.progress.target)}`).join('; ')}`} gap={size === 'compact' ? space.xs : space.md} style={style}>
      <NextMilestoneList items={items} dense={size === 'compact'} />
    </WidgetCard>
  );
}

// ───────────────────────── XP this week ─────────────────────────

export function XpProgressWidget({ date, size, style }: P) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const state = useProgressionWithEvents();
  const week = startOfWeek(date, prefs.week_start);
  const sources = state?.events ? xpBySource(state.events, week, date) : [];
  const total = sources.reduce((s, x) => s + x.xp, 0);
  const open = () => router.push(LEVEL_ROUTE);
  if (!total)
    return size === 'compact' ? (
      <CompactTile id="xp_progress" onPress={open} accessibilityLabel="XP this week: none yet" empty={{ message: 'No XP this week yet' }} style={style} />
    ) : (
      <WidgetCard id="xp_progress" style={style}>
        <WidgetEmpty title="No XP this week yet" message="Training days, working sets, your plan, records, cardio, habits, sleep and planned rest all count. Food, water and body weight never do." action="Start a workout" onAction={startWorkout} />
      </WidgetCard>
    );
  const label = `XP this week: ${n(total)}. ${sources.map((s) => `${s.label} ${n(s.xp)}`).join(', ')}.`;
  if (size === 'compact') return <CompactTile id="xp_progress" value={n(total)} unit="XP" sub={`Most from ${sources[0].label.toLowerCase()}`} onPress={open} accessibilityLabel={label} style={style} />;
  const max = sources[0].xp;
  return (
    <WidgetCard id="xp_progress" onPress={open} accessibilityLabel={label} style={style}>
      <Row gap={4} align="flex-end">
        <Text variant="metric" tabular>
          {n(total)}
        </Text>
        <Text variant="small" tone="muted" style={{ marginBottom: 3 }}>
          XP since {formatDay(week, 'weekday')}
        </Text>
      </Row>
      <Stack gap={space.sm}>
        {sources.slice(0, 6).map((s) => (
          <Row key={s.source} gap={space.md}>
            <Text variant="small" numberOfLines={1} style={{ width: 132 }}>
              {s.label}
            </Text>
            <View style={{ flex: 1 }}>
              <ProgressBar value={s.xp / max} height={6} color={c.accent} />
            </View>
            <Text variant="smallStrong" tabular style={{ minWidth: 40, textAlign: 'right' }}>
              {n(s.xp)}
            </Text>
          </Row>
        ))}
      </Stack>
    </WidgetCard>
  );
}

// ───────────────────────── Muscle activity ─────────────────────────

const MUSCLE_TABLES = ['sets', 'workout_sessions', 'exercise_logs', 'exercises', 'exercise_muscles'];
const sets1 = (v: number) => {
  const r = Math.round(v * 2) / 2;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};

/** Training activity, not growth: the same distinction as the muscle map. */
export const MUSCLE_WIDGET_NOTE = 'Training activity: hard sets you logged (the busiest muscle in each group). It doesn’t measure muscle growth.';

export function MuscleProgressWidget({ date, style }: P) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const overview = useLive(() => muscleActivityOverview(date, prefs.week_start), [date, prefs.week_start], MUSCLE_TABLES);
  const groups = muscleGroupActivity(overview, MUSCLE_GROUPS, MUSCLE_LABELS);
  const any = groups.some((g) => g.thisWeek > 0 || g.weeklyAvg > 0);
  const open = () => router.push('/progress/muscles');
  if (!any)
    return (
      <WidgetCard id="muscle_progress" action="Muscle map" onAction={open} style={style}>
        <WidgetEmpty title="No sets in the last 4 weeks" message={`Log strength work and each muscle group’s weekly sets show up here. ${MUSCLE_WIDGET_NOTE}`} action="Start a workout" onAction={startWorkout} />
      </WidgetCard>
    );
  const max = Math.max(1, ...groups.map((g) => Math.max(g.thisWeek, g.weeklyAvg)));
  const label = `Sets this week against the 4-week average: ${groups.map((g) => `${g.group} ${sets1(g.thisWeek)}, average ${sets1(g.weeklyAvg)}`).join('; ')}. ${MUSCLE_WIDGET_NOTE}`;
  return (
    <WidgetCard id="muscle_progress" onPress={open} accessibilityLabel={label} style={style}>
      <Row justify="space-between">
        <Text variant="caption" tone="muted">
          Sets this week
        </Text>
        <Text variant="caption" tone="muted">
          vs 4-week avg
        </Text>
      </Row>
      <Stack gap={space.sm}>
        {groups.map((g) => {
          const d = setsDelta(g.thisWeek, g.weeklyAvg);
          return (
            <Row key={g.group} gap={space.md}>
              <Text variant="small" style={{ width: 72 }} numberOfLines={1}>
                {g.group}
              </Text>
              <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: c.surface3, justifyContent: 'center' }}>
                <View style={{ width: `${Math.min(1, g.thisWeek / max) * 100}%`, height: 8, borderRadius: 4, backgroundColor: c.category.cardio }} />
                {g.weeklyAvg > 0 && <View style={{ position: 'absolute', left: `${Math.min(1, g.weeklyAvg / max) * 100}%`, width: 2, height: 14, marginLeft: -1, backgroundColor: c.text, opacity: 0.6 }} />}
              </View>
              <Text variant="smallStrong" tabular style={{ minWidth: 28, textAlign: 'right' }}>
                {sets1(g.thisWeek)}
              </Text>
              <Text variant="caption" tone="muted" tabular numberOfLines={1} style={{ width: 52, textAlign: 'right' }}>
                {d.tone === 'neutral' ? 'same' : d.text}
              </Text>
            </Row>
          );
        })}
      </Stack>
      <Row gap={space.xs}>
        <View style={{ width: 2, height: 12, backgroundColor: c.text, opacity: 0.6 }} />
        <Text variant="caption" tone="muted">
          The line marks the 4-week average
        </Text>
      </Row>
      <Text variant="caption" tone="faint">
        {MUSCLE_WIDGET_NOTE}
      </Text>
    </WidgetCard>
  );
}

// ───────────────────────── Challenges ─────────────────────────

/** Current challenges the user joined on Friends; without Friends, the same honest set-up state as Friends. */
export function ChallengesWidget({ date, style }: P) {
  const { c } = useTheme();
  const account = useResult(async () => ({ ok: true as const, data: await socialApi().account() }), []);
  const ready = !!account.data?.configured && !!account.data?.signedIn;
  const list = useResult(() => (ready ? socialApi().challenges() : Promise.resolve({ ok: true as const, data: [] as Challenge[] })), [ready]);
  const open = () => router.push('/social');
  if (account.loading && !account.data)
    return (
      <WidgetCard id="challenges" style={style}>
        <ActivityIndicator color={c.accent} style={{ alignSelf: 'flex-start' }} accessibilityLabel="Loading challenges" />
      </WidgetCard>
    );
  if (!account.data?.configured)
    return (
      <WidgetCard id="challenges" style={style}>
        <WidgetEmpty icon="people-outline" title="Friends needs the optional Forge server" message="This build has no server configured, so there are no challenges. Everything else in Forge works without one." />
      </WidgetCard>
    );
  if (!account.data.signedIn)
    return (
      <WidgetCard id="challenges" style={style}>
        <WidgetEmpty icon="people-outline" title="Sign in to use Friends" message="Challenges are run with friends you invite. Your training log stays on this device." action="Set up Friends" onAction={open} />
      </WidgetCard>
    );
  if (list.error)
    return (
      <WidgetCard id="challenges" style={style}>
        <WidgetEmpty title="Challenges aren’t available" message={list.error} action="Try again" onAction={() => void list.reload()} />
      </WidgetCard>
    );
  const current = (list.data ?? []).filter((ch) => ch.joined && ch.starts_on <= date && ch.ends_on >= date).slice(0, 3);
  if (!current.length)
    return (
      <WidgetCard id="challenges" action="Open" onAction={open} style={style}>
        <WidgetEmpty title="No challenges running" message="Start one with friends, like “most training days this month”, or join one they started." action="Open challenges" onAction={open} />
      </WidgetCard>
    );
  return (
    <WidgetCard id="challenges" action="Open" onAction={open} style={style}>
      <Stack gap={space.md}>
        {current.map((ch) => (
          <Row key={ch.id} gap={space.md} accessible accessibilityLabel={`${ch.title}: ${METRIC_LABEL[ch.metric]}, ${challengeDates(ch)}, ${ch.members} joined`}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="smallStrong" numberOfLines={1}>
                {ch.title}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {METRIC_LABEL[ch.metric]} · {challengeDates(ch)} · {ch.members} joined
              </Text>
            </View>
          </Row>
        ))}
      </Stack>
    </WidgetCard>
  );
}
