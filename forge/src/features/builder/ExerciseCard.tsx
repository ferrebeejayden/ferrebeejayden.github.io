/**
 * One exercise in the builder list: name, equipment and movement, every set's targets
 * ("Set 1 · 70 lb per side × 6–8 at 1 RIR"), rest and tempo, and — in muted text, apart from
 * the targets — what was done last time. Tap to edit; the grip drags; arrows move it.
 */
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { groupedSetLines, pastSetText, restText, setLines, type BuilderDefaults } from '@/core/training/builder';
import { getSlot } from '@/core/training/slots';
import { EQUIPMENT_LABELS, type LoadType } from '@/core/types';
import type { WeightUnit } from '@/core/units';
import type { TemplateExercise } from '@/db/repos/templates';
import { Badge, Icon, IconButton, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import type { LastPerformance } from './data';
import type { ExerciseInfo } from './hooks';

export function ExerciseCard({
  exercise: e,
  index,
  total,
  info,
  defaults,
  unit,
  last,
  machineName,
  supersetLabel,
  inSuperset,
  handle,
  dragging,
  compact,
  onPress,
  onMove,
}: {
  exercise: TemplateExercise;
  index: number;
  total: number;
  info: ExerciseInfo | undefined;
  defaults: BuilderDefaults | undefined;
  unit: WeightUnit;
  last: LastPerformance | null | undefined;
  machineName: string | null;
  /** "Superset 1" on the first exercise of a superset. */
  supersetLabel: string | null;
  inSuperset: boolean;
  handle?: ReactNode;
  dragging?: boolean;
  /** Phones: fewer set lines. */
  compact?: boolean;
  onPress: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  const { c } = useTheme();
  const name = info?.name ?? e.name;
  const loadType: LoadType = e.loadType ?? info?.loadType ?? 'total';
  const lines = groupedSetLines(setLines(e, loadType, unit, defaults));
  const max = compact ? 4 : 6;
  const shown = lines.slice(0, max);
  const slot = getSlot(e.slot);
  const meta = [info ? EQUIPMENT_LABELS[info.equipment] : null, slot?.label].filter(Boolean).join(' · ');
  const rest = e.restSec ?? defaults?.restSec ?? null;
  const facts = [
    rest != null ? `${restText(rest)} rest` : 'Auto rest',
    e.tempo ? `Tempo ${e.tempo}` : null,
    e.unilateral ? 'One side at a time' : null,
  ].filter(Boolean) as string[];
  const working = e.sets.filter((s) => s.setType !== 'warmup').length;
  const a11y = `${index + 1}. ${name}. ${working} working set${working === 1 ? '' : 's'}. ${shown.map((l) => `${l.label} ${l.text}`).join('. ')}. ${facts.join('. ')}${last?.top ? `. Last time ${pastSetText(last.top, unit)}` : ''}. Edit`;

  return (
    <View
      style={{
        backgroundColor: dragging ? c.surface2 : c.surface,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: dragging ? c.borderStrong : c.border,
        overflow: 'hidden',
        flexDirection: 'row',
      }}
    >
      {inSuperset && <View style={{ width: 4, backgroundColor: c.accent }} accessibilityElementsHidden importantForAccessibility="no" />}
      <View style={{ flex: 1, flexDirection: 'row', paddingVertical: space.md, paddingRight: space.xs, paddingLeft: handle ? space.xs : space.md, gap: space.xs }}>
        {handle}
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y} style={({ pressed }) => ({ flex: 1, minWidth: 0, gap: space.sm, opacity: pressed ? 0.75 : 1 })} {...insetFocus}>
          <View style={{ gap: 2 }}>
            {supersetLabel && <Badge label={supersetLabel} style={{ marginBottom: 4 }} />}
            <Row gap={space.sm} align="flex-start">
              <Text variant="smallStrong" tone="faint" tabular style={{ minWidth: 16, marginTop: 1 }}>
                {index + 1}
              </Text>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text variant="h3" numberOfLines={2}>
                  {name}
                </Text>
                {(meta || machineName) && (
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {[meta, machineName].filter(Boolean).join(' · ')}
                  </Text>
                )}
              </View>
            </Row>
          </View>
          <View style={{ gap: 4, paddingLeft: 24 }}>
            {shown.map((l, i) => (
              <Row key={`${l.tag}-${i}`} gap={space.sm} align="flex-start">
                <View style={{ minWidth: 30, paddingHorizontal: 6, height: 20, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: l.warmup ? c.surface3 : c.accentDim }}>
                  <Text variant="caption" weight="700" tone={l.warmup ? 'muted' : 'accent'} tabular>
                    {l.tag}
                  </Text>
                </View>
                <Text variant="small" style={{ flex: 1 }} tone={l.text ? 'default' : 'faint'}>
                  {l.text || (l.warmup ? 'Warm-up' : 'No targets yet')}
                </Text>
              </Row>
            ))}
            {lines.length > shown.length && (
              <Text variant="caption" tone="faint">
                +{lines.length - shown.length} more
              </Text>
            )}
            {e.sets.length === 0 && (
              <Text variant="small" tone="warning">
                No sets yet
              </Text>
            )}
          </View>
          <View style={{ paddingLeft: 24, gap: 2 }}>
            <Text variant="caption" tone="muted">
              {facts.join(' · ')}
            </Text>
            {last?.top ? (
              <Row gap={4}>
                <Icon name="time-outline" size={12} color={c.textFaint} />
                <Text variant="caption" tone="faint">
                  Last: {pastSetText(last.top, unit)}
                  {last.match === 'other_machine' ? ' (another machine)' : ''}
                </Text>
              </Row>
            ) : null}
          </View>
        </Pressable>
        <View style={{ justifyContent: 'flex-start', gap: space.sm }}>
          <IconButton name="chevron-up" label={`Move ${name} up`} onPress={() => onMove(-1)} disabled={index === 0} box={36} size={20} />
          <IconButton name="chevron-down" label={`Move ${name} down`} onPress={() => onMove(1)} disabled={index === total - 1} box={36} size={20} />
        </View>
      </View>
    </View>
  );
}
