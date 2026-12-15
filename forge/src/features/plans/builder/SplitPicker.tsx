import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { GeneratedSplit } from '@/core/training/planGenerator';
import type { SplitRecommendation } from '@/core/training/planTypes';
import { estimateLabel, estimateSpoken } from '@/core/training/templateStats';
import { MUSCLE_GROUPS, type MuscleGroup } from '@/core/types';
import { MetaRow, useMuscleColor } from '@/ui/components';
import { Badge, Button, Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { SPLIT_ICONS } from '../format';

const GROUPS = Object.keys(MUSCLE_GROUPS) as MuscleGroup[];
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n}×`);
const round = (n: number) => Math.round(n);

/** "Every muscle group twice a week" or "Chest, back twice · legs once". */
export function frequencySummary(f: Partial<Record<MuscleGroup, number>>): string {
  const main = GROUPS.filter((g) => g !== 'Core');
  const values = main.map((g) => Math.round(f[g] ?? 0));
  if (values.every((v) => v === values[0])) return values[0] ? `Each muscle group ${times(values[0]!)} a week` : 'Light work only';
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return `Each muscle group ${lo === 0 ? 'up to' : `${times(lo)} to`} ${times(hi)} a week`;
}

/** Working sets a week, each set once (the per-group numbers overlap: a press counts for chest, shoulders and arms). */
const totalSets = (r: SplitRecommendation) => r.workingSets;

function Bullets({ items, icon, color }: { items: readonly string[]; icon: 'add-circle-outline' | 'remove-circle-outline' | 'checkmark-circle-outline'; color: string }) {
  return (
    <Stack gap={space.xs}>
      {items.map((t) => (
        <Row key={t} gap={space.sm} align="flex-start">
          <Icon name={icon} size={16} color={color} style={{ marginTop: 2 }} />
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            {t}
          </Text>
        </Row>
      ))}
    </Stack>
  );
}

/** One split option: what the week looks like and the key numbers, with the details a tap away. */
function SplitOption({ r, selected, onSelect }: { r: SplitRecommendation; selected: boolean; onSelect: () => void }) {
  const { c } = useTheme();
  const groupColor = useMuscleColor();
  const [open, setOpen] = useState(false);
  const sets = totalSets(r);
  return (
    <Card padded={false} style={{ borderWidth: selected ? 2 : 1, borderColor: selected ? c.accent : c.border, overflow: 'hidden' }}>
      <Pressable
        accessibilityRole="radio"
        aria-checked={selected}
        accessibilityLabel={`${r.name}${r.recommended ? ', suggested for you' : ''}. ${r.sessions.join(', ')}. About ${estimateSpoken({ minutes: r.sessionMinutes, low: r.sessionRange[0], high: r.sessionRange[1] }).replace(/^about /, '')} a session, ${sets} sets a week. ${frequencySummary(r.frequency)}.`}
        onPress={onSelect}
        style={({ pressed }) => ({ padding: space.lg, paddingBottom: space.sm, gap: space.sm, backgroundColor: pressed ? c.surface2 : 'transparent' })}
      >
        <Row gap={space.sm} align="flex-start">
          <Icon name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? c.accent : c.textFaint} style={{ marginTop: 1 }} />
          <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
            <Row gap={space.sm} wrap>
              <Icon name={SPLIT_ICONS[r.split]} size={16} color={c.textMuted} />
              <Text variant="bodyStrong" style={{ flexShrink: 1 }}>
                {r.name}
              </Text>
              {r.recommended && <Badge label="Suggested for you" />}
            </Row>
            <Row gap={4} wrap>
              {r.sessions.map((s, i) => (
                <View key={`${s}-${i}`} style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm, backgroundColor: c.surface2 }}>
                  <Text variant="caption" tone="muted">
                    {s}
                  </Text>
                </View>
              ))}
            </Row>
            <MetaRow
              items={[
                { icon: 'time-outline', label: estimateLabel({ minutes: r.sessionMinutes, low: r.sessionRange[0], high: r.sessionRange[1] }) },
                { icon: 'layers-outline', label: `${sets} sets a week` },
                { icon: 'repeat-outline', label: frequencySummary(r.frequency) },
              ]}
            />
            <Text variant="small" tone="muted">
              {r.why[0]}
            </Text>
          </Stack>
        </Row>
      </Pressable>
      <View style={{ paddingHorizontal: space.sm, paddingBottom: space.xs }}>
        <Button
          title={open ? 'Hide details' : 'Details'}
          iconRight={open ? 'chevron-up' : 'chevron-down'}
          variant="ghost"
          size="sm"
          accessibilityLabel={`${open ? 'Hide' : 'Show'} details for ${r.name}`}
          aria-expanded={open}
          onPress={() => setOpen(!open)}
          style={{ alignSelf: 'flex-start' }}
        />
      </View>
      {open && (
        <Stack gap={space.md} style={{ paddingHorizontal: space.lg, paddingBottom: space.lg, borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.md }}>
          {r.why.length > 1 && <Bullets items={r.why.slice(1)} icon="checkmark-circle-outline" color={c.success} />}
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Each week</Text>
            {GROUPS.filter((g) => (r.frequency[g] ?? 0) > 0 || (r.weeklySets[g] ?? 0) > 0).map((g) => (
              <Row key={g} gap={space.sm} accessible accessibilityLabel={`${g}: ${times(Math.round(r.frequency[g] ?? 0))} a week, about ${round(r.weeklySets[g] ?? 0)} sets`}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: groupColor(g) }} />
                <Text variant="small" style={{ flex: 1 }}>
                  {g}
                </Text>
                <Text variant="small" tone="muted" tabular>
                  {times(Math.round(r.frequency[g] ?? 0))} · {round(r.weeklySets[g] ?? 0)} sets
                </Text>
              </Row>
            ))}
          </Stack>
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Recovery</Text>
            <Text variant="small" tone="muted">
              {r.recovery}
            </Text>
          </Stack>
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Advantages</Text>
            <Bullets items={r.advantages} icon="add-circle-outline" color={c.success} />
          </Stack>
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Trade-offs</Text>
            <Bullets items={r.tradeoffs} icon="remove-circle-outline" color={c.textMuted} />
          </Stack>
        </Stack>
      )}
    </Card>
  );
}

/**
 * The splits that fit the user's days, built with their answers so they compare on real numbers.
 * One is marked "Suggested for you"; the wording never calls any split the best.
 */
export function SplitPicker({ options, value, onChange }: { options: readonly SplitRecommendation[]; value: GeneratedSplit | null; onChange: (s: GeneratedSplit) => void }) {
  const selected = value ?? (options.find((o) => o.recommended)?.split as GeneratedSplit | undefined) ?? null;
  // The suggested split first; the rest keep the engine's order.
  const ordered = [...options].sort((x, y) => Number(!!y.recommended) - Number(!!x.recommended));
  return (
    <View accessibilityRole="radiogroup" style={{ gap: space.md }}>
      {ordered.map((r) => (
        <SplitOption key={r.split} r={r} selected={r.split === selected} onSelect={() => onChange(r.split as GeneratedSplit)} />
      ))}
    </View>
  );
}
