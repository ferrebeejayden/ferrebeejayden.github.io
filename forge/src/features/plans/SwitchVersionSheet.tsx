/**
 * "Switch version" for a workout of an active plan (1.5.1): another premade version of the same
 * kind (Shoulders instead of Balanced) or one of the user's saved versions, for the coming days.
 * When the workout is on more than one day of the week (1.6), the days can be picked: Push A
 * becomes the shoulder version on Thursday only. Nothing changes until the user picks a version
 * and confirms; done workouts, skipped or changed days and the current saved workout stay as
 * they are, and the toast offers Undo.
 */
import { useMemo, useState } from 'react';

import { contextForPlan, resolveStandalone } from '@/core/training/planResolve';
import { SESSION_KIND_LABELS, type SessionKind } from '@/core/training/planTypes';
import { estimateLabel } from '@/core/training/templateStats';
import { getPremadeSession, premadeKindOf } from '@/data/premade';
import { WEEKDAY_LONG, WEEKDAY_SHORT } from '@/core/dates';
import { planWorkouts, switchPlanVersion, switchToSessionVersion, versionChoices, workoutDayGroups, type PlanDayGroup } from '@/db/repos/planVersions';
import { getTemplate } from '@/db/repos/templates';
import { useLive } from '@/hooks/useLive';
import { OptionList, Sheet, toast } from '@/ui/inputs';
import { Badge, Button, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { sessionContext } from './equipment';
import { usePlanLookup, useUserEquipment, useVariationPrefs } from './hooks';
import { compareVariations } from './variations';

const TABLES = ['program_days', 'scheduled_workouts', 'workout_templates'];

const dayShort = (g: PlanDayGroup) => (g.weekday != null ? WEEKDAY_SHORT[g.weekday] : `Day ${g.dayIndex + 1}`);
const dayLong = (g: PlanDayGroup) => (g.weekday != null ? WEEKDAY_LONG[g.weekday] : `day ${g.dayIndex + 1}`);
/** "Monday and Thursday", "Monday, Wednesday and Friday". */
function joinDays(gs: readonly PlanDayGroup[]): string {
  const names = gs.map(dayLong);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '');
}

/** Whether a saved workout of this plan has versions to switch to (for showing the button). */
export function canSwitchVersion(programId: string, templateId: string): boolean {
  if (!planWorkouts(programId).some((w) => w.templateId === templateId)) return false;
  const c = versionChoices(programId, templateId);
  return c.premade.length > 0 || c.saved.length > 0;
}

