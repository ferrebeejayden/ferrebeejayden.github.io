import { router } from 'expo-router';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { overtimeMs, progress, remainingMs } from '@/core/training/timer';
import { setFamily } from '@/core/workout';
import { GAMES_ROUTE, gamesEnabled, showPlayEntry } from '@/features/games/gate';
import { useNow } from '@/hooks/useNow';
import { usePrefs } from '@/hooks/usePrefs';
import { useRestTimer } from '@/state/timer';
import { nextSetLabel, useWorkout } from '@/state/workout';
import { Icon, ProgressBar, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

const EFFORT: { label: string; a11y: string; value: number | 'failure' }[] = [
  { label: 'F', a11y: 'To failure', value: 'failure' },
  { label: '0', a11y: '0 reps in reserve', value: 0 },
  { label: '1', a11y: '1 rep in reserve', value: 1 },
  { label: '2', a11y: '2 reps in reserve', value: 2 },
  { label: '3', a11y: '3 reps in reserve', value: 3 },
  { label: '4+', a11y: '4 or more reps in reserve', value: 4 },
];

/** "1:30", "0:05", "12:00" (no leading zero on the minutes: a clock, not a stopwatch). */
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/**
 * Compact rest timer: −30s · countdown · +30s · skip, plus one-tap effort (failure / reps in
 * reserve, the exercise's target marked) and undo for the set that started it, "+ Set" when that
 * set finished its exercise (one more without scrolling back), and "Play" for the optional
 * rest-time games while the rest counts down (Workout settings → Games while resting).
 */
export function RestTimerPanel() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const timer = useRestTimer((s) => s.timer);
  const { adjust, skip, pause, resume, restart } = useRestTimer.getState();
  const now = useNow(250, !!timer);
  const last = useWorkout(
    useShallow((s) => {
      const e = timer?.exerciseLogId ? s.draft?.exercises.find((x) => x.id === timer.exerciseLogId) : null;
      const set = e && timer?.setId ? e.sets.find((x) => x.id === timer.setId) : null;
      return {
        exId: e?.id ?? null,
        setId: set?.completed ? set.id : null,
        rir: set?.rir ?? null,
        failure: set?.setType === 'failure',
        warmup: set?.setType === 'warmup',
        target: e?.targetRir ?? null,
        // Its exercise has no working sets left: offer one more.
        finished: !!e && !!set?.completed && set.setType !== 'warmup' && !e.sets.some((x) => !x.completed && setFamily(x.setType) === 'work'),
        name: e?.name ?? '',
        // Reps in reserve only means something for sets counted in reps (not a plank or a run).
        reps: e?.metric === 'weight_reps' || e?.metric === 'reps_only',
      };
    }),
  );
  const lastSet = last.exId && last.setId ? { ...last, exId: last.exId, setId: last.setId } : null;
  if (!timer) return null;
  const rem = remainingMs(timer, now);
  const over = overtimeMs(timer, now);
  const finished = rem <= 0 && timer.pausedRemainingMs == null;
  const paused = timer.pausedRemainingMs != null;
  const display = finished ? (prefs.timer_count_up ? `+${clock(Math.floor(over / 1000))}` : '0:00') : clock(Math.ceil(rem / 1000));
  const selected = lastSet ? (lastSet.failure ? 'failure' : lastSet.rir != null ? Math.min(4, lastSet.rir) : null) : null;
  const play = showPlayEntry(timer, now, gamesEnabled(prefs));

  return (
    <View style={{ backgroundColor: c.surface2, borderRadius: radius.lg, paddingHorizontal: space.sm, paddingVertical: space.xs, gap: space.xs }} accessibilityLiveRegion="polite">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        {/* Undo sits with the timer so the effort row below keeps six full 44 pt buttons, even at 360 px. */}
        {lastSet && (
          <Pressable
            onPress={() => {
              useWorkout.getState().completeSet(lastSet.exId, lastSet.setId);
            }}
            accessibilityRole="button"
            accessibilityLabel="Undo: untick the set just logged"
            style={({ pressed }) => ({ width: touch.min, height: 48, borderRadius: radius.md, backgroundColor: pressed ? c.surface3 : c.surface, alignItems: 'center', justifyContent: 'center' })}
          >
            <Icon name="arrow-undo" size={18} color={c.textMuted} />
          </Pressable>
        )}
        <TimerButton label="−30" a11y="Subtract 30 seconds" onPress={() => adjust(-30)} disabled={finished} />
        <Pressable
          onPress={() => (finished ? restart() : paused ? resume() : pause())}
          accessibilityRole="button"
          accessibilityLabel={`Rest ${finished ? 'complete' : paused ? 'paused' : ''} ${display}. ${timer.reason ?? timer.label}. ${paused ? 'Resume' : finished ? 'Restart' : 'Pause'} timer`}
          style={{ flex: 1, minHeight: 48, justifyContent: 'center', alignItems: 'center' }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Text variant="metricLarge" style={{ color: finished ? c.accent : c.text, fontSize: 30, lineHeight: 34 }}>
              {display}
            </Text>
            <Icon name={finished ? 'refresh' : paused ? 'play' : 'pause'} size={13} color={c.textMuted} />
          </View>
        </Pressable>
        <TimerButton label="+30" a11y="Add 30 seconds" onPress={() => adjust(30)} />
        <Pressable onPress={skip} accessibilityRole="button" accessibilityLabel={finished ? 'Dismiss timer' : 'Skip rest'} style={{ minWidth: 52, height: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="smallStrong" tone="accent">
            {finished ? 'Done' : 'Skip'}
          </Text>
        </Pressable>
      </View>
      {/* Full width so "Next: <exercise> · Set 2 · last 75 × 6" isn't cut off between the buttons. */}
      {play || lastSet?.finished ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: -2 }}>
          {/* Two lines: "Next: <exercise> · Set 2 · last 75 × 6" must not lose last time's numbers beside "Play". */}
          <Text variant="caption" tone={finished ? 'accent' : 'muted'} numberOfLines={2} style={{ flex: 1, paddingLeft: 2 }} accessibilityElementsHidden importantForAccessibility="no">
            {finished ? 'Rest complete — ' : paused ? 'Paused · ' : ''}
            {timer.reason ?? timer.label}
          </Text>
          {lastSet?.finished && <OneMoreButton exId={lastSet.exId} setId={lastSet.setId} name={lastSet.name} />}
          {play && <PlayButton short={!!lastSet?.finished} />}
        </View>
      ) : (
        <Text variant="caption" tone={finished ? 'accent' : 'muted'} numberOfLines={2} center style={{ marginTop: -2 }} accessibilityElementsHidden importantForAccessibility="no">
          {finished ? 'Rest complete — ' : paused ? 'Paused · ' : ''}
          {timer.reason ?? timer.label}
        </Text>
      )}
      <ProgressBar value={finished ? 1 : progress(timer, now)} height={3} />
      {lastSet && !lastSet.warmup && lastSet.reps && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          <Text variant="caption" tone="muted" style={{ marginHorizontal: 2 }} accessibilityElementsHidden importantForAccessibility="no">
            RIR
          </Text>
          {EFFORT.map((e) => {
            const on = selected === e.value;
            // The exercise's target effort, outlined (4+ covers a target of 4 or more).
            const aim = !on && lastSet.target != null && e.value !== 'failure' && (e.value === 4 ? lastSet.target >= 4 : Math.round(lastSet.target) === e.value);
            return (
              <Pressable
                key={String(e.value)}
                onPress={() => useWorkout.getState().setEffort(lastSet.exId, lastSet.setId, on ? null : e.value)}
                accessibilityRole="button"
                {...(Platform.OS === 'web' ? { 'aria-pressed': on } : { 'aria-selected': on })}
                accessibilityLabel={`Last set: ${e.a11y}${aim ? ' (the target)' : ''}`}
                style={({ pressed }) => ({
                  flex: 1,
                  height: 44,
                  borderRadius: radius.md,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: on ? (e.value === 'failure' ? c.danger : c.accent) : pressed ? c.surface3 : c.surface,
                  borderWidth: aim ? 1 : 0,
                  borderColor: c.accent,
                  borderStyle: 'dashed',
                })}
              >
                <Text variant="smallStrong" style={{ color: on ? c.onAccent : e.value === 'failure' ? c.danger : c.text }} tabular>
                  {e.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

/**
 * "Play while resting": opens the games over the workout (which stays mounted, so coming back
 * returns to the same place). A small pill, so the dock barely grows; the 44 pt target reaches
 * into the gaps around it.
 */
function PlayButton({ short }: { short?: boolean }) {
  const { c } = useTheme();
  // On the narrowest phones (iPhone SE, 360 pt Androids), or beside "+ Set", a shorter label leaves room for "Next: …".
  const width = useWindowDimensions().width;
  const narrow = short || width < 380;
  return (
    <Pressable
      onPress={() => router.push(GAMES_ROUTE)}
      accessibilityRole="button"
      accessibilityLabel="Play while resting: open a quick game. The timer keeps running."
      style={{ minHeight: touch.min, marginVertical: -8, justifyContent: 'center' }}
    >
      {({ pressed }) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 28, paddingHorizontal: space.sm + 2, borderRadius: radius.pill, backgroundColor: pressed ? c.surface3 : c.surface }}>
          <Icon name="game-controller-outline" size={15} color={c.accent} />
          <Text variant="caption" tone="accent" weight="700">
            {narrow ? 'Play' : 'Play while resting'}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

/**
 * "+ Set": the set just logged finished its exercise; one more of it, without scrolling back to
 * the card. The new set becomes the next one and the "Next" line says so.
 */
function OneMoreButton({ exId, setId, name }: { exId: string; setId: string; name: string }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  return (
    <Pressable
      onPress={() => {
        const w = useWorkout.getState();
        w.addSet(exId);
        w.update({ focusExerciseId: exId });
        const d = useWorkout.getState().draft;
        if (d) useRestTimer.getState().setReason(nextSetLabel(d, exId, setId, { weight: prefs.unit_weight, distance: prefs.unit_distance }));
      }}
      accessibilityRole="button"
      accessibilityLabel={`One more set of ${name}`}
      style={{ minHeight: touch.min, marginVertical: -8, justifyContent: 'center' }}
    >
      {({ pressed }) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 28, paddingHorizontal: space.sm, borderRadius: radius.pill, backgroundColor: pressed ? c.surface3 : c.surface }}>
          <Icon name="add" size={15} color={c.accent} />
          <Text variant="caption" tone="accent" weight="700">
            Set
          </Text>
        </View>
      )}
    </Pressable>
  );
}

function TimerButton({ label, a11y, onPress, disabled }: { label: string; a11y: string; onPress: () => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed }) => ({ width: 52, height: 48, borderRadius: radius.md, backgroundColor: pressed ? c.surface3 : c.surface, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 })}
    >
      <Text variant="bodyStrong" tabular>
        {label}
      </Text>
    </Pressable>
  );
}
