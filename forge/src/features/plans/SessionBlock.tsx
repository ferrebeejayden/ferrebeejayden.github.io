import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { slotCandidates, sessionStats, timedSetSec, type EquipmentContext } from '@/core/training/planResolve';
import type { ExerciseLookup, PlanExercise, PlanSession } from '@/core/training/planTypes';
import { getSlot } from '@/core/training/slots';
import { estimateLabel, groupsLabel } from '@/core/training/templateStats';
import { EQUIPMENT_LABELS, type MuscleGroup } from '@/core/types';
import { blockedSwaps, substitutesFor } from '@/db/repos/exercises';
import { openExercisePicker } from '@/features/exercises/picker';
import { useLive } from '@/hooks/useLive';
import { InfoButton, MetaRow, useMuscleColor } from '@/ui/components';
import { Sheet, Stepper, SwitchRow, TextField, toast } from '@/ui/inputs';
import { ListRow } from '@/ui/layout';
import { Button, Card, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { sessionContext } from './equipment';
import { exerciseLine, restLabel } from './format';

export interface SessionEdits {
  rename: (name: string) => void;
  swap: (index: number, exerciseId: string) => void;
  sets: (index: number, sets: number) => void;
  move: (index: number, dir: -1 | 1) => void;
  remove: (index: number) => void;
  /** 1.5 (optional, so older callers keep working): the rest of the prescription. */
  reps?: (index: number, min: number, max: number) => void;
  rir?: (index: number, rir: number | null) => void;
  rest?: (index: number, sec: number) => void;
  warmups?: (index: number, n: number) => void;
  duration?: (index: number, sec: number) => void;
  notes?: (index: number, text: string) => void;
  /** Add exercises chosen in the exercise picker, at the end. */
  add?: (exerciseIds: string[]) => void;
  /** 1.7: lock or unlock an exercise (plans the builder generates): rebuilding keeps it. */
  lock?: (index: number, locked: boolean) => void;
}

const NUMBER = 26;
const restText = (sec: number) => (sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec} s`);
const timeText = (sec: number) => (sec >= 120 ? `${Math.round(sec / 60)} min` : `${sec} s`);

/** Small heading inside the exercise sheet. */
function SheetLabel({ children }: { children: string }) {
  return (
    <Text variant="overline" tone="muted" accessibilityRole="header">
      {children}
    </Text>
  );
}

/** The prescription controls for one exercise: sets, reps or time, effort, rest and warm-ups. */
function Prescription({ e, index, edits, timed }: { e: PlanExercise; index: number; edits: SessionEdits; timed: number | null }) {
  const { c } = useTheme();
  const lo = e.repMin ?? e.repMax ?? 8;
  const hi = e.repMax ?? e.repMin ?? 12;
  return (
    <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, paddingHorizontal: space.md }}>
      <Stepper showLabel label="Working sets" value={e.sets} min={1} max={10} onChange={(v) => edits.sets(index, v)} />
      {timed != null && edits.duration ? (
        <Stepper showLabel label="Time per set" value={timed} min={5} max={7200} step={timed >= 300 ? 60 : timed >= 60 ? 15 : 5} format={timeText} onChange={(v) => edits.duration!(index, v)} />
      ) : null}
      {timed == null && edits.reps ? (
        <>
          <Stepper showLabel label="Reps, low end" value={lo} min={1} max={50} onChange={(v) => edits.reps!(index, v, Math.max(v, hi))} />
          <Stepper showLabel label="Reps, high end" value={hi} min={1} max={50} onChange={(v) => edits.reps!(index, Math.min(lo, v), v)} />
        </>
      ) : null}
      {timed == null && edits.rir ? (
        <Stepper showLabel label="Reps in reserve" hint="Reps left in the tank on each working set" value={e.rir ?? 2} min={0} max={5} onChange={(v) => edits.rir!(index, v)} />
      ) : null}
      {edits.rest ? <Stepper showLabel label="Rest between sets" value={e.restSec} min={0} max={600} step={15} format={restText} onChange={(v) => edits.rest!(index, v)} /> : null}
      {edits.warmups ? <Stepper showLabel label="Warm-up sets" hint="Lighter sets before the working sets" value={e.warmups ?? 0} min={0} max={5} onChange={(v) => edits.warmups!(index, v)} /> : null}
    </View>
  );
}

/**
 * One workout of a plan: header (name, focus, where it falls in the week, size) and its
 * exercises. With `edits`, tapping an exercise opens a sheet to change its sets, reps, effort,
 * rest, warm-ups and notes, move it, swap it (same movement first, with reasons, or any
 * exercise from the picker) or remove it; exercises can also be added. Hidden exercises are
 * never offered.
 */
export function SessionBlock({
  session,
  lookup,
  days,
  group,
  edits,
  ctx,
  action,
}: {
  session: PlanSession;
  lookup: ExerciseLookup;
  days?: string;
  group?: MuscleGroup | null;
  edits?: SessionEdits;
  ctx?: EquipmentContext;
  action?: { label: string; icon?: 'play' | 'eye-outline'; onPress: () => void };
}) {
  const { c } = useTheme();
  const groupColor = useMuscleColor();
  const stats = sessionStats(session, lookup);
  const [open, setOpen] = useState<number | null>(null);
  // Opened from the swap button: the sheet shows only the swaps.
  const [swapOnly, setSwapOnly] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [name, setName] = useState(session.name);
  const color = group ? groupColor(group) : c.accent;
  const current = open != null ? session.exercises[open] : null;
  const used = new Set(session.exercises.map((e) => e.exerciseId));
  // 1.5.1: a workout trained somewhere else ("Home dumbbells") swaps within that place; hidden
  // and avoided exercises and ones far above the person's level are never offered.
  const sctx = ctx ? sessionContext(session, ctx) : undefined;
  const place = session.equipment ? { equipment: session.equipment } : { anyEquipment: true };
  const candidates = current && sctx ? slotCandidates(current.slot, sctx, lookup) : [];
  const blocked = useLive(
    () => (current ? blockedSwaps(current.exerciseId, candidates, place) : new Set<string>()),
    [current?.exerciseId, candidates.join(','), JSON.stringify(session.equipment ?? null)],
    ['exercise_prefs', 'profile', 'gyms'],
  );
  const options = current ? candidates.filter((id) => id === current.exerciseId || (!used.has(id) && !blocked.has(id))).slice(0, 8) : [];
  const reasons =
    current && options.length > 1
      ? new Map(substitutesFor(current.exerciseId, { ...place, only: options.filter((id) => id !== current.exerciseId) }).map((x) => [x.id, x.reasons.slice(0, 2).join(' · ')]))
      : new Map<string, string>();
  const close = () => {
    setOpen(null);
    setSwapOnly(false);
    setWhyOpen(false);
  };
  const timed = current ? timedSetSec(current, lookup, current.exerciseId) : null;
  const full = !!edits?.reps;

  const pickAnother = (i: number, from: string) => {
    close();
    openExercisePicker({
      title: 'Swap exercise',
      replacing: from,
      equipment: session.equipment ?? null,
      onPick: ({ ids }) => {
        const id = ids[0];
        if (!id || id === from) return;
        if (used.has(id)) toast('That exercise is already in this workout');
        else edits?.swap(i, id);
      },
    });
  };
  const addExercises = () => {
    if (!edits?.add) return;
    openExercisePicker({
      multi: true,
      title: `Add to ${session.name}`,
      onPick: ({ ids }) => {
        const fresh = ids.filter((id) => !used.has(id));
        if (fresh.length) edits.add!(fresh);
        if (fresh.length < ids.length) toast('Exercises already in this workout were skipped');
      },
    });
  };

  return (
    <Card padded={false} style={{ overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: 4, backgroundColor: color }} />
        <Stack gap={space.xs} style={{ flex: 1, padding: space.lg, paddingBottom: space.sm }}>
          <Row justify="space-between" align="flex-start" gap={space.sm}>
            <Stack gap={2} style={{ flex: 1 }}>
              <Text variant="h3" accessibilityRole="header" numberOfLines={2}>
                {session.name}
              </Text>
              <Text variant="small" tone="muted" numberOfLines={2}>
                {session.focus || groupsLabel(stats.groups)}
                {days ? ` · ${days}` : ''}
              </Text>
            </Stack>
            {edits && (
              <IconButton
                name="pencil-outline"
                label={`Rename ${session.name}`}
                size={18}
                onPress={() => {
                  setName(session.name);
                  setRenaming(true);
                }}
              />
            )}
          </Row>
          <MetaRow
            items={[
              { icon: 'list-outline', label: `${stats.exercises} exercises` },
              { icon: 'layers-outline', label: `${stats.workingSets} sets` },
              stats.minutes > 0 && { icon: 'time-outline', label: estimateLabel(stats) },
            ]}
          />
        </Stack>
      </View>
      <View style={{ borderTopWidth: 1, borderTopColor: c.border }}>
        {session.exercises.map((e, i) => {
          const info = lookup(e.exerciseId);
          const row = (
            <Row gap={space.md} style={{ minHeight: touch.min + 8, paddingVertical: space.sm, paddingHorizontal: space.lg }}>
              <View style={{ width: NUMBER, height: NUMBER, borderRadius: radius.pill, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Text variant="caption" tone="muted" tabular>
                  {i + 1}
                </Text>
              </View>
              <Stack gap={1} style={{ flex: 1 }}>
                <Row gap={4} align="flex-start">
                  <Text variant="bodyStrong" numberOfLines={2} style={{ flexShrink: 1 }}>
                    {info?.name ?? 'Exercise unavailable'}
                  </Text>
                  {e.locked ? <Icon name="lock-closed" size={13} color={c.accent} style={{ marginTop: 3 }} /> : null}
                </Row>
                <Text variant="small" tone="muted" numberOfLines={2}>
                  {exerciseLine(e, lookup)} · {restLabel(e.restSec)}
                </Text>
                {e.notes ? (
                  <Text variant="caption" tone="faint" numberOfLines={1}>
                    {e.notes}
                  </Text>
                ) : null}
              </Stack>
              {edits && <Icon name="ellipsis-horizontal" size={18} color={c.textFaint} />}
            </Row>
          );
          return (
            <View key={`${e.exerciseId}-${i}`}>
              {/* The divider is inset to the text; the row itself keeps the full width. */}
              {i > 0 && <View style={{ height: 1, backgroundColor: c.border, marginLeft: space.lg + NUMBER + space.md }} />}
              {edits ? (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${info?.name ?? 'Exercise'}${e.locked ? ', locked' : ''}, ${exerciseLine(e, lookup)}${e.notes ? `. Note: ${e.notes}` : ''}. Edit`}
                    onPress={() => setOpen(i)}
                    style={({ pressed }) => ({ flex: 1, minWidth: 0, backgroundColor: pressed ? c.surface2 : 'transparent' })}
                  >
                    {row}
                  </Pressable>
                  {ctx ? (
                    <IconButton
                      name="swap-horizontal"
                      label={`Swap ${info?.name ?? 'exercise'}`}
                      size={18}
                      onPress={() => {
                        setSwapOnly(true);
                        setOpen(i);
                      }}
                      style={{ marginRight: space.xs }}
                    />
                  ) : null}
                </View>
              ) : (
                row
              )}
            </View>
          );
        })}
        {!session.exercises.length && (
          <Text variant="small" tone="muted" style={{ padding: space.lg }}>
            {edits?.add ? 'No exercises yet. Add some to finish this workout.' : 'No exercises left in this workout.'}
          </Text>
        )}
      </View>
      {edits?.add && (
        <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingHorizontal: space.sm, paddingVertical: space.xs }}>
          <Button title="Add exercise" icon="add" variant="ghost" size="sm" onPress={addExercises} style={{ alignSelf: 'flex-start' }} />
        </View>
      )}
      {action && (
        <View style={{ padding: space.md, paddingTop: 0 }}>
          <Button title={action.label} icon={action.icon} variant="secondary" size="sm" onPress={action.onPress} full />
        </View>
      )}

      {edits && (
        <Sheet visible={current != null} onClose={close} title={current ? `${swapOnly ? 'Swap ' : ''}${lookup(current.exerciseId)?.name ?? 'exercise'}` : ''}>
          {current && open != null && (
            <Stack gap={space.lg}>
              <Text variant="small" tone="muted">
                {getSlot(current.slot)?.label ?? 'Exercise'} · {exerciseLine(current, lookup)} · {restLabel(current.restSec)}
              </Text>
              {!swapOnly && current.why?.length ? (
                <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: c.border }}>
                  <Button
                    title="Why this exercise?"
                    icon="bulb-outline"
                    iconRight={whyOpen ? 'chevron-up' : 'chevron-down'}
                    variant="ghost"
                    size="sm"
                    aria-expanded={whyOpen}
                    onPress={() => setWhyOpen(!whyOpen)}
                    style={{ alignSelf: 'flex-start' }}
                  />
                  {whyOpen && (
                    <Stack gap={space.xs} style={{ paddingHorizontal: space.md, paddingBottom: space.md }}>
                      {current.why.map((r) => (
                        <Row key={r} gap={space.sm} align="flex-start">
                          <Icon name="checkmark-circle-outline" size={14} color={c.success} style={{ marginTop: 2 }} />
                          <Text variant="small" tone="muted" style={{ flex: 1 }}>
                            {r}
                          </Text>
                        </Row>
                      ))}
                    </Stack>
                  )}
                </View>
              ) : null}
              {!swapOnly && edits.lock ? (
                <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }}>
                  <SwitchRow icon="lock-closed-outline" label="Lock in my plan" hint="Rebuilding the plan always keeps this exercise in this workout." value={!!current.locked} onChange={(v) => edits.lock!(open, v)} />
                </View>
              ) : null}
              {!swapOnly && (
                <>
                  <Stack gap={space.xs}>
                    <SheetLabel>Sets and reps</SheetLabel>
                    <Prescription e={current} index={open} edits={edits} timed={timed} />
                    {full && (
                      <Row gap={space.md} wrap style={{ marginTop: space.xs }}>
                        <Row gap={2}>
                          <Text variant="caption" tone="muted">
                            Reps in reserve
                          </Text>
                          <InfoButton topic="rir" size={16} label="About reps in reserve" />
                        </Row>
                        <Row gap={2}>
                          <Text variant="caption" tone="muted">
                            Rest between sets
                          </Text>
                          <InfoButton topic="rest" size={16} label="About rest between sets" />
                        </Row>
                      </Row>
                    )}
                  </Stack>
                  {edits.notes && (
                    <TextField
                      key={`${session.key}-${open}`}
                      label="Note"
                      hint="Shown during the workout, e.g. “Pause at the bottom”"
                      defaultValue={current.notes ?? ''}
                      onChangeText={(t) => edits.notes!(open, t)}
                      maxLength={500}
                      multiline
                    />
                  )}
                  <Stack gap={space.xs}>
                    <SheetLabel>Order</SheetLabel>
                    <Row gap={space.sm}>
                      <Button title="Move up" icon="arrow-up" variant="secondary" size="sm" disabled={open === 0} onPress={() => (edits.move(open, -1), setOpen(open - 1))} style={{ flex: 1 }} />
                      <Button
                        title="Move down"
                        icon="arrow-down"
                        variant="secondary"
                        size="sm"
                        disabled={open === session.exercises.length - 1}
                        onPress={() => (edits.move(open, 1), setOpen(open + 1))}
                        style={{ flex: 1 }}
                      />
                    </Row>
                  </Stack>
                </>
              )}
              <Stack gap={space.xs}>
                <Row gap={4}>
                  <SheetLabel>Swap for</SheetLabel>
                  <InfoButton topic="premade_substitutes" size={16} label="About swapping exercises" />
                </Row>
                {options.length > 1 && (
                  <>
                    <Text variant="caption" tone="muted">
                      {`The same movement with ${session.equipment ? session.equipment.label.toLowerCase() : 'your equipment'}. Sets, reps and rest stay the same.`}
                    </Text>
                    <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }}>
                      {options.map((id, k) => {
                        const x = lookup(id);
                        if (!x) return null;
                        const sel = id === current.exerciseId;
                        const why = reasons.get(id);
                        const sub = sel ? `${EQUIPMENT_LABELS[x.equipment]} · current` : why ? `${EQUIPMENT_LABELS[x.equipment]} · ${why}` : EQUIPMENT_LABELS[x.equipment];
                        return (
                          <View key={id} style={k > 0 ? { borderTopWidth: 1, borderTopColor: c.border } : undefined}>
                            <ListRow
                              dense
                              title={x.name}
                              subtitle={sub}
                              chevron={false}
                              right={sel ? <Icon name="checkmark-circle" size={20} color={c.accent} /> : undefined}
                              accessibilityLabel={`${x.name}, ${sub}`}
                              onPress={sel ? undefined : () => (edits.swap(open, id), close())}
                            />
                          </View>
                        );
                      })}
                    </View>
                  </>
                )}
                <Button title="Choose another exercise" icon="search-outline" variant="secondary" size="sm" onPress={() => pickAnother(open, current.exerciseId)} style={{ alignSelf: 'flex-start' }} />
              </Stack>
              {!swapOnly && (
                <Button
                  title="Remove exercise"
                  icon="trash-outline"
                  variant="ghost"
                  disabled={session.exercises.length <= 1 && !edits.add}
                  onPress={() => {
                    edits.remove(open);
                    close();
                  }}
                />
              )}
            </Stack>
          )}
        </Sheet>
      )}
      {edits && (
        <Sheet
          visible={renaming}
          onClose={() => setRenaming(false)}
          title="Rename workout"
          footer={
            <Button
              title="Save name"
              disabled={!name.trim()}
              full
              onPress={() => {
                edits.rename(name.trim());
                setRenaming(false);
              }}
            />
          }
        >
          <TextField label="Name" value={name} onChangeText={setName} maxLength={60} autoFocus />
        </Sheet>
      )}
    </Card>
  );
}
