import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AppState, Keyboard, Platform, Pressable, ScrollView, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { dayKey, formatClock, WEEKDAY_SHORT, weekday } from '@/core/dates';
import { readHm } from '@/core/health/time';
import { clockPlaceholder } from '@/core/timeFormat';
import { endFromClock, endQuestion, isPaused, type EndQuestion } from '@/core/training/workoutTime';
import { currentSet, draftStats, incompleteFilledSets } from '@/core/workout';
import { listGyms } from '@/db/repos/gyms';
import { getLoggerPrefs } from '@/db/repos/loggerPrefs';
import { openExercisePicker } from '@/features/exercises/picker';
import { CurrentSetDock } from '@/features/workout/CurrentSetDock';
import { ElapsedClock } from '@/features/workout/ElapsedClock';
import { ExerciseCard } from '@/features/workout/ExerciseCard';
import { QuickLogBar } from '@/features/workout/QuickLogBar';
import { RestTimerPanel } from '@/features/workout/RestTimerPanel';
import { useScreenAwake } from '@/features/workout/useScreenAwake';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useRestTimer } from '@/state/timer';
import { flushDraft, useWorkout } from '@/state/workout';
import { confirm, Sheet, SwitchRow, TextField, toast } from '@/ui/inputs';
import { EmptyState, ListRow, Screen } from '@/ui/layout';
import { Button, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { useToastBottom } from '@/ui/toastHooks';
import { radius, space } from '@/ui/tokens';

/**
 * react-native-web's keyboardDismissMode "on-drag" blurs the focused field on every scroll event,
 * the browser's own included (scroll anchoring when a card above grows, the list resizing as the
 * rest timer opens and closes): a note or setup typed in a sheet lost focus after one letter. On
 * the web the keyboard is put away only when a finger drags the list itself; native keeps "on-drag".
 */
const WEB = Platform.OS === 'web';
function dismissOnDrag(e: GestureResponderEvent) {
  const host = e.currentTarget as unknown as { contains?: (n: unknown) => boolean };
  // Touches in a sheet reach the list through React (portals bubble): not a drag of the list.
  if (host.contains?.(e.target)) Keyboard.dismiss();
}

export default function ActiveWorkout() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  // 360 pt phones leave ~140 pt between the header buttons: a 14 pt title fits "Evening Workout".
  const narrow = useWindowDimensions().width < 375;
  const prefs = usePrefs();
  const draft = useWorkout((s) => s.draft);
  const mode = useWorkout((s) => s.meta.mode);
  const canUndo = useWorkout((s) => s.undoStack.length > 0);
  const timerActive = useRestTimer((s) => !!s.timer);
  const [finishOpen, setFinishOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [reorderOpen, setReorderOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const gyms = useLive(listGyms, [], ['gyms']);
  const effortColumn = useLive(() => getLoggerPrefs().effortColumn, [], ['preferences']);
  useScreenAwake(prefs.keep_awake && !!draft);
  // Toasts sit above the dock (rest timer, effort/undo row, current set), never on it.
  const [dockH, setDockH] = useState(0);
  useToastBottom(draft ? dockH : null, useIsFocused());

  const supersets = useMemo(() => {
    const letters = new Map<number, string>();
    for (const e of draft?.exercises ?? []) if (e.supersetGroup != null && !letters.has(e.supersetGroup)) letters.set(e.supersetGroup, String.fromCharCode(65 + letters.size));
    return letters;
  }, [draft?.exercises]);

  const cur = useMemo(() => (draft ? currentSet(draft) : null), [draft]);

  // ── Keep the current set in view after each tick (no scrolling back and forth). ──
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollY = useRef(0);
  const viewH = useRef(0);
  const row = useRef<{ setId: string; node: ComponentRef<typeof View> } | null>(null);
  const lastCur = useRef<string | null>(null);
  // Measured when needed, on screen: onLayout positions went stale (on the web a row only reports
  // its layout if it was the current set when it mounted, and moving rows never report at all),
  // so the next set could stay hidden under the rest timer after a tick.
  const bringIntoView = useCallback(
    (force = false) => {
      const r = row.current;
      const list = scroll.current as unknown as Pick<ComponentRef<typeof View>, 'measureInWindow'> | null;
      if (!r || !cur || r.setId !== cur.setId || !list?.measureInWindow) return;
      r.node.measureInWindow((_x, rowTop, _w, rowH) =>
        list.measureInWindow((_lx, listTop, _lw, listH) => {
          const y = rowTop - listTop;
          if (force || y < 8 || y + Math.max(rowH, 44) + 16 > listH) scroll.current?.scrollTo({ y: Math.max(0, scrollY.current + y - listH * 0.3), animated: true });
        }),
      );
    },
    [cur],
  );
  useEffect(() => {
    const id = cur?.setId ?? null;
    if (lastCur.current && id && id !== lastCur.current) setTimeout(() => bringIntoView(), 60);
    lastCur.current = id;
  }, [cur?.setId, bringIntoView]);
  const onCurrentRow = useCallback((setId: string, node: ComponentRef<typeof View>) => {
    row.current = { setId, node };
  }, []);
  const openReorder = useCallback(() => setReorderOpen(true), []);

  // Typing is saved a moment later (batched); write it now when the app goes to the background
  // or this screen closes, so nothing typed is lost. (The web build also flushes on pagehide.)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s !== 'active' && flushDraft());
    return () => {
      sub.remove();
      flushDraft();
    };
  }, []);

  if (!draft) {
    return (
      <Screen close scroll={false}>
        <View style={{ flex: 1, justifyContent: 'center', paddingBottom: space.xxxl * 2 }}>
          <EmptyState
            icon="barbell-outline"
            title="No workout in progress"
            message="Start today’s planned workout, a saved workout or a freestyle workout from Training."
            action="Go to Training"
            onAction={() => router.replace('/training')}
          />
        </View>
      </Screen>
    );
  }

  const st = draftStats(draft);
  const w = useWorkout.getState();
  const gymName = gyms.find((g) => g.id === draft.gymId)?.name ?? null;
  const paused = isPaused(draft);

  const addExercises = () => openExercisePicker({ multi: true, title: 'Add exercises', gymId: w.draft?.gymId ?? null, onPick: (r) => w.addExercises(r.ids, { asSuperset: r.superset }) });

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      {/* Header */}
      <Row justify="space-between" style={{ paddingHorizontal: space.sm, paddingVertical: space.xs }}>
        <Row gap={0}>
          <IconButton name="chevron-down" label="Minimise workout" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} size={26} />
          {/* Pause and resume: one tap, no dialog. Paused time is left out of the duration. */}
          {mode !== 'edit' && (
            <IconButton
              name={paused ? 'play' : 'pause'}
              label={paused ? 'Resume workout' : 'Pause workout'}
              color={paused ? c.accent : undefined}
              onPress={() => (paused ? w.resume() : w.pause())}
              size={20}
            />
          )}
        </Row>
        <Pressable
          onPress={() => setDetailsOpen(true)}
          style={{ flex: 1, alignItems: 'center', minHeight: 44, justifyContent: 'center' }}
          accessibilityRole="button"
          accessibilityLabel={`Workout details, gym and notes${gymName ? `. Gym: ${gymName}` : ''}`}
        >
          <Text variant={narrow ? 'smallStrong' : 'bodyStrong'} numberOfLines={1}>
            {draft.name}
          </Text>
          {/* Timer and progress only: the gym is in Workout details (it was cut off on phones). */}
          <ElapsedClock startedAt={draft.startedAt} pauses={draft.pauses} done={st.done} sets={st.sets} editing={mode === 'edit'} />
        </Pressable>
        <Row gap={space.xxs}>
          <IconButton name="chatbubble-ellipses-outline" label="Log by typing or voice" color={logOpen ? c.accent : undefined} onPress={() => setLogOpen((v) => !v)} />
          <IconButton
            name="arrow-undo"
            label="Undo"
            disabled={!canUndo}
            onPress={() => {
              const l = useWorkout.getState().undo();
              if (l) toast(`Undid: ${l}`);
            }}
          />
          <Button title={mode === 'edit' ? 'Save' : 'Finish'} size="sm" onPress={() => setFinishOpen(true)} />
        </Row>
      </Row>

      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={WEB ? 'none' : 'on-drag'}
        onTouchMove={WEB ? dismissOnDrag : undefined}
        automaticallyAdjustKeyboardInsets
        onLayout={(e) => {
          // The rest timer opens in the dock just after a tick, shrinking the list: the next set,
          // already scrolled to, could end up under it. Check again whenever the list gets shorter.
          const h = e.nativeEvent.layout.height;
          const shrank = h < viewH.current - 1;
          viewH.current = h;
          if (shrank) bringIntoView();
        }}
        onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={64}
        contentContainerStyle={{ padding: space.md, gap: space.md, paddingBottom: space.xxxl * 2 }}
      >
        {draft.exercises.length === 0 && (
          <EmptyState
            icon="add-circle-outline"
            title="Add your first exercise"
            message="Search the library or create your own. Your sets are saved as you go — even if the app or tab closes."
            action="Add exercises"
            onAction={addExercises}
          />
        )}
        {draft.exercises.map((e, i) => {
          const next = draft.exercises[i + 1];
          const first = e.supersetGroup != null ? draft.exercises.find((x) => x.supersetGroup === e.supersetGroup) : null;
          const nextInGroup = e.supersetGroup != null ? (next?.supersetGroup === e.supersetGroup ? next : first !== e ? first : null) : null;
          const isCur = cur?.exId === e.id;
          return (
            <View key={e.id}>
              <ExerciseCard
                ex={e}
                index={i}
                count={draft.exercises.length}
                gymId={draft.gymId}
                before={draft.startedAt}
                supersetLetter={e.supersetGroup != null ? (supersets.get(e.supersetGroup) ?? null) : null}
                supersetNextName={nextInGroup && nextInGroup !== e ? nextInGroup.name : null}
                currentSetId={isCur ? cur!.setId : null}
                onCurrentRow={isCur ? onCurrentRow : undefined}
                onReorder={openReorder}
                effortColumn={effortColumn}
              />
            </View>
          );
        })}
        {draft.exercises.length > 0 && (
          <Row gap={space.sm}>
            <Button title="Add exercises" icon="add" variant="tonal" onPress={addExercises} style={{ flex: 1 }} />
            {draft.exercises.length > 1 && <Button title="Reorder" icon="reorder-three" variant="secondary" onPress={() => setReorderOpen(true)} />}
          </Row>
        )}
        <Button
          title={mode === 'edit' ? 'Discard changes' : 'Discard workout'}
          variant="ghost"
          onPress={async () => {
            const ok = await confirm({
              title: mode === 'edit' ? 'Discard changes?' : 'Discard workout?',
              message: mode === 'edit' ? 'The saved workout stays as it was.' : 'All sets in this workout will be deleted. This can’t be undone.',
              confirm: 'Discard',
              destructive: true,
            });
            if (!ok) return;
            useWorkout.getState().discard();
            router.replace('/');
          }}
        />
      </ScrollView>

      {/* Bottom dock: rest timer + current set, within thumb reach. */}
      <View
        onLayout={(e) => setDockH(e.nativeEvent.layout.height)}
        style={{ paddingHorizontal: space.md, paddingBottom: Math.max(insets.bottom, space.sm), paddingTop: space.xs, gap: space.xs, backgroundColor: c.bg, borderTopWidth: 1, borderTopColor: c.border }}
      >
        {paused && <PausedBar onResume={() => w.resume()} />}
        {timerActive && <RestTimerPanel />}
        {logOpen ? <QuickLogBar onClose={() => setLogOpen(false)} onFinish={() => setFinishOpen(true)} /> : <CurrentSetDock draft={draft} cur={cur} compact={timerActive} onShowRow={() => bringIntoView(true)} />}
      </View>

      <FinishSheet visible={finishOpen} onClose={() => setFinishOpen(false)} />

      <Sheet visible={reorderOpen} onClose={() => setReorderOpen(false)} title="Reorder exercises">
        <Stack gap={space.xs}>
          {draft.exercises.map((e, i) => (
            <Row key={e.id} gap={space.xs} style={{ minHeight: 52 }}>
              <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
                {i + 1}. {e.name}
              </Text>
              <IconButton name="arrow-up" label={`Move ${e.name} up`} disabled={i === 0} onPress={() => w.moveExercise(e.id, -1)} />
              <IconButton name="arrow-down" label={`Move ${e.name} down`} disabled={i === draft.exercises.length - 1} onPress={() => w.moveExercise(e.id, 1)} />
            </Row>
          ))}
          <Button title="Done" onPress={() => setReorderOpen(false)} style={{ marginTop: space.sm }} />
        </Stack>
      </Sheet>

      <Sheet visible={detailsOpen} onClose={() => setDetailsOpen(false)} title="Workout details">
        <Stack gap={space.md}>
          <TextField label="Name" value={draft.name} onChangeText={(v) => w.update({ name: v })} />
          <TextField label="Notes" value={draft.notes ?? ''} onChangeText={(v) => w.update({ notes: v || null })} multiline placeholder="How did it go?" />
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Gym</Text>
            {gyms.length > 0 ? (
              <Row gap={space.xs} wrap>
                {gyms.map((g) => (
                  <Chip key={g.id} label={g.name} selected={draft.gymId === g.id} onPress={() => w.update({ gymId: g.id })} style={{ minHeight: 44 }} />
                ))}
                <Chip label="None" selected={!draft.gymId} onPress={() => w.update({ gymId: null })} style={{ minHeight: 44 }} />
              </Row>
            ) : null}
            <ListRow icon="business-outline" title={gyms.length ? 'Manage gyms & machines' : 'Add a gym'} dense onPress={() => (setDetailsOpen(false), router.push('/gyms'))} />
            <Text variant="caption" tone="muted">
              Machines, seat settings and previous numbers are kept separately for each gym. Changing the gym re-picks machines for exercises you haven’t started.
            </Text>
          </Stack>
          <SwitchRow label="Deload session" value={draft.isDeload} onChange={(v) => w.update({ isDeload: v })} hint="Marks this as a lighter week; progression suggestions account for it." />
        </Stack>
      </Sheet>
    </View>
  );
}

