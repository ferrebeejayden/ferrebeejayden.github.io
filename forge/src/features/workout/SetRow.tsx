import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import type { LoadType, TrackingMetric } from '@/core/types';
import { parseDecimal, type DistanceUnit, type WeightUnit } from '@/core/units';
import type { DraftSet } from '@/core/workout';
import { haptic } from '@/services/haptics';
import { Icon, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { fieldsFor, formatTimeInput, parseTime, prevText, readDistance, readWeight, showDistance, showWeight, type Field } from './format';

export interface SetRowProps {
  set: DraftSet;
  label: string;
  previous: { weightKg: number | null; reps: number | null; durationSec?: number | null; distanceM?: number | null; rir?: number | null } | null;
  metric: TrackingMetric;
  loadType: LoadType;
  unit: WeightUnit;
  distUnit: DistanceUnit;
  showRir: boolean;
  onChange: (patch: Partial<DraftSet>) => void;
  onComplete: () => void;
  onLabelPress: () => void;
}

export const COL = { set: 40, prev: 1.35, field: 1, rir: 0.7, check: 44 };

export const SetRow = memo(function SetRow({ set, label, previous, metric, loadType, unit, distUnit, showRir, onChange, onComplete, onLabelPress }: SetRowProps) {
  const { c } = useTheme();
  const fields = fieldsFor(metric, loadType !== 'none');
  const done = set.completed;
  const tone = set.setType === 'warmup' ? c.warning : set.setType === 'drop' || set.setType === 'failure' ? c.danger : c.text;

  const copyPrevious = () => {
    if (!previous) return;
    haptic('selection');
    onChange({ weightKg: previous.weightKg, reps: previous.reps, durationSec: previous.durationSec ?? null, distanceM: previous.distanceM ?? null });
  };

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 46,
        paddingVertical: 3,
        borderRadius: radius.md,
        backgroundColor: done ? c.accentDim : 'transparent',
        gap: space.xs,
      }}
    >
      <Pressable onPress={onLabelPress} accessibilityRole="button" accessibilityLabel={`Set ${label} options`} hitSlop={6} style={{ width: COL.set, alignItems: 'center' }}>
        <View style={{ minWidth: 28, height: 26, borderRadius: radius.sm, backgroundColor: done ? 'transparent' : c.surface2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
          <Text variant="smallStrong" style={{ color: tone }} tabular>
            {label}
          </Text>
        </View>
      </Pressable>
      <Pressable onPress={copyPrevious} accessibilityRole="button" accessibilityLabel={`Previous ${prevText(previous, metric, unit, distUnit)}. Tap to copy`} style={{ flex: COL.prev }}>
        <Text variant="small" tone="muted" numberOfLines={1} tabular>
          {prevText(previous, metric, unit, distUnit)}
          {previous?.rir != null && metric === 'weight_reps' ? ` @${previous.rir}` : ''}
        </Text>
      </Pressable>
      {fields.map((f) => (
        <View key={f} style={{ flex: COL.field }}>
          <Cell field={f} set={set} unit={unit} distUnit={distUnit} done={done} onChange={onChange} loadType={loadType} />
        </View>
      ))}
      {showRir && (
        <View style={{ flex: COL.rir }}>
          <NumCell value={set.rir} placeholder="RIR" decimals={1} done={done} onChange={(v) => onChange({ rir: v == null ? null : Math.max(0, Math.min(10, v)) })} label="Reps in reserve" />
        </View>
      )}
      <Pressable
        onPress={onComplete}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={done ? 'Mark set incomplete' : 'Complete set'}
        style={{ width: COL.check, height: 38, borderRadius: radius.md, backgroundColor: done ? c.accent : c.surface2, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name="checkmark" size={22} color={done ? c.onAccent : c.textMuted} />
      </Pressable>
    </View>
  );
});

function Cell({ field, set, unit, distUnit, done, onChange, loadType }: { field: Field; set: DraftSet; unit: WeightUnit; distUnit: DistanceUnit; done: boolean; onChange: (p: Partial<DraftSet>) => void; loadType: LoadType }) {
  switch (field) {
    case 'weight':
      return (
        <TextCell
          value={showWeight(set.weightKg, unit)}
          placeholder={set.targetWeightKg != null ? showWeight(set.targetWeightKg, unit) : loadType === 'bodyweight_added' ? '+0' : '0'}
          keyboard="decimal-pad"
          done={done}
          label={`Weight in ${unit}`}
          onCommit={(t) => onChange({ weightKg: readWeight(parseDecimal(t), unit) })}
        />
      );
    case 'reps':
      return <NumCell value={set.reps} placeholder={set.targetReps != null ? String(set.targetReps) : '0'} decimals={0} done={done} onChange={(v) => onChange({ reps: v == null ? null : Math.max(0, Math.round(v)) })} label="Reps" />;
    case 'time':
      return <TextCell value={formatTimeInput(set.durationSec)} placeholder="0:00" keyboard="numbers-and-punctuation" done={done} label="Time" onCommit={(t) => onChange({ durationSec: parseTime(t) })} />;
    case 'distance':
      return <TextCell value={showDistance(set.distanceM, distUnit)} placeholder="0" keyboard="decimal-pad" done={done} label={`Distance in ${distUnit}`} onCommit={(t) => onChange({ distanceM: readDistance(parseDecimal(t), distUnit) })} />;
  }
}

function NumCell({ value, placeholder, decimals, done, onChange, label }: { value: number | null; placeholder: string; decimals: number; done: boolean; onChange: (v: number | null) => void; label: string }) {
  return <TextCell value={value == null ? '' : String(decimals ? Number(value.toFixed(decimals)) : value)} placeholder={placeholder} keyboard={decimals ? 'decimal-pad' : 'number-pad'} done={done} label={label} onCommit={(t) => onChange(parseDecimal(t))} />;
}

/** Text input that keeps the user's raw text while typing and commits parsed values on change. */
function TextCell({ value, placeholder, keyboard, done, label, onCommit }: { value: string; placeholder: string; keyboard: 'decimal-pad' | 'number-pad' | 'numbers-and-punctuation'; done: boolean; label: string; onCommit: (text: string) => void }) {
  const { c } = useTheme();
  const [text, setText] = useState(value);
  const [focus, setFocus] = useState(false);
  const last = useRef(value);
  useEffect(() => {
    // External change (undo, copy previous, AI logging): adopt it unless the user is typing.
    if (value !== last.current) {
      last.current = value;
      if (!focus) setText(value);
    }
  }, [value, focus]);
  return (
    <TextInput
      value={text}
      onChangeText={(t) => {
        setText(t);
        onCommit(t);
      }}
      onFocus={() => setFocus(true)}
      onBlur={() => {
        setFocus(false);
        setText(last.current);
      }}
      placeholder={placeholder}
      placeholderTextColor={c.textFaint}
      keyboardType={keyboard}
      selectTextOnFocus
      returnKeyType="done"
      accessibilityLabel={label}
      style={{
        height: 38,
        borderRadius: radius.md,
        backgroundColor: done ? 'transparent' : c.surface2,
        color: c.text,
        textAlign: 'center',
        fontSize: 16,
        fontWeight: '600',
        fontVariant: ['tabular-nums'],
        paddingHorizontal: 4,
        borderWidth: focus ? 1 : 0,
        borderColor: c.accent,
      }}
    />
  );
}
