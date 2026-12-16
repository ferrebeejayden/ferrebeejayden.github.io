/**
 * Daily quests (1.6): today's goals as one checklist, in the status window's System style. Each
 * row is a real goal (training or rest, steps, sleep, habits, check-in, protein, water) with its
 * progress; XP shows only where the engine awards it (features/home/quests.ts). Tapping a row
 * opens the place to log it; water has a one-tap glass.
 */
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { addDays, type DayKey } from '@/core/dates';
import { formatFluid } from '@/core/units';
import { HEALTH_TABLES, habitsForDay, todaySummary } from '@/db/repos/health';
import { getCheckin, listCheckins } from '@/db/repos/health/recovery';
import { dayTotals } from '@/db/repos/nutrition';
import { useQuickWater } from '@/features/health/healthPrefs';
import { addWater } from '@/features/health/WaterQuickAdd';
import { useDayTargets } from '@/features/nutrition/hooks';
import { useProgressionWithEvents } from '@/features/progression/useProgression';
import { useTodayTraining } from '@/features/training/useTodayTraining';
import { startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { withAlpha } from '@/ui/color';
import { SystemPanel } from '@/ui/progression';
import { Icon, IconButton, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { dailyQuests, eventsOn, questsDoneText, xpToday, type Quest, type QuestKey } from '../quests';

const ICONS: Record<QuestKey, IconName> = {
  train: 'barbell-outline',
  steps: 'footsteps-outline',
  sleep: 'moon-outline',
  habits: 'checkbox-outline',
  checkin: 'pulse-outline',
  protein: 'nutrition-outline',
  water: 'water-outline',
};

const ROUTES: Record<Exclude<QuestKey, 'train'>, string> = {
  steps: '/health/activity',
  sleep: '/health/sleep',
  habits: '/health/habits',
  checkin: '/health/recovery',
  protein: '/nutrition',
  water: '/health/water',
};

function useQuests(date: DayKey) {
  const prefs = usePrefs();
  const training = useTodayTraining(date);
  const health = useLive(() => todaySummary(date), [date], HEALTH_TABLES);
  const habits = useLive(
    () => {
      const due = habitsForDay(date).filter((h) => h.scheduled);
      return { due: due.length, done: due.filter((h) => h.done).length };
    },
    [date],
    ['habits', 'habit_logs'],
  );
  const checkin = useLive(() => ({ done: !!getCheckin(date), regular: listCheckins(addDays(date, -14), addDays(date, -1)).length > 0 }), [date], ['recovery_checkins']);
  const food = useLive(() => dayTotals(date), [date], ['food_entries']);
  const { target } = useDayTargets(date);
  const state = useProgressionWithEvents();
  const p = prefs.progression;
  const today = useMemo(() => eventsOn(state?.events, date), [state, date]);
  const plan = training.current;
  const quests = dailyQuests({
    training: { kind: training.kind, name: plan?.template_name ?? plan?.title ?? null, doneName: training.sessions[0]?.name ?? null },
    steps: health.steps,
    stepGoal: prefs.step_goal,
    sleepMin: health.sleepMin,
    sleepGoalMin: prefs.sleep_goal_min,
    habits,
    checkin,
    waterMl: health.waterMl,
    waterGoalMl: prefs.water_goal_ml,
    protein: food.protein,
    proteinTarget: target?.protein ?? null,
    xpOn: p.gameFeatures && p.levels,
    todayEvents: today,
    formatWater: (ml) => formatFluid(ml, prefs.unit_fluid),
  });
  return { quests, xp: p.gameFeatures && p.levels ? xpToday(today) : null, plan, training };
}

export function QuestsWidget({ date, style }: { date: DayKey; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const { quests, xp, plan, training } = useQuests(date);
  const game = prefs.progression.gameFeatures;
  const xpQuests = quests.filter((q) => !q.goalOnly);
  const goals = quests.filter((q) => q.goalOnly);
  const glass = useQuickWater().ml;

  const open = (q: Quest) => {
    if (q.key !== 'train') return router.push(ROUTES[q.key] as never);
    if (training.kind === 'in_progress') return router.push('/workout');
    if (training.kind === 'planned' && plan?.template_id) return void startTemplateFlow(plan.template_id, { scheduledId: plan.id, programId: plan.program_id, deload: !!plan.is_deload });
    if (training.kind === 'cardio' || training.kind === 'recovery') return router.push('/health/cardio');
    router.push('/training');
  };

  const right = (
    <Row gap={6}>
      <Text variant="caption" tone="muted" tabular>
        {questsDoneText(quests)}
      </Text>
      {xp != null && xp > 0 && (
        <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: withAlpha(c.gold, 0.16) }}>
          <Text variant="caption" weight="700" color={c.gold} tabular>
            +{xp.toLocaleString('en-GB')} XP today
          </Text>
        </View>
      )}
    </Row>
  );

  return (
    <SystemPanel title={game ? 'Daily quests' : 'Today’s goals'} right={right} style={[{ flex: 1 }, style]} gap={2}>
      {xpQuests.map((q) => (
        <QuestRow key={q.key} q={q} onPress={() => open(q)} />
      ))}
      {goals.length > 0 && (
        <>
          <Row gap={space.sm} style={{ marginTop: space.sm, marginBottom: 2 }}>
            <Text variant="overline" tone="faint">
              Goals
            </Text>
            <View style={{ flex: 1, height: 1, backgroundColor: c.border }} />
          </Row>
          {goals.map((q) => (
            <QuestRow
              key={q.key}
              q={q}
              onPress={() => open(q)}
              action={
                q.key === 'water' ? (
                  <IconButton
                    name="add-circle"
                    color={c.info}
                    size={26}
                    label={`Add ${formatFluid(glass, prefs.unit_fluid)} of water`}
                    onPress={() => addWater({ amountMl: glass, beverage: 'water', date }, prefs.unit_fluid)}
                  />
                ) : undefined
              }
            />
          ))}
        </>
      )}
    </SystemPanel>
  );
}

function QuestRow({ q, onPress, action }: { q: Quest; onPress: () => void; action?: React.ReactNode }) {
  const { c } = useTheme();
  const tone = q.done ? c.success : c.accent;
  return (
    <Row gap={space.md} style={{ minHeight: 52 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${q.title}. ${q.detail}${q.done ? '. Done' : ''}${q.reward ? `. ${q.reward}` : ''}`}
        onPress={onPress}
        style={({ pressed }) => ({ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 6, opacity: pressed ? 0.7 : 1 })}
        {...insetFocus}
      >
        <QuestMark progress={q.progress} done={q.done} color={tone} icon={q.key === 'train' && q.title === 'Rest and recover' ? 'moon-outline' : ICONS[q.key]} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="smallStrong" numberOfLines={1} style={q.done ? { color: c.textMuted } : undefined}>
            {q.title}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1} tabular>
            {q.detail}
          </Text>
        </View>
        {q.reward && (
          <Text variant="caption" weight="700" tabular color={q.earned > 0 || q.done ? c.gold : c.textFaint}>
            {q.reward}
          </Text>
        )}
      </Pressable>
      {action}
    </Row>
  );
}

/** A small progress ring with the quest's icon; a filled check when done. */
function QuestMark({ progress, done, color, icon }: { progress: number; done: boolean; color: string; icon: IconName }) {
  const { c } = useTheme();
  const size = 34;
  const stroke = 3;
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  if (done)
    return (
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: withAlpha(color, 0.18), alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: color }}>
        <Icon name="checkmark" size={18} color={color} />
      </View>
    );
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.border} strokeWidth={stroke} fill="none" />
        {progress > 0 && <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${len * progress} ${len}`} />}
      </Svg>
      <Icon name={icon} size={15} color={progress > 0 ? color : c.textMuted} />
    </View>
  );
}
