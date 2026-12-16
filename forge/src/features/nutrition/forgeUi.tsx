/**
 * UI for the Forge estimate (1.6): the parts with their range, the method choice, the assumptions
 * editor and the "what you do now" editor. Planned training never appears here except as a
 * what-if (see editor.tsx `WhatIfList`).
 */
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { roundKcal, OCCUPATION_LABELS } from '@/core/nutrition/energy';
import {
  ASSUMPTION_BOUNDS,
  CARDIO_EFFORT_LABELS,
  CARDIO_EFFORTS,
  DEFAULT_ASSUMPTIONS,
  SESSION_TYPE_LABELS,
  SESSION_TYPES,
  usesEffort,
  WIDEN_TEXT,
  type ActivitySession,
  type AssumptionOverrides,
  type CardioEffort,
  type CurrentActivity,
  type ForgeEstimate,
  type SessionType,
} from '@/core/nutrition/forgeEstimate';
import type { OccupationType } from '@/core/types';
import { InfoButton } from '@/ui/components';
import { NumberField, OptionList, Segmented, Stepper, SwitchRow } from '@/ui/inputs';
import { Button, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';

const k10 = (v: number) => roundKcal(v).toLocaleString('en-US');

// ───────────────────────── Breakdown ─────────────────────────

function Part({ label, hint, kcal, first, color }: { label: string; hint?: string; kcal: number; first?: boolean; color: string }) {
  return (
    <Row gap={space.sm} align="flex-start" style={{ minHeight: 36, paddingVertical: 2 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color, marginTop: 6 }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="small">{label}</Text>
        {hint ? (
          <Text variant="caption" tone="faint">
            {hint}
          </Text>
        ) : null}
      </View>
      <Text variant="smallStrong" tabular>
        {first ? k10(kcal) : `+${k10(kcal)}`}
      </Text>
    </Row>
  );
}

/** The Forge estimate's parts, its 80 % range and why the range is wide. */
export function ForgeBreakdown({ f, rangeLow, rangeHigh }: { f: ForgeEstimate; rangeLow?: number; rangeHigh?: number }) {
  const { c } = useTheme();
  const low = rangeLow ?? f.range.low;
  const high = rangeHigh ?? f.range.high;
  const sessions = f.sessions.filter((s) => s.perWeek > 0);
  return (
    <Stack gap={2}>
      <Part
        label={`Your day (${OCCUPATION_LABELS[f.occupation].label.toLowerCase()}${f.occupationAssumed ? ', assumed' : ''})`}
        hint={`Resting ${k10(f.rmr)} kcal (${f.rmrMethod === 'katch_mcardle' ? 'from lean mass' : 'Mifflin–St Jeor'}) × ${f.basePal.toFixed(2)}, without walking`}
        kcal={f.base}
        first
        color={c.textMuted}
      />
      <Part
        label={`Steps (${Math.round(f.stepsUsed).toLocaleString('en-US')} a day${f.stepsSource === 'device' ? ', from your device' : f.stepsSource === 'answer' ? '' : ', assumed'})`}
        hint={`Steps above ${f.stepBaseline.toLocaleString('en-US')} count; those below are inside your day`}
        kcal={f.steps}
        color={c.success}
      />
      {sessions.map((s, i) => (
        <Part
          key={`${s.type}-${i}`}
          label={`${SESSION_TYPE_LABELS[s.type].label} ${s.perWeek}× ${s.minutes} min${s.effort ? `, ${CARDIO_EFFORT_LABELS[s.effort].label.toLowerCase()}` : ''}`}
          hint={s.inSteps ? 'Already in your steps' : `≈ ${k10(s.perSession)} kcal a session, averaged over the week`}
          kcal={s.perDay}
          color={c.accent}
        />
      ))}
      {f.trainingUnknown && <Part label="Training" hint="Not known yet: counted as none" kcal={0} color={c.accent} />}
      <Row gap={space.sm} style={{ minHeight: 36 }}>
        <Text variant="smallStrong" style={{ flex: 1 }}>
          Maintenance
        </Text>
        <Text variant="smallStrong" tabular>{`≈ ${k10(f.tdee)} kcal`}</Text>
      </Row>
      <Text variant="small" tone="muted" tabular>{`Likely ${k10(low)}–${k10(high)} kcal (80% range) · ${f.pal.toFixed(2)} × resting`}</Text>
      {f.widenedBy.length > 0 && (
        <Text variant="caption" tone="faint">{`The range is wider because ${f.widenedBy.map((w) => WIDEN_TEXT[w]).join('; ')}.`}</Text>
      )}
      <Text variant="caption" tone="faint">
        Each part is counted once. Digestion is included; device “active calories” are not added on top.
      </Text>
    </Stack>
  );
}

/** Plausibility checks and notes from the estimate. */
export function ForgeWarnings({ f }: { f: ForgeEstimate }) {
  const { c } = useTheme();
  if (!f.warnings.length) return null;
  return (
    <Stack gap={space.xs}>
      {f.warnings.map((w) => (
        <Row key={w.code} gap={space.xs} align="flex-start">
          <Icon name={w.level === 'check' ? 'warning-outline' : 'information-circle-outline'} size={16} color={w.level === 'check' ? c.warning : c.info} />
          <Text variant="caption" tone={w.level === 'check' ? 'warning' : 'muted'} style={{ flex: 1 }}>
            {`${w.level === 'check' ? 'Check: ' : ''}${w.message}`}
          </Text>
        </Row>
      ))}
    </Stack>
  );
}

// ───────────────────────── Method choice ─────────────────────────

export type MethodChoiceValue = 'forge' | 'standard' | 'adjusted' | 'known' | 'custom';

export const METHOD_CHOICES: { value: MethodChoiceValue; label: string; hint: string }[] = [
  { value: 'forge', label: 'Forge estimate', hint: 'Your day, steps and each kind of training you do now. Recommended.' },
  { value: 'adjusted', label: 'Forge estimate, my assumptions', hint: 'The same parts with your own numbers (for example from a fitness watch).' },
  { value: 'standard', label: 'Classic multiplier', hint: 'Resting energy × one activity level. Approximate.' },
  { value: 'known', label: 'I know my maintenance', hint: 'From months of tracking, a coach or a metabolic test.' },
  { value: 'custom', label: 'Set calories myself', hint: 'Type your calorie target under Macros.' },
];

export function MethodChoice({ value, onChange, title = true }: { value: MethodChoiceValue; onChange: (v: MethodChoiceValue) => void; title?: boolean }) {
  return (
    <Stack gap={space.xs}>
      {title && (
        <Row gap={4}>
          <Text variant="smallStrong" style={{ flex: 1 }}>
            How to set maintenance
          </Text>
          <InfoButton topic="maintenance_method" size={16} />
        </Row>
      )}
      <OptionList options={METHOD_CHOICES} value={value} onChange={onChange} />
    </Stack>
  );
}

// ───────────────────────── Assumptions ─────────────────────────

/** Edit the defaults behind the Forge estimate. Values outside plausible bounds are ignored by the estimate. */
export function AssumptionsEditor({ occupation, value, onChange }: { occupation: OccupationType; value: AssumptionOverrides | null; onChange: (v: AssumptionOverrides | null) => void }) {
  const v = value ?? {};
  const set = (patch: AssumptionOverrides) => onChange({ ...v, ...patch });
  const range = (k: keyof typeof ASSUMPTION_BOUNDS) => `${ASSUMPTION_BOUNDS[k][0]}–${ASSUMPTION_BOUNDS[k][1]}`;
  return (
    <Stack gap={space.sm}>
      <Text variant="caption" tone="muted">
        Leave a field empty to use Forge’s default. These are assumptions, not measurements: change them only if you have a reason.
      </Text>
      <NumberField
        label="Base day (× resting)"
        hint={`Default ${DEFAULT_ASSUMPTIONS.basePal[occupation].toFixed(2)} for a ${OCCUPATION_LABELS[occupation].label.toLowerCase()} day, without walking. Allowed ${range('basePal')}.`}
        value={v.basePal ?? null}
        onChangeValue={(n) => set({ basePal: n })}
        decimals={2}
        keyboardType="decimal-pad"
      />
      <NumberField
        label="Steps already in your day"
        hint={`Default ${DEFAULT_ASSUMPTIONS.stepBaseline.toLocaleString('en-US')}. Allowed ${range('stepBaseline')}.`}
        value={v.stepBaseline ?? null}
        onChangeValue={(n) => set({ stepBaseline: n })}
        decimals={0}
        keyboardType="number-pad"
      />
      <NumberField
        label="Weight training intensity (MET)"
        hint={`Default: a range of ${DEFAULT_ASSUMPTIONS.resistanceMet.low}–${DEFAULT_ASSUMPTIONS.resistanceMet.high}. Allowed ${range('resistanceMet')}.`}
        value={v.resistanceMet ?? null}
        onChangeValue={(n) => set({ resistanceMet: n })}
        decimals={1}
        keyboardType="decimal-pad"
      />
      <NumberField
        label="Cardio scale"
        hint={`1 = Forge’s values; 0.9 = 10% less. Allowed ${range('cardioScale')}.`}
        value={v.cardioScale ?? null}
        onChangeValue={(n) => set({ cardioScale: n })}
        decimals={2}
        keyboardType="decimal-pad"
      />
      <Button title="Use Forge’s defaults" variant="ghost" size="sm" style={{ alignSelf: 'flex-start' }} onPress={() => onChange(null)} />
    </Stack>
  );
}

// ───────────────────────── What you do now ─────────────────────────

const newSession = (type: SessionType): ActivitySession => ({ type, perWeek: 2, minutes: type === 'resistance' ? 60 : 30, effort: usesEffort(type) ? 'moderate' : null });

/**
 * What the person does now, by session type. Effort is asked for cardio only. Planned training
 * belongs in the training plan, not here.
 */
export function CurrentActivityEditor({ value, onChange }: { value: CurrentActivity | null; onChange: (v: CurrentActivity) => void }) {
  const [adding, setAdding] = useState(false);
  const a: CurrentActivity = value ?? { sessions: [], stepsIncludeWorkouts: null, source: 'answer', updatedAt: null };
  const save = (sessions: ActivitySession[], patch: Partial<CurrentActivity> = {}) => onChange({ ...a, ...patch, sessions, source: 'answer', updatedAt: Date.now() });
  const edit = (i: number, patch: Partial<ActivitySession>) => save(a.sessions.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const hasWalkOrRun = a.sessions.some((s) => s.type === 'walk' || s.type === 'run');
  return (
    <Stack gap={space.sm}>
      <Text variant="caption" tone="muted">
        What you do now, in a typical week. A plan you haven’t started yet isn’t counted.
      </Text>
      {a.sessions.length === 0 && (
        <Text variant="small" tone="muted">
          {value ? 'No regular training right now.' : 'Not answered yet.'}
        </Text>
      )}
      {a.sessions.map((s, i) => (
        <Stack key={i} gap={space.xs} style={{ paddingVertical: space.xs }}>
          <Row gap={space.sm}>
            <Text variant="bodyStrong" style={{ flex: 1 }}>
              {SESSION_TYPE_LABELS[s.type].label}
            </Text>
            <IconButton name="trash-outline" label={`Remove ${SESSION_TYPE_LABELS[s.type].label}`} onPress={() => save(a.sessions.filter((_, j) => j !== i))} />
          </Row>
          <Row justify="space-between" gap={space.sm} wrap>
            <Text variant="small">Times a week</Text>
            <Stepper value={s.perWeek} step={1} min={1} max={14} label={`${SESSION_TYPE_LABELS[s.type].label} sessions a week`} onChange={(n) => edit(i, { perWeek: n })} />
          </Row>
          <Row justify="space-between" gap={space.sm} wrap>
            <Text variant="small">Minutes each</Text>
            <Stepper value={s.minutes} step={5} min={5} max={300} label={`${SESSION_TYPE_LABELS[s.type].label} minutes per session`} onChange={(n) => edit(i, { minutes: n })} />
          </Row>
          {usesEffort(s.type) && (
            <Segmented<CardioEffort>
              size="sm"
              accessibilityLabel={`${SESSION_TYPE_LABELS[s.type].label} effort`}
              value={s.effort ?? 'moderate'}
              onChange={(e) => edit(i, { effort: e })}
              options={CARDIO_EFFORTS.map((e) => ({ value: e, label: CARDIO_EFFORT_LABELS[e].label }))}
            />
          )}
        </Stack>
      ))}
      {adding ? (
        <Stack gap={space.xs}>
          <Text variant="smallStrong">Add a kind of training</Text>
          <Row gap={space.xs} wrap>
            {SESSION_TYPES.filter((t) => !a.sessions.some((s) => s.type === t)).map((t) => (
              <Chip
                key={t}
                label={SESSION_TYPE_LABELS[t].label}
                accessibilityLabel={`Add ${SESSION_TYPE_LABELS[t].label}: ${SESSION_TYPE_LABELS[t].hint}`}
                onPress={() => {
                  save([...a.sessions, newSession(t)]);
                  setAdding(false);
                }}
              />
            ))}
          </Row>
        </Stack>
      ) : (
        <Row gap={space.sm} wrap>
          <Button title="Add training" icon="add" variant="secondary" size="sm" onPress={() => setAdding(true)} />
          {!value || a.sessions.length > 0 ? <Button title="I don’t train now" variant="ghost" size="sm" onPress={() => save([])} /> : null}
        </Row>
      )}
      {hasWalkOrRun && (
        <SwitchRow
          label="My step count includes these walks and runs"
          hint="Then they’re counted once, through your steps"
          value={!!a.stepsIncludeWorkouts}
          onChange={(b) => save(a.sessions, { stepsIncludeWorkouts: b })}
        />
      )}
    </Stack>
  );
}

/** "4× a week" / "every other week" for a session count. */
export function perWeekText(n: number): string {
  if (n === 0.5) return 'every other week';
  const v = Number.isInteger(n) ? String(n) : n.toFixed(1);
  return `${v}× a week`;
}

/** One line per kind of training, e.g. "Weights · 4× a week · 60 min". */
export function activityLines(a: Pick<CurrentActivity, 'sessions'> | null): string[] {
  return (a?.sessions ?? []).map(
    (s) => `${SESSION_TYPE_LABELS[s.type].label} · ${perWeekText(s.perWeek)} · ${s.minutes} min${usesEffort(s.type) && s.effort ? ` · ${CARDIO_EFFORT_LABELS[s.effort].label.toLowerCase()}` : ''}`,
  );
}

/**
 * A card row that shows a short summary and opens an editor in place ("Edit" / "Done"). Keeps the
 * targets screen calm: the answers are visible, the controls only when wanted.
 */
export function SummaryEditCard({
  title,
  lines,
  empty,
  open,
  onToggle,
  editLabel = 'Edit',
  info,
  children,
}: {
  title: string;
  lines: string[];
  empty?: string;
  open: boolean;
  onToggle: () => void;
  editLabel?: string;
  info?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Stack gap={space.sm}>
      <Row gap={space.xs} align="flex-start">
        <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
          <Row gap={4}>
            <Text variant="bodyStrong">{title}</Text>
            {info}
          </Row>
          {!open &&
            (lines.length ? (
              lines.map((l) => (
                <Text key={l} variant="small" tone="muted">
                  {l}
                </Text>
              ))
            ) : empty ? (
              <Text variant="small" tone="muted">
                {empty}
              </Text>
            ) : null)}
        </Stack>
        <Button title={open ? 'Done' : editLabel} variant="ghost" size="sm" onPress={onToggle} accessibilityLabel={open ? `Done editing ${title.toLowerCase()}` : `${editLabel} ${title.toLowerCase()}`} />
      </Row>
      {open && children}
    </Stack>
  );
}

/** Expandable section header used on the targets screen. */
export function Disclosure({ title, open, onToggle }: { title: string; open: boolean; onToggle: () => void }) {
  return (
    <Pressable accessibilityRole="button" aria-expanded={open} accessibilityLabel={title} onPress={onToggle} style={{ minHeight: touch.min, justifyContent: 'center' }}>
      <Row gap={4}>
        <Text variant="smallStrong" tone="accent">
          {title}
        </Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={14} />
      </Row>
    </Pressable>
  );
}
