import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { WEEKDAY_SHORT } from '@/core/dates';
import { uuid } from '@/core/ids';
import { getProgram, saveProgram, validateProgram, type DayKind, type ProgramBlock, type ProgramDay } from '@/db/repos/programs';
import { listTemplates } from '@/db/repos/templates';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { Segmented, Sheet, Stepper, TextField, toast } from '@/ui/inputs';
import { ListRow, Screen, Section } from '@/ui/layout';
import { Button, Card, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const KIND_LABEL: Record<DayKind, string> = { workout: 'Workout', rest: 'Rest', cardio: 'Cardio', active_recovery: 'Active recovery' };

export default function ProgramEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>();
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
    const pid = saveProgram({ id: existing?.id, name, description: description || null, goal: null, lengthWeeks, cycleDays, notes: null, days: program.days.map((d) => ({ ...d, id: d.id.startsWith('rest-') ? uuid() : d.id })), blocks });
    toast(existing ? 'Program updated' : 'Program created');
    router.replace({ pathname: '/programs/[id]', params: { id: pid } });
  };

  const addDeload = () => setBlocks((b) => [...b, { id: uuid(), name: 'Deload', kind: 'deload', startWeek: lengthWeeks, endWeek: lengthWeeks, volumeTargets: {}, intensityNote: '~50–60% of normal volume, same exercises, ~10% lighter' }]);

  return (
    <Screen back title={existing ? 'Edit program' : 'New program'} footer={<Button title="Save program" onPress={save} disabled={!!err} full />}>
      <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Upper / Lower — 4 day" />
      <TextField label="Description" value={description} onChangeText={setDescription} multiline placeholder="Goal, notes, progression approach" />
      <Row gap={space.sm}>
        <View style={{ flex: 1 }}>
          <Stepper label="Length (weeks)" value={lengthWeeks} min={1} max={52} onChange={setLength} />
        </View>
        <View style={{ flex: 1 }}>
          <Stepper label="Cycle (days)" value={cycleDays} min={1} max={14} onChange={setCycle} />
        </View>
      </Row>
      <Text variant="caption" tone="muted">
        {cycleDays === 7 ? 'Weekly schedule — days follow your week start.' : `A rotating ${cycleDays}-day cycle (e.g. push/pull/legs/rest).`} Rest days are planned recovery and never count as missed.
      </Text>

      <Section title="Schedule">
        <Stack gap={space.xs}>
          {allDays.map((d) => {
            const tpl = templates.find((t) => t.id === d.templateId);
            return (
              <Card key={d.dayIndex} level={2} padded={space.md} onPress={() => setPicking(d.dayIndex)}>
                <Row gap={space.md}>
                  <Text variant="smallStrong" style={{ width: 48 }}>
                    {dayLabel(d.dayIndex)}
                  </Text>
                  <Text variant="body" tone={d.kind === 'rest' ? 'muted' : 'default'} style={{ flex: 1 }}>
                    {d.kind === 'workout' ? tpl?.name ?? 'Choose template' : d.label ?? KIND_LABEL[d.kind]}
                  </Text>
                  <IconButton name="chevron-forward" label="Edit day" onPress={() => setPicking(d.dayIndex)} box={32} />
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
                <TextField containerStyle={{ flex: 1 }} value={b.name} onChangeText={(v) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, name: v } : x)))} />
                <IconButton name="trash-outline" label="Remove block" onPress={() => setBlocks((bs) => bs.filter((x) => x.id !== b.id))} />
              </Row>
              <Row gap={space.xs} wrap>
                {(['accumulation', 'intensification', 'realization', 'deload', 'maintenance'] as const).map((k) => (
                  <Chip key={k} label={k[0].toUpperCase() + k.slice(1)} selected={b.kind === k} onPress={() => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, kind: k } : x)))} />
                ))}
              </Row>
              <Row gap={space.sm}>
                <View style={{ flex: 1 }}>
                  <Stepper label="From week" value={b.startWeek} min={1} max={lengthWeeks} onChange={(v) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, startWeek: v, endWeek: Math.max(v, x.endWeek) } : x)))} />
                </View>
                <View style={{ flex: 1 }}>
                  <Stepper label="To week" value={b.endWeek} min={b.startWeek} max={lengthWeeks} onChange={(v) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, endWeek: v } : x)))} />
                </View>
              </Row>
            </Stack>
          </Card>
        ))}
        {blocks.length > 0 && <Button title="Add block" variant="ghost" icon="add" onPress={() => setBlocks((b) => [...b, { id: uuid(), name: `Block ${b.length + 1}`, kind: 'accumulation', startWeek: 1, endWeek: lengthWeeks, volumeTargets: {}, intensityNote: null }])} />}
      </Section>
      {err && name ? (
        <Text variant="small" tone="warning">
          {err}
        </Text>
      ) : null}

      <Sheet visible={picking != null} onClose={() => setPicking(null)} title={picking != null ? dayLabel(picking) : ''}>
        {picking != null && (
          <Stack gap={space.md}>
            <Segmented size="sm" options={(Object.keys(KIND_LABEL) as DayKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))} value={allDays[picking].kind} onChange={(k) => setDay(picking, { kind: k, templateId: k === 'workout' ? allDays[picking].templateId : null })} />
            {allDays[picking].kind === 'workout' ? (
              <View>
                {templates.map((t) => (
                  <ListRow key={t.id} title={t.name} subtitle={t.exercise_names ?? undefined} right={allDays[picking].templateId === t.id ? <Text tone="accent">✓</Text> : undefined} onPress={() => (setDay(picking, { kind: 'workout', templateId: t.id }), setPicking(null))} />
                ))}
                {!templates.length && <Text tone="muted">Create a template first (Training › Templates).</Text>}
              </View>
            ) : (
              <TextField label="Label (optional)" value={allDays[picking].label ?? ''} onChangeText={(v) => setDay(picking, { label: v || null })} placeholder={allDays[picking].kind === 'cardio' ? 'e.g. Zone 2 — 40 min' : 'e.g. Walk + mobility'} />
            )}
          </Stack>
        )}
      </Sheet>
    </Screen>
  );
}
