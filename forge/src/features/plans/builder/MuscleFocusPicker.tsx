import { useState } from 'react';
import { View } from 'react-native';

import { FOCUS_AREA_INFO } from '@/core/training/planTypes';
import { FOCUS_AREAS, MUSCLE_LABELS, type FocusArea, type FocusLevel, type MuscleGroup, type MuscleId } from '@/core/types';
import { useMuscleColors } from '@/features/exercises/useMuscleColors';
import { mixColor } from '@/ui/color';
import { InfoButton } from '@/ui/components';
import { toast } from '@/ui/inputs';
import { MuscleMap } from '@/ui/MuscleMap';
import { Button, Card, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { cycleFocus, FOCUS_SOFT_LIMIT, nextFocusLevel, setFocusLevel, type BuilderAnswers } from './answers';

type FocusState = Pick<BuilderAnswers, 'focus' | 'lagging'>;

/** The list's groups, in the order people usually think of them (chest first, legs last). */
const GROUP_ORDER: readonly MuscleGroup[] = ['Chest', 'Shoulders', 'Arms', 'Back', 'Core', 'Legs'];
const LEVEL_LABEL: Record<FocusLevel, string> = { priority: 'Priority', emphasis: 'Extra emphasis' };
const isArea = (m: string): m is FocusArea => (FOCUS_AREAS as readonly string[]).includes(m);

/** Diagram fills: priority half-way to the accent, extra emphasis the full accent. The chest shows the stronger of chest and upper chest. */
export function focusFills(focus: Partial<Record<FocusArea, FocusLevel>>, colors: { base: string; accent: string }): Partial<Record<MuscleId, string>> {
  const fill = (l: FocusLevel) => (l === 'emphasis' ? colors.accent : mixColor(colors.base, colors.accent, 0.45));
  const out: Partial<Record<MuscleId, string>> = {};
  const rank = (l: FocusLevel | undefined) => (l === 'emphasis' ? 2 : l === 'priority' ? 1 : 0);
  const level = new Map<MuscleId, FocusLevel>();
  for (const a of Object.keys(focus) as FocusArea[]) {
    const l = focus[a];
    if (!l || !isArea(a)) continue;
    for (const m of FOCUS_AREA_INFO[a].muscles) if (rank(l) > rank(level.get(m))) level.set(m, l);
  }
  for (const [m, l] of level) out[m] = fill(l);
  return out;
}

/** "Upper chest: extra emphasis. Tap to clear." */
function chipLabel(area: FocusArea, level: FocusLevel | undefined): string {
  const next = nextFocusLevel(level);
  return `${FOCUS_AREA_INFO[area].label}: ${level ? LEVEL_LABEL[level].toLowerCase() : 'not chosen'}. Tap for ${next ? LEVEL_LABEL[next].toLowerCase() : 'none'}`;
}

/** A small swatch and label for the legend. */
function Swatch({ color, label, border }: { color: string; label: string; border: string }) {
  return (
    <Row gap={6}>
      <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: color, borderWidth: 1, borderColor: border }} />
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </Row>
  );
}

/**
 * Focus muscles on a front-and-back diagram: tap once for priority, twice for extra emphasis, a
 * third time to clear. The grouped list below is the same control in words (and the way to pick
 * upper chest, which shares the chest on the figure); it works with a screen reader, and chosen
 * areas can be marked as lagging.
 */
