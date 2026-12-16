import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { EQUIPMENT_PLAN_LABELS, GOAL_LABELS, LEVEL_LABELS, SPLIT_LABELS, type PremadePlan, type PremadeSession } from '@/core/training/planTypes';
import { emphasisLabel, premadeKindOf } from '@/data/premade';
import { IconTile, MetaRow } from '@/ui/components';
import { ListRow } from '@/ui/layout';
import { mixColor } from '@/ui/color';
import type { IconName } from '@/ui/primitives';
import { Badge, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { estimateLabel, estimateSpoken } from '@/core/training/templateStats';

import { categoryColor, EQUIPMENT_ICONS, KIND_ICONS, sessionMetaLabel, SPLIT_ICONS, type SessionMeta } from './format';

function CardShell({ color, onPress, label, children }: { color: string; onPress: () => void; label: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: mixColor(c.border, color, 0.25),
        backgroundColor: c.surface,
        overflow: 'hidden',
        opacity: pressed ? 0.9 : 1,
      })}
      {...insetFocus}
    >
      <View style={{ height: 4, backgroundColor: color }} />
      <View style={{ flex: 1, padding: space.lg, gap: space.sm, backgroundColor: mixColor(c.surface, color, c.mode === 'light' ? 0.03 : 0.05) }}>{children}</View>
    </Pressable>
  );
}

/** Library card for a premade training plan. */
export function PlanCard({ plan, saved, onPress }: { plan: PremadePlan; saved?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const color = categoryColor(c, plan.category);
  const icon: IconName = plan.equipment === 'gym' ? SPLIT_ICONS[plan.split] : EQUIPMENT_ICONS[plan.equipment];
  return (
    <CardShell color={color} onPress={onPress} label={`${plan.name}. ${plan.daysPerWeek} days a week, ${LEVEL_LABELS[plan.level]}, ${GOAL_LABELS[plan.goal]}${saved ? ', saved' : ''}`}>
      <Row gap={space.md} align="flex-start">
        <IconTile icon={icon} color={color} size={44} />
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="h3" numberOfLines={2}>
            {plan.name}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {SPLIT_LABELS[plan.split]}
            {plan.scheduleMode === 'rotation' ? ' · Rotation' : ''}
          </Text>
        </Stack>
        {saved && <Badge label="Saved" tone="success" />}
      </Row>
      <Text variant="small" tone="muted" numberOfLines={3} style={{ flex: 1 }}>
        {plan.description}
      </Text>
      <MetaRow
        items={[
          { icon: 'calendar-outline', label: `${plan.daysPerWeek} days/week` },
          { icon: 'hourglass-outline', label: `${plan.lengthWeeks} weeks` },
          { icon: 'stats-chart-outline', label: LEVEL_LABELS[plan.level] },
        ]}
      />
      <Row gap={space.xs} wrap>
        <Badge label={GOAL_LABELS[plan.goal]} tone="muted" />
        {plan.equipment !== 'gym' && <Badge label={EQUIPMENT_PLAN_LABELS[plan.equipment]} tone="muted" />}
      </Row>
    </CardShell>
  );
}

/** The "Custom" library entry: opens the guided plan builder. */
export function CustomPlanCard({ onPress, description }: { onPress: () => void; description: string }) {
  const { c } = useTheme();
  return (
    <CardShell color={c.accent} onPress={onPress} label="Custom. Build a training plan">
      <Row gap={space.md} align="flex-start">
        <IconTile icon="construct-outline" size={44} />
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="h3">Custom</Text>
          <Text variant="caption" tone="muted">
            Guided plan builder
          </Text>
        </Stack>
      </Row>
      <Text variant="small" tone="muted" style={{ flex: 1 }}>
        {description}
      </Text>
      <Text variant="smallStrong" tone="accent">
        Build a training plan →
      </Text>
    </CardShell>
  );
}

/** Library card for a premade workout. */
export function SessionCard({ session, meta, onPress }: { session: PremadeSession; meta: SessionMeta; onPress: () => void }) {
  const { c } = useTheme();
  const color = categoryColor(c, session.category);
  const title = session.title ?? session.name;
  return (
    <CardShell color={color} onPress={onPress} label={`${title}. ${session.focus}. ${meta.exercises} exercises, ${estimateSpoken(meta)}`}>
      <Text variant="h3" numberOfLines={1}>
        {title}
      </Text>
      <Text variant="small" tone="muted" numberOfLines={2} style={{ flex: 1 }}>
        {session.focus}
      </Text>
      <MetaRow
        items={[
          { icon: 'list-outline', label: `${meta.exercises} exercises` },
          meta.minutes > 0 && { icon: 'time-outline', label: estimateLabel(meta) },
        ]}
      />
    </CardShell>
  );
}

/** "4 days · Intermediate · Build muscle" (+ equipment when it isn't a full gym). */
export function planMetaLabel(plan: PremadePlan): string {
  const days = plan.scheduleMode === 'rotation' ? `≈${plan.daysPerWeek} days` : `${plan.daysPerWeek} day${plan.daysPerWeek === 1 ? '' : 's'}`;
  return [days, LEVEL_LABELS[plan.level], GOAL_LABELS[plan.goal], plan.equipment !== 'gym' ? EQUIPMENT_PLAN_LABELS[plan.equipment] : null].filter(Boolean).join(' · ');
}

/** Compact library row for a premade training plan. */
/** A favourite's star and the "Saved" badge (a copy in My plans or My workouts), at the end of a library row. */
function RowMarks({ favorite, saved }: { favorite?: boolean; saved?: boolean }) {
  const { c } = useTheme();
  if (!favorite && !saved) return null;
  return (
    <Row gap={6}>
      {favorite && <Icon name="star" size={16} color={c.gold} />}
      {saved && <Badge label="Saved" tone="success" />}
    </Row>
  );
}

export function PlanRow({ plan, saved, favorite, onPress }: { plan: PremadePlan; saved?: boolean; favorite?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const color = categoryColor(c, plan.category);
  const icon: IconName = plan.equipment === 'gym' ? SPLIT_ICONS[plan.split] : EQUIPMENT_ICONS[plan.equipment];
  return (
    <ListRow
      title={plan.name}
      subtitle={`${planMetaLabel(plan)}\n${plan.description}`}
      subtitleLines={3}
      icon={icon}
      iconColor={color}
      right={<RowMarks favorite={favorite} saved={saved} />}
      onPress={onPress}
      accessibilityLabel={`${plan.name}. ${planMetaLabel(plan)}${favorite ? '. Favourite' : ''}${saved ? '. Saved' : ''}. ${plan.description}`}
    />
  );
}

/** Compact library row for a premade workout: name, emphasis, time, size and level. */
export function SessionRow({ session, meta, saved, favorite, onPress }: { session: PremadeSession; meta: SessionMeta; saved?: boolean; favorite?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const what = emphasisLabel(session) ?? session.focus;
  const info = sessionMetaLabel(meta, session.level);
  return (
    <ListRow
      title={session.name}
      subtitle={`${what}\n${info}`}
      subtitleLines={3}
      icon={KIND_ICONS[premadeKindOf(session)]}
      iconColor={categoryColor(c, session.category)}
      right={<RowMarks favorite={favorite} saved={saved} />}
      onPress={onPress}
      accessibilityLabel={`${session.name}. ${what}. ${info}${favorite ? '. Favourite' : ''}${saved ? '. Saved' : ''}`}
    />
  );
}
