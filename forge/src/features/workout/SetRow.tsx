import { memo, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, TextInput, View, type TextInputProps } from 'react-native';

import type { LoadType, SetType, TrackingMetric } from '@/core/types';
import { parseDecimal, type DistanceUnit, type WeightUnit } from '@/core/units';
import type { DraftSet, SetDefaults } from '@/core/workout';
import { haptic } from '@/services/haptics';
import { Icon, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, type Palette } from '@/ui/tokens';

import { fieldsFor, formatTimeInput, parseTime, prevText, readDistance, readWeight, showDistance, showWeight, type Field } from './format';

export interface PrevLike {
  weightKg: number | null;
  reps: number | null;
  durationSec?: number | null;
  distanceM?: number | null;
  rir?: number | null;
  leftReps?: number | null;
  rightReps?: number | null;
}

export interface SetRowProps {
  set: DraftSet;
  label: string;
  /** Spoken label, e.g. "Warm-up 1", "Set 2". */
  a11yName: string;
  previous: PrevLike | null;
  /** What one tap on the check records for empty fields (shown as placeholders). */
  defaults: SetDefaults;
  metric: TrackingMetric;
  loadType: LoadType;
  unit: WeightUnit;
  distUnit: DistanceUnit;
  showRir: boolean;
  /** Reps entered per side (L / R). */
  splitSides: boolean;
  /** The set the lifter is on now (highlighted). */
  current: boolean;
  /**
   * The record this completed set holds so far in the workout ("Weight PR"), from the live
   * record marker (features/workout/livePr); a small trophy by the set number. Empty: none.
   */
  pr?: string;
  /** Callbacks take the set's id, so one stable function serves every row (keeps the row memo). */
  onChange: (setId: string, patch: Partial<DraftSet>) => void;
  onComplete: (setId: string) => void;
  onLabelPress: (setId: string) => void;
}

const sameValues = <T extends object>(a: T | null | undefined, b: T | null | undefined) => {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a) as (keyof T)[];
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

/**
 * Rows re-render only when something they show changes. `defaults` and `previous` are fresh
 * objects on every card render (they're worked out per set), so they are compared by value.
 */
function sameRow(a: SetRowProps, b: SetRowProps): boolean {
  for (const k of Object.keys(a) as (keyof SetRowProps)[]) {
    if (k === 'defaults' || k === 'previous') continue;
    if (a[k] !== b[k]) return false;
  }
  return Object.keys(a).length === Object.keys(b).length && sameValues(a.defaults, b.defaults) && sameValues(a.previous, b.previous);
}

/** Column widths (fixed px for set/RIR/check, so each is a full touch target; flex for the rest). Per-side reps take room from Previous. */
export const COL = { set: 44, prev: 1.3, prevSplit: 1, field: 1, split: 1.5, rir: 44, check: 52 };

type InputRef = ComponentRef<typeof TextInput>;

/**
 * Moves the keyboard through a row's fields (weight → reps → RIR): "Next" on all but the last,
 * "Done" on the last. `ref` registers the input, `onNext` focuses the following one.
 */
interface CellNav {
  ref: (el: InputRef | null) => void;
  last: boolean;
  onNext: () => void;
}

/** Colour for a set type, so warm-up / drop / failure / AMRAP read at a glance. */
export function setTypeColor(t: SetType, c: Palette): string | null {
  switch (t) {
    case 'warmup':
      return c.warning;
    case 'failure':
      return c.danger;
    case 'drop':
    case 'rest_pause':
    case 'myo':
      return c.info;
    case 'amrap':
      return c.success;
    default:
      return null;
  }
}

