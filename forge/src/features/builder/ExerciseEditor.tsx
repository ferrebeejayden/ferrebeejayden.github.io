/**
 * Everything about one exercise in a workout, in three tabs:
 *  - Sets: warm-up and working set counts and each set's own targets.
 *  - Targets: rep range, effort (RIR or RPE), rest, target weight for all working sets, weight
 *    method, tempo and progression — each showing whether it follows the workout default.
 *  - Setup: the gym machine and its saved setup, one side at a time, superset, notes and
 *    alternatives.
 * Swap, duplicate and remove sit at the top. Nothing here touches workout history.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  bulkEditSets,
  commonValue,
  convertEffort,
  effective,
  effortScale,
  isInherited,
  normalizeTempo,
  pastSetText,
  resetToDefault,
  restText,
  type BuilderDefaults,
  type InheritableField,
} from '@/core/training/builder';
import { getSlot } from '@/core/training/slots';
import { EQUIPMENT_LABELS, LOAD_TYPES, LOAD_TYPE_LABELS, type LoadType } from '@/core/types';
import { fromKg, toKg, trimNumber, type WeightUnit } from '@/core/units';
import { getExercises } from '@/db/repos/exercises';
import type { TemplateExercise } from '@/db/repos/templates';
import { InfoButton } from '@/ui/components';
import { NumberField, OptionList, Segmented, Sheet, Stepper, SwitchRow, TextField } from '@/ui/inputs';
import { ListRow } from '@/ui/layout';
import { Button, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { BlockTitle, SourceTag } from './bits';
import { machineById, machineSetup, type LastPerformance, type Machine } from './data';
import type { ExerciseInfo } from './hooks';
import { SetTable } from './SetTable';

type Tab = 'sets' | 'targets' | 'setup';

export interface ExerciseEditorProps {
  exercise: TemplateExercise | null;
  index: number;
  total: number;
  info: ExerciseInfo | undefined;
  defaults: BuilderDefaults | undefined;
  unit: WeightUnit;
  defaultRestSec: number;
  last: LastPerformance | null;
  machines: Machine[];
  nextName: string | null;
  onClose: () => void;
  onPatch: (p: Partial<TemplateExercise>) => void;
  onSwap: () => void;
  onReplace: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  onToggleSuperset: () => void;
  onAddAlternative: () => void;
}

export function ExerciseEditor(props: ExerciseEditorProps) {
  const { exercise: e, info, onClose } = props;
  const [tab, setTab] = useState<Tab>('sets');
  return (
    <Sheet visible={!!e} onClose={onClose} title={e ? (info?.name ?? e.name) : ''} maxHeight={0.94}>
      {e && <EditorBody key={e.id} {...props} exercise={e} tab={tab} setTab={setTab} />}
    </Sheet>
  );
}

function EditorBody({
  exercise: e,
  index,
  total,
  info,
  defaults,
  unit: u,
  defaultRestSec,
  last,
  machines,
  nextName,
  onPatch,
  onSwap,
  onReplace,
  onDuplicate,
  onRemove,
  onMove,
  onToggleSuperset,
  onAddAlternative,
  onClose,
  tab,
  setTab,
}: ExerciseEditorProps & { exercise: TemplateExercise; tab: Tab; setTab: (t: Tab) => void }) {
  const { c } = useTheme();
  const loadType: LoadType = e.loadType ?? info?.loadType ?? 'total';
  const slot = getSlot(e.slot);
  const machine = e.equipmentId ? (machines.find((m) => m.id === e.equipmentId) ?? machineById(e.equipmentId)) : null;
  const meta = [info ? EQUIPMENT_LABELS[info.equipment] : null, slot?.label, machine?.name].filter(Boolean).join(' · ');

  return (
    <Stack gap={space.md}>
      <Stack gap={space.xs}>
        {meta ? (
          <Text variant="small" tone="muted">
            {meta}
          </Text>
        ) : null}
        {last?.top && (
          <Row gap={6}>
            <Icon name="time-outline" size={14} color={c.textFaint} />
            <Text variant="small" tone="faint">
              Last: {pastSetText(last.top, u)} · {new Date(last.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
              {last.match === 'other_machine' ? ' · another machine' : last.match === 'other_gym' ? ' · another gym' : ''}
            </Text>
          </Row>
        )}
        <Row gap={space.xs} wrap style={{ marginTop: space.xs }}>
          {slot && <Button title="Swap" icon="swap-horizontal" size="sm" variant="tonal" onPress={onSwap} accessibilityLabel={`Swap for another ${slot.label.toLowerCase()} exercise`} />}
          <Button title={slot ? 'Choose any' : 'Replace'} icon="search" size="sm" variant="secondary" onPress={onReplace} accessibilityLabel="Replace with any exercise" />
          <Button title="Duplicate" icon="copy-outline" size="sm" variant="secondary" onPress={onDuplicate} accessibilityLabel="Duplicate exercise" />
          <IconButton name="arrow-up" label="Move exercise up" onPress={() => onMove(-1)} disabled={index === 0} box={36} />
          <IconButton name="arrow-down" label="Move exercise down" onPress={() => onMove(1)} disabled={index === total - 1} box={36} />
        </Row>
      </Stack>

      <Segmented
        accessibilityLabel="Exercise settings"
        options={[
          { value: 'sets', label: 'Sets' },
          { value: 'targets', label: 'Targets' },
          { value: 'setup', label: 'Setup' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'sets' && <SetTable exercise={e} defaults={defaults} unit={u} loadType={loadType} last={last} onSets={(sets) => onPatch({ sets })} />}

      {tab === 'targets' && <TargetsTab e={e} info={info} defaults={defaults} u={u} defaultRestSec={defaultRestSec} loadType={loadType} onPatch={onPatch} />}

      {tab === 'setup' && (
        <SetupTab
          e={e}
          machine={machine}
          machines={machines}
          index={index}
          total={total}
          nextName={nextName}
          onPatch={onPatch}
          onToggleSuperset={onToggleSuperset}
          onAddAlternative={onAddAlternative}
          onRemove={onRemove}
          onClose={onClose}
        />
      )}

      <Row gap={space.xs} justify="center">
        <Icon name="information-circle-outline" size={14} color={c.textFaint} />
        <Text variant="caption" tone="faint">
          Changes apply to future workouts only.
        </Text>
      </Row>
    </Stack>
  );
}

function TargetsTab({
  e,
  info,
  defaults: d,
  u,
  defaultRestSec,
  loadType,
  onPatch,
}: {
  e: TemplateExercise;
  info: ExerciseInfo | undefined;
  defaults: BuilderDefaults | undefined;
  u: WeightUnit;
  defaultRestSec: number;
  loadType: LoadType;
  onPatch: (p: Partial<TemplateExercise>) => void;
}) {
  const scale = effortScale(e);
  const tag = (field: InheritableField, label: string) => <SourceTag label={label} hasDefault={d?.[field] != null} inherited={isInherited(e, d, field)} onReset={() => onPatch(resetToDefault(e, d, field))} />;
  const repMin = effective(e, d, 'repMin', info?.compound ? 6 : 10)!;
  const repMax = effective(e, d, 'repMax', info?.compound ? 10 : 15)!;
  const rir = effective(e, d, 'targetRir');
  const rest = effective(e, d, 'restSec');
  const common = commonValue(e.sets, 'targetWeightKg');
  const [tempoText, setTempoText] = useState(e.tempo ?? '');
  const tempoOk = !tempoText.trim() || normalizeTempo(tempoText) != null;
  return (
    <Stack gap={space.lg}>
      <Stack gap={space.xs}>
        <BlockTitle title="Rep range">
          <Row gap={space.xs}>
            {tag('repMin', 'Rep range')}
            <InfoButton topic="rep_ranges" />
          </Row>
        </BlockTitle>
        <Row gap={space.md}>
          <Stack gap={4} style={{ flex: 1, alignItems: 'center' }}>
            <Text variant="caption" tone="muted">
              Min reps
            </Text>
            <Stepper label="Min reps" value={repMin} min={1} max={100} onChange={(v) => onPatch({ repMin: v, repMax: Math.max(v, repMax) })} />
          </Stack>
          <Stack gap={4} style={{ flex: 1, alignItems: 'center' }}>
            <Text variant="caption" tone="muted">
              Max reps
            </Text>
            <Stepper label="Max reps" value={repMax} min={1} max={100} onChange={(v) => onPatch({ repMax: v, repMin: Math.min(v, repMin) })} />
          </Stack>
        </Row>
      </Stack>

      <Stack gap={space.xs}>
        <BlockTitle title="Effort">
          <Row gap={space.xs}>
            {scale === 'rir' && tag('targetRir', 'Effort')}
            <InfoButton topic="rir" />
          </Row>
        </BlockTitle>
        <Segmented
          size="sm"
          accessibilityLabel="Effort scale"
          options={[
            { value: 'rir', label: 'RIR (reps in reserve)' },
            { value: 'rpe', label: 'RPE' },
          ]}
          value={scale}
          onChange={(v) => onPatch(convertEffort({ ...e, targetRir: v === 'rpe' ? (rir ?? null) : e.targetRir }, v))}
        />
        {scale === 'rir' ? (
          <Stepper showLabel label="Target RIR" hint="How many more good reps you could do" value={rir ?? 2} min={0} max={5} step={0.5} onChange={(v) => onPatch({ targetRir: v })} />
        ) : (
          <Stepper showLabel label="Target RPE" hint="10 = no more reps possible" value={e.targetRpe ?? 8} min={5} max={10} step={0.5} onChange={(v) => onPatch({ targetRpe: v, targetRir: null })} />
        )}
      </Stack>

      <Stack gap={space.xs}>
        <BlockTitle title="Rest between sets">
          <Row gap={space.xs}>
            {tag('restSec', 'Rest')}
            <InfoButton topic="rest" />
          </Row>
        </BlockTitle>
        <Stepper
          showLabel
          label="Rest"
          hint={rest == null ? `Your default (${restText(defaultRestSec)}), adjusted for the exercise` : isInherited(e, d, 'restSec') ? 'Workout default' : 'After each working set'}
          value={rest ?? defaultRestSec}
          min={0}
          max={900}
          step={15}
          onChange={(v) => onPatch({ restSec: v })}
          format={restText}
        />
      </Stack>

      {loadType !== 'none' && (
        <Stack gap={space.xs}>
          <BlockTitle title="Target weight for all working sets" />
          <NumberField
            value={common == null ? null : Number(trimNumber(fromKg(common, u), 2))}
            onChangeValue={(v) => onPatch({ sets: bulkEditSets(e.sets, 'working', { weightKg: v == null || v < 0 ? null : toKg(v, u) }) })}
            decimals={2}
            suffix={`${u}${loadType === 'per_side' ? ' per side' : loadType === 'per_dumbbell' ? ' per dumbbell' : ''}`}
            placeholder={common === undefined ? 'Mixed' : 'Auto'}
            accessibilityLabel={`Target weight for all working sets, ${u}`}
            hint={common === undefined ? 'Working sets have different weights. Typing here sets them all.' : 'Auto: Forge suggests a weight from your last session.'}
          />
        </Stack>
      )}

      <Stack gap={space.xs}>
        <BlockTitle title="Weight method">
          <InfoButton topic="builder_weight_method" />
        </BlockTitle>
        <Row gap={space.xs} wrap>
          {LOAD_TYPES.map((lt) => (
            <Chip
              key={lt}
              label={`${LOAD_TYPE_LABELS[lt]}${info?.loadType === lt ? ' (usual)' : ''}`}
              selected={loadType === lt}
              onPress={() => onPatch({ loadType: lt === info?.loadType ? null : lt })}
            />
          ))}
        </Row>
      </Stack>

      <Stack gap={space.xs}>
        <BlockTitle title="Tempo">
          <InfoButton topic="builder_tempo" />
        </BlockTitle>
        <TextField
          value={tempoText}
          onChangeText={(t) => {
            setTempoText(t);
            const n = normalizeTempo(t);
            if (!t.trim()) onPatch({ tempo: null });
            else if (n) onPatch({ tempo: n });
          }}
          onBlur={() => setTempoText(e.tempo ?? '')}
          placeholder="e.g. 3-1-1-0"
          accessibilityLabel="Tempo"
          autoCapitalize="characters"
          error={tempoOk ? null : 'Use three or four numbers, e.g. 3-1-1-0 (X = fast)'}
          hint={tempoOk ? 'Lower · pause · lift · pause, in seconds. Optional.' : undefined}
        />
      </Stack>

      <Stack gap={space.xs}>
        <BlockTitle title="Progression">
          <InfoButton topic="overload" />
        </BlockTitle>
        <Segmented
          size="sm"
          accessibilityLabel="Progression"
          options={[
            { value: 'double', label: 'Double' },
            { value: 'linear', label: 'Linear' },
            { value: 'percentage', label: '% 1RM' },
            { value: 'manual', label: 'Manual' },
          ]}
          value={(e.progression as 'double') ?? 'double'}
          onChange={(v) => onPatch({ progression: v })}
        />
        <Text variant="caption" tone="muted">
          {e.progression === 'linear'
            ? 'Linear: add a little weight each session while you hit the target reps.'
            : e.progression === 'percentage'
              ? '% 1RM: targets follow a percentage of your estimated one-rep max.'
              : e.progression === 'manual'
                ? 'Manual: no suggestions; targets stay as you set them.'
                : 'Double: add reps within the range, then add weight when every working set reaches the top with good form. Suggestions are never forced.'}
        </Text>
      </Stack>
    </Stack>
  );
}

function SetupTab({
  e,
  machine,
  machines,
  index,
  total,
  nextName,
  onPatch,
  onToggleSuperset,
  onAddAlternative,
  onRemove,
  onClose,
}: {
  e: TemplateExercise;
  machine: Machine | null;
  machines: Machine[];
  index: number;
  total: number;
  nextName: string | null;
  onPatch: (p: Partial<TemplateExercise>) => void;
  onToggleSuperset: () => void;
  onAddAlternative: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { c } = useTheme();
  const setup = machine ? machineSetup(e.exerciseId, machine) : [];
  const altNames = getExercises(e.alternatives);
  return (
    <Stack gap={space.lg}>
      <Stack gap={space.sm}>
        <BlockTitle title="Machine" icon="hardware-chip-outline">
          <InfoButton topic="builder_machine" />
        </BlockTitle>
        {machines.length === 0 ? (
          <View style={{ backgroundColor: c.surface2, borderRadius: radius.lg, padding: space.md, gap: space.sm }}>
            <Text variant="small" tone="muted">
              Add your gym’s machines to keep loads and seat settings separate for each one.
            </Text>
            <Button
              title="Add machines"
              icon="add"
              size="sm"
              variant="secondary"
              onPress={() => {
                onClose();
                router.push('/gyms');
              }}
            />
          </View>
        ) : (
          <View style={{ gap: space.xs }}>
            <OptionList
              options={[
                { value: '', label: 'No specific machine', hint: 'Any equipment' },
                ...machines.map((m) => ({ value: m.id, label: m.name, hint: [m.gymName, [m.brand, m.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || undefined })),
              ]}
              value={e.equipmentId ?? ''}
              onChange={(v) => onPatch({ equipmentId: v || null })}
            />
            {e.equipmentId && !machine && (
              <Text variant="small" tone="warning">
                The machine saved here was deleted. Choose another one or none.
              </Text>
            )}
          </View>
        )}
        {machine && (
          <View style={{ backgroundColor: c.surface2, borderRadius: radius.lg, padding: space.md, gap: 6 }}>
            <Text variant="smallStrong">Setup on {machine.name}</Text>
            {setup.length ? (
              setup.map((s) => (
                <Row key={s.label} justify="space-between">
                  <Text variant="small" tone="muted">
                    {s.label}
                  </Text>
                  <Text variant="smallStrong">{s.value}</Text>
                </Row>
              ))
            ) : (
              <Text variant="small" tone="muted">
                No saved setup yet. Seat and pad positions you enter during a workout on this machine are shown here.
              </Text>
            )}
            {machine.increment_kg != null && (
              <Text variant="caption" tone="faint">
                Machine increments are set on the gym page.
              </Text>
            )}
          </View>
        )}
      </Stack>

      <View style={{ marginHorizontal: -space.lg }}>
        <SwitchRow label="One side at a time" hint="Unilateral: plan and log each side" value={!!e.unilateral} onChange={(v) => onPatch({ unilateral: v })} icon="git-compare-outline" />
        {(index < total - 1 || e.supersetGroup != null) && (
          <ListRow
            icon="link"
            title={e.supersetGroup != null ? 'Remove from superset' : 'Superset with next exercise'}
            subtitle={e.supersetGroup == null && nextName ? `With ${nextName}. Rest is taken once per round.` : undefined}
            onPress={onToggleSuperset}
          />
        )}
      </View>

      <TextField label="Notes" value={e.notes ?? ''} onChangeText={(v) => onPatch({ notes: v || null })} multiline placeholder="Cues, grip, set-up reminders" />

      <Stack gap={space.sm}>
        <BlockTitle title="Alternatives">
          <Button title="Add" icon="add" size="sm" variant="ghost" onPress={onAddAlternative} accessibilityLabel="Add an alternative exercise" />
        </BlockTitle>
        {e.alternatives.length === 0 ? (
          <Text variant="small" tone="muted">
            Exercises to use when this one is busy or unavailable.
          </Text>
        ) : (
          <Row gap={space.xs} wrap>
            {e.alternatives.map((id) => (
              <View key={id} style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 12, borderRadius: radius.pill, backgroundColor: c.surface2, borderWidth: 1, borderColor: c.border }}>
                <Text variant="small">{altNames.get(id)?.name ?? 'Unknown exercise'}</Text>
                <IconButton name="close" size={16} box={32} label={`Remove ${altNames.get(id)?.name ?? 'alternative'}`} onPress={() => onPatch({ alternatives: e.alternatives.filter((a) => a !== id) })} />
              </View>
            ))}
          </Row>
        )}
      </Stack>

      <View style={{ marginHorizontal: -space.lg }}>
        <ListRow icon="trash-outline" title="Remove from workout" destructive onPress={onRemove} />
      </View>
    </Stack>
  );
}
