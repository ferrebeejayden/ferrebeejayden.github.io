/**
 * The training plan editor: name, how the plan follows the calendar (fixed weekdays or a
 * rotation, and for rotations what happens when you miss a workout), how long it runs (a number
 * of weeks, or until you stop it: the repeating-plan engine generated plans use), and its days. Drag a day
 * (or use its move buttons) to reorder; tap it to make it a rest, cardio or recovery day, replace
 * its workout, add a second workout, name it, duplicate it or copy it to another weekday.
 * Saving an active plan keeps the user's own moves and swaps on the calendar.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { WEEKDAY_SHORT } from '@/core/dates';
import { uuid } from '@/core/ids';
import { advanceOf, getProgram, isRotation, planAnchor, repeats, saveProgram, validateProgram, type DayKind, type ProgramBlock, type ProgramDay, type RotationAdvance, type ScheduleMode } from '@/db/repos/programs';
import { listTemplates } from '@/db/repos/templates';
import { DragList } from '@/features/builder/DragList';
import { ScheduleStrip } from '@/features/plans/ScheduleStrip';
import {
  copySlotTo,
  daysForSave,
  duplicateSlot,
  editSlots,
  entry,
  moveSlot,
  planMetaForSave,
  removeEntry,
  removeSlot,
  setSlotKind,
  setSlotLabel,
  setWorkout,
  slotKind,
  slotLabel,
  slotTitle,
  toSlots,
  type Slot,
} from '@/features/training/planEditor';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { InfoButton } from '@/ui/components';
import { confirm, Segmented, Sheet, Stepper, TextField, toast, Toggle } from '@/ui/inputs';
import { Group, ListRow, Screen, Section } from '@/ui/layout';
import { Button, Card, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch as target } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

const KIND_LABEL: Record<DayKind, string> = { workout: 'Workout', rest: 'Rest', cardio: 'Cardio', active_recovery: 'Active recovery' };
const KIND_ICON = { workout: 'barbell-outline', rest: 'moon-outline', cardio: 'bicycle-outline', active_recovery: 'leaf-outline' } as const;
const MAX_CYCLE = 28;
const MIN_CYCLE = 2;

/** Picking a workout for a day: replace `entryId`, or add one when it is null. */
interface Choosing {
  entryId: string | null;
}