export function MuscleFocusPicker({ value, onChange }: { value: FocusState; onChange: (v: FocusState) => void }) {
  const { c } = useTheme();
  const { wide } = useBreakpoint();
  const colors = useMuscleColors(c.surface);
  const [width, setWidth] = useState(0);
  const chosen = FOCUS_AREAS.filter((a) => value.focus[a]);
  const fills = focusFills(value.focus, colors);
  const mapWidth = Math.max(220, Math.min(wide ? 360 : 300, width || 300));

  const tap = (m: MuscleId) => {
    if (!isArea(m)) {
      toast(`${MUSCLE_LABELS[m]} isn’t a focus option. It’s trained by the exercises for the muscles around it.`);
      return;
    }
    onChange(cycleFocus(value, m));
  };
  const toggleLagging = (a: FocusArea) => onChange({ ...value, lagging: value.lagging.includes(a) ? value.lagging.filter((x) => x !== a) : [...value.lagging, a] });
  const summary = chosen.length ? chosen.map((a) => `${FOCUS_AREA_INFO[a].label} ${LEVEL_LABEL[value.focus[a]!].toLowerCase()}`).join(', ') : 'none chosen';

  const diagram = (
    <Card style={{ flex: wide ? 1 : undefined, minWidth: 0 }}>
      <Stack gap={space.sm} style={{ alignItems: 'center' }}>
        <View style={{ alignSelf: 'stretch', alignItems: 'center' }} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
          <MuscleMap
            fills={fills}
            width={mapWidth}
            colors={colors}
            onPressMuscle={tap}
            accessibilityLabel={`Body diagram, front and back. Focus muscles: ${summary}. The list below lets you choose them with a screen reader.`}
          />
        </View>
        <Row gap={space.lg} wrap justify="center">
          <Swatch color={mixColor(colors.base, colors.accent, 0.45)} label="Priority" border={c.border} />
          <Swatch color={colors.accent} label="Extra emphasis" border={c.border} />
        </Row>
        <Text variant="caption" tone="muted" center>
          Tap a muscle once for priority, again for extra emphasis, a third time to clear. Upper chest is in the list.
        </Text>
      </Stack>
    </Card>
  );

  const list = (
    <Stack gap={space.md} style={{ flex: wide ? 1 : undefined, minWidth: 0 }}>
      {GROUP_ORDER.map((g) => {
        const areas = FOCUS_AREAS.filter((a) => FOCUS_AREA_INFO[a].group === g);
        return (
          <Stack key={g} gap={space.xs}>
            <Text variant="overline" tone="muted" accessibilityRole="header">
              {g}
            </Text>
            <Row gap={space.xs} wrap>
              {areas.map((a) => {
                const l = value.focus[a];
                return (
                  <Chip
                    key={a}
                    label={l ? `${FOCUS_AREA_INFO[a].label} · ${l === 'emphasis' ? 'Extra' : 'Priority'}` : FOCUS_AREA_INFO[a].label}
                    icon={l === 'emphasis' ? 'star' : l === 'priority' ? 'star-half-outline' : undefined}
                    selected={!!l}
                    accessibilityLabel={chipLabel(a, l)}
                    onPress={() => onChange(cycleFocus(value, a))}
                  />
                );
              })}
            </Row>
          </Stack>
        );
      })}
    </Stack>
  );

  return (
    <Stack gap={space.lg}>
      {wide ? (
        <Row align="flex-start" gap={space.lg}>
          {diagram}
          {list}
        </Row>
      ) : (
        <>
          {diagram}
          {list}
        </>
      )}
      {chosen.length > 0 && (
        <Card level={2}>
          <Stack gap={space.sm}>
            <Row justify="space-between" gap={space.sm}>
              <Row gap={4} style={{ flexShrink: 1 }}>
                <Text variant="bodyStrong" accessibilityRole="header">
                  Your focus ({chosen.length})
                </Text>
                <InfoButton topic="plan_priority" size={16} label="About focus muscles" />
              </Row>
              <Button title="Clear all" variant="ghost" size="sm" onPress={() => onChange({ focus: {}, lagging: [] })} />
            </Row>
            {chosen.map((a) => {
              const l = value.focus[a]!;
              const lag = value.lagging.includes(a);
              return (
                <Stack key={a} gap={space.xs} style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.sm }}>
                  <Row gap={space.sm}>
                    <Icon name={l === 'emphasis' ? 'star' : 'star-half-outline'} size={16} color={c.accent} />
                    <Text variant="smallStrong" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
                      {FOCUS_AREA_INFO[a].label}
                      <Text variant="small" tone="muted">
                        {`  ${LEVEL_LABEL[l]}${lag ? ' · lagging' : ''}`}
                      </Text>
                    </Text>
                    <IconButton name="close" size={18} color={c.textMuted} label={`Remove ${FOCUS_AREA_INFO[a].label} from your focus`} onPress={() => onChange(setFocusLevel(value, a, null))} />
                  </Row>
                  <Row gap={space.xs} wrap accessibilityLabel={`${FOCUS_AREA_INFO[a].label} focus`}>
                    <Chip label="Priority" selected={l === 'priority'} accessibilityLabel={`Priority for ${FOCUS_AREA_INFO[a].label}`} onPress={() => onChange(setFocusLevel(value, a, 'priority'))} />
                    <Chip label="Extra emphasis" selected={l === 'emphasis'} accessibilityLabel={`Extra emphasis for ${FOCUS_AREA_INFO[a].label}`} onPress={() => onChange(setFocusLevel(value, a, 'emphasis'))} />
                    <Chip label="Lagging" icon={lag ? 'checkmark' : 'add'} selected={lag} accessibilityLabel={`${FOCUS_AREA_INFO[a].label} is lagging`} onPress={() => toggleLagging(a)} />
                  </Row>
                </Stack>
              );
            })}
            {chosen.length > FOCUS_SOFT_LIMIT && (
              <View style={{ flexDirection: 'row', gap: space.sm, padding: space.sm, borderRadius: radius.md, backgroundColor: c.surface3 }}>
                <Icon name="alert-circle-outline" size={16} color={c.textMuted} />
                <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                  That is a lot of focus muscles. Each one costs recovery and session time, so a few stand out more than many.
                </Text>
              </View>
            )}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
