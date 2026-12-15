/**
 * My training plans: every plan the user made or saved, grouped as active, paused, drafts,
 * completed and archived (collapsed). Tap a plan to open it; its "More" button makes it active,
 * pauses or resumes it, renames, duplicates, archives or deletes it. One plan is active at a time.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { getProgram, listPrograms, type ProgramSummary } from '@/db/repos/programs';
import { BUILD_PLAN_HREF, planFacts } from '@/features/training/PlanCard';
import { groupPlans, planWhere } from '@/features/training/planGroups';
import { archivePlanFlow, deletePlanFlow, duplicatePlanFlow, pausePlanFlow, RenamePlanSheet, StartPlanSheet, unarchivePlanFlow } from '@/features/training/planManage';
import { useLive } from '@/hooks/useLive';
import { useToday } from '@/hooks/useToday';
import { FadeIn, IconTile } from '@/ui/components';
import { Sheet } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, IconButton, Icon, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

const TABLES = ['programs', 'program_days', 'program_blocks', 'scheduled_workouts'];

/** Runs after the actions sheet has closed (a second sheet or dialog can't open over a closing one on iOS). */
const afterSheet = (fn: () => void) => (Platform.OS === 'web' ? fn() : setTimeout(fn, 350));

const ICON: Record<ProgramSummary['status'], IconName> = { active: 'calendar', paused: 'pause-circle-outline', draft: 'document-text-outline', completed: 'checkmark-done-outline' };