export default function ProgramEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { c } = useTheme();
  const prefs = usePrefs();
  const templates = useLive(listTemplates, [], ['workout_templates']);
  const [existing] = useState(() => (id ? getProgram(id) : null));
  const [name, setName] = useState(existing?.name ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [lengthWeeks, setLength] = useState(existing?.lengthWeeks ?? 8);
  const [cycleDays, setCycleState] = useState(existing?.cycleDays ?? 7);
  // Cycles of any length other than 7 days have always rotated, whatever their stored mode.
  const [mode, setModeState] = useState<ScheduleMode>(existing && isRotation(existing) ? 'rotation' : 'calendar');
  const [advance, setAdvance] = useState<RotationAdvance>(existing ? advanceOf(existing) : 'by_date');
  // Repeats until stopped: the length is then one block (deloads and blocks start again after it).
  const [repeat, setRepeat] = useState(() => (existing ? repeats(existing) : false));
  const rotation = mode === 'rotation';
  const unit = rotation ? 'cycle' : 'week';
  const [days, setDays] = useState<ProgramDay[]>(() => daysForSave(existing?.days ?? [], existing?.cycleDays ?? 7));
  // Week-by-week entries (a lighter week from the plan builder) are kept as they are.
  const [overrides] = useState<ProgramDay[]>(existing?.days.filter((d) => d.week != null) ?? []);
  const [blocks, setBlocks] = useState<ProgramBlock[]>(existing?.blocks ?? []);
  const [picking, setPicking] = useState<number | null>(null);
  const [choosing, setChoosing] = useState<Choosing | null>(null);
  const [dirty, setDirty] = useState(false);
  // Any edit marks the form dirty, so leaving asks before throwing changes away.
  const touch =
    <A extends unknown[]>(fn: (...a: A) => void) =>
    (...a: A) => {
      setDirty(true);
      fn(...a);
    };

  const slots = toSlots(days, cycleDays).slice(0, cycleDays);
  const edit = (fn: (s: Slot[]) => Slot[]) => {
    setDirty(true);
    setDays((ds) => editSlots(ds, cycleDays, fn));
  };
  const editSlot = (i: number, fn: (s: Slot) => Slot) => edit((ss) => ss.map((s, n) => (n === i ? fn(s) : s)));
  const setCycle = (n: number) => {
    setDirty(true);
    setCycleState(n);
  };
  const tname = (tid: string | null) => (tid ? (templates.find((t) => t.id === tid)?.name ?? 'Deleted workout') : null);
  const saveDays = daysForSave(days, cycleDays);
  const program = { name, lengthWeeks, cycleDays, days: [...saveDays, ...overrides], blocks };
  // Plain wording for the user (the validator speaks in storage terms).
  const err = validateProgram(program)?.replace('with a template', 'with a saved workout') ?? null;
  // Day 0 is the weekday the plan was made with (planAnchor), so a later "Week starts on" change never relabels it.
  const anchor = planAnchor(existing ?? {}, prefs.week_start);
  const dayLabel = (i: number) => (rotation ? `Day ${i + 1}` : WEEKDAY_SHORT[(i + anchor) % 7]!);
  const dayLong = (i: number) => (rotation ? `Day ${i + 1}` : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][(i + anchor) % 7]!);

  /** Fixed weekdays always use a 7-day week; a rotation keeps its days and can grow or shrink. */
  const setMode = async (m: ScheduleMode) => {
    if (m === mode) return;
    if (m === 'calendar' && cycleDays !== 7) {
      const lost = days.filter((d) => d.dayIndex >= 7 && d.kind !== 'rest').length;
      if (lost && !(await confirm({ title: 'Switch to fixed weekdays?', message: `A week has 7 days, so ${lost} planned day${lost === 1 ? '' : 's'} after day 7 will be removed.`, confirm: 'Switch' }))) return;
      setDays((ds) => ds.filter((d) => d.dayIndex < 7));
      setCycleState(7);
    }
    setDirty(true);
    setModeState(m);
  };

  const save = () => {
    if (err) return toast(err);
    const meta = planMetaForSave(existing?.meta, { rotation, advance, weekStart: anchor, repeat });
    const pid = saveProgram({
      id: existing?.id,
      name,
      description: description || null,
      goal: existing?.goal ?? null,
      lengthWeeks,
      cycleDays,
      notes: existing?.notes ?? null,
      days: program.days,
      blocks,
      scheduleMode: mode,
      meta,
    });
    setDirty(false);
    toast(existing ? (existing.status === 'active' ? 'Training plan updated · your moves and swaps are kept' : 'Training plan updated') : 'Training plan created');
    router.replace({ pathname: '/programs/[id]', params: { id: pid } });
  };

  const addDeload = touch(() =>
    setBlocks((b) => [...b, { id: uuid(), name: 'Deload', kind: 'deload', startWeek: lengthWeeks, endWeek: lengthWeeks, volumeTargets: {}, intensityNote: '~50–60% of normal volume, same exercises, ~10% lighter' }]),
  );
  const leave = async () => {
    if (dirty && !(await confirm({ title: 'Discard changes?', message: 'Your edits to this training plan haven’t been saved.', confirm: 'Discard', cancel: 'Keep editing', destructive: true }))) return;
    if (router.canGoBack()) router.back();
    else router.replace('/training');
  };
  const changeLength = touch((v: number) => {
    // Keep blocks inside the program; a deload in the last week follows the new last week.
    setBlocks((bs) => bs.map((b) => (b.endWeek > v || (b.kind === 'deload' && b.endWeek === lengthWeeks) ? { ...b, startWeek: Math.min(b.startWeek === b.endWeek ? v : b.startWeek, v), endWeek: v } : b)));
    setLength(v);
  });
  const closeDay = () => {
    setPicking(null);
    setChoosing(null);
  };
  const openDay = (i: number) => {
    setPicking(i);
    // A workout day with nothing chosen yet goes straight to the list of workouts.
    const s = slots[i] ?? [];
    setChoosing(slotKind(s) === 'workout' && !s.some((d) => d.templateId) ? { entryId: s.find((d) => d.kind === 'workout')?.id ?? null } : null);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= cycleDays || from === to) return;
    edit((ss) => moveSlot(ss, from, to));
  };

  const day = picking != null ? (slots[picking] ?? []) : null;
  const dayKind = day ? slotKind(day) : 'rest';
  const workouts = day ? day.filter((d) => d.kind === 'workout') : [];

  return (
    <Screen back onBack={() => void leave()} title={existing ? 'Edit training plan' : 'New training plan'} footer={<Button title="Save training plan" onPress={save} disabled={!!err} full />}>
      <TextField label="Name" value={name} onChangeText={touch(setName)} placeholder="e.g. Upper / Lower — 4 day" maxLength={60} />
      <TextField label="Description" value={description} onChangeText={touch(setDescription)} multiline placeholder="Goal, notes, progression approach" />
      <Card level={2} padded={space.md}>
        <Stack gap={space.sm}>
          <Row gap={6}>
            <Text variant="smallStrong" style={{ flex: 1 }}>
              How it follows the calendar
            </Text>
            <InfoButton topic="plan_schedule" />
          </Row>
          <Segmented
            accessibilityLabel="Schedule type"
            value={mode}
            onChange={(m) => void setMode(m)}
            options={[
              { value: 'calendar', label: 'Fixed weekdays' },
              { value: 'rotation', label: 'Rotation' },
            ]}
          />
          <Text variant="caption" tone="muted">
            {rotation
              ? `Workouts run in order through a ${cycleDays}-day cycle that repeats whatever the weekday (Push, Pull, Legs, Rest…).`
              : 'Each workout belongs to a weekday (Push on Monday), following your week start.'}{' '}
            Rest days are planned recovery and never count as missed.
          </Text>
          {rotation && (
            <Stack gap={space.xs}>
              <Text variant="smallStrong">If I miss a workout</Text>
              <Segmented
                accessibilityLabel="If I miss a workout"
                value={advance}
                onChange={(v) => (setDirty(true), setAdvance(v))}
                options={[
                  { value: 'by_date', label: 'Keep the calendar' },
                  { value: 'on_complete', label: 'Wait for me' },
                ]}
              />
              <Text variant="caption" tone="muted">
                {advance === 'on_complete'
                  ? 'The plan waits: a missed workout moves to the next day and the rest of the plan follows. You never skip a workout by missing a day.'
                  : 'Each day stays on its date. A missed workout shows as missed and the plan carries on with the next day.'}
              </Text>
            </Stack>
          )}
          <Row gap={space.md} justify="space-between" style={{ minHeight: target.min + 8 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="bodyStrong">Repeat until I stop it</Text>
              <Text variant="small" tone="muted">
                {repeat ? 'New days keep appearing on your calendar as the weeks pass.' : `Ends after ${lengthWeeks} ${unit}${lengthWeeks === 1 ? '' : 's'}.`}
              </Text>
            </View>
            <Toggle value={repeat} onChange={(v) => (setDirty(true), setRepeat(v))} label="Repeat until I stop it" />
          </Row>
          <Stepper
            showLabel
            label={repeat ? 'Block length' : 'Length'}
            hint={
              repeat
                ? `${rotation ? 'Cycles' : 'Weeks'} before blocks and deloads start again`
                : rotation
                  ? `Cycles · about ${Math.max(1, Math.round((lengthWeeks * cycleDays) / 7))} weeks`
                  : 'Weeks'
            }
            value={lengthWeeks}
            min={1}
            max={52}
            onChange={changeLength}
            format={(v) => (rotation ? `${v}×` : `${v} wk`)}
          />
          {rotation && <Stepper showLabel label="Cycle" hint="Days before it repeats" value={cycleDays} min={MIN_CYCLE} max={MAX_CYCLE} onChange={setCycle} format={(v) => `${v} d`} />}
        </Stack>
      </Card>

      <Section title={rotation ? 'Rotation' : 'Weekly schedule'} hint="Tap a day to change it. Drag the grip, or use the arrows, to reorder days.">
        <ScheduleStrip
          cells={slots.map((s, i) => ({ key: i, label: rotation ? `D${i + 1}` : dayLabel(i), title: slotTitle(s, tname) }))}
          onPress={openDay}
        />
        <DragList
          items={slots.map((s, i) => ({ s, i }))}
          keyOf={({ s, i }) => s[0]?.id ?? `empty-${i}`}
          gap={space.xs}
          onMove={move}
          handleLabel={({ i }) => `Reorder ${dayLong(i)}`}
          renderItem={({ s, i }, _n, { handle, dragging }) => {
            const kind = slotKind(s);
            const title = slotTitle(s, tname);
            const missing = kind === 'workout' && s.some((d) => d.kind === 'workout' && !d.templateId);
            const label = slotLabel(s);
            const sub = [kind === 'workout' ? label : null, s.filter((d) => d.kind === 'workout').length > 1 ? `${s.filter((d) => d.kind === 'workout').length} workouts` : null].filter(Boolean).join(' · ');
            return (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: dragging ? c.surface3 : c.surface2,
                  borderRadius: radius.lg,
                  paddingLeft: Platform.OS === 'web' ? space.xs : 0,
                  minHeight: 56,
                }}
              >
                {handle}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${dayLong(i)}: ${title ?? KIND_LABEL[kind]}${sub ? `, ${sub}` : ''}. Edit day`}
                  onPress={() => openDay(i)}
                  style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: 56, justifyContent: 'center', paddingVertical: space.sm, opacity: pressed ? 0.75 : 1 })}
                  {...insetFocus}
                >
                  <Row gap={space.sm}>
                    <Text variant="smallStrong" style={{ width: 48 }}>
                      {dayLabel(i)}
                    </Text>
                    <Icon name={KIND_ICON[kind]} size={16} color={kind === 'rest' ? c.textFaint : kind === 'workout' ? c.accent : c.info} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text variant="body" tone={kind === 'rest' ? 'muted' : missing ? 'warning' : 'default'} numberOfLines={2}>
                        {title ?? KIND_LABEL[kind]}
                      </Text>
                      {!!sub && (
                        <Text variant="caption" tone="muted" numberOfLines={1}>
                          {sub}
                        </Text>
                      )}
                    </View>
                  </Row>
                </Pressable>
                <IconButton name="chevron-up" label={`Move ${dayLong(i)} up`} onPress={() => move(i, i - 1)} disabled={i === 0} size={20} />
                <IconButton name="chevron-down" label={`Move ${dayLong(i)} down`} onPress={() => move(i, i + 1)} disabled={i === cycleDays - 1} size={20} />
              </View>
            );
          }}
        />
        {rotation && (
          <Button
            title="Add a day"
            icon="add"
            variant="ghost"
            disabled={cycleDays >= MAX_CYCLE}
            onPress={() => {
              setCycle(cycleDays + 1);
              setDays((ds) => [...ds.filter((d) => d.dayIndex < cycleDays), entry(cycleDays)]);
            }}
          />
        )}
        {overrides.length > 0 && (
          <Card level={2} padded={space.md}>
            <Row gap={space.sm} align="flex-start">
              <Icon name="lock-closed-outline" size={16} color={c.textMuted} style={{ marginTop: 2 }} />
              <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                {overrides.length} day{overrides.length === 1 ? '' : 's'} in specific {unit}s (such as a lighter {unit}) {overrides.length === 1 ? 'is' : 'are'} set by the plan and stay as{' '}
                {overrides.length === 1 ? 'it is' : 'they are'}. Changes here apply to the usual {unit}.
              </Text>
            </Row>
          </Card>
        )}
      </Section>

      <Section title="Blocks & deloads" action="Add deload" onAction={addDeload}>
        {blocks.length === 0 && (
          <Text variant="small" tone="muted">
            Optional. Add training blocks (accumulation, intensification) and deload weeks. Deload weeks lower suggested loads automatically.
          </Text>
        )}
        {blocks.map((b) => (
          <Card key={b.id} level={2} padded={space.md}>
            <Stack gap={space.sm}>
              <Row justify="space-between">
                <TextField containerStyle={{ flex: 1 }} value={b.name} onChangeText={touch((v: string) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, name: v } : x))))} accessibilityLabel="Block name" />
                <IconButton name="trash-outline" label={`Remove ${b.name}`} onPress={touch(() => setBlocks((bs) => bs.filter((x) => x.id !== b.id)))} />
              </Row>
              <Row gap={space.xs} wrap>
                {(['accumulation', 'intensification', 'realization', 'deload', 'maintenance'] as const).map((k) => (
                  <Chip key={k} label={k[0].toUpperCase() + k.slice(1)} selected={b.kind === k} onPress={touch(() => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, kind: k } : x))))} />
                ))}
              </Row>
              <Stepper
                showLabel
                label={`From ${unit}`}
                value={b.startWeek}
                min={1}
                max={lengthWeeks}
                onChange={touch((v: number) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, startWeek: v, endWeek: Math.max(v, x.endWeek) } : x))))}
              />
              <Stepper showLabel label={`To ${unit}`} value={b.endWeek} min={b.startWeek} max={lengthWeeks} onChange={touch((v: number) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, endWeek: v } : x))))} />
            </Stack>
          </Card>
        ))}
        <Button
          title="Add training block"
          variant="ghost"
          icon="add"
          onPress={touch(() => setBlocks((b) => [...b, { id: uuid(), name: `Block ${b.length + 1}`, kind: 'accumulation', startWeek: 1, endWeek: lengthWeeks, volumeTargets: {}, intensityNote: null }]))}
        />
      </Section>
      {err && name ? (
        <Text variant="small" tone="warning">
          {err}
        </Text>
      ) : null}

      <Sheet
        visible={picking != null}
        onClose={closeDay}
        title={picking != null ? dayLong(picking) : ''}
        footer={choosing ? <Button title="Back" icon="arrow-back" variant="secondary" onPress={() => setChoosing(null)} /> : <Button title="Done" onPress={closeDay} />}
      >
        {picking != null && day && (
          <Stack gap={space.md}>
            <Row gap={space.xs} wrap accessibilityLabel="Day type">
              {(Object.keys(KIND_LABEL) as DayKind[]).map((k) => (
                <Chip
                  key={k}
                  label={KIND_LABEL[k]}
                  selected={dayKind === k}
                  onPress={() => {
                    editSlot(picking, (s) => setSlotKind(s, k, picking));
                    const first = day[0];
                    if (k === 'workout' && dayKind !== 'workout') setChoosing({ entryId: first?.id ?? null });
                    else setChoosing(null);
                  }}
                />
              ))}
            </Row>
            {choosing ? (
              <Stack gap={space.xs}>
                <Text variant="smallStrong">{choosing.entryId && workouts.some((w) => w.id === choosing.entryId && w.templateId) ? 'Replace with' : workouts.some((w) => w.templateId) ? 'Add a workout' : 'Choose a workout'}</Text>
                <Group>
                  {templates.map((t) => (
                    <ListRow
                      key={t.id}
                      dense
                      title={t.name}
                      subtitle={t.exercise_names ?? undefined}
                      subtitleLines={1}
                      right={choosing.entryId && day.find((d) => d.id === choosing.entryId)?.templateId === t.id ? <Icon name="checkmark-circle" size={20} color={c.accent} /> : undefined}
                      onPress={() => {
                        editSlot(picking, (s) => setWorkout(s, t.id, picking, choosing.entryId));
                        setChoosing(null);
                      }}
                    />
                  ))}
                </Group>
                {!templates.length && <Text tone="muted">Build a workout first (Training › Build a workout).</Text>}
              </Stack>
            ) : (
              <>
                {dayKind === 'workout' && (
                  <Stack gap={space.xs}>
                    <Group>
                      {workouts.map((w, n) => (
                        <ListRow
                          key={w.id}
                          icon="barbell-outline"
                          title={tname(w.templateId) ?? 'Choose a workout'}
                          subtitle={workouts.length > 1 ? `Workout ${n + 1} of ${workouts.length}` : undefined}
                          right={
                            <Row gap={0}>
                              <Button size="sm" variant="ghost" title={w.templateId ? 'Replace' : 'Choose'} accessibilityLabel={`${w.templateId ? 'Replace' : 'Choose'} ${tname(w.templateId) ?? 'workout'}`} onPress={() => setChoosing({ entryId: w.id })} />
                              {workouts.length > 1 && <IconButton name="close" label={`Remove ${tname(w.templateId) ?? 'workout'} from ${dayLong(picking)}`} onPress={() => editSlot(picking, (s) => removeEntry(s, w.id, picking))} size={20} />}
                            </Row>
                          }
                        />
                      ))}
                    </Group>
                    {workouts.some((w) => w.templateId) && (
                      <Button
                        title={workouts.length > 1 ? 'Add another workout' : 'Add a second workout'}
                        icon="add"
                        variant="secondary"
                        onPress={() => setChoosing({ entryId: null })}
                        accessibilityHint="For two sessions on one day, like lifting in the morning and a run later"
                      />
                    )}
                  </Stack>
                )}
                <TextField
                  label="Day name (optional)"
                  value={slotLabel(day) ?? ''}
                  onChangeText={(v) => editSlot(picking, (s) => setSlotLabel(s, v || null, picking))}
                  placeholder={dayKind === 'workout' ? 'e.g. Heavy upper' : dayKind === 'cardio' ? 'e.g. Zone 2 · 40 min' : dayKind === 'rest' ? 'e.g. Full rest' : 'e.g. Walk + mobility'}
                  maxLength={40}
                />
                {rotation ? (
                  <Row gap={space.sm} wrap>
                    <Button
                      title="Duplicate day"
                      icon="copy-outline"
                      variant="secondary"
                      disabled={cycleDays >= MAX_CYCLE}
                      onPress={() => {
                        setDays((ds) => editSlots(ds, cycleDays, (ss) => duplicateSlot(ss.slice(0, cycleDays), picking)));
                        setCycle(cycleDays + 1);
                        toast(`${dayLabel(picking)} copied to Day ${picking + 2}`);
                        closeDay();
                      }}
                    />
                    <Button
                      title="Remove day"
                      icon="trash-outline"
                      variant="ghost"
                      disabled={cycleDays <= MIN_CYCLE}
                      onPress={() => {
                        setDays((ds) => editSlots(ds, cycleDays, (ss) => removeSlot(ss.slice(0, cycleDays), picking)));
                        setCycle(cycleDays - 1);
                        closeDay();
                      }}
                    />
                  </Row>
                ) : (
                  <Stack gap={space.xs}>
                    <Text variant="smallStrong">Copy this day to</Text>
                    <Row gap={space.xs} wrap>
                      {slots.map((_, n) =>
                        n === picking ? null : (
                          <Chip
                            key={n}
                            label={dayLabel(n)}
                            accessibilityLabel={`Copy to ${dayLong(n)}${slotKind(slots[n]!) === 'rest' ? '' : `, replacing ${slotTitle(slots[n]!, tname) ?? 'it'}`}`}
                            onPress={() => {
                              edit((ss) => copySlotTo(ss, picking, n));
                              toast(`Copied to ${dayLong(n)}`);
                            }}
                          />
                        ),
                      )}
                    </Row>
                  </Stack>
                )}
              </>
            )}
          </Stack>
        )}
      </Sheet>
    </Screen>
  );
}
