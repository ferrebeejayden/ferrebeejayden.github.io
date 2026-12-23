/**
 * The workout header's "12:34 · 5/18 sets" line. It ticks every second on its own, so the
 * screen and its exercise cards don't re-render once a second while you train. Paused time is
 * left out, and while paused the clock stops and says so ("Paused · 12:34").
 */
import { memo } from 'react';

import { formatDuration } from '@/core/dates';
import { activeMs, isPaused, type WorkoutPause } from '@/core/training/workoutTime';
import { useNow } from '@/hooks/useNow';
import { Text } from '@/ui/primitives';

export const ElapsedClock = memo(function ElapsedClock({ startedAt, pauses, done, sets, editing }: { startedAt: number; pauses?: readonly WorkoutPause[]; done: number; sets: number; editing: boolean }) {
  const paused = isPaused({ pauses });
  const now = useNow(1000, !paused);
  const elapsed = Math.floor(activeMs({ startedAt, pauses }, paused ? Date.now() : now) / 1000);
  return (
    <Text variant="caption" tone={paused ? 'warning' : 'muted'} tabular numberOfLines={1}>
      {editing ? 'Editing · ' : paused ? 'Paused · ' : ''}
      {formatDuration(elapsed)} · {done}/{sets} sets
    </Text>
  );
});
