import type { ReactNode } from 'react';
import { View } from 'react-native';

import { WEEKDAY_SHORT } from '@/core/dates';
import type { ExplanationKey } from '@/core/explanations';
import { pickWeekdays } from '@/core/training/planGenerator';
import { weekOrder } from '@/core/training/planResolve';
import { EQUIPMENT_PLAN_LABELS, GOAL_LABELS, LEVEL_LABELS, type ExerciseLookup, type PlanEquipment, type PlanGoal, type PlanLevel } from '@/core/training/planTypes';
import { equipmentKeyLabel, SPECIFIC_EQUIPMENT, type EquipmentKey } from '@/core/training/equipmentItems';
import { EQUIPMENT_LABELS, type EquipmentPreference, type EquipmentType, type VolumeStyle } from '@/core/types';
import { activeGymEquipment, setGymMissingKeys } from '@/db/repos/gyms';
import { openExercisePicker } from '@/features/exercises/picker';
import { useLive } from '@/hooks/useLive';
import { TitleWithInfo } from '@/ui/components';
import { OptionList, Segmented, SwitchRow, toast } from '@/ui/inputs';
import { Group } from '@/ui/layout';
import { Button, Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { DAY_CHOICES, MINUTE_CHOICES, REP_CHOICES, SET_CHOICES, type AnswerSource, type BuilderAnswers, type Prefill } from './answers';

type Patch = (p: Partial<BuilderAnswers>) => void;
type From = Prefill['from'];

const SOURCE_LABEL: Record<AnswerSource, string> = { profile: 'From your profile', prefs: 'From your training preferences', builder: 'From your last plan', gym: 'From your gym profile' };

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
const STYLE_LABELS: Record<EquipmentPreference, string> = { mixed: 'A mix', machines: 'Machines', free_weights: 'Free weights', cables: 'Cables' };
const VOLUME_OPTIONS: { value: VolumeStyle; label: string; hint: string }[] = [
  { value: 'standard', label: 'Standard', hint: 'The usual range: about 10–20 hard sets per muscle a week, fewer for beginners.' },
  { value: 'lvhe', label: 'Low volume, high effort', hint: 'Fewer sets, each taken close to failure. Shorter sessions; every set has to count.' },
  { value: 'high', label: 'Higher volume', hint: 'More sets toward the top of the range, still within your session time.' },
];

export const minutesLabel = (m: number) => (m === 120 ? '2 h' : `${m} min`);

/** One question: a title (with an explanation behind the info button), where a known answer came from, a hint and the control. */
export function Question({ title, topic, hint, source, children }: { title: string; topic?: ExplanationKey; hint?: string | null; source?: AnswerSource | null; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <Stack gap={space.sm}>
      <TitleWithInfo title={title} topic={topic} variant="h3" />
      {source ? (
        <Row gap={4}>
          <Icon name="checkmark-circle-outline" size={14} color={c.success} />
          <Text variant="caption" tone="muted">
            {SOURCE_LABEL[source]}. Change it if you like.
          </Text>
        </Row>
      ) : null}
      {hint ? (
        <Text variant="small" tone="muted">
          {hint}
        </Text>
      ) : null}
      {children}
    </Stack>
  );
}

const daysHint = (d: number) =>
  d === 1
    ? 'One full-body session a week. Everything counts, and it is easy to keep up.'
    : d === 7
      ? 'Seven days: hard sessions on most of them and easy active-recovery days (a walk and mobility) on the rest. Never seven hard days.'
      : 'Pick what you can keep up on a busy week. Consistency beats an ambitious plan.';

/** Days a week, which days (or a rotation) and session length. */
export function WeekStep({ a, set, from, weekStart }: { a: BuilderAnswers; set: Patch; from: From; weekStart: number }) {
  const { c } = useTheme();
  const setDays = (d: number) => set({ days: d, weekdays: pickWeekdays(d, { preferred: a.weekdays, restDays: a.restDays }), split: null });
  const toggleDay = (d: number) => set({ weekdays: a.weekdays.includes(d) ? a.weekdays.filter((x) => x !== d) : [...a.weekdays, d].sort((p, q) => p - q) });
  const fixed = a.mode === 'calendar';
  const ok = !fixed || a.days === 7 || a.weekdays.length === a.days;
  return (
    <Stack gap={space.xl}>
      <Question title="How many days a week can you train?" topic="frequency" hint={daysHint(a.days)} source={from.days}>
        <Row gap={space.xs} wrap accessibilityLabel="Days a week">
          {DAY_CHOICES.map((d) => (
            <Chip key={d} label={String(d)} accessibilityLabel={`${d} day${d === 1 ? '' : 's'} a week`} selected={a.days === d} onPress={() => setDays(d)} />
          ))}
        </Row>
      </Question>
      <Question title="Fixed weekdays or a rotation?" topic="plan_schedule" source={from.mode}>
        <Segmented
          accessibilityLabel="Schedule type"
          value={a.mode}
          onChange={(m) => set({ mode: m, split: null })}
          options={[
            { value: 'calendar', label: 'Fixed weekdays' },
            { value: 'rotation', label: 'Rotation' },
          ]}
        />
        {fixed && a.days < 7 ? (
          <Stack gap={space.xs}>
            <Text variant="small" tone={ok ? 'muted' : 'default'} color={ok ? undefined : c.accent}>
              {ok ? `Training on ${a.weekdays.map((d) => WEEKDAY_SHORT[d]).join(', ')}. The other days are rest.` : `Choose ${a.days} days (${a.weekdays.length} chosen).`}
            </Text>
            <Row gap={space.xs} wrap accessibilityLabel="Training days">
              {weekOrder(weekStart).map((d) => (
                <Chip key={d} label={WEEKDAY_SHORT[d]!} selected={a.weekdays.includes(d)} onPress={() => toggleDay(d)} style={{ paddingHorizontal: 6 }} />
              ))}
            </Row>
            <Button title="Spread them out for me" variant="ghost" size="sm" icon="sparkles-outline" onPress={() => set({ weekdays: pickWeekdays(a.days, { restDays: a.restDays }) })} style={{ alignSelf: 'flex-start' }} />
          </Stack>
        ) : (
          <Text variant="small" tone="muted">
            {fixed
              ? 'Every weekday has something on it: hard sessions keep their days and easy days fill the rest.'
              : `Your workouts run in order with rest days between, whatever the weekday. A missed day just waits.`}
          </Text>
        )}
      </Question>
      <Question title="How long is each session?" topic="plan_duration" hint="Including warm-up sets and rest. Forge fits every workout into this time." source={from.minutes}>
        <Row gap={space.xs} wrap accessibilityLabel="Session length">
          {MINUTE_CHOICES.map((m) => (
            <Chip key={m} label={minutesLabel(m)} selected={a.minutes === m} onPress={() => set({ minutes: m })} />
          ))}
        </Row>
      </Question>
    </Stack>
  );
}

/** Main goal and experience. */
export function GoalStep({ a, set, from }: { a: BuilderAnswers; set: Patch; from: From }) {
  return (
    <Stack gap={space.xl}>
      <Question title="What is your main goal?" source={from.goal}>
        <OptionList options={(Object.keys(GOAL_LABELS) as PlanGoal[]).map((g) => ({ value: g, label: GOAL_LABELS[g], hint: GOAL_HINTS[g] }))} value={a.goal} onChange={(g) => set({ goal: g, split: null })} />
      </Question>
      <Question title="How experienced are you?" topic="volume" hint={LEVEL_HINTS[a.level]} source={from.level}>
        <Segmented accessibilityLabel="Experience" value={a.level} onChange={(l) => set({ level: l, split: null })} options={(Object.keys(LEVEL_LABELS) as PlanLevel[]).map((l) => ({ value: l, label: LEVEL_LABELS[l] }))} />
      </Question>
    </Stack>
  );
}

/** Specific equipment that matters at each place (a home place has its own kit; a full gym, everything). */
export const SPECIFIC_FOR_PLACE: Record<PlanEquipment, readonly EquipmentKey[]> = {
  gym: SPECIFIC_EQUIPMENT,
  machines: SPECIFIC_EQUIPMENT.filter((k) => !['barbell', 'dumbbell', 'adjustable_bench'].includes(k)),
  home_dumbbell: ['adjustable_bench'],
  minimal: ['dumbbell', 'adjustable_bench'],
  bodyweight: [],
};

/**
 * "What's there?": the specific equipment for the chosen place, all ticked unless marked as
 * missing. Starts from the active gym's profile; changes apply to this plan, and can be saved
 * back to the gym's profile (the gym page edits the same list).
 */
function SpecificEquipment({ a, set, source }: { a: BuilderAnswers; set: Patch; source?: AnswerSource | null }) {
  const gym = useLive(activeGymEquipment, [], ['gyms', 'preferences']);
  const keys = SPECIFIC_FOR_PLACE[a.place];
  if (!keys.length) return null;
  const missing = a.missing ?? gym?.missing ?? [];
  const toggle = (k: EquipmentKey) => set({ missing: missing.includes(k) ? missing.filter((x) => x !== k) : [...missing, k] });
  const atPlace = a.place === 'gym' || a.place === 'machines';
  const others = atPlace ? missing.filter((k) => !keys.includes(k)) : [];
  const atGym = !!gym && atPlace;
  const differs = atGym && [...missing].sort().join() !== [...gym.missing].sort().join();
  const lacking = keys.filter((k) => missing.includes(k)).length;
  return (
    <Question
      title={atPlace ? (gym ? `What's at ${gym.name}?` : "What's at your gym?") : 'Any of these at home?'}
      topic="gym_unavailable_equipment"
      hint={
        lacking
          ? `Exercises that need ${lacking === 1 ? 'the unticked one' : `the ${lacking} unticked ones`} are left out; the next best fit for the same movement takes their place.`
          : 'Optional. Untick anything that isn’t there, and exercises that need it are left out.'
      }
      source={source}
    >
      <Row gap={space.xs} wrap accessibilityLabel="Specific equipment">
        {keys.map((k) => {
          const has = !missing.includes(k);
          const label = equipmentKeyLabel(k, EQUIPMENT_LABELS);
          return <Chip key={k} label={label} icon={has ? 'checkmark' : undefined} selected={has} accessibilityLabel={`${label}: ${has ? 'there' : 'not there'}`} onPress={() => toggle(k)} />;
        })}
      </Row>
      {others.length ? (
        <Text variant="caption" tone="muted">
          Also left out: {others.map((k) => equipmentKeyLabel(k, EQUIPMENT_LABELS).toLowerCase()).join(', ')}.
        </Text>
      ) : null}
      {differs && gym ? (
        <Button
          title={`Save to ${gym.name}`}
          icon="business-outline"
          variant="ghost"
          size="sm"
          onPress={() => {
            setGymMissingKeys(gym.id, missing);
            toast(`${gym.name} updated. Swaps there leave out what isn't there.`);
          }}
          style={{ alignSelf: 'flex-start' }}
        />
      ) : null}
    </Question>
  );
}

/** Where they train, machines or free weights, and exercises to leave out. */
export function EquipmentStep({
  a,
  set,
  from,
  lookup,
  gym,
  hiddenCount,
}: {
  a: BuilderAnswers;
  set: Patch;
  from: From;
  lookup: ExerciseLookup;
  gym: { name: string; unavailable: readonly EquipmentType[] } | null;
  hiddenCount: number;
}) {
  const { c } = useTheme();
  const addAvoid = () =>
    openExercisePicker({
      multi: true,
      title: 'Exercises to avoid',
      onPick: ({ ids }) => set({ avoid: [...new Set([...a.avoid, ...ids])] }),
    });
  return (
    <Stack gap={space.xl}>
      <Question title="Where do you train?" topic="plan_equipment" source={from.place}>
        <OptionList options={(Object.keys(EQUIPMENT_PLAN_LABELS) as PlanEquipment[]).map((p) => ({ value: p, label: EQUIPMENT_PLAN_LABELS[p], hint: PLACE_HINTS[p] }))} value={a.place} onChange={(p) => set({ place: p })} />
        {gym && gym.unavailable.length > 0 && !a.missing && (a.place === 'gym' || a.place === 'machines') ? (
          <Card level={2}>
            <Row gap={space.sm} align="flex-start">
              <Icon name="business-outline" size={16} color={c.textMuted} style={{ marginTop: 2 }} />
              <Text variant="small" tone="muted" style={{ flex: 1 }}>
                Leaving out what {gym.name} does not have: {gym.unavailable.map((e) => EQUIPMENT_LABELS[e].toLowerCase()).join(', ')}.
              </Text>
            </Row>
          </Card>
        ) : null}
      </Question>
      <SpecificEquipment a={a} set={set} source={from.missing} />
      {a.place === 'gym' && (
        <Question title="Machines, free weights or a mix?" hint="Forge favours these where there is a good option and still uses others where they fit better." source={from.style}>
          <Segmented accessibilityLabel="Equipment preference" value={a.style} onChange={(s) => set({ style: s })} options={(['mixed', 'machines', 'free_weights', 'cables'] as EquipmentPreference[]).map((s) => ({ value: s, label: STYLE_LABELS[s] }))} />
        </Question>
      )}
      <Question title="Exercises to avoid" topic="plan_avoid" hint="Optional. They never go in your plan; another exercise for the same movement takes their place." source={from.avoid}>
        {a.avoid.length ? (
          <Row gap={space.xs} wrap>
            {a.avoid.map((id) => {
              const name = lookup(id)?.name ?? 'Exercise';
              return <Chip key={id} label={name} icon="close" accessibilityLabel={`Remove ${name} from exercises to avoid`} onPress={() => set({ avoid: a.avoid.filter((x) => x !== id) })} />;
            })}
          </Row>
        ) : null}
        <Button title="Add exercises to avoid" icon="add" variant="secondary" size="sm" onPress={addAvoid} style={{ alignSelf: 'flex-start' }} />
        {hiddenCount > 0 ? (
          <Text variant="caption" tone="muted">
            {hiddenCount} exercise{hiddenCount === 1 ? '' : 's'} you hid in the library {hiddenCount === 1 ? 'is' : 'are'} always left out too.
          </Text>
        ) : null}
      </Question>
    </Stack>
  );
}

/** Volume style, extras, and (optionally) sets and reps. */
export function StyleStep({ a, set, from }: { a: BuilderAnswers; set: Patch; from: From }) {
  const extra = (k: keyof BuilderAnswers['extras']) => (v: boolean) => set({ extras: { ...a.extras, [k]: v } });
  return (
    <Stack gap={space.xl}>
      <Question title="How much volume?" topic="plan_volume_style" source={from.volumeStyle}>
        <OptionList options={VOLUME_OPTIONS} value={a.volumeStyle} onChange={(v) => set({ volumeStyle: v })} />
      </Question>
      <Question title="Cardio, mobility and conditioning" topic="plan_extras" hint="Optional. Each counts toward your session time." source={from.extras}>
        <Group>
          <SwitchRow icon="body-outline" label="Mobility warm-up" hint="One or two short drills at the start of each session" value={a.extras.mobility} onChange={extra('mobility')} />
          <SwitchRow icon="walk-outline" label="Cardio" hint="10–15 easy minutes at the end of up to three sessions a week" value={a.extras.cardio} onChange={extra('cardio')} />
          <SwitchRow icon="flash-outline" label="Conditioning finisher" hint="About 8 minutes of intervals once or twice a week" value={a.extras.conditioning} onChange={extra('conditioning')} />
        </Group>
      </Question>
      <Question title="Sets per exercise" topic="working_sets" hint="Auto sets them by experience and exercise." source={from.workingSets}>
        <Row gap={space.xs} wrap>
          <Chip label="Auto" selected={a.workingSets == null} onPress={() => set({ workingSets: null })} />
          {SET_CHOICES.map((s) => (
            <Chip key={s} label={String(s)} accessibilityLabel={`${s} sets`} selected={a.workingSets === s} onPress={() => set({ workingSets: s })} />
          ))}
        </Row>
      </Question>
      <Question title="Rep range" topic="rep_ranges" hint="Auto uses lower reps on big lifts and higher reps on small ones." source={from.repRange}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          <Chip label="Auto" selected={a.repRange == null} onPress={() => set({ repRange: null })} />
          {REP_CHOICES.map((r) => (
            <Chip key={r.join('-')} label={`${r[0]}–${r[1]}`} accessibilityLabel={`${r[0]} to ${r[1]} reps`} selected={a.repRange?.[0] === r[0] && a.repRange?.[1] === r[1]} onPress={() => set({ repRange: [r[0], r[1]] })} />
          ))}
        </View>
      </Question>
    </Stack>
  );
}
