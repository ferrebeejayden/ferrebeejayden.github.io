/**
 * Managing the user's training plans, shared by My training plans (/programs) and a plan's own
 * screen: start or resume (the "make active" sheet), pause, rename, duplicate, archive,
 * unarchive and delete. Every step that removes something from the calendar asks first; the
 * others can be undone from the toast. Completed workouts and history are never touched.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { addDays, formatDay, relativeDay, type DayKey } from '@/core/dates';
import {
  activeProgram,
  archiveProgram,
  deleteProgram,
  duplicateProgram,
  isRotation,
  pauseProgram,
  pausedIndex,
  programDaysFor,
  renameProgram,
  resumeTrainingPlan,
  startChoices,
  startProgram,
  unarchiveProgram,
  type Program,
  type ProgramSummary,
} from '@/db/repos/programs';
import { listTemplates } from '@/db/repos/templates';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { confirm, Sheet, TextField, toast } from '@/ui/inputs';
import { Group, ListRow } from '@/ui/layout';
import { Button, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

type PlanRef = Pick<ProgramSummary, 'id' | 'name' | 'status'> & { archivedAt?: number | null };

/** "Week 3" (or "cycle 3") where a paused plan left off, or null when it would start over. */
export function resumePoint(p: Program): { week: number; label: string } | null {
  if (p.status !== 'paused') return null;
  const at = pausedIndex(p);
  const week = Math.floor(at / p.cycleDays) + 1;
  if (at <= 0 || week > p.lengthWeeks) return null;
  return { week, label: `${isRotation(p) ? 'cycle' : 'week'} ${week}` };
}

/** "First workout: Push · Tomorrow" for a start choice. */
function firstWorkout(p: Program, names: Map<string, string>, startDate: DayKey, from: DayKey, today: DayKey): string | undefined {
  for (let i = 0; i < p.lengthWeeks * p.cycleDays; i++) {
    const d = addDays(startDate, i);
    if (d < from) continue;
    const work = programDaysFor(p, Math.floor(i / p.cycleDays) + 1, i % p.cycleDays).filter((x) => x.kind === 'workout');
    if (work.length) return `First workout: ${work.map((x) => (x.templateId && names.get(x.templateId)) || 'Workout').join(' + ')} · ${relativeDay(d, today)}`;
  }
  return undefined;
}

/**
 * Start (or restart) a plan: pick the first day. A paused plan also offers "Resume week N" at the
 * top. Starting pauses whichever other plan is active.
 */
export function StartPlanSheet({ program: p, visible, onClose, restart = false }: { program: Program | null; visible: boolean; onClose: () => void; restart?: boolean }) {
  const prefs = usePrefs();
  const t = useToday();
  const templates = useLive(listTemplates, [], ['workout_templates']);
  const active = useLive(activeProgram, [], ['programs']);
  if (!p) return null;
  const names = new Map(templates.map((x) => [x.id, x.name]));
  const rotation = isRotation(p);
  const resume = restart ? null : resumePoint(p);
  const other = active && active.id !== p.id ? active : null;
  const choices = startChoices(p, prefs.week_start, t);
  const done = (msg: string) => {
    onClose();
    toast(msg);
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={p.status === 'draft' ? 'Start training plan' : restart ? 'Start from the beginning' : 'Make active'}>
      <Stack gap={space.sm}>
        {resume && (
          <Group>
            <ListRow
              icon="play"
              title={`Resume ${resume.label}`}
              subtitle={rotation ? 'Carries on today with the next day of the rotation.' : 'Carries on this week, on the same weekdays.'}
              onPress={() => {
                resumeTrainingPlan(p.id, prefs.week_start, t);
                done(`Resumed in ${resume.label}`);
              }}
            />
          </Group>
        )}
        <Text variant="small" tone="muted">
          {resume ? 'Or start from the beginning. ' : ''}
          {rotation
            ? 'Choose the day for day 1 of the rotation. The cycle carries on from there.'
            : 'Weekly plans start on the first day of a week. Days already past this week are left empty, never marked as missed.'}
          {other ? ` Starting pauses ${other.name}; its completed workouts stay.` : ' Starting pauses any other active training plan.'}
        </Text>
        <Group>
          {choices.map((ch) => (
            <ListRow
              key={ch.startDate + ch.from}
              title={ch.label ? `${ch.label} · ${formatDay(ch.startDate, 'short')}` : ch.from === t ? `Today · ${formatDay(ch.from, 'short')}` : formatDay(ch.from, 'long')}
              subtitle={firstWorkout(p, names, ch.startDate, ch.from, t)}
              onPress={() => {
                startProgram(p.id, ch.startDate, { from: ch.from });
                done('Training plan scheduled on your calendar');
              }}
            />
          ))}
        </Group>
      </Stack>
    </Sheet>
  );
}