export const SetRow = memo(function SetRow({ set, label, a11yName, previous, defaults, metric, loadType, unit, distUnit, showRir, splitSides, current, pr, onChange: onChangeFor, onComplete: onCompleteFor, onLabelPress: onLabelFor }: SetRowProps) {
  const { c } = useTheme();
  const onChange = (patch: Partial<DraftSet>) => onChangeFor(set.id, patch);
  const onComplete = () => onCompleteFor(set.id);
  const onLabelPress = () => onLabelFor(set.id);
  const fields = fieldsFor(metric, loadType !== 'none');
  const done = set.completed;
  const typeColor = setTypeColor(set.setType, c);
  const prevLine = previousLine(previous, metric, unit, distUnit);
  const prevRir = previous?.rir != null && metric === 'weight_reps' && previous.leftReps == null && previous.rightReps == null ? previous.rir : null;
  const inputs = useRef<(InputRef | null)[]>([]);
  const inputCount = fields.reduce((n, f) => n + (f === 'reps' && splitSides ? 2 : 1), 0) + (showRir ? 1 : 0);
  const nav = (i: number): CellNav => ({
    ref: (el) => {
      inputs.current[i] = el;
    },
    last: i >= inputCount - 1,
    onNext: () => inputs.current[i + 1]?.focus(),
  });
  // Field order across the row, so each cell knows where "Next" goes.
  const order = (f: Field, side?: 'L' | 'R') => {
    let i = 0;
    for (const g of fields) {
      if (g === f) return i + (side === 'R' ? 1 : 0);
      i += g === 'reps' && splitSides ? 2 : 1;
    }
    return i;
  };

  const copyPrevious = () => {
    if (!previous) return;
    haptic('selection');
    onChange({
      weightKg: previous.weightKg,
      reps: previous.reps,
      durationSec: previous.durationSec ?? null,
      distanceM: previous.distanceM ?? null,
      ...(splitSides && (previous.leftReps != null || previous.rightReps != null) ? { leftReps: previous.leftReps ?? null, rightReps: previous.rightReps ?? null } : null),
    });
  };

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 52,
        paddingVertical: 4,
        paddingRight: 2,
        borderRadius: radius.md,
        backgroundColor: done ? c.accentDim : current ? c.surface2 : 'transparent',
        borderWidth: 1.5,
        borderColor: current && !done ? c.accent : 'transparent',
        gap: space.xs,
      }}
    >
      <Pressable
        onPress={onLabelPress}
        accessibilityRole="button"
        accessibilityLabel={`${a11yName}${done ? ', done' : current ? ', current set' : ''}${done && pr ? `, ${pr}` : ''}. Set type, effort and options`}
        hitSlop={6}
        style={{ width: COL.set, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center' }}
      >
        <View style={{ width: 3, alignSelf: 'stretch', marginVertical: 4, borderRadius: 2, backgroundColor: typeColor ?? 'transparent' }} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <View style={{ minWidth: 30, height: 28, borderRadius: radius.sm, backgroundColor: done ? 'transparent' : c.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }}>
            <Text variant="smallStrong" style={{ color: typeColor ?? c.text }} tabular>
              {label}
            </Text>
            {done && pr ? (
              // Drawn over the corner of the set number, so a record never moves the row.
              <View
                pointerEvents="none"
                style={{ position: 'absolute', top: -7, right: -4, width: 16, height: 16, borderRadius: 8, backgroundColor: c.surface, borderWidth: 1, borderColor: c.gold, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name="trophy" size={9} color={c.gold} />
              </View>
            ) : null}
          </View>
          {done && set.rir != null && set.setType !== 'failure' ? (
            <Text variant="caption" tone="muted" style={{ fontSize: 10, lineHeight: 12 }} tabular>
              RIR {set.rir}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        onPress={copyPrevious}
        accessibilityRole="button"
        accessibilityLabel={previous ? `Last time ${prevLine}${prevRir != null ? ` @${prevRir}` : ''}. Tap to copy` : 'No previous set'}
        style={{ flex: splitSides ? COL.prevSplit : COL.prev, minHeight: 44, justifyContent: 'center' }}
      >
        <Text variant="small" tone="muted" numberOfLines={2} tabular>
          {prevLine}
          {/* Last time's effort, smaller, so "24 × 8 @1" stays on one line. */}
          {prevRir != null ? (
            <Text variant="caption" tone="muted" tabular>
              {` @${prevRir}`}
            </Text>
          ) : null}
        </Text>
      </Pressable>
      {fields.map((f) =>
        f === 'reps' && splitSides ? (
          <View key={f} style={{ flex: COL.split, flexDirection: 'row', gap: 3 }}>
            <View style={{ flex: 1 }}>
              <NumCell
                value={set.leftReps ?? null}
                placeholder={sidePlaceholder(set.rightReps, defaults.reps, 'L')}
                decimals={0}
                done={done}
                label={`${a11yName} left reps`}
                nav={nav(order('reps', 'L'))}
                onChange={(v) => onChange({ leftReps: v == null ? null : Math.max(0, Math.round(v)) })}
              />
            </View>
            <View style={{ flex: 1 }}>
              <NumCell
                value={set.rightReps ?? null}
                placeholder={sidePlaceholder(set.leftReps, defaults.reps, 'R')}
                decimals={0}
                done={done}
                label={`${a11yName} right reps`}
                nav={nav(order('reps', 'R'))}
                onChange={(v) => onChange({ rightReps: v == null ? null : Math.max(0, Math.round(v)) })}
              />
            </View>
          </View>
        ) : (
          <View key={f} style={{ flex: COL.field }}>
            <Cell field={f} set={set} defaults={defaults} unit={unit} distUnit={distUnit} done={done} onChange={onChange} loadType={loadType} a11yName={a11yName} nav={nav(order(f))} />
          </View>
        ),
      )}
      {showRir && (
        <View style={{ width: COL.rir }}>
          <NumCell
            value={set.rir}
            placeholder="–"
            subtle
            decimals={1}
            done={done}
            onChange={(v) => onChange({ rir: v == null ? null : Math.max(0, Math.min(10, v)) })}
            label={`${a11yName} reps in reserve`}
            nav={nav(inputCount - 1)}
          />
        </View>
      )}
      <Pressable
        onPress={onComplete}
        accessibilityRole="checkbox"
        aria-checked={done}
        accessibilityLabel={done ? `${a11yName} done. Tap to undo` : `Complete ${a11yName}`}
        hitSlop={4}
        style={({ pressed }) => ({
          width: COL.check,
          height: 44,
          borderRadius: radius.md,
          backgroundColor: done ? c.accent : current ? c.accentDim : c.surface2,
          borderWidth: current && !done ? 1 : 0,
          borderColor: c.accent,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.75 : 1,
        })}
      >
        <Icon name="checkmark" size={24} color={done ? c.onAccent : current ? c.accent : c.textMuted} />
      </Pressable>
    </View>
  );
}, sameRow);

function sidePlaceholder(other: number | null | undefined, def: number | null, side: 'L' | 'R'): string {
  const v = other ?? def;
  return v != null ? String(v) : side;
}

/** "60 × 8", "L 10 · R 9", "60 × 8 @2". */
function previousLine(p: PrevLike | null, metric: TrackingMetric, u: WeightUnit, du: DistanceUnit): string {
  if (!p) return '—';
  if ((metric === 'weight_reps' || metric === 'reps_only') && (p.leftReps != null || p.rightReps != null)) {
    const w = metric === 'weight_reps' && p.weightKg != null ? `${showWeight(p.weightKg, u)} × ` : '';
    return `${w}L${p.leftReps ?? '–'} R${p.rightReps ?? '–'}`;
  }
  return prevText(p, metric, u, du);
}

function Cell({
  field,
  set,
  defaults,
  unit,
  distUnit,
  done,
  onChange,
  loadType,
  a11yName,
  nav,
}: {
  field: Field;
  set: DraftSet;
  defaults: SetDefaults;
  unit: WeightUnit;
  distUnit: DistanceUnit;
  done: boolean;
  onChange: (p: Partial<DraftSet>) => void;
  loadType: LoadType;
  a11yName: string;
  nav: CellNav;
}) {
  switch (field) {
    case 'weight':
      return (
        <TextCell
          value={showWeight(set.weightKg, unit)}
          placeholder={defaults.weightKg != null ? showWeight(defaults.weightKg, unit) : loadType === 'bodyweight_added' ? '+0' : loadType === 'assisted' ? '0' : '—'}
          inputMode="decimal"
          done={done}
          label={`${a11yName} weight in ${unit}`}
          nav={nav}
          onCommit={(t) => onChange({ weightKg: readWeight(parseDecimal(t), unit) })}
        />
      );
    case 'reps':
      return (
        <NumCell
          value={set.reps}
          placeholder={defaults.reps != null ? String(defaults.reps) : '—'}
          decimals={0}
          done={done}
          onChange={(v) => onChange({ reps: v == null ? null : Math.max(0, Math.round(v)) })}
          label={`${a11yName} reps`}
          nav={nav}
        />
      );
    case 'time':
      return (
        <TextCell
          value={formatTimeInput(set.durationSec)}
          placeholder={defaults.durationSec != null ? formatTimeInput(defaults.durationSec) : '0:00'}
          inputMode="decimal"
          done={done}
          label={`${a11yName} time, minutes and seconds`}
          nav={nav}
          onCommit={(t) => onChange({ durationSec: parseTime(t) })}
        />
      );
    case 'distance':
      return (
        <TextCell
          value={showDistance(set.distanceM, distUnit)}
          placeholder={defaults.distanceM != null ? showDistance(defaults.distanceM, distUnit) : '0'}
          inputMode="decimal"
          done={done}
          label={`${a11yName} distance in ${distUnit}`}
          nav={nav}
          onCommit={(t) => onChange({ distanceM: readDistance(parseDecimal(t), distUnit) })}
        />
      );
  }
}

function NumCell({
  value,
  placeholder,
  decimals,
  done,
  onChange,
  label,
  nav,
  subtle,
}: {
  value: number | null;
  placeholder: string;
  decimals: number;
  done: boolean;
  onChange: (v: number | null) => void;
  label: string;
  nav: CellNav;
  /** No field box until it is used (the optional RIR column). */
  subtle?: boolean;
}) {
  return (
    <TextCell
      value={value == null ? '' : String(decimals ? Number(value.toFixed(decimals)) : value)}
      placeholder={placeholder}
      subtle={subtle}
      inputMode={decimals ? 'decimal' : 'numeric'}
      done={done}
      label={label}
      onCommit={(t) => onChange(parseDecimal(t))}
      nav={nav}
    />
  );
}

const KEYBOARD: Record<'decimal' | 'numeric', TextInputProps['keyboardType']> = { decimal: 'decimal-pad', numeric: 'number-pad' };

/**
 * Text input that keeps the user's raw text while typing and commits parsed values on change.
 * Numeric keyboards on every platform: `keyboardType` (native) and `inputMode` (web), and a
 * 16 px font so iOS Safari doesn't zoom the page on focus.
 */
function TextCell({
  value,
  placeholder,
  inputMode,
  done,
  label,
  onCommit,
  nav,
  subtle,
}: {
  value: string;
  placeholder: string;
  inputMode: 'decimal' | 'numeric';
  done: boolean;
  label: string;
  onCommit: (text: string) => void;
  nav: CellNav;
  subtle?: boolean;
}) {
  const { c } = useTheme();
  const [text, setText] = useState(value);
  const [focus, setFocus] = useState(false);
  const last = useRef(value);
  useEffect(() => {
    // External change (undo, copy previous, steppers, quick log): adopt it unless the user is typing.
    if (value !== last.current) {
      last.current = value;
      if (!focus) setText(value);
    }
  }, [value, focus]);
  return (
    <TextInput
      ref={nav.ref}
      value={text}
      onChangeText={(t) => {
        // Only digits and one decimal separator ("62,5" and "62.5" both work).
        const clean = inputMode === 'numeric' ? t.replace(/[^\d]/g, '') : t.replace(/[^\d.,:]/g, '');
        setText(clean);
        onCommit(clean);
      }}
      onFocus={() => setFocus(true)}
      onBlur={() => {
        setFocus(false);
        setText(last.current);
      }}
      placeholder={placeholder}
      placeholderTextColor={subtle ? c.textFaint : c.textMuted}
      keyboardType={KEYBOARD[inputMode]}
      inputMode={inputMode}
      selectTextOnFocus
      returnKeyType={nav.last ? 'done' : 'next'}
      enterKeyHint={nav.last ? 'done' : 'next'}
      onSubmitEditing={nav.last ? undefined : nav.onNext}
      // Keep the keyboard up while "Next" moves to the following field.
      {...(Platform.OS === 'web' ? { blurOnSubmit: nav.last } : { submitBehavior: nav.last ? ('blurAndSubmit' as const) : ('submit' as const) })}
      autoComplete="off"
      autoCorrect={false}
      accessibilityLabel={label}
      style={{
        height: 44,
        minWidth: 0,
        width: '100%',
        borderRadius: radius.md,
        backgroundColor: done || (subtle && !focus && !text) ? 'transparent' : c.surface,
        color: c.text,
        textAlign: 'center',
        fontSize: 17,
        fontWeight: '600',
        fontVariant: ['tabular-nums'],
        paddingHorizontal: 2,
        borderWidth: 1,
        borderColor: focus ? c.accent : 'transparent',
      }}
    />
  );
}