/** One plan: the row opens it, the button beside it opens its actions (two separate targets). */
function PlanRow({ p, onMore }: { p: ProgramSummary; onMore: () => void }) {
  const { c } = useTheme();
  const t = useToday();
  const where = planWhere(p, t);
  const facts = planFacts(p);
  const color = p.archivedAt ? c.textMuted : p.status === 'active' ? c.accent : p.status === 'completed' ? c.success : c.textMuted;
  return (
    <Row gap={0} style={{ minHeight: 64 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${p.name}, ${where}${facts ? `, ${facts}` : ''}`}
        onPress={() => router.push({ pathname: '/programs/[id]', params: { id: p.id } })}
        style={({ pressed }) => ({ flex: 1, minWidth: 0, backgroundColor: pressed ? c.surface2 : 'transparent' })}
        {...insetFocus}
      >
        <Row gap={space.md} style={{ paddingVertical: space.sm, paddingLeft: space.lg, paddingRight: space.xs, minHeight: 64 }}>
          <IconTile icon={p.archivedAt ? 'archive-outline' : ICON[p.status]} color={color} size={36} iconSize={18} />
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <Text variant="bodyStrong" numberOfLines={2}>
              {p.name}
            </Text>
            <Text variant="small" tone="muted" numberOfLines={2}>
              {[where, facts].filter(Boolean).join(' · ')}
            </Text>
          </View>
          {p.status === 'active' && !p.archivedAt && <Badge label="Active" tone="accent" />}
        </Row>
      </Pressable>
      <IconButton name="ellipsis-horizontal" label={`More for ${p.name}`} onPress={onMore} color={c.textMuted} style={{ marginRight: space.xs }} />
    </Row>
  );
}

export default function MyPlans() {
  const { c } = useTheme();
  const plans = useLive(() => listPrograms({ includeArchived: true }), [], TABLES);
  const [actions, setActions] = useState<ProgramSummary | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<ProgramSummary | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const toStart = useLive(() => (starting ? getProgram(starting) : null), [starting], TABLES);
  const groups = groupPlans(plans);
  const archived = groups.find((g) => g.key === 'archived');

  const act = (fn: () => void) => () => {
    setActions(null);
    afterSheet(fn);
  };
  const a = actions;

  return (
    <Screen
      back
      title="My training plans"
      subtitle="One plan is active at a time. The rest wait here until you need them."
      width="default"
      right={<IconButton name="add" label="New training plan" onPress={() => router.push(BUILD_PLAN_HREF)} />}
    >
      <FadeIn>
        {plans.length === 0 ? (
          <EmptyState
            icon="calendar-outline"
            title="No training plans yet"
            message="A training plan puts your workouts on the calendar, week after week."
            action="Build a plan"
            onAction={() => router.push(BUILD_PLAN_HREF)}
            secondary="Explore premade plans"
            onSecondary={() => router.push('/plans')}
          />
        ) : (
          groups
            .filter((g) => g.key !== 'archived')
            .map((g) => (
              <Section key={g.key} title={g.title}>
                <Group>
                  {g.plans.map((p) => (
                    <PlanRow key={p.id} p={p} onMore={() => setActions(p)} />
                  ))}
                </Group>
              </Section>
            ))
        )}
        {archived && (
          <Section>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showArchived }}
              accessibilityLabel={`Archived plans, ${archived.plans.length}`}
              onPress={() => setShowArchived((v) => !v)}
              style={{ minHeight: 44, justifyContent: 'center' }}
              {...insetFocus}
            >
              <Row justify="space-between">
                <Text variant="h2">Archived · {archived.plans.length}</Text>
                <Icon name={showArchived ? 'chevron-up' : 'chevron-down'} size={20} color={c.textMuted} />
              </Row>
            </Pressable>
            {showArchived && (
              <Group>
                {archived.plans.map((p) => (
                  <PlanRow key={p.id} p={p} onMore={() => setActions(p)} />
                ))}
              </Group>
            )}
          </Section>
        )}
        {plans.length > 0 && (
          <Section title="Add a plan">
            <Group>
              <ListRow icon="construct-outline" title="Build a plan" subtitle="Answer a few questions; Forge lays out your weeks." onPress={() => router.push(BUILD_PLAN_HREF)} />
              <ListRow icon="map-outline" title="Explore premade plans" onPress={() => router.push('/plans')} />
              <ListRow icon="create-outline" title="Start from a blank plan" onPress={() => router.push('/programs/edit')} />
            </Group>
          </Section>
        )}
      </FadeIn>

      <Sheet visible={!!a} onClose={() => setActions(null)} title={a?.name}>
        {a && (
          <Group>
            <ListRow icon="open-outline" title="Open" onPress={act(() => router.push({ pathname: '/programs/[id]', params: { id: a.id } }))} />
            {!a.archivedAt && a.status !== 'active' && (
              <ListRow
                icon="play"
                title="Make active"
                subtitle={`${a.status === 'paused' ? 'Resume where you left off, or start again.' : 'Puts its workouts on your calendar.'} If another plan is active, you choose to pause or replace it.`}
                onPress={act(() => setStarting(a.id))}
              />
            )}
            {!a.archivedAt && a.status === 'active' && <ListRow icon="pause" title="Pause" subtitle="Upcoming planned days leave the calendar." onPress={act(() => void pausePlanFlow(a))} />}
            <ListRow icon="create-outline" title="Edit days and workouts" onPress={act(() => router.push({ pathname: '/programs/edit', params: { id: a.id } }))} />
            <ListRow icon="text-outline" title="Rename" onPress={act(() => setRenaming(a))} />
            <ListRow icon="copy-outline" title="Duplicate" subtitle="Saves a copy as a draft." onPress={act(() => void duplicatePlanFlow(a))} />
            {a.archivedAt ? (
              <ListRow icon="arrow-undo-outline" title="Unarchive" onPress={act(() => unarchivePlanFlow(a))} />
            ) : (
              <ListRow icon="archive-outline" title="Archive" subtitle="Hides it from your lists. History stays." onPress={act(() => void archivePlanFlow(a))} />
            )}
            <ListRow icon="trash-outline" title="Delete" subtitle="Completed workouts are kept." destructive onPress={act(() => void deletePlanFlow(a))} />
          </Group>
        )}
      </Sheet>

      <StartPlanSheet program={toStart} visible={!!starting && !!toStart} onClose={() => setStarting(null)} />
      <RenamePlanSheet plan={renaming} onClose={() => setRenaming(null)} />
    </Screen>
  );
}
