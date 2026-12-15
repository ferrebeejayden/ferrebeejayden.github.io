/**
 * Sets, reps, effort, rests and warm-ups: every field starts on Auto (by goal and experience) and
 * only what the user picks is fixed. Shared by the plan builder's style step and Settings ›
 * Training preferences, so both save the same thing (`TrainingPrefs.workingSets` and
 * `TrainingPrefs.prescription`).
 */
import type { ExplanationKey } from '@/core/explanations';
import type { PlanLevel } from '@/core/training/planTypes';
import type { PrescriptionPrefs, VolumeStyle, WarmupPref } from '@/core/types';
import { TitleWithInfo } from '@/ui/components';
import { Segmented, SwitchRow } from '@/ui/inputs';
import { Group } from '@/ui/layout';
import { Button, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { COMPOUND_REP_CHOICES, COMPOUND_REST_CHOICES, hasPrescription, ISOLATION_REP_CHOICES, ISOLATION_REST_CHOICES, RIR_CHOICES, SET_CHOICES, TWO_HARD_SETS } from './answers';

export interface PrescriptionValue {
  /** Working sets per exercise; null = automatic. */
  workingSets: number | null;
  prescription: PrescriptionPrefs;
  /** The 1.4 "usual rep range", shown until compound reps are chosen (which replace it). */
  legacyReps: [number, number] | null;
}

const WARMUP_OPTIONS: { value: WarmupPref; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'compounds', label: 'Every compound' },
  { value: 'none', label: 'None' },
];
const WARMUP_HINTS: Record<WarmupPref, string> = {
  auto: 'One or two lighter sets before the first heavy lift of each session.',
  compounds: 'One lighter set before every loaded press, row, squat and hinge as well.',
  none: 'No planned warm-up sets: warm up your own way.',
};

const restLabel = (sec: number) => (sec < 60 ? `${sec} s` : sec % 60 === 30 ? `${Math.floor(sec / 60)}½ min` : `${sec / 60} min`);
const restSpoken = (sec: number) => (sec < 60 ? `${sec} seconds` : sec % 60 === 30 ? `${Math.floor(sec / 60)} and a half minutes` : `${sec / 60} minute${sec === 60 ? '' : 's'}`);
const same = (a: readonly number[] | undefined | null, b: readonly number[]) => !!a && a[0] === b[0] && a[1] === b[1];

