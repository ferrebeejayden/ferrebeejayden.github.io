import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { contextForPlan, resolvePlan } from '@/core/training/planResolve';
import { EQUIPMENT_PLAN_LABELS, GOAL_LABELS, SPLIT_LABELS, type PlanDraft } from '@/core/training/planTypes';
import { getPremadePlan, PREMADE_SESSION_MAP } from '@/data/premade';
import { programsFromSource } from '@/db/repos/programs';
import { savePlanCopy } from '@/db/repos/premade';
import { FavoriteButton } from '@/features/plans/FavoriteButton';
import { CopyExistsSheet } from '@/features/plans/CopyExistsSheet';
import { usePlanLookup, useUserEquipment } from '@/features/plans/hooks';
import { PlanPreview } from '@/features/plans/PlanPreview';
import { startPlanSession } from '@/features/plans/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { FadeIn, InfoButton } from '@/ui/components';
import { confirm, TextField, toast } from '@/ui/inputs';
import { EmptyState, Screen, TextAction } from '@/ui/layout';
import { Badge, Button, Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

/** Preview of a premade training plan: start a workout from it, customise it, or save a copy. */
export default function PlanDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const prefs = usePrefs();
  // On a 360 px phone the save button drops its icon so "Save to my plans" fits beside Customise.
  const { width } = useWindowDimensions();
  const narrow = width < 380;
  const lookup = usePlanLookup();
  const user = useUserEquipment();
  const plan = getPremadePlan(id);
  const base = useMemo(() => (plan ? resolvePlan(plan, PREMADE_SESSION_MAP, user, lookup) : null), [plan, user, lookup]);
  const copies = useLive(() => programsFromSource(id), [id], ['programs']);
  const [custom, setCustom] = useState<PlanDraft | null>(null);
  const [asking, setAsking] = useState(false);

  if (!plan || !base)
    return (
      <Screen back title="Training plan">
        <EmptyState icon="calendar-outline" title="Plan not found" message="It may have been removed from the library." action="Explore training plans" onAction={() => router.replace('/plans')} />
      </Screen>
    );

  const draft = custom ?? base;
  const ctx = contextForPlan(plan.equipment, user);
  // Active-recovery days (a walk, mobility) are not training days.
  const recoveryDays = plan.schedule.filter((sid) => sid && PREMADE_SESSION_MAP.get(sid)?.category === 'recovery').length;
  const trainingDays = plan.daysPerWeek - recoveryDays;
  const daysLabel = `${trainingDays} training day${trainingDays === 1 ? '' : 's'}${recoveryDays ? ` + ${recoveryDays} recovery` : ' a week'}`;
  const limited = !!user.available;

  const save = () => {
    setAsking(false);
    try {
      const r = savePlanCopy(draft, lookup, { weekStart: prefs.week_start });
      setCustom(null);
      toast('Saved to your training plans');
      router.push({ pathname: '/programs/[id]', params: { id: r.programId } });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save this plan');
    }
  };
  const leave = async () => {
    if (custom && !(await confirm({ title: 'Discard your changes?', message: 'Your customised version of this plan hasn’t been saved.', confirm: 'Discard', cancel: 'Keep editing', destructive: true }))) return;
    if (router.canGoBack()) router.back();
    else router.replace('/plans');
  };

  const header = (
    <FadeIn>
      <Stack gap={space.md}>
        <Row gap={space.xs} wrap>
          <Badge label={GOAL_LABELS[plan.goal]} tone="accent" />
          <Badge label={daysLabel} tone="muted" />
          <Badge label={EQUIPMENT_PLAN_LABELS[plan.equipment]} tone="muted" />
          {plan.scheduleMode === 'rotation' && <Badge label="Rotation" tone="info" />}
          {copies.length > 0 && <Badge label="Saved" tone="success" />}
        </Row>
        <Stack gap={space.xs}>
          {plan.highlights.map((h) => (
            <Row key={h} gap={space.sm} align="flex-start">
              <Icon name="checkmark-circle" size={18} color={c.success} />
              <Text variant="small" style={{ flex: 1 }}>
                {h}
              </Text>
            </Row>
          ))}
        </Stack>
        {recoveryDays > 0 && (
          <Row gap={space.xs}>
            <Icon name="walk-outline" size={16} color={c.textMuted} />
            <Text variant="caption" tone="muted" style={{ flex: 1 }}>
              Recovery days are easy: a walk, mobility and stretching, about 30 minutes. They don’t count as workouts.
            </Text>
            <InfoButton topic="recovery" size={16} />
          </Row>
        )}
        {!custom && (
          // On phones the action sits under the question (side by side it squeezed the text to a
          // few words a line); wider, both stay in one readable column.
          <Stack gap={space.xs} style={{ maxWidth: 640 }}>
            <Row gap={space.xs} style={{ alignItems: 'flex-start' }}>
              <Icon name="swap-horizontal-outline" size={16} color={c.textMuted} />
              <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                Want a different version of a day, such as a machine or upper-chest push day?
              </Text>
              {width >= 480 && <TextAction label="Choose versions" accessibilityLabel="Choose workout versions for this plan in the plan builder" onPress={() => router.push({ pathname: '/plans/build', params: { plan: plan.id } })} />}
            </Row>
            {width < 480 && (
              <Row style={{ paddingLeft: 16 + space.xs }}>
                <TextAction label="Choose versions" accessibilityLabel="Choose workout versions for this plan in the plan builder" onPress={() => router.push({ pathname: '/plans/build', params: { plan: plan.id } })} />
              </Row>
            )}
          </Stack>
        )}
        {limited && (
          <Row gap={space.xs}>
            <Icon name="information-circle-outline" size={16} color={c.textMuted} />
            <Text variant="caption" tone="muted" style={{ flex: 1 }}>
              Exercises are matched to the equipment in your profile.
            </Text>
            <InfoButton topic="plan_equipment" size={16} />
          </Row>
        )}
        {custom && (
          <Card level={2}>
            <Stack gap={space.sm}>
              <Row gap={space.xs}>
                <Icon name="construct-outline" size={16} color={c.accent} />
                <Text variant="smallStrong" style={{ flex: 1 }}>
                  Customising your copy
                </Text>
                <Button title="Reset" variant="ghost" size="sm" onPress={() => setCustom(null)} />
              </Row>
              <TextField label="Plan name" value={custom.name} onChangeText={(name) => setCustom({ ...custom, name })} maxLength={60} />
            </Stack>
          </Card>
        )}
      </Stack>
    </FadeIn>
  );

  return (
    <Screen
      back
      onBack={() => void leave()}
      overline={SPLIT_LABELS[plan.split]}
      title={plan.name}
      subtitle={plan.description}
      right={<FavoriteButton kind="premade_plan" id={plan.id} name={plan.name} />}
      width="wide"
      footer={
        <Row gap={space.sm}>
          {!custom && <Button title="Customise" icon="options-outline" variant="secondary" onPress={() => setCustom(base)} />}
          <Button title={custom ? 'Save my version' : 'Save to my plans'} icon={narrow ? undefined : 'bookmark-outline'} onPress={() => (copies.length && !custom ? setAsking(true) : save())} disabled={!draft.name.trim()} style={{ flex: 1 }} />
        </Row>
      }
    >
      <PlanPreview
        draft={draft}
        lookup={lookup}
        weekStart={prefs.week_start}
        ctx={ctx}
        onChange={custom ? setCustom : undefined}
        header={header}
        sessionAction={
          custom
            ? undefined
            : (key) => {
                const s = draft.sessions.find((x) => x.key === key);
                return s ? { label: `Start ${s.name} now`, icon: 'play', onPress: () => startPlanSession(s, lookup) } : undefined;
              }
        }
      />
      <CopyExistsSheet
        visible={asking}
        onClose={() => setAsking(false)}
        title="Already in your plans"
        message={`You saved ${plan.name} before. Open your copy, or save another one with its own workouts.`}
        copies={copies}
        onOpen={(pid) => {
          setAsking(false);
          router.push({ pathname: '/programs/[id]', params: { id: pid } });
        }}
        onSaveAnother={save}
        saveLabel="Save another copy"
      />
    </Screen>
  );
}
