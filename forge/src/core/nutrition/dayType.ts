/**
 * Training vs rest day for nutrition targets (only matters with a training/rest split).
 *
 * In order: a workout logged that day → training; otherwise the day's schedule (program or
 * planned workouts) if there is one; otherwise the training weekdays from the profile.
 */
export type DayType = 'training' | 'rest';
export type DayTypeReason = 'logged' | 'scheduled' | 'weekday';

export interface DayTypeInfo {
  type: DayType;
  reason: DayTypeReason;
}

export interface DayTypeInput {
  /** Finished workouts saved for that day. */
  loggedWorkouts: number;
  /** Scheduled items for that day (kind: workout | cardio | rest | active_recovery; status: planned | completed | skipped). */
  scheduled: readonly { kind: string; status: string }[];
  /** Whether the day is one of the profile's training weekdays. */
  plannedWeekday: boolean;
}

const TRAINING_KINDS = new Set(['workout', 'cardio']);

export function resolveDayType(i: DayTypeInput): DayTypeInfo {
  if (i.loggedWorkouts > 0) return { type: 'training', reason: 'logged' };
  if (i.scheduled.length) {
    const training = i.scheduled.some((s) => TRAINING_KINDS.has(s.kind) && s.status !== 'skipped');
    return { type: training ? 'training' : 'rest', reason: 'scheduled' };
  }
  return { type: i.plannedWeekday ? 'training' : 'rest', reason: 'weekday' };
}

/** "Training day · workout logged", "Rest day · from your schedule", … */
export function dayTypeLabel(info: DayTypeInfo): string {
  const day = info.type === 'training' ? 'Training day' : 'Rest day';
  const why = info.reason === 'logged' ? 'workout logged' : info.reason === 'scheduled' ? 'from your schedule' : info.type === 'training' ? 'one of your training weekdays' : 'not a training weekday';
  return `${day} · ${why}`;
}