export function SwitchVersionSheet({
  programId,
  templateId,
  visible,
  onClose,
  onSwitched,
}: {
  programId: string;
  templateId: string | null;
  visible: boolean;
  onClose: () => void;
  onSwitched?: (newTemplateId: string) => void;
}) {
  const lookup = usePlanLookup();
  const user = useUserEquipment();
  const prefs = useVariationPrefs();
  const [pick, setPick] = useState<string | null>(null);
  // Plan days picked to switch (day of the cycle); null = every day with this workout.
  const [only, setOnly] = useState<number[] | null>(null);
  const groups = useLive(() => (templateId ? workoutDayGroups(programId, templateId) : []), [programId, templateId], TABLES);
  const t = useLive(() => (templateId ? getTemplate(templateId) : null), [templateId], TABLES);
  const workout = useLive(() => (templateId ? (planWorkouts(programId).find((w) => w.templateId === templateId) ?? null) : null), [programId, templateId], TABLES);
  const choices = useLive(() => (templateId ? versionChoices(programId, templateId) : { premade: [], saved: [] }), [programId, templateId], TABLES);
  const source = t?.sourceId ? getPremadeSession(t.sourceId) : null;
  const kind: SessionKind | null = source ? premadeKindOf(source) : null;
  const facts = useMemo(() => {
    if (!kind) return [];
    const ids = new Set(choices.premade.map((p) => p.id));
    return compareVariations(kind, { ctx: user, lookup, prefs }).filter((f) => ids.has(f.id));
  }, [kind, choices, user, lookup, prefs]);

  const options = [
    ...facts.map((f) => ({
      value: `premade:${f.id}`,
      label: `${f.label}: ${f.name}`,
      hint: [f.focusLabel, f.minutes ? estimateLabel(f) : null, `${f.workingSets} sets`, f.best ? 'best match for you' : null, !f.fits ? `written for ${f.placeLabel.toLowerCase()}` : null]
        .filter(Boolean)
        .join(' · '),
    })),
    ...choices.saved.map((s) => ({ value: `saved:${s.id}`, label: s.name, hint: s.inPlan ? 'Your saved workout · also in this plan' : 'Your saved workout' })),
  ];
  const chosen = options.find((o) => o.value === pick) ?? null;
  const close = () => {
    setPick(null);
    setOnly(null);
    onClose();
  };
  const picked = only ? groups.filter((g) => only.includes(g.dayIndex)) : groups;
  // Every day picked: the whole workout switches, as before (also plan days added later today).
  const dayIds = only && picked.length < groups.length ? picked.flatMap((g) => g.dayIds) : undefined;
  const toggleDay = (g: PlanDayGroup) => {
    const cur = only ?? groups.map((x) => x.dayIndex);
    const next = cur.includes(g.dayIndex) ? cur.filter((d) => d !== g.dayIndex) : [...cur, g.dayIndex];
    if (next.length) setOnly(next);
  };

  const apply = () => {
    if (!t || !templateId || !pick) return;
    const [type, id] = pick.split(':') as ['premade' | 'saved', string];
    let res = null;
    let label = '';
    try {
      if (type === 'premade') {
        const premade = getPremadeSession(id);
        if (!premade) return;
        const f = facts.find((x) => x.id === id);
        label = f?.label ?? premade.name;
        // Resolved for the user's equipment, and for the workout's own place if it has one.
        const ctx = sessionContext({ equipment: t.defaults?.equipment ?? null }, contextForPlan(premade.equipment, user));
        res = switchToSessionVersion(programId, templateId, resolveStandalone(premade, ctx, lookup), lookup, { label, dayIds });
      } else {
        label = choices.saved.find((s) => s.id === id)?.name ?? 'your saved workout';
        res = switchPlanVersion(programId, templateId, id, { dayIds });
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not switch this workout');
      return;
    }
    close();
    if (!res) {
      toast('Nothing changed: no plan days use this workout');
      return;
    }
    const n = res.rowIds.length;
    onSwitched?.(res.toTemplateId);
    const on = dayIds && picked.length ? ` on ${picked.map(dayShort).join(' and ')}` : '';
    toast(`${t.name} → ${label}${on}${n ? ` for the next ${n} workout${n === 1 ? '' : 's'}` : ''}`, { label: 'Undo', onPress: res.undo });
  };

  const days = workout?.dayIds.length ?? 0;
  const coming = picked.reduce((a, g) => a + g.upcoming, 0);
  const multi = groups.length > 1;
  return (
    <Sheet
      visible={visible && !!t}
      onClose={close}
      title={t ? `Switch ${t.name}` : 'Switch version'}
      maxHeight={0.9}
      footer={<Button title={chosen ? `Switch to ${chosen.label.split(':')[0]}` : 'Choose a version'} icon="swap-horizontal" full disabled={!chosen} onPress={apply} />}
    >
      {t && (
        <Stack gap={space.md}>
          <Text variant="small" tone="muted">
            {multi
              ? `From today, ${t.name} on ${joinDays(picked)} becomes the version you pick${coming ? ` (${coming} coming workout${coming === 1 ? '' : 's'})` : ''}. Workouts you have done, days you skipped or gave another workout, and your current saved workout stay as they are.`
              : `From today, ${days > 1 ? `the ${days} plan days with ${t.name} use` : `the plan day with ${t.name} uses`} the version you pick${workout?.upcoming ? ` (${workout.upcoming} coming workout${workout.upcoming === 1 ? '' : 's'})` : ''}. Workouts you have done, days you skipped or gave another workout, and your current saved workout stay as they are.`}
          </Text>
          {multi && (
            <Stack gap={space.xs}>
              <Text variant="smallStrong">Switch on</Text>
              <Row gap={space.xs} wrap>
                {groups.map((g) => {
                  const on = picked.some((x) => x.dayIndex === g.dayIndex);
                  return (
                    <Chip
                      key={g.dayIndex}
                      label={dayShort(g)}
                      selected={on}
                      onPress={() => toggleDay(g)}
                      accessibilityLabel={`${dayLong(g)}${g.upcoming ? `, ${g.upcoming} coming workout${g.upcoming === 1 ? '' : 's'}` : ''}${on && picked.length === 1 ? ' (at least one day stays picked)' : ''}`}
                    />
                  );
                })}
              </Row>
            </Stack>
          )}
          {kind && (
            <Row gap={space.xs}>
              <Badge label={`${SESSION_KIND_LABELS[kind]} versions`} tone="muted" />
            </Row>
          )}
          {options.length ? (
            <OptionList options={options} value={pick ?? ''} onChange={setPick} />
          ) : (
            <Text variant="small" tone="muted">
              No other versions of this workout yet. Save one from Explore training plans, or edit this workout instead.
            </Text>
          )}
        </Stack>
      )}
    </Sheet>
  );
}
