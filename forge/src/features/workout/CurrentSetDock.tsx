import { useEffect } from 'react';
import { Pressable, View } from 'react-native';

import { holdElapsedSec, holdLeadLeft, holdPhase, holdProgress, holdReached } from '@/core/training/hold';
import { loadUnitLabel } from '@/core/training/load';
import { alignPrevious } from '@/core/training/previous';
import { SET_TYPE_LABELS } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import { setOrdinal, type DraftExercise, type DraftSet, type SetRef, type WorkoutDraft } from '@/core/workout';
import { useNow } from '@/hooks/useNow';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { playRestBeep, unlockRestAudio } from '@/services/restAlert';
import { useHold } from '@/state/hold';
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
 * Timed sets get a hold timer: Start, a short get-ready count, then Stop fills the time and
 * logs the set. "+ Set" adds another set to the exercise being worked on.
 */
export function CurrentSetDock({ draft, cur, compact, onShowRow }: { draft: WorkoutDraft; cur: SetRef | null; /** Rest timer is showing what's next: hide the label line. */ compact?: boolean; onShowRow: () => void }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const holding = useHold((s) => (s.hold && cur && s.hold.setId === cur.setId ? s.hold : null));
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
  const timed = ex.metric === 'duration' || ex.metric === 'weight_duration';
  const showTime = timed || ex.metric === 'distance_duration';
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
  const addSet = () => {
    const st = useWorkout.getState();
    st.addSet(ex.id);
    st.update({ focusExerciseId: ex.id });
    toast(`Added a set to ${ex.name}`, { label: 'Undo', onPress: () => useWorkout.getState().undo() });
  };
  const label = o.warmup ? `Warm-up ${o.n}` : s.setType === 'normal' ? `Set ${o.n}/${o.of}` : `${SET_TYPE_LABELS[s.setType].long} · set ${o.n}/${o.of}`;

  if (holding) return <HoldPanel ex={ex} set={s} label={label} />;

  return (
    <View style={{ gap: 4 }}>
      {!compact && (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: -space.xs, marginBottom: -8 }}>
          <Pressable
            onPress={onShowRow}
            accessibilityRole="button"
            accessibilityLabel={`Current: ${ex.name}, ${o.warmup ? 'warm-up' : 'set'} ${o.n} of ${o.of}. Show in list`}
            // 44 pt touch target without making the dock taller: it reaches into the dock's top padding and the gap below.
            style={{ flex: 1, minHeight: touch.min, justifyContent: 'center' }}
          >
            <Text variant="small" numberOfLines={1}>
              <Text variant="smallStrong" style={{ color: typeColor ?? c.accent }}>
                {label}
              </Text>
              <Text variant="smallStrong">{`  ${ex.name}`}</Text>
              <Text variant="small" tone="muted">
                {prev ? `  · last ${prevText(prev, ex.metric, u, prefs.unit_distance)}${OTHER_PLACE[ex.previous?.match ?? ''] ?? ''}` : '  · first time'}
              </Text>
            </Text>
          </Pressable>
          {/* Another set without scrolling to the card: always in thumb reach (TR-19). */}
          <Pressable
            onPress={addSet}
            accessibilityRole="button"
            accessibilityLabel={`Add another set to ${ex.name}`}
            style={{ minHeight: touch.min, paddingLeft: space.sm, justifyContent: 'center' }}
          >
            {({ pressed }) => (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 28, paddingHorizontal: space.sm, borderRadius: radius.pill, backgroundColor: pressed ? c.surface3 : c.surface2 }}>
                <Icon name="add" size={15} color={c.accent} />
                <Text variant="caption" tone="accent" weight="700">
                  Set
                </Text>
              </View>
            )}
          </Pressable>
        </View>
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
        {/* Weighted holds have no room for the time stepper too: the hold button shows the target, the row takes typing. */}
        {showTime && !(timed && showWeightCtl) && (
          <StepGroup value={vals.durationSec != null ? formatTimeInput(vals.durationSec) : '0:00'} unit="time" onMinus={() => bumpTime(-1)} onPlus={() => bumpTime(1)} a11y="time, 5 second steps" flex={1} />
        )}
        {timed && (
          <Pressable
            onPress={() => {
              unlockRestAudio(); // The tap is the gesture that lets the end-of-hold beep play on the web.
              haptic('selection');
              useHold.getState().start(ex.id, s.id, vals.durationSec ?? null);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Start the hold timer for ${o.warmup ? 'warm-up' : 'set'} ${o.n}${vals.durationSec ? `, target ${formatTimeInput(vals.durationSec)}` : ''}`}
            style={({ pressed }) => ({
              flex: showWeightCtl ? 1 : undefined,
              minWidth: 64,
              height: 56,
              paddingHorizontal: space.sm,
              borderRadius: radius.lg,
              backgroundColor: pressed ? c.surface3 : c.accentDim,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 6,
            })}
          >
            <Icon name="play" size={20} color={c.accent} />
            <View>
              <Text variant="smallStrong" tone="accent">
                Hold
              </Text>
              {showWeightCtl && vals.durationSec != null ? (
                <Text variant="caption" tone="accent" tabular style={{ fontSize: 11, lineHeight: 13 }}>
                  {formatTimeInput(vals.durationSec)}
                </Text>
              ) : null}
            </View>
          </Pressable>
        )}
        <Pressable
          onPress={complete}
          accessibilityRole="button"
          accessibilityLabel={`Complete ${o.warmup ? 'warm-up' : 'set'} ${o.n}`}
          style={({ pressed }) => ({ width: timed ? 56 : 64, height: 56, borderRadius: radius.lg, backgroundColor: ready ? c.accent : c.surface3, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}
        >
          <Icon name="checkmark" size={30} color={ready ? c.onAccent : c.textMuted} />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * A hold in progress: get-ready count, then the clock with a bar filling to the target. At the
 * target a beep and a buzz; the clock keeps going for anyone holding longer. Stop logs the set
 * with the time held; × cancels without logging.
 */
function HoldPanel({ ex, set, label }: { ex: DraftExercise; set: DraftSet; label: string }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const hold = useHold((s) => s.hold)!;
  const cued = useHold((s) => s.cued);
  const now = useNow(200);
  const phase = holdPhase(hold, now);
  const held = holdElapsedSec(hold, now);
  const reached = holdReached(hold, now);
  useEffect(() => {
    if (!reached || cued) return;
    useHold.getState().markCued();
    haptic('success');
    if (prefs.sounds) playRestBeep();
  }, [reached, cued, prefs.sounds]);
  const stop = () => {
    const sec = useHold.getState().stop();
    if (sec <= 0) return;
    const w = useWorkout.getState();
    w.updateSet(ex.id, set.id, { durationSec: sec });
    w.completeSet(ex.id, set.id);
  };
  const target = hold.targetSec;
  const big = phase === 'ready' ? String(holdLeadLeft(hold, now)) : formatTimeInput(held);
  const sub = phase === 'ready' ? 'Get ready' : target ? (reached ? `Target ${formatTimeInput(target)} reached` : `of ${formatTimeInput(target)}`) : 'Holding';
  return (
    <View style={{ gap: 6 }} accessibilityLiveRegion="polite">
      <Text variant="small" numberOfLines={1} style={{ marginTop: -2 }}>
        <Text variant="smallStrong" tone="accent">
          {label}
        </Text>
        <Text variant="smallStrong">{`  ${ex.name}`}</Text>
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Pressable
          onPress={() => useHold.getState().cancel()}
          accessibilityRole="button"
          accessibilityLabel="Cancel the hold without logging it"
          style={({ pressed }) => ({ width: 48, height: 64, borderRadius: radius.lg, backgroundColor: pressed ? c.surface3 : c.surface, alignItems: 'center', justifyContent: 'center' })}
        >
          <Icon name="close" size={22} color={c.textMuted} />
        </Pressable>
        <Pressable
          onPress={() => phase === 'ready' && useHold.getState().go()}
          disabled={phase !== 'ready'}
          accessibilityRole={phase === 'ready' ? 'button' : undefined}
          accessibilityLabel={phase === 'ready' ? `Starting in ${big}. Tap to start now` : `Held ${formatTimeInput(held)}${target ? ` of ${formatTimeInput(target)}` : ''}`}
          style={{ flex: 1, height: 64, borderRadius: radius.lg, backgroundColor: c.surface, overflow: 'hidden', justifyContent: 'center', paddingHorizontal: space.md }}
        >
          {/* The bar fills the box towards the target. */}
          {target && phase === 'holding' ? <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.round(holdProgress(hold, now) * 100)}%`, backgroundColor: reached ? c.accent : c.accentDim }} /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
            <Text variant="metricLarge" tabular style={{ fontSize: 34, lineHeight: 40, color: reached ? c.onAccent : c.text }}>
              {big}
            </Text>
            <Text variant="small" style={{ color: reached ? c.onAccent : c.textMuted }} numberOfLines={1}>
              {sub}
            </Text>
          </View>
        </Pressable>
        <Pressable
          onPress={stop}
          disabled={phase === 'ready'}
          accessibilityRole="button"
          accessibilityLabel={`Stop and log ${formatTimeInput(held)}`}
          style={({ pressed }) => ({ width: 64, height: 64, borderRadius: radius.lg, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', opacity: phase === 'ready' ? 0.45 : pressed ? 0.8 : 1 })}
        >
          <Icon name="stop" size={24} color={c.onAccent} />
          <Text variant="caption" weight="700" style={{ color: c.onAccent, fontSize: 11, lineHeight: 13 }}>
            Stop
          </Text>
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
