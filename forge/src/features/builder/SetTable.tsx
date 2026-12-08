/**
 * Per-set targets for one exercise: warm-up and working set counts, then one row per set with
 * its own weight, reps (exact or a range) and effort. Empty boxes follow the exercise (shown as
 * placeholders). The previous session sits under each row in muted text, so targets and history
 * are never confused. Copy set, apply to all working sets and bulk edit make "two working sets
 * of 70 × 6–8" a few taps.
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import {
  applySetToWorking,
  blankSet,
  bulkEditSets,
  commonValue,
  copySetAfter,
  countInherited,
  effectiveEffort,
  effectiveReps,
  effortScale,
  moveTo,
  pastSetText,
  setLabel,
  setTags,
  setWarmupCount,
  setWorkingSetCount,
  warmupCount,
  workingCount,
  type BuilderDefaults,
  type EffortScale,
  type RepTarget,
  type SetSelection,
} from '@/core/training/builder';
import { alignPrevious } from '@/core/training/previous';
import { LOAD_TYPE_LABELS, SET_TYPE_LABELS, type LoadType, type SetType } from '@/core/types';
import { fromKg, toKg, trimNumber, type WeightUnit } from '@/core/units';
import type { TemplateExercise, TemplateSet } from '@/db/repos/templates';
import { InfoButton } from '@/ui/components';
import { NumberField, Stepper } from '@/ui/inputs';
import { Button, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { BlockTitle, RepField } from './bits';
import type { LastPerformance } from './data';

/** Set types offered when planning (rest-pause and myo-reps are logged live, not planned). */
export const PLANNED_SET_TYPES: SetType[] = ['warmup', 'normal', 'drop', 'failure', 'amrap'];

const UNIT_SUFFIX: Partial<Record<LoadType, string>> = { per_side: '/side', per_dumbbell: '/DB', bodyweight_added: 'added', assisted: 'assist' };

export function weightHeader(loadType: LoadType, u: WeightUnit): string {
  if (loadType === 'none') return 'Weight';
  return `${u}${UNIT_SUFFIX[loadType] ? ` ${UNIT_SUFFIX[loadType]}` : ''}`;
}

const kgToField = (kg: number | null | undefined, u: WeightUnit) => (kg == null ? null : Number(trimNumber(fromKg(kg, u), 2)));
const fieldToKg = (v: number | null, u: WeightUnit) => (v == null || v < 0 ? null : toKg(v, u));

