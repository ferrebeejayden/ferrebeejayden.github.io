/**
 * The workout as movements: categories such as "Upper-chest press", "Side delts" and
 * "Triceps", each holding one or more exercises. Categories can be added, removed, reordered
 * and resized; each exercise can be swapped for another one in the same movement (Swap keeps
 * sets and targets). Recommendations come from the movement slots, using canonical library IDs.
 */
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { groupedSetLines, setLines, type BuilderDefaults } from '@/core/training/builder';
import type { DayEquipment } from '@/core/training/dayEquipment';
import { slotGroups, type SlotGroup } from '@/core/training/builderSlots';
import { getSlot, pickForSlot, SLOT_IDS, SLOTS, type EquipmentFocus, type MovementSlot } from '@/core/training/slots';
import { EQUIPMENT_LABELS, type EquipmentType, type LoadType } from '@/core/types';
import type { WeightUnit } from '@/core/units';
import { blockedSwaps, substitutesFor } from '@/db/repos/exercises';
import type { TemplateExercise } from '@/db/repos/templates';
import { usePrefs } from '@/hooks/usePrefs';
import { IconTile, InfoButton, useMuscleColor } from '@/ui/components';
import { Segmented, Sheet, Stepper } from '@/ui/inputs';
import { EmptyState } from '@/ui/layout';
import { Badge, Button, Card, Chip, Icon, IconButton, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import type { ExerciseInfo } from './hooks';

const GROUP_ICON: Record<string, IconName> = {
  Chest: 'body-outline',
  Back: 'git-pull-request-outline',
  Shoulders: 'triangle-outline',
  Arms: 'barbell-outline',
  Legs: 'walk-outline',
  Core: 'ellipse-outline',
  Cardio: 'heart-outline',
};

export function MovementView({
  exercises,
  info,
  unit,
  defaults,
  onOpen,
  onSwap,
  onCount,
  onMoveGroup,
  onRemoveGroup,
  onAddMovement,
  onMatchMovements,
}: {
  exercises: readonly TemplateExercise[];
  info: Map<string, ExerciseInfo>;
  unit: WeightUnit;
  defaults: BuilderDefaults | undefined;
  onOpen: (id: string) => void;
  onSwap: (id: string) => void;
  onCount: (groupIndex: number, n: number) => void;
  onMoveGroup: (groupIndex: number, dir: -1 | 1) => void;
  onRemoveGroup: (groupIndex: number) => void;
  onAddMovement: () => void;
  onMatchMovements: () => void;
}) {
  const groups = slotGroups(exercises);
  const unassigned = exercises.filter((e) => !getSlot(e.slot)).length;
  if (!exercises.length)
    return (
      <Card>
        <EmptyState
          compact
          icon="git-network-outline"
          title="Plan by movement"
          message="Add movements such as an upper-chest press, side delts or triceps. Each one suggests exercises you can swap like for like."
          action="Add a movement"
          onAction={onAddMovement}
        />
      </Card>
    );
  return (
    <Stack gap={space.md}>
      {unassigned > 0 && (
        <Card level={2} padded={space.md}>
          <Row gap={space.sm}>
            <Text variant="small" tone="muted" style={{ flex: 1 }}>
              {unassigned} exercise{unassigned === 1 ? ' has' : 's have'} no movement yet, so Swap can’t suggest like-for-like replacements.
            </Text>
            <Button title="Match" size="sm" variant="secondary" onPress={onMatchMovements} accessibilityLabel="Match exercises to movements" />
          </Row>
        </Card>
      )}
      {groups.map((g, gi) => (
        <MovementCard
          key={g.key}
          group={g}
          index={gi}
          total={groups.length}
          info={info}
          unit={unit}
          defaults={defaults}
          onOpen={onOpen}
          onSwap={onSwap}
          onCount={(n) => onCount(gi, n)}
          onMove={(d) => onMoveGroup(gi, d)}
          onRemove={() => onRemoveGroup(gi)}
        />
      ))}
      <Button title="Add a movement" icon="add" variant="tonal" onPress={onAddMovement} />
    </Stack>
  );
}

function MovementCard({
  group: g,
  index,
  total,
  info,
  unit,
  defaults,
  onOpen,
  onSwap,
  onCount,
  onMove,
  onRemove,
}: {
  group: SlotGroup<TemplateExercise>;
  index: number;
  total: number;
  info: Map<string, ExerciseInfo>;
  unit: WeightUnit;
  defaults: BuilderDefaults | undefined;
  onOpen: (id: string) => void;
  onSwap: (id: string) => void;
  onCount: (n: number) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { c } = useTheme();
  const color = useMuscleColor();
  const slot = getSlot(g.slot);
  const label = slot?.label ?? 'Other';
  const tint = slot && slot.group !== 'Cardio' && slot.group !== 'Mobility' ? color(slot.group) : c.textMuted;
  return (
    <Card padded={0}>
      <View style={{ padding: space.md, gap: space.sm }}>
        <Row gap={space.md} align="flex-start">
          <IconTile icon={GROUP_ICON[slot?.group ?? ''] ?? 'ellipse-outline'} color={tint} size={40} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text variant="h3" accessibilityRole="header">
              {label}
            </Text>
            <Text variant="caption" tone="muted">
              {slot ? `${slot.group} · ${slot.hint}` : 'Exercises without a movement'}
            </Text>
          </View>
          <IconButton name="chevron-up" label={`Move ${label} up`} onPress={() => onMove(-1)} disabled={index === 0} box={36} size={20} />
          <IconButton name="chevron-down" label={`Move ${label} down`} onPress={() => onMove(1)} disabled={index === total - 1} box={36} size={20} />
        </Row>
        <Row justify="space-between" gap={space.sm}>
          {slot ? (
            <Row gap={space.sm}>
              <Text variant="small" tone="muted">
                Exercises
              </Text>
              <Stepper label={`${label} exercises`} value={g.items.length} min={1} max={4} onChange={onCount} format={(v) => `${v}`} />
            </Row>
          ) : (
            <View />
          )}
          <Button title="Remove" icon="trash-outline" size="sm" variant="ghost" onPress={onRemove} accessibilityLabel={`Remove ${label} and its exercises`} />
        </Row>
      </View>
      {g.items.map((e) => {
        const inf = info.get(e.exerciseId);
        const lt: LoadType = e.loadType ?? inf?.loadType ?? 'total';
        const lines = groupedSetLines(setLines(e, lt, unit, defaults)).filter((l) => !l.warmup);
        return (
          <Row key={e.id} gap={space.sm} style={{ borderTopWidth: 1, borderTopColor: c.border, paddingLeft: space.md, paddingRight: space.sm, paddingVertical: space.sm }}>
            <Pressable
              onPress={() => onOpen(e.id)}
              accessibilityRole="button"
              accessibilityLabel={`${inf?.name ?? e.name}. ${lines.map((l) => `${l.label} ${l.text}`).join('. ')}. Edit`}
              style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: touch.min, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
              {...insetFocus}
            >
              <Text variant="bodyStrong" numberOfLines={1}>
                {inf?.name ?? e.name}
              </Text>
              <Text variant="small" tone="muted" numberOfLines={2}>
                {lines.map((l) => (l.count > 1 ? `${l.count} × ${l.text}` : l.text)).join(' · ') || 'No targets yet'}
              </Text>
            </Pressable>
            {slot && <Button title="Swap" icon="swap-horizontal" size="sm" variant="secondary" onPress={() => onSwap(e.id)} accessibilityLabel={`Swap ${inf?.name ?? e.name}`} />}
          </Row>
        );
      })}
    </Card>
  );
}

const GROUP_ORDER = ['Chest', 'Shoulders', 'Back', 'Arms', 'Legs', 'Core', 'Cardio'] as const;

/** Choose a movement to add (grouped by muscle group) and how many exercises it gets. */
export function AddMovementSheet({ visible, onClose, onAdd }: { visible: boolean; onClose: () => void; onAdd: (slotId: string, count: number) => void }) {
  const { c } = useTheme();
  const color = useMuscleColor();
  const [count, setCount] = useState(1);
  return (
    <Sheet visible={visible} onClose={onClose} title="Add a movement" maxHeight={0.92}>
      <Row gap={space.sm}>
        <Text variant="small" tone="muted" style={{ flex: 1 }}>
          Each movement suggests exercises from the library. You can swap them later without losing sets and targets.
        </Text>
        <InfoButton topic="builder_movements" />
      </Row>
      <Stepper showLabel label="Exercises for this movement" value={count} min={1} max={4} onChange={setCount} />
      {GROUP_ORDER.map((grp) => {
        const slots = SLOT_IDS.map((id) => SLOTS[id] as MovementSlot).filter((s) => s.group === grp);
        if (!slots.length) return null;
        return (
          <Stack key={grp} gap={space.xs}>
            <Row gap={6}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: grp === 'Cardio' ? c.textMuted : color(grp) }} />
              <Text variant="overline" tone="muted" accessibilityRole="header">
                {grp}
              </Text>
            </Row>
            <View style={{ borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: c.border }}>
              {slots.map((s, i) => (
                <Pressable
                  key={s.id}
                  onPress={() => {
                    onAdd(s.id, count);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${s.label}: ${s.hint}`}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space.md,
                    padding: space.md,
                    minHeight: 56,
                    backgroundColor: pressed ? c.surface3 : c.surface2,
                    borderTopWidth: i ? 1 : 0,
                    borderTopColor: c.border,
                  })}
                  {...insetFocus}
                >
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{s.label}</Text>
                    <Text variant="caption" tone="muted">
                      {s.hint}
                    </Text>
                  </View>
                  <Icon name="add-circle-outline" size={22} color={c.accent} />
                </Pressable>
              ))}
            </View>
          </Stack>
        );
      })}
    </Sheet>
  );
}

/**
 * Same-movement alternatives for one exercise, each with a short reason from the substitution
 * engine (core/training/substitutes.ts). Hidden and avoided exercises, equipment that isn't
 * there (the workout's own place, else the active gym) and exercises far above the person's
 * level are left out (1.5.1). "Choose any exercise" opens the full library.
 */
export function SwapSheet({
  exercise,
  name,
  equipmentOf,
  nameOf,
  inWorkout,
  onClose,
  onPick,
  onChooseAny,
  equipment = null,
}: {
  exercise: TemplateExercise | null;
  name: string;
  /** 1.5.1: the workout's own place (its defaults' `equipment`), if it has one. */
  equipment?: DayEquipment | null;
  equipmentOf: (id: string) => EquipmentType | null;
  nameOf: (id: string) => string | null;
  inWorkout: ReadonlySet<string>;
  onClose: () => void;
  onPick: (exerciseId: string) => void;
  onChooseAny: () => void;
}) {
  const { c } = useTheme();
  const gymId = usePrefs().active_gym_id ?? null;
  const [focus, setFocus] = useState<EquipmentFocus>('mixed');
  const slot = getSlot(exercise?.slot);
  const currentId = exercise?.exerciseId ?? null;
  const slotPicks = slot ? pickForSlot(slot, equipmentOf, { focus }) : [];
  const key = slotPicks.join(',');
  // Reasons and hidden exercises are looked up once per exercise and list (not on every render).
  const placeKey = equipment ? JSON.stringify(equipment) : '';
  const { picks, why } = useMemo(() => {
    const ids = key ? key.split(',') : [];
    const place = { gymId, equipment };
    const blocked = currentId ? blockedSwaps(currentId, ids, place) : new Set<string>();
    const visible = ids.filter((id) => id === currentId || !blocked.has(id));
    const subs = currentId ? substitutesFor(currentId, { ...place, only: visible.filter((id) => id !== currentId) }) : [];
    return { picks: visible, why: new Map(subs.map((x) => [x.id, x.reasons.slice(0, 2).join(' · ')])) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, currentId, gymId, placeKey]);
  return (
    <Sheet visible={!!exercise} onClose={onClose} title={`Swap ${name}`} maxHeight={0.9} footer={<Button title="Choose any exercise" icon="search" variant="secondary" full onPress={onChooseAny} />}>
      <Text variant="small" tone="muted">
        {slot ? `Other ${slot.label.toLowerCase()} exercises. Sets, reps, effort and rest stay the same.` : 'This exercise has no movement, so choose any exercise from the library.'}
      </Text>
      {slot && (
        <Segmented
          size="sm"
          accessibilityLabel="Equipment focus"
          options={[
            { value: 'mixed', label: 'Best match' },
            { value: 'machines', label: 'Machines' },
            { value: 'free_weights', label: 'Free weights' },
            { value: 'cables', label: 'Cables' },
          ]}
          value={focus}
          onChange={setFocus}
        />
      )}
      <View style={{ gap: space.xs }}>
        {picks.map((id) => {
          const current = id === exercise?.exerciseId;
          const used = !current && inWorkout.has(id);
          const eq = equipmentOf(id);
          return (
            <Pressable
              key={id}
              disabled={current}
              onPress={() => onPick(id)}
              accessibilityRole="button"
              accessibilityLabel={`${nameOf(id) ?? id}${eq ? `, ${EQUIPMENT_LABELS[eq]}` : ''}${current ? ', current exercise' : used ? ', already in this workout' : ''}${!current && why.get(id) ? `. ${why.get(id)}` : ''}`}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                padding: space.md,
                minHeight: 56,
                borderRadius: radius.lg,
                backgroundColor: current ? c.accentDim : pressed ? c.surface3 : c.surface2,
              })}
              {...insetFocus}
            >
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{nameOf(id) ?? id}</Text>
                <Text variant="caption" tone="muted">
                  {eq ? EQUIPMENT_LABELS[eq] : ''}
                  {used ? ' · already in this workout' : ''}
                </Text>
                {!current && why.get(id) ? (
                  <Text variant="caption" tone="muted" numberOfLines={2}>
                    {why.get(id)}
                  </Text>
                ) : null}
              </View>
              {current ? <Badge label="Current" /> : <Icon name="swap-horizontal" size={20} color={c.textMuted} />}
            </Pressable>
          );
        })}
        {slot && picks.length === 0 && (
          <Row gap={space.xs} wrap>
            <Text variant="small" tone="muted">
              No suggestions for this focus.
            </Text>
            <Chip label="Show best match" onPress={() => setFocus('mixed')} />
          </Row>
        )}
      </View>
    </Sheet>
  );
}
