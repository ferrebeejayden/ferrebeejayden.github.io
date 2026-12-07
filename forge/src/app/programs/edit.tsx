import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { WEEKDAY_SHORT } from '@/core/dates';
import { uuid } from '@/core/ids';
import { getProgram, saveProgram, validateProgram, type DayKind, type ProgramBlock, type ProgramDay } from '@/db/repos/programs';
import { listTemplates } from '@/db/repos/templates';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { confirm, Sheet, Stepper, TextField, toast } from '@/ui/inputs';
import { ListRow, Screen, Section } from '@/ui/layout';
import { Button, Card, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const KIND_LABEL: Record<DayKind, string> = { workout: 'Workout', rest: 'Rest', cardio: 'Cardio', active_recovery: 'Active recovery' };

export default function ProgramEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { c } = useTheme();
  const prefs = usePrefs();
  const templates = useLive(listTemplates, [], ['workout_templates']);
  const existing = id ? getProgram(id) : null;
  const [name, setName] = useState(existing?.name ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [lengthWeeks, setLength] = useState(existing?.lengthWeeks ?? 8);
  const [cycleDays, setCycle] = useState(existing?.cycleDays ?? 7);
  const [days, setDays] = useState<ProgramDay[]>(existing?.days.filter((d) => d.week == null) ?? []);
  const [overrides] = useState<ProgramDay[]>(existing?.days.filter((d) => d.week != null) ?? []);
  const [blocks, setBlocks] = useState<ProgramBlock[]>(existing?.blocks ?? []);
  const [picking, setPicking] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  // Any edit marks the form dirty, so leaving asks before throwing changes away.
  const touch =
    <A extends unknown[]>(fn: (...a: A) => void) =>
    (...a: A) => {
      setDirty(true);
      fn(...a);
    };

  const dayAt = (i: number) => days.find((d) => d.dayIndex === i);
  const setDay = (i: number, p: Partial<ProgramDay>) =>
    setDays((ds) => {
      const cur = ds.find((d) => d.dayIndex === i) ?? { id: uuid(), dayIndex: i, week: null, kind: 'rest' as DayKind, templateId: null, label: null, notes: null };
      return [...ds.filter((d) => d.dayIndex !== i), { ...cur, ...p }].sort((a, b) => a.dayIndex - b.dayIndex);
    });
  const allDays = Array.from({ length: cycleDays }, (_, i) => dayAt(i) ?? { id: `rest-${i}`, dayIndex: i, week: null, kind: 'rest' as DayKind, templateId: null, label: null, notes: null });
  const program = { name, lengthWeeks, cycleDays, days: [...allDays, ...overrides], blocks };
  const err = validateProgram(program);
  const dayLabel = (i: number) => (cycleDays === 7 ? WEEKDAY_SHORT[(i + prefs.week_start) % 7] : `Day ${i + 1}`);

  const save = () => {
    if (err) return toast(err);
    const pid = saveProgram({
      id: existing?.id,
      name,
      description: description || null,
      goal: null,
      lengthWeeks,
      cycleDays,
      notes: null,
      days: program.days.map((d) => ({ ...d, id: d.id.startsWith('rest-') ? uuid() : d.id })),
      blocks,
    });
    setDirty(false);
    toast(existing ? (existing.status === 'active' ? 'Training plan updated · upcoming days rescheduled' : 'Training plan updated') : 'Training plan created');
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

  return (
    <Screen back onBack={() => void leave()} title={existing ? 'Edit training plan' : 'Build a training plan'} footer={<Button title="Save training plan" onPress={save} disabled={!!err} full />}>
      <TextField label="Name" value={name} onChangeText={touch(setName)} placeholder="e.g. Upper / Lower — 4 day" maxLength={60} />
      <TextField label="Description" value={description} onChangeText={touch(setDescription)} multiline placeholder="Goal, notes, progression approach" />
      <Card level={2} padded={space.md}>
        <Stack gap={space.xs}>
          <Stepper showLabel label="Length" hint="Weeks" value={lengthWeeks} min={1} max={52} onChange={changeLength} format={(v) => `${v} wk`} />
          <Stepper showLabel label="Cycle" hint={cycleDays === 7 ? 'Weekly' : 'Days before it repeats'} value={cycleDays} min={1} max={14} onChange={touch(setCycle)} format={(v) => `${v} d`} />
        </Stack>
      </Card>
      <Text variant="caption" tone="muted">
        {cycleDays === 7 ? 'Weekly schedule — days follow your week start.' : `A rotating ${cycleDays}-day cycle (e.g. push/pull/legs/rest).`} Rest days are planned recovery and never count as missed.
      </Text>

      <Section title="Schedule">
        <Stack gap={space.xs}>
          {allDays.map((d) => {
            const tpl = templates.find((t) => t.id === d.templateId);
            return (
              <Card
                key={d.dayIndex}
                level={2}
                padded={space.md}
                onPress={() => setPicking(d.dayIndex)}
                accessibilityLabel={`${dayLabel(d.dayIndex)}: ${d.kind === 'workout' ? (tpl?.name ?? 'workout, none chosen') : (d.label ?? KIND_LABEL[d.kind])}. Edit day`}
              >
                <Row gap={space.md} style={{ minHeight: 24 }}>
                  <Text variant="smallStrong" style={{ width: 48 }}>
                    {dayLabel(d.dayIndex)}
                  </Text>
                  <Text variant="body" tone={d.kind === 'rest' ? 'muted' : d.kind === 'workout' && !tpl ? 'warning' : 'default'} style={{ flex: 1 }} numberOfLines={1}>
                    {d.kind === 'workout' ? (tpl?.name ?? 'Choose a workout') : (d.label ?? KIND_LABEL[d.kind])}
                  </Text>
                  <Icon name="chevron-forward" size={18} color={c.textFaint} />
                </Row>
              </Card>
            );
          })}
        </Stack>
      </Section>

      <Section title="Blocks & deloads" action="Add deload" onAction={addDeload}>
        {blocks.length === 0 && (
          <Text variant="small" tone="muted">
            Optional. Add training blocks (accumulation, intensification) and deload weeks — deload weeks lower suggested loads automatically.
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
                label="From week"
                value={b.startWeek}
                min={1}
                max={lengthWeeks}
                onChange={touch((v: number) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, startWeek: v, endWeek: Math.max(v, x.endWeek) } : x))))}
              />
              <Stepper showLabel label="To week" value={b.endWeek} min={b.startWeek} max={lengthWeeks} onChange={touch((v: number) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, endWeek: v } : x))))} />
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

      <Sheet visible={picking != null} onClose={() => setPicking(null)} title={picking != null ? dayLabel(picking) : ''}>
        {picking != null && (
          <Stack gap={space.md}>
            <Row gap={space.xs} wrap accessibilityLabel="Day type">
              {(Object.keys(KIND_LABEL) as DayKind[]).map((k) => (
                <Chip key={k} label={KIND_LABEL[k]} selected={allDays[picking].kind === k} onPress={touch(() => setDay(picking, { kind: k, templateId: k === 'workout' ? allDays[picking].templateId : null }))} />
              ))}
            </Row>
            {allDays[picking].kind === 'workout' ? (
              <View>
                {templates.map((t) => (
                  <ListRow
                    key={t.id}
                    title={t.name}
                    subtitle={t.exercise_names ?? undefined}
                    right={allDays[picking].templateId === t.id ? <Icon name="checkmark-circle" size={20} color={c.accent} /> : undefined}
                    onPress={() => (setDirty(true), setDay(picking, { kind: 'workout', templateId: t.id }), setPicking(null))}
                  />
                ))}
                {!templates.length && <Text tone="muted">Build a workout first (Training › Build a workout).</Text>}
              </View>
            ) : (
              <TextField
                label="Label (optional)"
                value={allDays[picking].label ?? ''}
                onChangeText={touch((v: string) => setDay(picking, { label: v || null }))}
                placeholder={allDays[picking].kind === 'cardio' ? 'e.g. Zone 2 — 40 min' : 'e.g. Walk + mobility'}
              />
            )}
          </Stack>
        )}
      </Sheet>
    </Screen>
  );
}
