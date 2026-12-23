/**
 * The plan editor's days as slots: one slot per day of the week (or rotation day), holding what
 * that day plans, in order. A day is a rest, cardio or recovery day (one entry), or one or more
 * workouts ("Push" and an evening "Run"). Pure; edits return new arrays and keep entry ids, so
 * the calendar rows that point at a day stay linked when the plan is saved.
 */
import { uuid } from '@/core/ids';
import { moveTo } from '@/core/training/builder';
import type { DayKind, ProgramDay, ProgramMeta, RotationAdvance } from '@/db/repos/programs';

export type Slot = ProgramDay[];

/** A fresh entry for a day (rest unless said otherwise). */
export function entry(dayIndex: number, p: Partial<ProgramDay> = {}): ProgramDay {
  return { id: uuid(), dayIndex, week: null, kind: 'rest', templateId: null, label: null, notes: null, ...p };
}

/** The every-week days as `length` slots (at least the highest day used), order kept within a day. */
export function toSlots(days: readonly ProgramDay[], length: number): Slot[] {
  const every = days.filter((d) => d.week == null);
  const n = Math.max(length, ...every.map((d) => d.dayIndex + 1));
  const slots: Slot[] = Array.from({ length: n }, () => []);
  for (const d of every) slots[d.dayIndex]!.push(d);
  return slots;
}

/** Back to a flat list, each entry's day set from its slot's position. */
export function fromSlots(slots: readonly Slot[]): ProgramDay[] {
  return slots.flatMap((s, i) => s.map((d) => (d.dayIndex === i ? d : { ...d, dayIndex: i })));
}

/** Applies a slot edit to the flat list (days of other weeks are not part of it). */
export function editSlots(days: readonly ProgramDay[], length: number, fn: (slots: Slot[]) => Slot[]): ProgramDay[] {
  return fromSlots(fn(toSlots(days, length)));
}

/** What the day is: its first entry's kind; an empty day is a rest day. */
export function slotKind(s: Slot): DayKind {
  return s.find((d) => d.kind === 'workout')?.kind ?? s[0]?.kind ?? 'rest';
}

/** The day's name, kept on its first entry ("Heavy upper", "Zone 2 · 40 min"). */
export function slotLabel(s: Slot): string | null {
  return s[0]?.label ?? null;
}

/** "Push + Pull", "Zone 2 run", "Cardio", or null for a rest day without a name. */
export function slotTitle(s: Slot, name: (templateId: string | null) => string | null): string | null {
  const kind = slotKind(s);
  if (kind === 'workout')
    return s
      .filter((d) => d.kind === 'workout')
      .map((d) => name(d.templateId) ?? 'Choose a workout')
      .join(' + ');
  if (kind === 'rest') return slotLabel(s);
  return slotLabel(s) ?? (kind === 'cardio' ? 'Cardio' : 'Active recovery');
}

/** Moves a day to another position (drag or move up/down); the days between shift over. */
export function moveSlot(slots: readonly Slot[], from: number, to: number): Slot[] {
  return moveTo(slots, from, to);
}

/**
 * Makes the day a rest, cardio or recovery day, or a workout day. The first entry keeps its id
 * and name; a workout day keeps its workouts when it already was one.
 */
export function setSlotKind(s: Slot, kind: DayKind, dayIndex: number): Slot {
  if (kind === 'workout' && slotKind(s) === 'workout') return s;
  const first = s[0] ?? entry(dayIndex);
  return [{ ...first, kind, templateId: null }];
}

/** Sets the day's name (on its first entry; an empty day gets a rest entry to hold it). */
export function setSlotLabel(s: Slot, label: string | null, dayIndex: number): Slot {
  const [first, ...rest] = s.length ? s : [entry(dayIndex)];
  return [{ ...first!, label: label?.trim() ? label : null }, ...rest];
}

/** Puts `templateId` on the entry `entryId`, or adds it as another workout that day. */
export function setWorkout(s: Slot, templateId: string, dayIndex: number, entryId?: string | null): Slot {
  const work = s.filter((d) => d.kind === 'workout');
  if (entryId) return s.map((d) => (d.id === entryId ? { ...d, kind: 'workout' as const, templateId } : d));
  // The first workout of a day replaces its rest/cardio entry (keeping its id and name).
  if (!work.length) return [{ ...(s[0] ?? entry(dayIndex)), kind: 'workout', templateId }];
  // A workout entry still waiting for its workout takes it before a new one is added.
  const empty = work.find((d) => !d.templateId);
  if (empty) return s.map((d) => (d.id === empty.id ? { ...d, templateId } : d));
  return [...s, entry(dayIndex, { kind: 'workout', templateId })];
}

/** Removes one workout from a day; the last one leaves a rest day (its name kept). */
export function removeEntry(s: Slot, entryId: string, dayIndex: number): Slot {
  const left = s.filter((d) => d.id !== entryId);
  if (left.length) {
    const removedFirst = s[0]?.id === entryId;
    return removedFirst && s[0]?.label && !left[0]!.label ? [{ ...left[0]!, label: s[0].label }, ...left.slice(1)] : left;
  }
  const gone = s.find((d) => d.id === entryId);
  return [{ ...(gone ?? entry(dayIndex)), kind: 'rest', templateId: null }];
}

/** A copy of a day with new ids (the original's calendar rows stay with the original). */
function copyOf(s: Slot, dayIndex: number): Slot {
  return s.map((d) => ({ ...d, id: uuid(), dayIndex }));
}

/** Rotation: a copy of day `i` right after it (the cycle gets one day longer). */
export function duplicateSlot(slots: readonly Slot[], i: number): Slot[] {
  const next = [...slots];
  next.splice(i + 1, 0, copyOf(slots[i] ?? [], i + 1));
  return next;
}

/** Fixed weekdays: day `from` copied onto day `to` (what `to` planned is replaced). */
export function copySlotTo(slots: readonly Slot[], from: number, to: number): Slot[] {
  return slots.map((s, i) => (i === to ? copyOf(slots[from] ?? [], to) : s));
}

/** Rotation: removes day `i` (the cycle gets one day shorter). */
export function removeSlot(slots: readonly Slot[], i: number): Slot[] {
  return slots.filter((_, n) => n !== i);
}

/**
 * The every-week days to save for a cycle of `cycleDays`: empty days become rest days, days past
 * the end of the cycle are left out.
 */
export function daysForSave(days: readonly ProgramDay[], cycleDays: number): ProgramDay[] {
  return toSlots(days, cycleDays)
    .slice(0, cycleDays)
    .flatMap((s, i) => (s.length ? s.map((d) => ({ ...d, dayIndex: i })) : [entry(i)]));
}

/**
 * The plan's meta as the editor saves it: what was there (split, level, its run…) with the
 * schedule settings on top. A plan that repeats until the user stops it keeps `repeat: true`
 * (the same engine as generated and premade plans: db/repos/programs `repeats`, topped up as the
 * days pass); turning it off removes it. Fixed weekdays keep the weekday day 0 falls on.
 */
export function planMetaForSave(existing: ProgramMeta | null | undefined, o: { rotation: boolean; advance: RotationAdvance; weekStart: number; repeat: boolean }): ProgramMeta {
  const { repeat: _old, ...rest } = existing ?? {};
  return { ...rest, ...(o.rotation ? { advance: o.advance } : { weekStart: o.weekStart }), ...(o.repeat ? { repeat: true } : null) };
}
