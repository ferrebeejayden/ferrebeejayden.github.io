import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import type { DayKey } from '@/core/dates';
import { lockedIn, renamePlan, usedSessions } from '@/core/training/planEdit';
import { generatePlan, isRecoverySession, type GeneratedSplit, type LockedExercise } from '@/core/training/planGenerator';
import { contextForPlan, resolvePlan } from '@/core/training/planResolve';
import { EQUIPMENT_PLAN_LABELS, FOCUS_AREA_INFO, GOAL_LABELS, LEVEL_LABELS, type PlanDraft } from '@/core/training/planTypes';
import { recommendSplits } from '@/core/training/splits';
import type { FocusArea } from '@/core/types';
import { getPremadePlan, PREMADE_PLANS, PREMADE_SESSION_MAP } from '@/data/premade';
import { activeGymEquipment } from '@/db/repos/gyms';
import { activeProgram, type OtherPlanChoice } from '@/db/repos/programs';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { addWidget } from '@/features/home/layout';
import { draftStart, firstWorkout, lengthText, planLength, type LengthChoice } from '@/features/plans/activation';
import { ActivationCard, whenLabel } from '@/features/plans/builder/ActivationCard';
import { availableFor, inputKey, prefillAnswers, toGeneratorInput, withAnswers, type BuilderAnswers, type BuilderPath } from '@/features/plans/builder/answers';
import { draftSessions, keepOf, loadBuilderEnv, saveBuilderPlan, type BuilderEnv } from '@/features/plans/builder/env';
import { MuscleFocusPicker } from '@/features/plans/builder/MuscleFocusPicker';
import { PathPicker, PremadePicker } from '@/features/plans/builder/Paths';
import { EquipmentStep, GoalStep, minutesLabel, StyleStep, WeekStep } from '@/features/plans/builder/Questions';
import { SlotList, VersionSheet, type SlotRow } from '@/features/plans/builder/SlotPicker';
import {
  applyChoice,
  applyDayEquipment,
  builderContext,
  choiceId,
  draftWithoutAvoided,
  emptySession,
  fillAssignments,
  planSlots,
  sessionForChoice,
  versionOptions,
  versionRanker,
  type ChoiceEnv,
  type SlotChoice,
} from '@/features/plans/builder/slots';
import { SplitPicker } from '@/features/plans/builder/SplitPicker';
import { dayCells, daysOf } from '@/features/plans/format';
import { usePlanLookup } from '@/features/plans/hooks';
import { PlanPreview } from '@/features/plans/PlanPreview';
import { ScheduleStrip } from '@/features/plans/ScheduleStrip';
import { OtherPlanSheet } from '@/features/training/planManage';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { FadeIn, InfoButton } from '@/ui/components';
import { confirm, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Icon, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

type Step = 'path' | 'plans' | 'week' | 'goal' | 'equipment' | 'focus' | 'style' | 'split' | 'days' | 'review';
const QUESTION_STEPS: readonly Step[] = ['path', 'week', 'goal', 'equipment', 'focus', 'style', 'split', 'days', 'review'];
const PREMADE_STEPS: readonly Step[] = ['path', 'plans', 'days', 'review'];
const STEP_TITLES: Record<Step, string> = {
  path: 'How to build it',
  plans: 'Premade plan',
  week: 'Your week',
  goal: 'Goal and experience',
  equipment: 'Equipment',
  focus: 'Focus muscles',
  style: 'Volume and extras',
  split: 'Split',
  days: 'Your workouts',
  review: 'Review and start',
};
const VOLUME_LABELS = { standard: 'Standard volume', lvhe: 'Low volume', high: 'High volume' } as const;
const PATHS: readonly BuilderPath[] = ['recommended', 'premade', 'scratch'];

/** The working plan: the draft being edited and what each slot holds, tied to the answers it was built from. */
interface Work {
  base: string;
  draft: PlanDraft;
  choices: Record<string, SlotChoice | null>;
}

const envOf = (env: BuilderEnv) => ({ access: env.facts.equipment_access, hidden: env.hidden, unavailable: env.unavailable });
/** The user's equipment for premade sessions: their kit (minus the active gym's gaps) and machine/free-weight preference. */
const userContext = (a: BuilderAnswers, env: BuilderEnv) => ({ focus: a.place === 'gym' && a.style !== 'mixed' ? a.style : null, available: availableFor(a, envOf(env)) });

/** The step's main heading (the screen title stays "Build a training plan"). */
function StepTitle({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <Stack gap={4}>
      <Text variant="h2" accessibilityRole="header">
        {children}
      </Text>
      {sub ? (
        <Text variant="small" tone="muted">
          {sub}
        </Text>
      ) : null}
    </Stack>
  );
}

/**
 * Guided plan builder. Three ways in, all free, offline and deterministic: recommended (a short
 * questionnaire, then every day filled for the answers), a premade plan to customise, or from
 * scratch (the same questions, then the user fills each day). Known answers come prefilled
 * from the profile and training preferences. Each workout slot can take another version; the
 * preview edits exercises. The last step activates the plan by default (its length and first
 * day chosen there), so the calendar, Training and Home fill at once; it can also be saved as a
 * draft. Another active plan is never changed without asking: pause it or replace it.
 */
export default function PlanBuilder() {
  const params = useLocalSearchParams<{ path?: string; plan?: string; step?: string }>();
  const { c } = useTheme();
  const { wide, desktop } = useBreakpoint();
  const prefs = usePrefs();
  const lookup = usePlanLookup();
  const [env] = useState(loadBuilderEnv);
  const [pre] = useState(() => prefillAnswers(env.facts, { goal: env.goal, gymMissing: activeGymEquipment()?.missing ?? null }));
  const [a, setA] = useState<BuilderAnswers>(pre.answers);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const startPath = PATHS.includes(params.path as BuilderPath) ? (params.path as BuilderPath) : null;
  const startPlan = params.plan && getPremadePlan(params.plan) ? params.plan : null;
  const [path, setPath] = useState<BuilderPath | null>(startPlan ? 'premade' : startPath);
  const [planId, setPlanId] = useState<string | null>(startPlan);
  const [step, setStep] = useState<Step>(() => {
    const p = startPlan ? 'premade' : startPath;
    if (!p) return 'path';
    const list = p === 'premade' ? PREMADE_STEPS : QUESTION_STEPS;
    const wanted = params.step as Step | undefined;
    if (wanted && list.includes(wanted) && (p !== 'premade' || startPlan || wanted === 'plans')) return wanted;
    return p === 'premade' ? (startPlan ? 'days' : 'plans') : 'week';
  });
  const [work, setWork] = useState<Work | null>(null);
  const [slotOpen, setSlotOpen] = useState<string | null>(null);
  const [remember, setRemember] = useState(true);
  const [whyOpen, setWhyOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const t = useToday();
  const [length, setLength] = useState<LengthChoice>('repeat');
  const [customWeeks, setCustomWeeks] = useState<number | null>(null);
  const [firstDay, setFirstDay] = useState<DayKey>(t);
  const [askOther, setAskOther] = useState(false);
  const active = useLive(activeProgram, [], ['programs']);
  // 1.7: exercises stay consistent: a rebuild keeps the exercises of the plan followed now (a new
  // block) or, once answers change here, of the plan shown before the change. Locks always stay.
  const [locks, setLocks] = useState<LockedExercise[]>(env.locked);
  const [keepFrom, setKeepFrom] = useState<{ source: 'plan' | 'builder'; sessions: Record<string, string[]> } | null>(() => (env.current ? { source: 'plan', sessions: env.current.sessions } : null));
  const [fresh, setFresh] = useState(false);

  const steps = path === 'premade' ? PREMADE_STEPS : QUESTION_STEPS;
  const n = Math.max(0, steps.indexOf(step));
  const at = (s: Step) => steps.indexOf(s) >= 0 && n >= steps.indexOf(s);
  const from = Object.fromEntries(Object.entries(pre.from).filter(([k]) => !touched.has(k))) as typeof pre.from;
  const set = (patch: Partial<BuilderAnswers>) => {
    // The plan shown now is what the rebuild keeps (exercise choices, not sets and reps).
    if (draft && path === 'recommended') setKeepFrom({ source: 'builder', sessions: draftSessions(draft) });
    setA((x) => withAnswers(x, patch));
    setTouched((t) => new Set([...t, ...Object.keys(patch)]));
  };

  // ── The plan engine ──────────────────────────────────────────────────────
  // Everything below is rebuilt only when the answers change (`a` is replaced on every change).
  const input = toGeneratorInput(a, envOf(env));
  const key = inputKey(input);
  const needSplits = path !== 'premade' && at('split');
  const needPlan = path !== 'premade' && at('days');
  const splitOptions = useMemo(() => (needSplits ? recommendSplits({ ...toGeneratorInput(a, envOf(env)), split: null }, lookup) : []), [needSplits, a, env, lookup]);
  const generated = useMemo(() => {
    if (!needPlan) return null;
    const keep = !fresh && keepFrom && path === 'recommended' ? keepOf(keepFrom.sessions, lookup) : null;
    return generatePlan({ ...toGeneratorInput(a, envOf(env)), favorites: env.favorites, history: env.history, keep, newBlock: keepFrom?.source === 'plan', locked: locks }, lookup);
  }, [needPlan, a, env, lookup, fresh, keepFrom, path, locks]);

  const plan = path === 'premade' && planId ? getPremadePlan(planId) : null;
  const ctx = plan ? contextForPlan(plan.equipment, userContext(a, env)) : builderContext(a, availableFor(a, envOf(env)));
  const premadeBase = useMemo(() => {
    if (!plan) return null;
    const user = userContext(a, env);
    return draftWithoutAvoided(resolvePlan(plan, PREMADE_SESSION_MAP, user, lookup), contextForPlan(plan.equipment, user), lookup, toGeneratorInput(a, envOf(env)).avoid ?? new Set());
  }, [plan, a, env, lookup]);
  const base = path === 'premade' ? premadeBase : generated;
  // Edits belong to the answers they were made on: other answers mean another plan.
  const baseKey = path === 'premade' ? `premade:${planId}:${key}` : `${path}:${key}`;
  const slots = useMemo(() => (base ? planSlots(base) : []), [base]);
  const rank = useMemo(() => {
    const user = userContext(a, env);
    if (plan) return versionRanker(plan.equipment !== 'gym' ? { ...a, place: plan.equipment } : a, contextForPlan(plan.equipment, user), lookup);
    return versionRanker(a, builderContext(a, user.available), lookup);
  }, [plan, a, env, lookup]);
  const choiceEnv: ChoiceEnv = { ctx, lookup, avoid: input.avoid ?? new Set(), generated, adjust: plan?.adjust };

  const initial = useMemo<Work | null>(() => {
    if (!base) return null;
    if (path === 'scratch') return { base: baseKey, draft: { ...base, name: 'My training plan', sessions: base.sessions.map(emptySession) }, choices: {} };
    const choices: Record<string, SlotChoice> = {};
    for (const s of slots) {
      const src = base.sessions.find((x) => x.key === s.key)?.sourceId;
      choices[s.key] = path === 'premade' && src ? { type: 'premade', id: src } : { type: 'generated' };
    }
    return { base: baseKey, draft: base, choices };
  }, [base, baseKey, path, slots]);
  const current = work?.base === baseKey ? work : initial;
  const draft = current?.draft ?? null;
  const update = (fn: (w: Work) => Work) => current && setWork(fn(current));
  const edited = !!work && work.base === baseKey;

  // ── Slots ────────────────────────────────────────────────────────────────
  const cells = draft ? dayCells(draft, prefs.week_start) : [];
  const optionsFor = (key: string) => {
    const slot = slots.find((s) => s.key === key);
    if (!slot || !base) return [];
    return versionOptions(slot, {
      ranked: slot.kind ? rank(slot.kind) : [],
      generated: path !== 'premade' ? generated?.sessions.find((s) => s.key === key) : null,
      planSourceId: path === 'premade' ? base.sessions.find((s) => s.key === key)?.sourceId : null,
      allowOwn: !slot.recovery,
    });
  };
  const labelOf = (key: string, choice: SlotChoice | null | undefined) => (choice ? (optionsFor(key).find((o) => choiceId(o.choice) === choiceId(choice))?.label ?? 'Edited') : null);
  const rows: SlotRow[] = draft
    ? slots.map((slot) => ({ slot, session: draft.sessions.find((s) => s.key === slot.key) ?? null, choice: current?.choices[slot.key] ?? null, label: labelOf(slot.key, current?.choices[slot.key]), days: daysOf(slot.key, cells) }))
    : [];
  const choose = (key: string, choice: SlotChoice) => {
    const slot = slots.find((s) => s.key === key);
    if (!slot) return;
    update((w) => ({ ...w, draft: applyChoice(w.draft, slot, choice, choiceEnv), choices: { ...w.choices, [key]: choice } }));
  };
  const hasGenerated = (k: string) => !!generated?.sessions.some((s) => s.key === k);
  /** The version "Fill every day for me" would give this slot: the sheet marks it as suggested. */
  const suggestedFor = (key: string) => {
    const slot = slots.find((s) => s.key === key);
    return slot ? (fillAssignments([slot], rank, { hasGenerated })[key] ?? null) : null;
  };
  const fillAll = async () => {
    if (!current) return;
    const anyChosen = slots.some((s) => current.choices[s.key]);
    if (anyChosen && !(await confirm({ title: 'Fill every day?', message: 'Forge picks a version for each workout. Versions you chose and any changes to them are replaced.', confirm: 'Fill every day', cancel: 'Keep mine' }))) return;
    const fill = fillAssignments(slots, rank, { hasGenerated, current: current.choices });
    update((w) => {
      let d = w.draft;
      for (const s of slots) if (fill[s.key]) d = applyChoice(d, s, fill[s.key]!, choiceEnv);
      return { ...w, draft: d, choices: { ...w.choices, ...fill } };
    });
    toast('Every day is filled. Tap a workout to try another version.');
  };
  const allChosen = slots.length > 0 && slots.every((s) => current?.choices[s.key]);
  const emptySessions = draft ? usedSessions(draft).filter((s) => !s.exercises.length) : [];

  // ── Navigation ───────────────────────────────────────────────────────────
  const weekdaysOk = a.mode === 'rotation' || a.days === 7 || a.weekdays.length === a.days;
  const canNext = step === 'path' ? !!path : step === 'plans' ? !!planId : step === 'week' ? weekdaysOk : step === 'days' ? allChosen : true;
  const go = (d: -1 | 1) => {
    // The suggestion is not stored as the answer (1.6, TR-17): with no split picked, the plan
    // follows whatever the current answers suggest, also after going back to change them.
    const next = steps[Math.max(0, Math.min(steps.length - 1, n + d))]!;
    setStep(next);
  };
  const leave = async () => {
    if (n > 0 && !(await confirm({ title: 'Leave the plan builder?', message: 'Your answers and any changes to the plan will be lost.', confirm: 'Leave', cancel: 'Stay', destructive: true }))) return;
    if (router.canGoBack()) router.back();
    else router.replace('/plans');
  };
  const pickPath = (p: BuilderPath) => {
    setPath(p);
    if (p !== 'premade') setPlanId(null);
  };
  /**
   * Saves the plan, then (`activate`) starts it on the chosen first day and opens Training, or
   * keeps it as a draft and opens its screen. With another plan active, activating first asks
   * whether to pause or replace it (OtherPlanSheet) and comes back here with the answer.
   */
  const save = (mode: 'activate' | 'draft', other?: OtherPlanChoice) => {
    if (!draft || saving) return;
    if (emptySessions.length) return toast(`Add exercises to ${emptySessions[0]!.name} first`);
    if (mode === 'activate' && active && !other) return setAskOther(true);
    setSaving(true);
    try {
      const len = planLength(length, customWeeks, draft);
      const start = draftStart(draft, firstDay, prefs.week_start);
      const r = saveBuilderPlan(draft, lookup, {
        weekStart: prefs.week_start,
        remember: remember && path !== 'premade' ? { ...a, split: a.split ?? (draft.split as GeneratedSplit) } : null,
        length: len,
        activate: mode === 'activate' ? { ...start, other } : null,
        locked: path === 'recommended' ? locks : null,
      });
      if (mode === 'draft') {
        toast('Saved as a draft. Activate it when you’re ready.');
        router.replace({ pathname: '/programs/[id]', params: { id: r.programId } });
        return;
      }
      const first = firstWorkout(draft, start, (k) => !!draft.sessions.find((s) => s.key === k && !isRecoverySession(s)));
      const firstName = first ? draft.sessions.find((s) => s.key === first.key)?.name : null;
      const msg = `Training plan active. ${first && firstName ? `First workout: ${firstName} · ${whenLabel(first.date, t)}` : lengthText(len, !!draft.deload)}`;
      // A Home the user arranged keeps its layout: offer today's workout there instead of adding it.
      const onHome = r.homeAdded || prefs.dashboard.some((w) => w.id === 'today_workout' && w.visible);
      toast(msg, onHome ? undefined : { label: 'Add to Home', onPress: () => updatePreferences({ dashboard: addWidget(getPreferences().dashboard, 'today_workout', 'full') }) });
      router.replace('/training');
    } catch (e) {
      setSaving(false);
      toast(e instanceof Error ? e.message : 'Could not save this plan');
    }
  };

  // ── Steps ────────────────────────────────────────────────────────────────
  const focusNames = (Object.keys(a.focus) as FocusArea[]).map((x) => FOCUS_AREA_INFO[x].label);
  const rebuildNote = edited && !at('days') ? (
    <Card level={2}>
      <Row gap={space.sm} align="flex-start">
        <Icon name="alert-circle-outline" size={16} color={c.textMuted} style={{ marginTop: 2 }} />
        <Text variant="small" tone="muted" style={{ flex: 1 }}>
          Changing an answer rebuilds the plan. Your exercises and locks stay where they still fit; sets, reps and other edits are replaced.
        </Text>
      </Row>
    </Card>
  ) : null;

  const body = (() => {
    switch (step) {
      case 'path':
        return <PathPicker value={path} onChange={pickPath} a={a} from={pre.from} />;
      case 'plans':
        return (
          <Stack gap={space.lg}>
            <StepTitle>Choose a premade plan</StepTitle>
            <PremadePicker
              plans={PREMADE_PLANS}
              a={a}
              value={planId}
              onPick={(id) => {
                setPlanId(id);
                setStep('days');
              }}
            />
          </Stack>
        );
      case 'week':
        return (
          <Stack gap={space.lg}>
            {rebuildNote}
            <WeekStep a={a} set={set} from={from} weekStart={prefs.week_start} />
          </Stack>
        );
      case 'goal':
        return (
          <Stack gap={space.lg}>
            {rebuildNote}
            <GoalStep a={a} set={set} from={from} />
          </Stack>
        );
      case 'equipment':
        return (
          <Stack gap={space.lg}>
            {rebuildNote}
            <EquipmentStep a={a} set={set} from={from} lookup={lookup} gym={env.gymName ? { name: env.gymName, unavailable: env.unavailable } : null} hiddenCount={env.hidden.size} />
          </Stack>
        );
      case 'focus':
        return (
          <Stack gap={space.lg}>
            {rebuildNote}
            <Stack gap={4}>
              <Row gap={4}>
                <Text variant="h2" accessibilityRole="header" style={{ flexShrink: 1 }}>
                  Muscles to prioritise
                </Text>
                <InfoButton topic="plan_focus_map" />
              </Row>
              <Text variant="small" tone="muted">
                Optional. Priority muscles get more sets, an earlier place or another exercise, and never come later; extra emphasis gets the most, and another day where the split has room.
              </Text>
              {from.focus ? (
                <Row gap={4}>
                  <Icon name="checkmark-circle-outline" size={14} color={c.success} />
                  <Text variant="caption" tone="muted">
                    From your training preferences. Change it if you like.
                  </Text>
                </Row>
              ) : null}
            </Stack>
            <MuscleFocusPicker value={{ focus: a.focus, lagging: a.lagging }} onChange={(v) => set(v)} />
          </Stack>
        );
      case 'style':
        return (
          <Stack gap={space.lg}>
            {rebuildNote}
            <StyleStep a={a} set={set} from={from} />
          </Stack>
        );
      case 'split':
        return (
          <Stack gap={space.lg}>
            {rebuildNote}
            <Stack gap={4}>
              <Row gap={4}>
                <Text variant="h2" accessibilityRole="header" style={{ flexShrink: 1 }}>
                  Splits for {a.days} day{a.days === 1 ? '' : 's'} a week
                </Text>
                <InfoButton topic="plan_split" />
              </Row>
              <Text variant="small" tone="muted">
                Each one is built with your answers so you can compare real numbers. One is suggested for you; any of them can work if you can keep it up.
              </Text>
            </Stack>
            {splitOptions.length ? <SplitPicker options={splitOptions} value={a.split} onChange={(s) => set({ split: s })} /> : null}
          </Stack>
        );
      case 'days': {
        if (!draft || !current) return null;
        const open = slotOpen ? (slots.find((s) => s.key === slotOpen) ?? null) : null;
        return (
          <Stack gap={space.lg}>
            <Stack gap={4}>
              <Row gap={4}>
                <Text variant="h2" accessibilityRole="header" style={{ flexShrink: 1 }}>
                  {plan ? plan.name : `${slots.filter((s) => !s.recovery).length} workouts in your week`}
                </Text>
                <InfoButton topic="plan_slots" />
              </Row>
              <Text variant="small" tone="muted">
                {path === 'scratch'
                  ? 'Choose what goes in each workout: a premade version, the one built for your answers, or your own exercises.'
                  : 'Each workout can take another version. Tap one to preview its versions; you can edit exercises in the next step.'}
              </Text>
            </Stack>
            <ScheduleStrip
              cells={cells.map((x) => ({ key: x.index, label: x.label, title: x.session?.name ?? null, recovery: !!x.session && isRecoverySession(x.session) }))}
              selected={open ? cells.findIndex((x) => x.session?.key === open.key) : null}
            />
            <SlotList rows={rows} lookup={lookup} onOpen={setSlotOpen} onFill={() => void fillAll()} planPlace={plan?.equipment ?? a.place} onEquipment={(k, eq) => update((w) => ({ ...w, draft: applyDayEquipment(w.draft, slots.find((s) => s.key === k)!, w.choices[k] ?? null, eq, choiceEnv) }))} />
            <VersionSheet
              slot={open}
              options={open ? optionsFor(open.key) : []}
              current={open ? (current.choices[open.key] ?? null) : null}
              suggested={open ? suggestedFor(open.key) : null}
              preview={(choice) => {
                const s = open ? draft.sessions.find((x) => x.key === open.key) : null;
                return open && s ? sessionForChoice(choice, open, s, choiceEnv) : null;
              }}
              lookup={lookup}
              onUse={(choice) => open && choose(open.key, choice)}
              onClose={() => setSlotOpen(null)}
            />
          </Stack>
        );
      }
      case 'review':
        if (!draft) return null;
        return (
          <PlanPreview
            draft={draft}
            lookup={lookup}
            weekStart={prefs.week_start}
            ctx={ctx}
            focus={a.focus}
            onChange={(d) => {
              // Locks follow the draft: unlocking, swapping or removing a locked exercise drops its
              // lock; a newly locked exercise is kept in its workout on every rebuild.
              if (draft && path === 'recommended') {
                const before = new Set(lockedIn(draft).map((x) => x.exerciseId));
                const after = lockedIn(d);
                const now = new Set(after.map((x) => x.exerciseId));
                const next = [...locks.filter((x) => !(before.has(x.exerciseId) && !now.has(x.exerciseId))), ...after.filter((x) => !before.has(x.exerciseId) && !locks.some((l) => l.exerciseId === x.exerciseId))];
                if (next.length !== locks.length || next.some((x, k) => x !== locks[k])) setLocks(next);
              }
              update((w) => ({ ...w, draft: d }));
            }}
            locking={path === 'recommended'}
            header={
              <Stack gap={space.md}>
                <TextField label="Plan name" value={draft.name} onChangeText={(t) => update((w) => ({ ...w, draft: renamePlan(w.draft, t) }))} maxLength={60} />
                {plan ? (
                  <Text variant="small" tone="muted">
                    Your copy of {plan.name}. The library plan stays as it is.
                  </Text>
                ) : null}
                {path === 'recommended' && (keepFrom || fresh) ? (
                  <Card level={2}>
                    <Stack gap={space.sm}>
                      <Row gap={space.sm} align="flex-start">
                        <Icon name={fresh ? 'sparkles-outline' : 'git-compare-outline'} size={16} color={c.accent} style={{ marginTop: 2 }} />
                        <Text variant="small" style={{ flex: 1 }}>
                          {fresh
                            ? 'Fresh picks: every exercise chosen again for these answers. Locked exercises stay.'
                            : keepFrom?.source === 'plan'
                              ? `Keeps the exercises from ${env.current?.name ?? 'your current plan'} where they fit, so you keep building on the same numbers. One that has stopped improving may be swapped for a related exercise.`
                              : 'Keeps the exercises you had before changing your answers, where they still fit.'}
                        </Text>
                      </Row>
                      <Button
                        title={fresh ? 'Keep my exercises' : 'Pick fresh exercises'}
                        icon={fresh ? 'refresh-outline' : 'sparkles-outline'}
                        variant="secondary"
                        size="sm"
                        style={{ alignSelf: 'flex-start' }}
                        onPress={async () => {
                          if (edited && !(await confirm({ title: fresh ? 'Keep your exercises?' : 'Pick fresh exercises?', message: 'The plan is rebuilt for your answers. Locked exercises stay; other changes on this screen are replaced.', confirm: fresh ? 'Keep exercises' : 'Pick fresh', cancel: 'Cancel' }))) return;
                          setWork(null);
                          setFresh(!fresh);
                        }}
                      />
                    </Stack>
                  </Card>
                ) : null}
                {draft.reasons?.length && path !== 'premade' ? (
                  <Card level={2} padded={false}>
                    <Button
                      title={whyOpen ? 'Hide why this plan' : 'Why this plan'}
                      icon="bulb-outline"
                      iconRight={whyOpen ? 'chevron-up' : 'chevron-down'}
                      variant="ghost"
                      aria-expanded={whyOpen}
                      onPress={() => setWhyOpen(!whyOpen)}
                      style={{ alignSelf: 'flex-start' }}
                    />
                    {whyOpen && (
                      <Stack gap={space.sm} style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
                        {draft.reasons.map((r) => (
                          <Row key={r} gap={space.sm} align="flex-start">
                            <Icon name="checkmark-circle-outline" size={16} color={c.success} style={{ marginTop: 2 }} />
                            <Text variant="small" tone="muted" style={{ flex: 1 }}>
                              {r}
                            </Text>
                          </Row>
                        ))}
                      </Stack>
                    )}
                  </Card>
                ) : null}
                {emptySessions.length ? (
                  <Card level={2}>
                    <Row gap={space.sm} align="flex-start">
                      <Icon name="create-outline" size={16} color={c.accent} style={{ marginTop: 2 }} />
                      <Text variant="small" style={{ flex: 1 }}>
                        Add exercises to {emptySessions.map((s) => s.name).join(', ')} to save the plan.
                      </Text>
                    </Row>
                  </Card>
                ) : null}
                <Text variant="caption" tone="muted">
                  Tap an exercise to change its sets, reps, effort, rest, warm-ups or notes, swap or move it. Tap a day to move workouts.
                </Text>
              </Stack>
            }
            lengthLabel={(() => {
              const len = planLength(length, customWeeks, draft);
              return len.repeat ? 'Repeats' : `${len.weeks} week${len.weeks === 1 ? '' : 's'}`;
            })()}
            footer={
              <Stack gap={space.md}>
                <ActivationCard
                  draft={draft}
                  today={t}
                  weekStart={prefs.week_start}
                  length={length}
                  onLength={setLength}
                  custom={customWeeks ?? draft.lengthWeeks}
                  onCustom={setCustomWeeks}
                  firstDay={firstDay}
                  onFirstDay={setFirstDay}
                  activeName={active?.name ?? null}
                />
              {path !== 'premade' ? (
                <Stack gap={space.xs}>
                  <Group>
                    <SwitchRow icon="bookmark-outline" label="Remember these answers" hint="Saved to your training preferences for your next plan. Session length and training days in your profile stay as they are." value={remember} onChange={setRemember} />
                  </Group>
                  <Row gap={4} style={{ alignSelf: 'flex-start' }}>
                    <Text variant="caption" tone="muted">
                      What is remembered
                    </Text>
                    <InfoButton topic="plan_remember" size={16} label="About remembering your answers" />
                  </Row>
                </Stack>
              ) : null}
              </Stack>
            }
          />
        );
    }
  })();

  const summary = (
    <Card>
      <Stack gap={space.xs}>
        <Text variant="overline" tone="muted">
          Your answers
        </Text>
        {(
          [
            ['week', 'calendar-outline', `${a.days} day${a.days === 1 ? '' : 's'} · ${minutesLabel(a.minutes)}${a.mode === 'rotation' ? ' · rotation' : ''}`],
            ['goal', 'fitness-outline', `${GOAL_LABELS[a.goal]} · ${LEVEL_LABELS[a.level]}`],
            ['equipment', 'barbell-outline', `${EQUIPMENT_PLAN_LABELS[a.place]}${a.avoid.length ? ` · avoiding ${a.avoid.length}` : ''}`],
            ['focus', 'star-outline', focusNames.length ? focusNames.join(', ') : 'Balanced'],
            ['style', 'options-outline', VOLUME_LABELS[a.volumeStyle]],
          ] as const
        ).map(([s, icon, value]) => (
          <ListRow key={s} dense icon={icon} title={STEP_TITLES[s]} subtitle={value} onPress={() => setStep(s)} accessibilityLabel={`${STEP_TITLES[s]}: ${value}. Change`} />
        ))}
      </Stack>
    </Card>
  );

  const review = step === 'review';
  const side = desktop && path !== 'premade' && ['week', 'goal', 'equipment', 'style', 'split'].includes(step);
  const nextTitle = step === 'days' ? 'Review plan' : step === 'split' ? 'Choose workouts' : 'Next';
  return (
    <Screen
      back
      onBack={() => void leave()}
      title="Build a training plan"
      overline={`Step ${n + 1} of ${steps.length} · ${STEP_TITLES[step]}`}
      width={review || (wide && step === 'focus') ? 'wide' : 'default'}
      footer={
        <Row gap={space.sm}>
          {n > 0 && (review && !wide ? <Button icon="arrow-back" variant="secondary" onPress={() => go(-1)} accessibilityLabel="Back" /> : <Button title="Back" variant="secondary" icon="arrow-back" onPress={() => go(-1)} />)}
          {review ? (
            <>
              <Button
                title={wide ? 'Save as draft' : 'Save draft'}
                accessibilityLabel="Save as draft"
                variant="secondary"
                onPress={() => save('draft')}
                disabled={saving || !draft || !draft.name.trim() || emptySessions.length > 0}
              />
              <Button
                title={wide ? 'Activate training plan' : 'Activate'}
                accessibilityLabel="Activate training plan"
                icon="play"
                onPress={() => save('activate')}
                loading={saving}
                disabled={!draft || !draft.name.trim() || emptySessions.length > 0}
                style={{ flex: 1 }}
              />
            </>
          ) : (
            <Button title={nextTitle} iconRight="arrow-forward" onPress={() => go(1)} disabled={!canNext} style={{ flex: 1 }} />
          )}
        </Row>
      }
    >
      <ProgressBar value={(n + 1) / steps.length} />
      <OtherPlanSheet
        other={active}
        visible={askOther}
        onClose={() => setAskOther(false)}
        onChoose={(choice) => {
          setAskOther(false);
          save('activate', choice);
        }}
      />
      <FadeIn key={step}>
        {side ? (
          <Row align="flex-start" gap={space.xl}>
            <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
            <View style={{ width: 300 }}>{summary}</View>
          </Row>
        ) : (
          body
        )}
      </FadeIn>
    </Screen>
  );
}
