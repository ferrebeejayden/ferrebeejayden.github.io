import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatDuration } from '@/core/dates';
import { draftStats, incompleteFilledSets } from '@/core/workout';
import { listGyms } from '@/db/repos/gyms';
import { openExercisePicker } from '@/features/exercises/picker';
import { ExerciseCard } from '@/features/workout/ExerciseCard';
import { QuickLogBar } from '@/features/workout/QuickLogBar';
import { RestTimerPanel } from '@/features/workout/RestTimerPanel';
import { useLive } from '@/hooks/useLive';
import { useNow } from '@/hooks/useNow';
import { usePrefs } from '@/hooks/usePrefs';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';
import { confirm, Sheet, SwitchRow, TextField, toast } from '@/ui/inputs';
import { EmptyState } from '@/ui/layout';
import { Button, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const KEEP_AWAKE_TAG = 'active-workout';

export default function ActiveWorkout() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const prefs = usePrefs();
  const draft = useWorkout((s) => s.draft);
  const mode = useWorkout((s) => s.meta.mode);
  const canUndo = useWorkout((s) => s.undoStack.length > 0);
  const timerActive = useRestTimer((s) => !!s.timer);
  const now = useNow(1000, !!draft);
  const [finishOpen, setFinishOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const gyms = useLive(listGyms, [], ['gyms']);

  useEffect(() => {
    if (!prefs.keep_awake) return;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
  }, [prefs.keep_awake]);

  const supersets = useMemo(() => {
    const letters = new Map<number, string>();
    for (const e of draft?.exercises ?? []) if (e.supersetGroup != null && !letters.has(e.supersetGroup)) letters.set(e.supersetGroup, String.fromCharCode(65 + letters.size));
    return letters;
  }, [draft?.exercises]);

  if (!draft) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, padding: space.lg }}>
        <EmptyState icon="barbell-outline" title="No active workout" message="Start a workout from the Training tab." action="Go back" onAction={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
    );
  }

  const st = draftStats(draft);
  const elapsed = Math.max(0, Math.floor((now - draft.startedAt) / 1000));
  const w = useWorkout.getState();

  const addExercises = () => openExercisePicker({ multi: true, title: 'Add exercises', onPick: (r) => w.addExercises(r.ids, { asSuperset: r.superset }) });

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      {/* Header */}
      <Row justify="space-between" style={{ paddingHorizontal: space.md, paddingVertical: space.xs }}>
        <IconButton name="chevron-down" label="Minimise workout" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} size={26} />
        <Pressable onPress={() => setDetailsOpen(true)} style={{ flex: 1, alignItems: 'center' }} accessibilityRole="button" accessibilityLabel="Workout details">
          <Text variant="bodyStrong" numberOfLines={1}>
            {draft.name}
          </Text>
          <Text variant="caption" tone="muted" tabular>
            {mode === 'edit' ? 'Editing · ' : ''}
            {formatDuration(elapsed)} · {st.done}/{st.sets} sets
          </Text>
        </Pressable>
        <Row gap={space.xs}>
          <IconButton name="arrow-undo" label="Undo" disabled={!canUndo} onPress={() => {
            const l = useWorkout.getState().undo();
            if (l) toast(`Undid: ${l}`);
          }} />
          <Button title={mode === 'edit' ? 'Save' : 'Finish'} size="sm" onPress={() => setFinishOpen(true)} />
        </Row>
      </Row>

      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ padding: space.md, gap: space.md, paddingBottom: space.xxxl * 3 }}>
        {draft.exercises.length === 0 && <EmptyState icon="add-circle-outline" title="Add your first exercise" message="Search the library or create your own. Your sets are saved as you go — even if the app closes." action="Add exercises" onAction={addExercises} />}
        {draft.exercises.map((e, i) => {
          const next = draft.exercises[i + 1];
          const first = e.supersetGroup != null ? draft.exercises.find((x) => x.supersetGroup === e.supersetGroup) : null;
          const nextInGroup = e.supersetGroup != null ? (next?.supersetGroup === e.supersetGroup ? next : first !== e ? first : null) : null;
          return <ExerciseCard key={e.id} ex={e} index={i} count={draft.exercises.length} gymId={draft.gymId} before={draft.startedAt} supersetLetter={e.supersetGroup != null ? supersets.get(e.supersetGroup) ?? null : null} supersetNextName={nextInGroup && nextInGroup !== e ? nextInGroup.name : null} />;
        })}
        {draft.exercises.length > 0 && <Button title="Add exercises" icon="add" variant="tonal" onPress={addExercises} full />}
        <Button
          title={mode === 'edit' ? 'Discard changes' : 'Discard workout'}
          variant="ghost"
          onPress={async () => {
            const ok = await confirm({ title: mode === 'edit' ? 'Discard changes?' : 'Discard workout?', message: mode === 'edit' ? 'The saved workout stays as it was.' : 'All sets in this workout will be deleted. This can’t be undone.', confirm: 'Discard', destructive: true });
            if (!ok) return;
            useWorkout.getState().discard();
            router.replace('/');
          }}
        />
      </ScrollView>

      <View style={{ paddingHorizontal: space.md, paddingBottom: Math.max(insets.bottom, space.sm), paddingTop: space.xs, gap: space.sm, backgroundColor: c.bg }}>
        {timerActive && <RestTimerPanel />}
        <QuickLogBar />
      </View>

      <FinishSheet visible={finishOpen} onClose={() => setFinishOpen(false)} />

      <Sheet visible={detailsOpen} onClose={() => setDetailsOpen(false)} title="Workout details">
        <Stack gap={space.md}>
          <TextField label="Name" value={draft.name} onChangeText={(v) => w.update({ name: v })} />
          <TextField label="Notes" value={draft.notes ?? ''} onChangeText={(v) => w.update({ notes: v || null })} multiline placeholder="How did it go?" />
          {gyms.length > 0 && (
            <Stack gap={space.xs}>
              <Text variant="smallStrong">Gym</Text>
              <Row gap={space.xs} wrap>
                {gyms.map((g) => (
                  <Chip key={g.id} label={g.name} selected={draft.gymId === g.id} onPress={() => w.update({ gymId: g.id })} />
                ))}
                <Chip label="None" selected={!draft.gymId} onPress={() => w.update({ gymId: null })} />
              </Row>
              <Text variant="caption" tone="muted">
                Equipment settings and previous numbers are kept separately for each gym.
              </Text>
            </Stack>
          )}
          <SwitchRow label="Deload session" value={draft.isDeload} onChange={(v) => w.update({ isDeload: v })} hint="Marks this as a lighter week; progression suggestions account for it." />
        </Stack>
      </Sheet>
    </View>
  );
}

function FinishSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const draft = useWorkout((s) => s.draft);
  const mode = useWorkout((s) => s.meta.mode);
  if (!draft) return null;
  const st = draftStats(draft);
  const pending = incompleteFilledSets(draft);
  const finish = (opts: { completeFilled?: boolean }) => {
    const w = useWorkout.getState();
    if (opts.completeFilled) w.completeAllFilled();
    const res = w.finish();
    onClose();
    if (res) router.replace({ pathname: '/workout/summary', params: { id: res.sessionId, prs: String(res.prs.length) } });
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={mode === 'edit' ? 'Save changes?' : 'Finish workout?'}>
      <Stack gap={space.md}>
        {st.done === 0 && pending === 0 ? (
          <>
            <Text tone="muted">You haven’t completed any sets. Tick sets as you go, or discard this workout.</Text>
            <Button
              title="Discard workout"
              variant="danger"
              onPress={() => {
                useWorkout.getState().discard();
                onClose();
                router.replace('/');
              }}
            />
          </>
        ) : (
          <>
            <Text tone="muted">
              {st.done} of {st.sets} sets completed.
              {pending > 0 ? ` ${pending} set${pending > 1 ? 's have' : ' has'} values but isn’t ticked.` : ''}
            </Text>
            {pending > 0 && <Button title={`Complete ${pending} and finish`} onPress={() => finish({ completeFilled: true })} />}
            <Button title={pending > 0 ? 'Finish, discard unticked sets' : mode === 'edit' ? 'Save workout' : 'Finish workout'} variant={pending > 0 ? 'secondary' : 'primary'} onPress={() => finish({})} />
          </>
        )}
        <Button title="Keep training" variant="ghost" onPress={onClose} />
      </Stack>
    </Sheet>
  );
}