/** Rename a plan (the name shows on the calendar, Home and in your lists). */
export function RenamePlanSheet({ plan, onClose }: { plan: Pick<ProgramSummary, 'id' | 'name'> | null; onClose: () => void }) {
  const [name, setName] = useState(plan?.name ?? '');
  useEffect(() => setName(plan?.name ?? ''), [plan?.id, plan?.name]);
  if (!plan) return null;
  const trimmed = name.trim();
  const save = () => {
    if (!trimmed) return;
    const before = plan.name;
    renameProgram(plan.id, trimmed);
    onClose();
    if (trimmed !== before) toast('Training plan renamed', { label: 'Undo', onPress: () => renameProgram(plan.id, before) });
  };
  return (
    <Sheet
      visible={!!plan}
      onClose={onClose}
      title="Rename training plan"
      footer={<Button title="Save name" icon="checkmark" onPress={save} disabled={!trimmed} />}
    >
      <TextField label="Name" value={name} onChangeText={setName} autoFocus maxLength={60} returnKeyType="done" onSubmitEditing={save} error={trimmed ? undefined : 'Give the plan a name'} />
    </Sheet>
  );
}

/** Pause the active plan (asks first: upcoming planned days leave the calendar). */
export async function pausePlanFlow(p: PlanRef): Promise<boolean> {
  if (!(await confirm({ title: 'Pause training plan?', message: 'Upcoming planned days are removed from your calendar. Completed workouts stay. You can resume where you left off.', confirm: 'Pause' }))) return false;
  pauseProgram(p.id);
  toast('Training plan paused');
  return true;
}

/** Copies a plan as a new draft; the toast opens the copy. */
export function duplicatePlanFlow(p: PlanRef): string | null {
  const id = duplicateProgram(p.id);
  if (id) toast('Copy saved as a draft', { label: 'Open', onPress: () => router.push({ pathname: '/programs/[id]', params: { id } }) });
  return id;
}

/** Archives a plan (asks first when it is the active one, since that pauses it). */
export async function archivePlanFlow(p: PlanRef): Promise<boolean> {
  if (
    p.status === 'active' &&
    !(await confirm({ title: 'Archive the active plan?', message: 'It is paused and its upcoming planned days leave your calendar. Completed workouts stay. You can unarchive it later.', confirm: 'Archive' }))
  )
    return false;
  archiveProgram(p.id);
  toast('Training plan archived', { label: 'Undo', onPress: () => unarchiveProgram(p.id) });
  return true;
}

export function unarchivePlanFlow(p: PlanRef): void {
  unarchiveProgram(p.id);
  toast('Training plan back in your list', { label: 'Undo', onPress: () => archiveProgram(p.id) });
}

/** Deletes a plan after asking; completed workouts are kept. */
export async function deletePlanFlow(p: PlanRef): Promise<boolean> {
  if (!(await confirm({ title: `Delete ${p.name}?`, message: 'Planned days are removed; completed workouts are kept.', confirm: 'Delete', destructive: true }))) return false;
  deleteProgram(p.id);
  toast('Training plan deleted');
  return true;
}
