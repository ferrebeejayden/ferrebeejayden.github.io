import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { WEEKDAY_SHORT } from '@/core/dates';
import type { ExplanationKey } from '@/core/explanations';
import { renamePlan } from '@/core/training/planEdit';
import { generatePlan, pickWeekdays, splitOptions, type GeneratorInput } from '@/core/training/planGenerator';
import { availableFromAccess, contextForPlan, weekOrder } from '@/core/training/planResolve';
import {
  areasFromMuscles,
  EQUIPMENT_PLAN_LABELS,
  GOAL_LABELS,
  LEVEL_LABELS,
  PRIORITY_AREA_IDS,
  PRIORITY_AREAS,
  SPLIT_LABELS,
  type PlanDraft,
  type PlanEquipment,
  type PlanGoal,
  type PlanLevel,
  type PlanScheduleMode,
  type PlanSplit,
  type PriorityArea,
} from '@/core/training/planTypes';
import type { EquipmentPreference, FitnessGoal, TrainingStyle } from '@/core/types';
import { savePlanCopy } from '@/db/repos/premade';
import { getActiveGoal, getProfile } from '@/db/repos/settings';
import { usePlanLookup } from '@/features/plans/hooks';
import { PlanPreview } from '@/features/plans/PlanPreview';
import { usePrefs } from '@/hooks/usePrefs';
import { FadeIn, InfoButton, TitleWithInfo } from '@/ui/components';
import { confirm, OptionList, Segmented, TextField, toast } from '@/ui/inputs';
import { ListRow, Screen } from '@/ui/layout';
import { Button, Card, Chip, Icon, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const STEPS = ['week', 'goal', 'equipment', 'focus', 'schedule', 'review'] as const;
type Step = (typeof STEPS)[number];
const STEP_TITLES: Record<Step, string> = { week: 'Your week', goal: 'Goal and experience', equipment: 'Equipment', focus: 'Focus', schedule: 'Schedule', review: 'Your plan' };

const DAY_CHOICES = [2, 3, 4, 5, 6];
const MINUTE_CHOICES = [30, 45, 60, 75, 90, 120];
const SET_CHOICES = [2, 3, 4, 5];
const REP_CHOICES: [number, number][] = [
  [5, 8],
  [6, 10],
  [8, 12],
  [10, 15],
];
const MAX_PRIORITIES = 2;

const GOAL_HINTS: Record<PlanGoal, string> = {
  hypertrophy: 'Moderate reps close to failure and plenty of weekly sets.',
  strength: 'Heavier main lifts in low reps with longer rests, plus muscle-building accessories.',
  powerlifting: 'Squat, bench press and deadlift first, practised often and heavy.',
  general: 'Balanced full-body strength with moderate effort. Good alongside other sports.',
};
const LEVEL_HINTS: Record<PlanLevel, string> = {
  beginner: 'Less than a year of regular lifting.',
  intermediate: '1–3 years: steady progress takes planning.',
  advanced: '3+ years: more volume, more variety, regular deloads.',
};
const PLACE_HINTS: Record<PlanEquipment, string> = {
  gym: 'Barbells, dumbbells, cables and machines.',
  machines: 'Selectorised and plate-loaded machines and cables only.',
  home_dumbbell: 'Adjustable dumbbells and a bench at home.',
  minimal: 'A pair of dumbbells, a kettlebell or bands.',
  bodyweight: 'No equipment: push-ups, squats, lunges and more.',
};
const STYLE_LABELS: Record<EquipmentPreference, string> = { mixed: 'Mix', machines: 'Machines', free_weights: 'Free weights', cables: 'Cables' };

function goalFromProfile(style: TrainingStyle | undefined, goal: FitnessGoal | null | undefined): PlanGoal {
  if (style === 'hypertrophy') return 'hypertrophy';
  if (style === 'strength' || style === 'powerbuilding') return 'strength';
  if (style === 'general' || style === 'athletic' || style === 'endurance') return 'general';
  if (!goal || goal === 'muscle_building' || goal === 'recomposition' || goal === 'fat_loss') return 'hypertrophy';
  if (goal === 'strength') return 'strength';
  return 'general';
}

function placeFromAccess(a: readonly string[]): PlanEquipment {
  if (!a.length || a.includes('commercial_gym') || a.includes('home_gym')) return 'gym';
  if (a.includes('machines') && !a.includes('dumbbells')) return 'machines';
  if (a.includes('dumbbells')) return 'home_dumbbell';
  if (a.includes('kettlebells') || a.includes('bands')) return 'minimal';
  return 'bodyweight';
}

const nearest = (v: number, list: readonly number[]) => list.reduce((b, x) => (Math.abs(x - v) < Math.abs(b - v) ? x : b), list[0]!);
const clampDays = (n: number) => Math.max(2, Math.min(6, n || 3));

interface Answers {
  days: number;
  minutes: number;
  goal: PlanGoal;
  level: PlanLevel;
  place: PlanEquipment;
  style: EquipmentPreference;
  priorities: PriorityArea[];
  workingSets: number | null;
  repRange: [number, number] | null;
  mode: PlanScheduleMode;
  weekdays: number[];
  restDays: number[];
  split: PlanSplit | null;
}

/** Answers prefilled from the profile and training preferences set up during onboarding. */
function initialAnswers(): Answers {
  const p = getProfile();
  const tp = p.training_prefs ?? {};
  const days = clampDays(p.training_days.length);
  // Training preferences store rest days with 0 = Sunday; plans use 0 = Monday.
  const restDays = (tp.restDays ?? []).map((d) => (d + 6) % 7);
  const repRange = tp.repRange && REP_CHOICES.some((r) => r[0] === tp.repRange![0] && r[1] === tp.repRange![1]) ? tp.repRange : null;
  return {
    days,
    minutes: nearest(p.session_minutes || 60, MINUTE_CHOICES),
    goal: goalFromProfile(tp.style, getActiveGoal()?.type),
    level: p.experience ?? 'beginner',
    place: placeFromAccess(p.equipment_access),
    style: tp.equipmentPref ?? 'mixed',
    priorities: areasFromMuscles(tp.priorityMuscles).slice(0, MAX_PRIORITIES),
    workingSets: tp.workingSets && SET_CHOICES.includes(tp.workingSets) ? tp.workingSets : null,
    repRange,
    mode: tp.schedule === 'rotation' ? 'rotation' : 'calendar',
    weekdays: pickWeekdays(days, { preferred: p.training_days, restDays }),
    restDays,
    split: null,
  };
}

function Question({ title, topic, hint, children }: { title: string; topic?: ExplanationKey; hint?: string; children: ReactNode }) {
  return (
    <Stack gap={space.sm}>
      <TitleWithInfo title={title} topic={topic} />
      {hint && (
        <Text variant="small" tone="muted">
          {hint}
        </Text>
      )}
      {children}
    </Stack>
  );
}

/** Guided plan builder: six short steps, then a preview to customise and save. */
export default function PlanBuilder() {
  const { c } = useTheme();
  const { wide } = useBreakpoint();
  const prefs = usePrefs();
  const lookup = usePlanLookup();
  const [a, setA] = useState<Answers>(initialAnswers);
  const [profileAccess] = useState(() => getProfile().equipment_access);
  const [step, setStep] = useState<Step>('week');
  const [edited, setEdited] = useState<{ key: string; draft: PlanDraft } | null>(null);
  const n = STEPS.indexOf(step);
  const set = <K extends keyof Answers>(k: K, v: Answers[K]) => setA((x) => ({ ...x, [k]: v }));

  const input: GeneratorInput = useMemo(() => {
    // The profile's equipment list applies to the place it describes; another place means its usual kit.
    const available = a.place === placeFromAccess(profileAccess) ? availableFromAccess(profileAccess) : null;
    return {
      daysPerWeek: a.days,
      sessionMinutes: a.minutes,
      goal: a.goal,
      level: a.level,
      equipment: a.place,
      style: a.place === 'gym' ? a.style : null,
      available,
      priorities: a.priorities,
      workingSets: a.workingSets,
      repRange: a.repRange,
      scheduleMode: a.mode,
      weekdays: a.mode === 'calendar' ? a.weekdays : null,
      restDays: a.restDays,
      split: a.split,
    };
  }, [a, profileAccess]);
  const key = JSON.stringify({ ...input, available: input.available ? [...input.available] : null });
  const generated = useMemo(() => (step === 'review' && lookup ? generatePlan(input, lookup) : null), [step, input, lookup]);
  const draft = edited?.key === key ? edited.draft : generated;
  const ctx = contextForPlan(a.place, { focus: a.place === 'gym' && a.style !== 'mixed' ? a.style : null, available: input.available });
  const weekdaysOk = a.mode === 'rotation' || a.weekdays.length === a.days;

  const go = (d: -1 | 1) => setStep(STEPS[Math.max(0, Math.min(STEPS.length - 1, n + d))]!);
  const leave = async () => {
    if (n > 0 && !(await confirm({ title: 'Leave the plan builder?', message: 'Your answers and any changes to the plan will be lost.', confirm: 'Leave', cancel: 'Stay', destructive: true }))) return;
    if (router.canGoBack()) router.back();
    else router.replace('/plans');
  };
  const save = () => {
    if (!draft) return;
    try {
      const r = savePlanCopy(draft, lookup, { weekStart: prefs.week_start });
      toast('Training plan saved. Start it when you’re ready.');
      router.replace({ pathname: '/programs/[id]', params: { id: r.programId } });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save this plan');
    }
  };
  const setDays = (d: number) => setA((x) => ({ ...x, days: d, weekdays: pickWeekdays(d, { preferred: x.weekdays, restDays: x.restDays }), split: null }));
  const toggleWeekday = (iso: number) =>
    setA((x) => {
      const has = x.weekdays.includes(iso);
      const next = has ? x.weekdays.filter((d) => d !== iso) : [...x.weekdays, iso].sort((p, q) => p - q);
      return { ...x, weekdays: next };
    });
  const togglePriority = (p: PriorityArea) =>
    setA((x) => {
      if (x.priorities.includes(p)) return { ...x, priorities: x.priorities.filter((y) => y !== p) };
      if (x.priorities.length >= MAX_PRIORITIES) return { ...x, priorities: [...x.priorities.slice(1), p] };
      return { ...x, priorities: [...x.priorities, p] };
    });

  const body = (() => {
    switch (step) {
      case 'week':
        return (
          <Stack gap={space.xl}>
            <Question title="How many days a week can you train?" topic="frequency" hint="Pick what you can keep up on a busy week. Consistency beats an ambitious plan.">
              <Row gap={space.sm} wrap>
                {DAY_CHOICES.map((d) => (
                  <Chip key={d} label={`${d} days`} selected={a.days === d} onPress={() => setDays(d)} />
                ))}
              </Row>
            </Question>
            <Question title="How long is each session?" topic="plan_duration" hint="Including warm-up sets and rest. Forge fits every workout into this time.">
              <Row gap={space.sm} wrap>
                {MINUTE_CHOICES.map((m) => (
                  <Chip key={m} label={m === 120 ? '2 h' : `${m} min`} selected={a.minutes === m} onPress={() => set('minutes', m)} />
                ))}
              </Row>
            </Question>
          </Stack>
        );
      case 'goal':
        return (
          <Stack gap={space.xl}>
            <Question title="What is your main goal?">
              <OptionList
                options={(Object.keys(GOAL_LABELS) as PlanGoal[]).map((g) => ({ value: g, label: GOAL_LABELS[g], hint: GOAL_HINTS[g] }))}
                value={a.goal}
                onChange={(g) => setA((x) => ({ ...x, goal: g, split: null }))}
              />
            </Question>
            <Question title="How experienced are you?" topic="volume" hint={LEVEL_HINTS[a.level]}>
              <Segmented
                accessibilityLabel="Experience"
                value={a.level}
                onChange={(l) => setA((x) => ({ ...x, level: l, split: null }))}
                options={(Object.keys(LEVEL_LABELS) as PlanLevel[]).map((l) => ({ value: l, label: LEVEL_LABELS[l] }))}
              />
            </Question>
          </Stack>
        );
      case 'equipment':
        return (
          <Stack gap={space.xl}>
            <Question title="Where do you train?" topic="plan_equipment">
              <OptionList options={(Object.keys(EQUIPMENT_PLAN_LABELS) as PlanEquipment[]).map((p) => ({ value: p, label: EQUIPMENT_PLAN_LABELS[p], hint: PLACE_HINTS[p] }))} value={a.place} onChange={(p) => set('place', p)} />
            </Question>
            {a.place === 'gym' && (
              <Question title="What do you prefer to train with?" hint="Forge favours these where there is a good option, and still uses others where they fit better.">
                <Segmented
                  accessibilityLabel="Equipment preference"
                  value={a.style}
                  onChange={(s) => set('style', s)}
                  options={(['mixed', 'machines', 'free_weights', 'cables'] as EquipmentPreference[]).map((s) => ({ value: s, label: STYLE_LABELS[s] }))}
                />
              </Question>
            )}
          </Stack>
        );
      case 'focus':
        return (
          <Stack gap={space.xl}>
            <Question title="Any muscles to prioritise?" topic="plan_priority" hint={`Optional. Pick up to ${MAX_PRIORITIES}. They get extra weekly sets and come early in a session.`}>
              <Row gap={space.sm} wrap>
                {PRIORITY_AREA_IDS.map((p) => (
                  <Chip key={p} label={PRIORITY_AREAS[p].label} selected={a.priorities.includes(p)} onPress={() => togglePriority(p)} />
                ))}
              </Row>
            </Question>
            <Question title="Working sets per exercise" topic="working_sets" hint="Auto sets them by experience and exercise. Choose a number to use it for most exercises.">
              <Row gap={space.sm} wrap>
                <Chip label="Auto" selected={a.workingSets == null} onPress={() => set('workingSets', null)} />
                {SET_CHOICES.map((s) => (
                  <Chip key={s} label={`${s} sets`} selected={a.workingSets === s} onPress={() => set('workingSets', s)} />
                ))}
              </Row>
            </Question>
            <Question title="Rep range" topic="rep_ranges" hint="Auto uses lower reps on big lifts and higher reps on small ones.">
              <Row gap={space.sm} wrap>
                <Chip label="Auto" selected={a.repRange == null} onPress={() => set('repRange', null)} />
                {REP_CHOICES.map((r) => (
                  <Chip key={r.join('-')} label={`${r[0]}–${r[1]}`} selected={a.repRange?.[0] === r[0] && a.repRange?.[1] === r[1]} onPress={() => set('repRange', r)} />
                ))}
              </Row>
            </Question>
          </Stack>
        );
      case 'schedule':
        return (
          <Stack gap={space.xl}>
            <Question title="Fixed weekdays or a rotation?" topic="plan_schedule">
              <OptionList
                options={[
                  { value: 'calendar', label: 'Fixed weekdays', hint: 'Each workout has its day, like Push on Monday. Easy to plan around work.', icon: 'calendar-outline' },
                  { value: 'rotation', label: 'Rotation', hint: 'Workouts run in order with rest days between, whatever the weekday. A missed day just waits.', icon: 'repeat-outline' },
                ]}
                value={a.mode}
                onChange={(m) => setA((x) => ({ ...x, mode: m as PlanScheduleMode, split: null }))}
              />
            </Question>
            {a.mode === 'calendar' ? (
              <Question title={`Which ${a.days} days?`} hint={weekdaysOk ? 'The other days are rest days.' : `Choose ${a.days} days (${a.weekdays.length} chosen).`}>
                <Row gap={space.xs} wrap>
                  {weekOrder(prefs.week_start).map((iso) => (
                    <Chip key={iso} label={WEEKDAY_SHORT[iso]!} selected={a.weekdays.includes(iso)} onPress={() => toggleWeekday(iso)} />
                  ))}
                </Row>
                <Row>
                  <Button title="Spread them out for me" variant="ghost" size="sm" icon="sparkles-outline" onPress={() => set('weekdays', pickWeekdays(a.days, { restDays: a.restDays }))} />
                </Row>
              </Question>
            ) : (
              <Card level={2}>
                <Row gap={space.sm} align="flex-start">
                  <Icon name="repeat-outline" size={18} color={c.accent} />
                  <Text variant="small" tone="muted" style={{ flex: 1 }}>
                    Forge spaces your {a.days} workouts a week with rest days in between and repeats the cycle. You can add or remove days on the next screen.
                  </Text>
                  <InfoButton topic="plan_rotation" size={16} />
                </Row>
              </Card>
            )}
          </Stack>
        );
      case 'review':
        if (!draft) return null;
        return (
          <PlanPreview
            draft={draft}
            lookup={lookup}
            weekStart={prefs.week_start}
            ctx={ctx}
            priorities={a.priorities}
            onChange={(d) => setEdited({ key, draft: d })}
            header={
              <Stack gap={space.md}>
                <TextField label="Plan name" value={draft.name} onChangeText={(t) => setEdited({ key, draft: renamePlan(draft, t) })} maxLength={60} />
                <Stack gap={space.xs}>
                  <TitleWithInfo title="Split" topic="plan_split" variant="bodyStrong" />
                  <Row gap={space.xs} wrap>
                    {splitOptions(a.days, a.mode).map((s) => (
                      <Chip key={s} label={SPLIT_LABELS[s]} selected={draft.split === s} onPress={() => setA((x) => ({ ...x, split: s }))} />
                    ))}
                  </Row>
                </Stack>
                {draft.reasons?.length ? (
                  <Card level={2}>
                    <Stack gap={space.sm}>
                      <Text variant="smallStrong">Why this plan</Text>
                      {draft.reasons.map((r) => (
                        <Row key={r} gap={space.sm} align="flex-start">
                          <Icon name="checkmark-circle-outline" size={16} color={c.success} />
                          <Text variant="small" tone="muted" style={{ flex: 1 }}>
                            {r}
                          </Text>
                        </Row>
                      ))}
                      <Text variant="caption" tone="faint">
                        Tap any exercise to swap it or change its sets, and tap a day to move workouts.
                      </Text>
                    </Stack>
                  </Card>
                ) : null}
              </Stack>
            }
          />
        );
    }
  })();

  const summary = (
    <Card>
      <Stack gap={space.xs}>
        <Text variant="overline" tone="muted">
          Your answers
        </Text>
        {(
          [
            ['week', 'calendar-outline', `${a.days} days · ${a.minutes} min`],
            ['goal', 'fitness-outline', `${GOAL_LABELS[a.goal]} · ${LEVEL_LABELS[a.level]}`],
            ['equipment', 'barbell-outline', a.place === 'gym' ? `${EQUIPMENT_PLAN_LABELS[a.place]} · ${STYLE_LABELS[a.style]}` : EQUIPMENT_PLAN_LABELS[a.place]],
            ['focus', 'star-outline', a.priorities.length ? a.priorities.map((p) => PRIORITY_AREAS[p].label).join(', ') : 'Balanced'],
            ['schedule', 'repeat-outline', a.mode === 'rotation' ? 'Rotation' : a.weekdays.map((d) => WEEKDAY_SHORT[d]).join(', ')],
          ] as const
        ).map(([s, icon, value]) => (
          <ListRow key={s} dense icon={icon} title={STEP_TITLES[s]} subtitle={value} onPress={() => setStep(s)} accessibilityLabel={`${STEP_TITLES[s]}: ${value}. Change`} />
        ))}
      </Stack>
    </Card>
  );

  const review = step === 'review';
  return (
    <Screen
      back
      onBack={() => void leave()}
      title="Build a training plan"
      overline={`Step ${n + 1} of ${STEPS.length} · ${STEP_TITLES[step]}`}
      width={review ? 'wide' : 'default'}
      footer={
        <Row gap={space.sm}>
          {n > 0 && <Button title="Back" variant="secondary" icon="arrow-back" onPress={() => go(-1)} />}
          {review ? (
            <Button title="Save training plan" icon="bookmark-outline" onPress={save} disabled={!draft || !draft.name.trim()} style={{ flex: 1 }} />
          ) : (
            <Button title={step === 'schedule' ? 'Build my plan' : 'Next'} iconRight="arrow-forward" onPress={() => go(1)} disabled={step === 'schedule' && !weekdaysOk} style={{ flex: 1 }} />
          )}
        </Row>
      }
    >
      <ProgressBar value={(n + 1) / STEPS.length} />
      <FadeIn key={step}>
        {wide && !review ? (
          <Row align="flex-start" gap={space.xl}>
            <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
            <View style={{ width: 300 }}>{summary}</View>
          </Row>
        ) : (
          body
        )}
      </FadeIn>
    </Screen>
  );
}
