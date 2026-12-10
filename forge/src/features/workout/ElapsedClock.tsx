/**
 * The workout header's "12:34 · 5/18 sets" line. It ticks every second on its own, so the
 * screen and its exercise cards don't re-render once a second while you train.
 */
import { memo } from 'react';

import { formatDuration } from '@/core/dates';
import { useNow } from '@/hooks/useNow';
import { Text } from '@/ui/primitives';

export const ElapsedClock = memo(function ElapsedClock({ startedAt, done, sets, editing }: { startedAt: number; done: number; sets: number; editing: boolean }) {
  const now = useNow(1000, true);
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  return (
    <Text variant="caption" tone="muted" tabular numberOfLines={1}>
      {editing ? 'Editing · ' : ''}
      {formatDuration(elapsed)} · {done}/{sets} sets
    </Text>
  );
});