/** The paused state, in the dock: what is going on and one tap to carry on. */
function PausedBar({ onResume }: { onResume: () => void }) {
  const { c } = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, paddingLeft: space.md, paddingRight: space.xs, borderRadius: radius.lg, backgroundColor: c.surface2 }}>
      <Icon name="pause" size={16} color={c.warning} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="smallStrong" numberOfLines={1}>
          Workout paused
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          The clock and rest timer are stopped
        </Text>
      </View>
      <Button title="Resume" icon="play" size="sm" onPress={onResume} accessibilityLabel="Resume workout" />
    </View>
  );
}

/** "7:42 PM", or "Mon 7:42 PM" when it wasn't today. */
function whenText(ms: number, now: number): string {
  const d = dayKey(ms);
  return d === dayKey(now) ? formatClock(ms) : `${WEEKDAY_SHORT[weekday(d)]} ${formatClock(ms)}`;
}

type EndChoice = 'last' | 'now' | 'pick';

/**
 * Asked once, inside the Finish sheet, when a workout was left open (started over 12 hours ago,
 * or the last set was long ago): when did it end? The last set is the default; "Now" and a time
 * of the person's choosing are one tap away. Returns the end to save (null: not valid yet).
 */
function useEndChoice(q: EndQuestion | null, startedAt: number, now: number) {
  const [choice, setChoice] = useState<EndChoice>(q?.lastSetAt != null ? 'last' : 'now');
  const [text, setText] = useState('');
  const picked = choice === 'pick' ? (readHm(text) ? endFromClock(readHm(text)!, startedAt, now) : null) : null;
  const endedAt = !q ? undefined : choice === 'last' && q.lastSetAt != null ? Math.max(startedAt, q.lastSetAt) : choice === 'now' ? now : (picked ?? null);
  return { choice, setChoice, text, setText, endedAt };
}