export function SetTable({
  exercise: e,
  defaults,
  unit: u,
  loadType,
  last,
  onSets,
}: {
  exercise: TemplateExercise;
  defaults: BuilderDefaults | undefined;
  unit: WeightUnit;
  loadType: LoadType;
  last: LastPerformance | null;
  onSets: (sets: TemplateSet[]) => void;
}) {
  const { c } = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  const [bulk, setBulk] = useState(false);
  const scale = effortScale(e);
  const tags = setTags(e.sets);
  const prev = last ? alignPrevious(e.sets, last.sets) : [];
  const hasWeight = loadType !== 'none';
  const work = workingCount(e.sets);
  const warm = warmupCount(e.sets);
  const exRange = effectiveReps({ ...blankSet(), setType: 'normal' }, e, defaults).text;

  return (
    <Stack gap={space.md}>
      <View style={{ gap: space.xs }}>
        <Stepper
          showLabel
          label="Working sets"
          hint={countInherited(e, defaults, 'working') ? 'Workout default' : 'Hard sets that count toward volume'}
          value={work}
          min={0}
          max={12}
          onChange={(n) => onSets(setWorkingSetCount(e.sets, n))}
        />
        <Stepper
          showLabel
          label="Warm-up sets"
          hint={countInherited(e, defaults, 'warmup') ? 'Workout default' : 'Lighter sets first; not counted as volume'}
          value={warm}
          min={0}
          max={6}
          onChange={(n) => onSets(setWarmupCount(e.sets, n))}
        />
      </View>

      <Stack gap={space.xs}>
        <BlockTitle title="Targets per set">
          <InfoButton topic="builder_set_targets" />
        </BlockTitle>
        {e.sets.length > 0 && (
          <Row gap={6} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text variant="caption" tone="faint" style={{ width: 44, textAlign: 'center' }}>
              Set
            </Text>
            {hasWeight && (
              <Text variant="caption" tone="faint" style={{ flex: 1.2 }} numberOfLines={1}>
                {weightHeader(loadType, u)}
              </Text>
            )}
            <Text variant="caption" tone="faint" style={{ flex: 1 }}>
              Reps
            </Text>
            <Text variant="caption" tone="faint" style={{ width: 72 }}>
              {scale === 'rpe' ? 'RPE' : 'RIR'}
            </Text>
            <View style={{ width: 40 }} />
          </Row>
        )}
        {e.sets.map((s, k) => {
          const isOpen = open === s.id;
          const label = setLabel(e.sets, k);
          const reps = effectiveReps(s, e, defaults);
          const eff = effectiveEffort(s, e, defaults);
          const own = scale === 'rpe' ? s.targetRpe : s.targetRir;
          const p = prev[k];
          const tone = s.setType === 'normal' ? 'default' : 'accent';
          return (
            <View key={s.id} style={{ gap: 4 }}>
              <Row gap={6}>
                <Pressable
                  onPress={() => setOpen(isOpen ? null : s.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${label}. Set type and options`}
                  aria-expanded={isOpen}
                  style={({ pressed }) => ({
                    width: 44,
                    height: 44,
                    borderRadius: radius.md,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: s.setType === 'normal' ? c.surface2 : c.accentDim,
                    borderWidth: isOpen ? 1.5 : 0,
                    borderColor: c.accent,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Text variant="smallStrong" tone={tone}>
                    {tags[k]}
                  </Text>
                </Pressable>
                {hasWeight && (
                  <NumberField
                    containerStyle={{ flex: 1.2 }}
                    value={kgToField(s.targetWeightKg, u)}
                    onChangeValue={(v) => onSets(e.sets.map((x) => (x.id === s.id ? { ...x, targetWeightKg: fieldToKg(v, u) } : x)))}
                    decimals={2}
                    placeholder="Auto"
                    accessibilityLabel={`${label} target weight, ${u} ${LOAD_TYPE_LABELS[loadType].toLowerCase()}`}
                  />
                )}
                <RepField
                  containerStyle={{ flex: 1, minWidth: 44 }}
                  value={s}
                  onChangeReps={(r) => onSets(e.sets.map((x) => (x.id === s.id ? { ...x, ...r } : x)))}
                  placeholder={reps.inherited ? reps.text || (s.setType === 'warmup' ? '—' : 'reps') : ''}
                  accessibilityLabel={`${label} target reps${reps.inherited && reps.text ? `, follows exercise ${reps.text}` : ''}`}
                />
                <NumberField
                  containerStyle={{ width: 72 }}
                  value={own ?? null}
                  onChangeValue={(v) => {
                    const val = v == null ? null : Math.max(0, Math.min(10, Math.round(v * 2) / 2));
                    onSets(e.sets.map((x) => (x.id === s.id ? (scale === 'rpe' ? { ...x, targetRpe: val, targetRir: null } : { ...x, targetRir: val, targetRpe: null }) : x)));
                  }}
                  decimals={1}
                  placeholder={eff?.inherited ? trimNumber(eff.value, 1) : '—'}
                  accessibilityLabel={`${label} target ${scale === 'rpe' ? 'RPE' : 'reps in reserve'}`}
                />
                <IconButton name={isOpen ? 'chevron-up' : 'ellipsis-horizontal'} label={isOpen ? `Close ${label} options` : `${label} options`} onPress={() => setOpen(isOpen ? null : s.id)} size={20} box={40} />
              </Row>
              {p && (
                <Row gap={4} style={{ paddingLeft: 50 }}>
                  <Icon name="time-outline" size={12} color={c.textFaint} />
                  <Text variant="caption" tone="faint">
                    Last: {pastSetText(p, u)}
                    {p.rir != null ? ` · ${trimNumber(p.rir, 1)} RIR` : ''}
                  </Text>
                </Row>
              )}
              {isOpen && (
                <View style={{ backgroundColor: c.surface2, borderRadius: radius.lg, padding: space.sm, gap: space.sm }}>
                  <Row gap={space.xs} wrap accessibilityRole="radiogroup" accessibilityLabel={`${label} type`}>
                    {PLANNED_SET_TYPES.map((st) => (
                      <Chip key={st} label={SET_TYPE_LABELS[st].long} selected={s.setType === st} onPress={() => onSets(normalizeOrder(e.sets.map((x) => (x.id === s.id ? { ...x, setType: st } : x))))} />
                    ))}
                  </Row>
                  <Row gap={space.xs} wrap>
                    <Button title="Copy set" icon="copy-outline" size="sm" variant="secondary" onPress={() => onSets(copySetAfter(e.sets, s.id))} accessibilityLabel={`Copy ${label}`} />
                    {s.setType !== 'warmup' && work > 1 && (
                      <Button
                        title="Apply to all working sets"
                        icon="duplicate-outline"
                        size="sm"
                        variant="secondary"
                        onPress={() => onSets(applySetToWorking(e.sets, s.id))}
                        accessibilityLabel={`Apply ${label} targets to all working sets`}
                      />
                    )}
                    <Button title="Up" icon="arrow-up" size="sm" variant="ghost" disabled={k === 0} onPress={() => onSets(moveTo(e.sets, k, k - 1))} accessibilityLabel={`Move ${label} up`} />
                    <Button title="Down" icon="arrow-down" size="sm" variant="ghost" disabled={k === e.sets.length - 1} onPress={() => onSets(moveTo(e.sets, k, k + 1))} accessibilityLabel={`Move ${label} down`} />
                    <Button
                      title="Remove"
                      icon="trash-outline"
                      size="sm"
                      variant="ghost"
                      onPress={() => {
                        onSets(e.sets.filter((x) => x.id !== s.id));
                        setOpen(null);
                      }}
                      accessibilityLabel={`Remove ${label}`}
                    />
                  </Row>
                </View>
              )}
            </View>
          );
        })}
        {e.sets.length === 0 && (
          <Text variant="small" tone="muted">
            No sets yet. Add working sets above.
          </Text>
        )}
        <Row gap={space.sm} wrap style={{ marginTop: space.xs }}>
          <Button title="Add set" icon="add" size="sm" variant="secondary" onPress={() => onSets(setWorkingSetCount(e.sets, work + 1))} />
          <Button
            title="Add drop set"
            icon="trending-down-outline"
            size="sm"
            variant="ghost"
            onPress={() => {
              const lastWork = [...e.sets].reverse().find((x) => x.setType !== 'warmup');
              onSets([...e.sets, { ...blankSet<TemplateSet>('drop'), targetReps: null, repMin: lastWork?.repMin ?? null, repMax: lastWork?.repMax ?? null }]);
            }}
          />
          <Button title={bulk ? 'Close bulk edit' : 'Bulk edit'} icon="options-outline" size="sm" variant="ghost" onPress={() => setBulk((b) => !b)} aria-expanded={bulk} />
        </Row>
        {exRange ? (
          <Text variant="caption" tone="faint">
            Empty boxes follow the exercise: {exRange} reps
            {scale === 'rpe'
              ? e.targetRpe != null
                ? ` at RPE ${trimNumber(e.targetRpe, 1)}`
                : ''
              : effectiveEffort(blankSet(), e, defaults)
                ? ` at ${trimNumber(effectiveEffort(blankSet(), e, defaults)!.value, 1)} RIR`
                : ''}
            . Type 6-8 (or 6.8) for a range. Auto weight comes from your last session.
          </Text>
        ) : null}
      </Stack>

      {bulk && <BulkEdit exercise={e} unit={u} loadType={loadType} scale={scale} onApply={(sets) => onSets(sets)} />}
    </Stack>
  );
}

/** Warm-ups stay first after a set changes type. */
function normalizeOrder(sets: TemplateSet[]): TemplateSet[] {
  return [...sets.filter((s) => s.setType === 'warmup'), ...sets.filter((s) => s.setType !== 'warmup')];
}

/** Set the same targets on several sets at once ("all working sets: 70 lb × 6–8 at 1 RIR"). */
function BulkEdit({ exercise: e, unit: u, loadType, scale, onApply }: { exercise: TemplateExercise; unit: WeightUnit; loadType: LoadType; scale: EffortScale; onApply: (sets: TemplateSet[]) => void }) {
  const { c } = useTheme();
  const [sel, setSel] = useState<SetSelection>('working');
  const ids = Array.isArray(sel) ? (sel as readonly string[]) : null;
  const tags = setTags(e.sets);
  const [weight, setWeight] = useState<number | null>(() => kgToField(commonValue(e.sets, 'targetWeightKg') ?? null, u));
  const [reps, setReps] = useState<RepTarget>({ targetReps: null, repMin: null, repMax: null });
  const [repsTouched, setRepsTouched] = useState(false);
  const [effort, setEffort] = useState<number | null>(null);
  const toggle = (id: string) => {
    const cur = ids ?? [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    setSel(next.length ? next : 'working');
  };
  const count = sel === 'working' ? workingCount(e.sets) : sel === 'warmup' ? warmupCount(e.sets) : sel === 'all' ? e.sets.length : (ids?.length ?? 0);
  return (
    <View style={{ backgroundColor: c.surface2, borderRadius: radius.lg, padding: space.md, gap: space.md, borderWidth: 1, borderColor: c.border }}>
      <BlockTitle title="Bulk edit" icon="options-outline" />
      <Row gap={space.xs} wrap>
        <Chip label="All working sets" selected={sel === 'working'} onPress={() => setSel('working')} />
        {warmupCount(e.sets) > 0 && <Chip label="Warm-ups" selected={sel === 'warmup'} onPress={() => setSel('warmup')} />}
        {e.sets.map((s, k) => (
          <Chip key={s.id} label={tags[k]!} selected={!!ids?.includes(s.id)} onPress={() => toggle(s.id)} accessibilityLabel={`Select ${setLabel(e.sets, k)}`} />
        ))}
      </Row>
      <Row gap={space.sm} align="flex-start">
        {loadType !== 'none' && <NumberField containerStyle={{ flex: 1.2 }} label={`Weight (${weightHeader(loadType, u)})`} value={weight} onChangeValue={setWeight} decimals={2} placeholder="Keep" />}
        <RepField
          containerStyle={{ flex: 1 }}
          label="Reps"
          value={reps}
          onChangeReps={(r) => {
            setReps(r);
            setRepsTouched(true);
          }}
          placeholder="Keep"
        />
        <NumberField containerStyle={{ width: 72 }} label={scale === 'rpe' ? 'RPE' : 'RIR'} value={effort} onChangeValue={setEffort} decimals={1} placeholder="Keep" />
      </Row>
      <Button
        title={`Apply to ${count} set${count === 1 ? '' : 's'}`}
        icon="checkmark"
        disabled={!count || (weight == null && !repsTouched && effort == null)}
        onPress={() =>
          onApply(
            bulkEditSets(e.sets, sel, {
              weightKg: weight == null ? undefined : fieldToKg(weight, u),
              reps: repsTouched ? reps : undefined,
              rir: scale === 'rir' && effort != null ? effort : undefined,
              rpe: scale === 'rpe' && effort != null ? effort : undefined,
            }),
          )
        }
      />
      <Text variant="caption" tone="faint">
        Boxes left as “Keep” don’t change. Clear a set’s own value in its row to follow the exercise again.
      </Text>
    </View>
  );
}
