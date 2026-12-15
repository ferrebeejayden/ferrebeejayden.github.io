import { Pressable, View } from 'react-native';

import { loadUnitLabel } from '@/core/training/load';
import { SET_TYPE_LABELS } from '@/core/types';
import { alignPrevious } from '@/core/training/previous';
import { fromKg, trimNumber } from '@/core/units';
import { setOrdinal, type SetRef, type WorkoutDraft } from '@/core/workout';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { canComplete, filledSet, useWorkout } from '@/state/workout';
import { toast } from '@/ui/inputs';
import { Icon, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { formatTimeInput, prevText, showWeight } from './format';
import { setTypeColor } from './SetRow';

/** Last time was on another machine or at another gym: its numbers are a guide, not a match. */
const OTHER_PLACE: Record<string, string> = { other_machine: ' (other machine)', other_gym: ' (other gym)' };

/**
 * Thumb-reach controls for the set the lifter is on now: weight −/+ (machine or exercise
 * increment), reps −/+, and one big tick. Values shown are exactly what the tick records.
 */
export function CurrentSetDock({ draft, cur, compact, onShowRow }: { draft: WorkoutDraft; cur: SetRef | null; /** Rest timer is showing what's next: hide the label line. */ compact?: boolean; onShowRow: () => void }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  if (!cur) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48 }}>
        <Text variant="small" tone="muted" style={{ flex: 1 }}>
          {draft.exercises.length ? 'All sets ticked. Add a set or exercise, or finish when you’re done.' : 'Add an exercise to start logging.'}
        </Text>
      </View>
    );
  }
  const ex = draft.exercises[cur.exIndex];
  const s = ex.sets[cur.setIndex];
  const vals = filledSet(ex, cur.setIndex);
  const o = setOrdinal(ex, cur.setIndex);
  const prev = alignPrevious(ex.sets, ex.previous?.sets ?? [])[cur.setIndex];
  const w = useWorkout.getState();
  const step = ex.incrementKg ?? (u === 'kg' ? 2.5 : 2.267962);
  const showWeightCtl = ex.loadType !== 'none' && (ex.metric === 'weight_reps' || ex.metric === 'weight_duration' || ex.metric === 'weight_distance');
  const showReps = ex.metric === 'weight_reps' || ex.metric === 'reps_only';
  const showTime = ex.metric === 'duration' || ex.metric === 'weight_duration' || ex.metric === 'distance_duration';
  const typeColor = setTypeColor(s.setType, c);
  const ready = canComplete(ex, vals);

  const bumpWeight = (dir: 1 | -1) => {
    const base = vals.weightKg ?? 0;
    const next = Math.max(0, Math.round((base + dir * step) * 1000) / 1000);
    w.updateSet(ex.id, s.id, { weightKg: next });
  };
  const bumpReps = (dir: 1 | -1) => {
    const base = vals.reps ?? 0;
    const next = Math.max(0, base + dir);
    if (ex.splitSides) w.updateSet(ex.id, s.id, { leftReps: next, rightReps: next, reps: next });
    else w.updateSet(ex.id, s.id, { reps: next });
  };
  const bumpTime = (dir: 1 | -1) => w.updateSet(ex.id, s.id, { durationSec: Math.max(0, (vals.durationSec ?? 0) + dir * 5) });
  const complete = () => {
    if (!useWorkout.getState().completeSet(ex.id, s.id)) {
      toast(showWeightCtl ? 'Set a weight and reps first' : 'Enter reps or time first');
      onShowRow();
      return;
    }
    // No toast here: it would cover the rest timer's effort/undo row, which is the one-tap undo.
  };
  return (
    <View style={{ gap: 4 }}>
      {!compact && (
        <Pressable
          onPress={onShowRow}
          accessibilityRole="button"
          accessibilityLabel={`Current: ${ex.name}, ${o.warmup ? 'warm-up' : 'set'} ${o.n} of ${o.of}. Show in list`}
          // 44 pt touch target without making the dock taller: it reaches into the dock's top padding and the gap below.
          style={{ minHeight: touch.min, marginTop: -space.xs, marginBottom: -8, justifyContent: 'center' }}
        >
          <Text variant="small" numberOfLines={1}>
            <Text variant="smallStrong" style={{ color: typeColor ?? c.accent }}>
              {o.warmup ? `Warm-up ${o.n}` : s.setType === 'normal' ? `Set ${o.n}/${o.of}` : `${SET_TYPE_LABELS[s.setType].long} · set ${o.n}/${o.of}`}
            </Text>
            <Text variant="smallStrong">{`  ${ex.name}`}</Text>
            <Text variant="small" tone="muted">
              {prev ? `  · last ${prevText(prev, ex.metric, u, prefs.unit_distance)}${OTHER_PLACE[ex.previous?.match ?? ''] ?? ''}` : '  · first time'}
            </Text>
          </Text>
        </Pressable>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {showWeightCtl && (
          <StepGroup
            value={vals.weightKg != null ? showWeight(vals.weightKg, u) : '—'}
            unit={loadUnitLabel(ex.loadType, u, { unilateral: ex.unilateral })}
            onMinus={() => bumpWeight(-1)}
            onPlus={() => bumpWeight(1)}
            a11y={`weight, step ${trimNumber(fromKg(step, u), 2)} ${u}`}
            flex={1.15}
          />
        )}
        {showReps && <StepGroup value={vals.reps != null ? String(vals.reps) : '—'} unit={ex.splitSides ? 'reps each side' : 'reps'} onMinus={() => bumpReps(-1)} onPlus={() => bumpReps(1)} a11y="reps" flex={1} />}
        {showTime && <StepGroup value={vals.durationSec != null ? formatTimeInput(vals.durationSec) : '0:00'} unit="time" onMinus={() => bumpTime(-1)} onPlus={() => bumpTime(1)} a11y="time, 5 second steps" flex={1} />}
        <Pressable
          onPress={complete}
          accessibilityRole="button"
          accessibilityLabel={`Complete ${o.warmup ? 'warm-up' : 'set'} ${o.n}`}
          style={({ pressed }) => ({ width: 64, height: 56, borderRadius: radius.lg, backgroundColor: ready ? c.accent : c.surface3, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}
        >
          <Icon name="checkmark" size={30} color={ready ? c.onAccent : c.textMuted} />
        </Pressable>
      </View>
    </View>
  );
}

function StepGroup({ value, unit, onMinus, onPlus, a11y, flex }: { value: string; unit: string; onMinus: () => void; onPlus: () => void; a11y: string; flex: number }) {
  const { c } = useTheme();
  const btn = (icon: 'remove' | 'add', onPress: () => void, label: string) => (
    <Pressable
      onPress={() => {
        haptic('selection');
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ width: 44, height: 56, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.surface3 : 'transparent', borderRadius: radius.md })}
    >
      <Icon name={icon} size={22} color={c.text} />
    </Pressable>
  );
  return (
    <View style={{ flex, flexDirection: 'row', alignItems: 'center', backgroundColor: c.surface, borderRadius: radius.lg, minWidth: 0 }}>
      {btn('remove', onMinus, `Decrease ${a11y}`)}
      <View style={{ flex: 1, alignItems: 'center', minWidth: 0 }} accessibilityLabel={`${value} ${unit}`}>
        <Text variant="h3" tabular numberOfLines={1} style={{ fontSize: 20 }}>
          {value}
        </Text>
        {/* Two lines fit the 56 pt button height: "kg each" or "reps each side" wraps on narrow phones instead of being cut. */}
        <Text variant="caption" tone="muted" numberOfLines={2} center style={{ fontSize: 10, lineHeight: 12 }}>
          {unit}
        </Text>
      </View>
      {btn('add', onPlus, `Increase ${a11y}`)}
    </View>
  );
}