function EndQuestionField({ q, startedAt, now, end }: { q: EndQuestion; startedAt: number; now: number; end: ReturnType<typeof useEndChoice> }) {
  const options: { value: EndChoice; label: string }[] = [
    ...(q.lastSetAt != null ? [{ value: 'last' as const, label: `At my last set (${whenText(q.lastSetAt, now)})` }] : []),
    { value: 'now', label: 'Now' },
    { value: 'pick', label: 'Pick a time' },
  ];
  return (
    <Stack gap={space.xs}>
      <Text variant="smallStrong">When did it end?</Text>
      <Text variant="caption" tone="muted">
        {q.reason === 'old' ? `Started ${whenText(startedAt, now)}.` : `Your last set was ${q.lastSetAt != null ? Math.round((now - q.lastSetAt) / 60000) : 0} min ago.`} The duration uses the time you choose.
      </Text>
      <Row gap={space.xs} wrap accessibilityLabel="When the workout ended">
        {options.map((o) => (
          <Chip key={o.value} label={o.label} selected={end.choice === o.value} onPress={() => end.setChoice(o.value)} style={{ minHeight: 44 }} />
        ))}
      </Row>
      {end.choice === 'pick' && (
        <TextField
          label="Ended at"
          value={end.text}
          onChangeText={end.setText}
          keyboardType="numbers-and-punctuation"
          placeholder={clockPlaceholder()}
          maxLength={8}
          autoFocus
          error={end.text.trim() && end.endedAt == null ? `Between ${whenText(startedAt, now)} and now` : undefined}
          hint={end.endedAt != null ? `Ends ${whenText(end.endedAt, now)}` : undefined}
        />
      )}
    </Stack>
  );
}

function FinishSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const mode = useWorkout((s) => s.meta.mode);
  return (
    <Sheet visible={visible} onClose={onClose} title={mode === 'edit' ? 'Save changes?' : 'Finish workout?'}>
      {visible && <FinishBody onClose={onClose} />}
    </Sheet>
  );
}

function FinishBody({ onClose }: { onClose: () => void }) {
  const draft = useWorkout((s) => s.draft);
  const mode = useWorkout((s) => s.meta.mode);
  // Read once when the sheet opens: the question and its answers don't move while it is open.
  const [now] = useState(() => Date.now());
  const [q] = useState(() => (draft && mode !== 'edit' ? endQuestion(draft, now) : null));
  const end = useEndChoice(q, draft?.startedAt ?? now, now);
  if (!draft) return null;
  const st = draftStats(draft);
  const pending = incompleteFilledSets(draft);
  const finish = (opts: { completeFilled?: boolean }) => {
    const w = useWorkout.getState();
    if (q && end.endedAt == null) return;
    if (opts.completeFilled) w.completeAllFilled();
    // The deload switch isn't stored with the session: pass it on so the summary doesn't call lighter loads worse.
    const deload = !!w.draft?.isDeload;
    const res = w.finish(end.endedAt != null ? { endedAt: end.endedAt } : {});
    onClose();
    if (res) router.replace({ pathname: '/workout/summary', params: { id: res.sessionId, prs: String(res.prs.length), ...(deload ? { deload: '1' } : {}) } });
  };
  const blocked = !!q && end.endedAt == null;
  return (
    <>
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
              {st.done} set{st.done === 1 ? '' : 's'} logged.
              {pending > 0 ? ` ${pending} set${pending > 1 ? 's have' : ' has'} numbers typed but isn’t ticked.` : st.sets > st.done ? ' Unticked planned sets are simply left out — that’s fine.' : ''}
            </Text>
            {q && <EndQuestionField q={q} startedAt={draft.startedAt} now={now} end={end} />}
            {pending > 0 && <Button title={`Log ${pending} and finish`} onPress={() => finish({ completeFilled: true })} disabled={blocked} />}
            <Button title={pending > 0 ? 'Finish without them' : mode === 'edit' ? 'Save workout' : 'Finish workout'} variant={pending > 0 ? 'secondary' : 'primary'} onPress={() => finish({})} disabled={blocked} />
          </>
        )}
        <Button title="Keep training" variant="ghost" onPress={onClose} />
      </Stack>
    </>
  );
}
