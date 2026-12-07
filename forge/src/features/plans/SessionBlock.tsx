import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { slotCandidates, sessionStats, type EquipmentContext } from '@/core/training/planResolve';
import type { ExerciseLookup, PlanSession } from '@/core/training/planTypes';
import { getSlot } from '@/core/training/slots';
import { durationLabel, groupsLabel } from '@/core/training/templateStats';
import { EQUIPMENT_LABELS, type MuscleGroup } from '@/core/types';
import { MetaRow, useMuscleColor } from '@/ui/components';
import { Sheet, Stepper, TextField } from '@/ui/inputs';
import { ListRow } from '@/ui/layout';
import { Button, Card, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { exerciseLine, restLabel } from './format';

export interface SessionEdits {
  rename: (name: string) => void;
  swap: (index: number, exerciseId: string) => void;
  sets: (index: number, sets: number) => void;
  move: (index: number, dir: -1 | 1) => void;
  remove: (index: number) => void;
}

/**
 * One workout of a plan: header (name, focus, where it falls in the week, size) and its
 * exercises. With `edits`, tapping an exercise opens a sheet to swap it within its movement
 * slot, change its sets, move or remove it.
 */
export function SessionBlock({
  session,
  lookup,
  days,
  group,
  edits,
  ctx,
  action,
}: {
  session: PlanSession;
  lookup: ExerciseLookup;
  days?: string;
  group?: MuscleGroup | null;
  edits?: SessionEdits;
  ctx?: EquipmentContext;
  action?: { label: string; icon?: 'play' | 'eye-outline'; onPress: () => void };
}) {
  const { c } = useTheme();
  const groupColor = useMuscleColor();
  const stats = sessionStats(session, lookup);
  const [open, setOpen] = useState<number | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(session.name);
  const color = group ? groupColor(group) : c.accent;
  const current = open != null ? session.exercises[open] : null;
  const used = new Set(session.exercises.map((e) => e.exerciseId));
  const options = current && ctx ? slotCandidates(current.slot, ctx, lookup).filter((id) => id === current.exerciseId || !used.has(id)) : [];

  return (
    <Card padded={false} style={{ overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: 4, backgroundColor: color }} />
        <Stack gap={space.xs} style={{ flex: 1, padding: space.lg, paddingBottom: space.sm }}>
          <Row justify="space-between" align="flex-start" gap={space.sm}>
            <Stack gap={2} style={{ flex: 1 }}>
              <Text variant="h3" accessibilityRole="header" numberOfLines={2}>
                {session.name}
              </Text>
              <Text variant="small" tone="muted" numberOfLines={2}>
                {session.focus || groupsLabel(stats.groups)}
                {days ? ` · ${days}` : ''}
              </Text>
            </Stack>
            {edits && (
              <IconButton
                name="pencil-outline"
                label={`Rename ${session.name}`}
                size={18}
                onPress={() => {
                  setName(session.name);
                  setRenaming(true);
                }}
              />
            )}
          </Row>
          <MetaRow
            items={[
              { icon: 'list-outline', label: `${stats.exercises} exercises` },
              { icon: 'layers-outline', label: `${stats.workingSets} sets` },
              stats.minutes > 0 && { icon: 'time-outline', label: `~${durationLabel(stats.minutes)}` },
            ]}
          />
        </Stack>
      </View>
      <View style={{ borderTopWidth: 1, borderTopColor: c.border }}>
        {session.exercises.map((e, i) => {
          const info = lookup(e.exerciseId);
          const row = (
            <Row gap={space.md} style={{ minHeight: touch.min + 8, paddingVertical: space.sm, paddingHorizontal: space.lg }}>
              <View style={{ width: 26, height: 26, borderRadius: radius.pill, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Text variant="caption" tone="muted" tabular>
                  {i + 1}
                </Text>
              </View>
              <Stack gap={1} style={{ flex: 1 }}>
                <Text variant="bodyStrong" numberOfLines={2}>
                  {info?.name ?? 'Exercise unavailable'}
                </Text>
                <Text variant="small" tone="muted" numberOfLines={2}>
                  {exerciseLine(e, lookup)} · {restLabel(e.restSec)}
                </Text>
              </Stack>
              {edits && <Icon name="ellipsis-horizontal" size={18} color={c.textFaint} />}
            </Row>
          );
          return (
            <View key={`${e.exerciseId}-${i}`} style={i > 0 ? { borderTopWidth: 1, borderTopColor: c.border, marginLeft: space.lg } : undefined}>
              {edits ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`${info?.name ?? 'Exercise'}, ${exerciseLine(e, lookup)}. Edit`} onPress={() => setOpen(i)} style={({ pressed }) => ({ backgroundColor: pressed ? c.surface2 : 'transparent' })}>
                  {row}
                </Pressable>
              ) : (
                row
              )}
            </View>
          );
        })}
        {!session.exercises.length && (
          <Text variant="small" tone="muted" style={{ padding: space.lg }}>
            No exercises left in this workout.
          </Text>
        )}
      </View>
      {action && (
        <View style={{ padding: space.md, paddingTop: 0 }}>
          <Button title={action.label} icon={action.icon} variant="secondary" size="sm" onPress={action.onPress} full />
        </View>
      )}

      {edits && (
        <Sheet visible={current != null} onClose={() => setOpen(null)} title={current ? (lookup(current.exerciseId)?.name ?? 'Exercise') : ''}>
          {current && open != null && (
            <Stack gap={space.md}>
              <Text variant="small" tone="muted">
                {getSlot(current.slot)?.label ?? 'Exercise'} · {exerciseLine(current, lookup)}
              </Text>
              <Stepper showLabel label="Working sets" value={current.sets} min={1} max={10} onChange={(v) => edits.sets(open, v)} />
              <Row gap={space.sm}>
                <Button title="Move up" icon="arrow-up" variant="secondary" size="sm" disabled={open === 0} onPress={() => (edits.move(open, -1), setOpen(open - 1))} style={{ flex: 1 }} />
                <Button
                  title="Move down"
                  icon="arrow-down"
                  variant="secondary"
                  size="sm"
                  disabled={open === session.exercises.length - 1}
                  onPress={() => (edits.move(open, 1), setOpen(open + 1))}
                  style={{ flex: 1 }}
                />
              </Row>
              {options.length > 1 && (
                <Stack gap={space.xs}>
                  <Text variant="smallStrong">Swap for</Text>
                  <Text variant="caption" tone="muted">
                    Exercises that train the same movement with your equipment.
                  </Text>
                  <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }}>
                    {options.slice(0, 10).map((id, k) => {
                      const x = lookup(id);
                      if (!x) return null;
                      const sel = id === current.exerciseId;
                      return (
                        <View key={id} style={k > 0 ? { borderTopWidth: 1, borderTopColor: c.border } : undefined}>
                          <ListRow
                            dense
                            title={x.name}
                            subtitle={EQUIPMENT_LABELS[x.equipment]}
                            chevron={false}
                            right={sel ? <Icon name="checkmark-circle" size={20} color={c.accent} /> : undefined}
                            accessibilityLabel={`${x.name}, ${EQUIPMENT_LABELS[x.equipment]}${sel ? ', current' : ''}`}
                            onPress={sel ? undefined : () => (edits.swap(open, id), setOpen(null))}
                          />
                        </View>
                      );
                    })}
                  </View>
                </Stack>
              )}
              <Button
                title="Remove exercise"
                icon="trash-outline"
                variant="ghost"
                disabled={session.exercises.length <= 1}
                onPress={() => {
                  edits.remove(open);
                  setOpen(null);
                }}
              />
            </Stack>
          )}
        </Sheet>
      )}
      {edits && (
        <Sheet
          visible={renaming}
          onClose={() => setRenaming(false)}
          title="Rename workout"
          footer={
            <Button
              title="Save name"
              disabled={!name.trim()}
              full
              onPress={() => {
                edits.rename(name.trim());
                setRenaming(false);
              }}
            />
          }
        >
          <TextField label="Name" value={name} onChangeText={setName} maxLength={60} autoFocus />
        </Sheet>
      )}
    </Card>
  );
}