/** A titled row of chips with "Auto" first. */
function ChoiceRow<T>({
  title,
  topic,
  hint,
  choices,
  value,
  label,
  spoken,
  isSelected,
  onChange,
}: {
  title: string;
  topic?: ExplanationKey;
  hint?: string | null;
  choices: readonly T[];
  value: T | null | undefined;
  label: (v: T) => string;
  spoken: (v: T) => string;
  isSelected?: (v: T) => boolean;
  onChange: (v: T | null) => void;
}) {
  return (
    <Stack gap={space.xs}>
      <TitleWithInfo title={title} topic={topic} variant="bodyStrong" />
      <Row gap={space.xs} wrap>
        <Chip label="Auto" accessibilityLabel={`${title}: automatic`} selected={value == null} onPress={() => onChange(null)} />
        {choices.map((v) => (
          <Chip key={label(v)} label={label(v)} accessibilityLabel={`${title}: ${spoken(v)}`} selected={value != null && (isSelected ? isSelected(v) : v === value)} onPress={() => onChange(v)} />
        ))}
      </Row>
      {hint ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </Stack>
  );
}

export function PrescriptionFields({ value, onChange, level, volumeStyle }: { value: PrescriptionValue; onChange: (v: PrescriptionValue) => void; level?: PlanLevel; volumeStyle?: VolumeStyle }) {
  const p = value.prescription;
  const patch = (x: Partial<PrescriptionPrefs>) => {
    const next: PrescriptionPrefs = { ...p, ...x };
    for (const k of Object.keys(next) as (keyof PrescriptionPrefs)[]) if (next[k] == null || next[k] === false || next[k] === 'auto') delete next[k];
    onChange({ ...value, prescription: next, legacyReps: 'compoundReps' in x ? null : value.legacyReps });
  };
  const beginner = level === 'beginner';
  const floor = beginner ? 2 : 1;
  const anything = value.workingSets != null || hasPrescription(p);
  const setChoices: number[] = [...SET_CHOICES];
  // Older settings allowed 1 or 6 sets: still shown when chosen.
  if (value.workingSets != null && !setChoices.includes(value.workingSets)) setChoices.push(value.workingSets);
  setChoices.sort((x, y) => x - y);
  const autoEffort =
    volumeStyle === 'lvhe'
      ? 'Auto with low volume: 0–1 reps in reserve on machines and isolation, 1–2 on heavy free weights.'
      : beginner
        ? 'Auto for beginners: compounds 2–3 reps in reserve while you learn the lifts, isolation 1–2.'
        : 'Auto: about 2 reps in reserve on big lifts and 1 on isolation work.';

  return (
    <Stack gap={space.lg}>
      <Text variant="small" tone="muted">
        Auto follows your goal and experience. Choose only what you want to set yourself; everything else stays automatic.
      </Text>
      <Row gap={space.xs} wrap>
        <Button
          title="Two hard sets per exercise"
          variant="secondary"
          size="sm"
          icon="flash-outline"
          accessibilityLabel="Fill in two hard sets per exercise: compounds 6 to 8 reps, isolation 8 to 15, about 1 rep in reserve, the last set a rep closer, longer rests"
          onPress={() => onChange({ workingSets: TWO_HARD_SETS.workingSets, prescription: { ...TWO_HARD_SETS.prescription }, legacyReps: null })}
        />
        {anything && <Button title="All automatic" variant="ghost" size="sm" icon="refresh-outline" onPress={() => onChange({ workingSets: null, prescription: {}, legacyReps: null })} />}
      </Row>

      <ChoiceRow
        title="Working sets per exercise"
        topic="working_sets"
        hint={value.workingSets == null ? 'Auto: 2–4 by experience and exercise, fewer on low volume.' : 'Sessions keep this number and hold fewer exercises if time or the weekly budget runs short.'}
        choices={setChoices}
        value={value.workingSets}
        label={String}
        spoken={(n) => `${n} set${n === 1 ? '' : 's'}`}
        onChange={(n) => onChange({ ...value, workingSets: n })}
      />

      <ChoiceRow
        title="Compound reps"
        topic="rep_ranges"
        hint={!p.compoundReps && value.legacyReps ? `Your earlier rep range (${value.legacyReps[0]}–${value.legacyReps[1]}) still applies to secondary lifts until you choose here.` : 'Presses, rows, squats and hinges.'}
        choices={COMPOUND_REP_CHOICES}
        value={p.compoundReps}
        label={(r) => `${r[0]}–${r[1]}`}
        spoken={(r) => `${r[0]} to ${r[1]} reps`}
        isSelected={(r) => same(p.compoundReps, r)}
        onChange={(r) => patch({ compoundReps: r ? [r[0], r[1]] : undefined })}
      />
      <ChoiceRow
        title="Isolation reps"
        topic="rep_ranges"
        hint="Raises, curls, extensions and flyes."
        choices={ISOLATION_REP_CHOICES}
        value={p.isolationReps}
        label={(r) => `${r[0]}–${r[1]}`}
        spoken={(r) => `${r[0]} to ${r[1]} reps`}
        isSelected={(r) => same(p.isolationReps, r)}
        onChange={(r) => patch({ isolationReps: r ? [r[0], r[1]] : undefined })}
      />

      <ChoiceRow
        title="Effort on compounds"
        topic="rir"
        hint={
          p.compoundRir != null && p.compoundRir < floor
            ? `Heavy free-weight compounds (squats, deadlifts, bench and dumbbell presses) stay at ${floor} or more in reserve, for safety. Machines and cables take ${p.compoundRir}.`
            : p.compoundRir == null
              ? autoEffort
              : 'Reps in reserve: how many more good reps you could do at the end of each set.'
        }
        choices={RIR_CHOICES}
        value={p.compoundRir}
        label={(n) => `${n} RIR`}
        spoken={(n) => `${n} reps in reserve`}
        onChange={(n) => patch({ compoundRir: n ?? undefined })}
      />
      <ChoiceRow
        title="Effort on isolation"
        topic="rir"
        hint={p.isolationRir === 0 ? '0 RIR: to failure, where the last rep you try does not go up. Safe on machines, cables and small lifts.' : null}
        choices={RIR_CHOICES}
        value={p.isolationRir}
        label={(n) => `${n} RIR`}
        spoken={(n) => `${n} reps in reserve`}
        onChange={(n) => patch({ isolationRir: n ?? undefined })}
      />
      <Group>
        <SwitchRow
          icon="trending-up-outline"
          label="Last set one rep closer to failure"
          hint={`For example 1 rep in reserve, then 0 on the last set; otherwise every set of an exercise has the same target. Never below the safety limit (${floor} in reserve on heavy free-weight compounds).`}
          value={!!p.lastSetHarder}
          onChange={(v) => patch({ lastSetHarder: v || undefined })}
        />
      </Group>

      <ChoiceRow
        title="Rest on compounds"
        topic="rest"
        hint={p.compoundRestSec == null ? 'Auto: 2–3 minutes, longer for heavy strength work.' : null}
        choices={COMPOUND_REST_CHOICES}
        value={p.compoundRestSec}
        label={restLabel}
        spoken={restSpoken}
        onChange={(n) => patch({ compoundRestSec: n ?? undefined })}
      />
      <ChoiceRow
        title="Rest on isolation"
        topic="rest"
        hint={p.isolationRestSec == null ? 'Auto: 1–1½ minutes.' : null}
        choices={ISOLATION_REST_CHOICES}
        value={p.isolationRestSec}
        label={restLabel}
        spoken={restSpoken}
        onChange={(n) => patch({ isolationRestSec: n ?? undefined })}
      />

      <Stack gap={space.xs}>
        <TitleWithInfo title="Warm-up sets" topic="warmups" variant="bodyStrong" />
        <Segmented options={WARMUP_OPTIONS} value={p.warmups ?? 'auto'} onChange={(v) => patch({ warmups: v === 'auto' ? undefined : v })} accessibilityLabel="Warm-up sets" />
        <Text variant="caption" tone="muted">
          {WARMUP_HINTS[p.warmups ?? 'auto']}
        </Text>
      </Stack>

      <Stack gap={space.xs}>
        <TitleWithInfo title="How you progress" topic="overload" variant="bodyStrong" />
        <Text variant="caption" tone="muted">
          Add reps until every working set reaches the top of its range at your chosen effort, then add a little weight and start again from the bottom.
        </Text>
      </Stack>
    </Stack>
  );
}
