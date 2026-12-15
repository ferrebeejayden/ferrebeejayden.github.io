import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { DayEquipment } from '@/core/training/dayEquipment';
import { sessionStats } from '@/core/training/planResolve';
import type { ExerciseLookup, PlanEquipment, PlanSession } from '@/core/training/planTypes';
import { durationLabel } from '@/core/training/templateStats';
import { IconTile, InfoButton } from '@/ui/components';
import { Sheet } from '@/ui/inputs';
import { Badge, Button, Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { KIND_ICONS } from '../format';
import { SessionBlock } from '../SessionBlock';
import { DayEquipmentSheet } from './DayEquipmentSheet';
import { choiceId, sameChoice, type PlanSlot, type SlotChoice, type VersionOption } from './slots';

const metaOf = (s: PlanSession | null | undefined, lookup: ExerciseLookup) => {
  if (!s || !s.exercises.length) return null;
  const st = sessionStats(s, lookup);
  return `~${durationLabel(st.minutes)} · ${st.exercises} exercise${st.exercises === 1 ? '' : 's'}`;
};

export interface SlotRow {
  slot: PlanSlot;
  session: PlanSession | null;
  choice: SlotChoice | null;
  /** The chosen version's short label ("Balanced", "Built for your answers"). */
  label: string | null;
  /** Where it falls in the week ("Mon, Thu"). */
  days: string;
}

/**
 * The plan's workouts as slots (Push A, Pull A, ...): what each holds and on which days, with
 * "Fill every day for me". Tapping a slot opens its versions. With `onEquipment` (1.5.1), each
 * workout also has a "where" button: train it at another gym or at home with other equipment.
 */
export function SlotList({
  rows,
  lookup,
  onOpen,
  onFill,
  filling,
  onEquipment,
  planPlace = 'gym',
}: {
  rows: readonly SlotRow[];
  lookup: ExerciseLookup;
  onOpen: (key: string) => void;
  onFill: () => void;
  filling?: string;
  onEquipment?: (key: string, eq: DayEquipment | null) => void;
  planPlace?: PlanEquipment;
}) {
  const { c } = useTheme();
  const [placing, setPlacing] = useState<string | null>(null);
  const placingRow = placing ? (rows.find((r) => r.slot.key === placing) ?? null) : null;
  const empty = rows.filter((r) => !r.choice).length;
  return (
    <Stack gap={space.md}>
      <Card level={2}>
        <Row gap={space.md} align="center" wrap>
          <Stack gap={2} style={{ flex: 1, minWidth: 200 }}>
            <Text variant="bodyStrong">{empty ? `${empty} of ${rows.length} days still to fill` : 'Every day is filled'}</Text>
            <Text variant="small" tone="muted">
              {filling ?? 'Forge picks a version for each workout, with A and B days different from each other.'}
            </Text>
          </Stack>
          <Button title="Fill every day for me" icon="sparkles-outline" variant={empty ? 'primary' : 'secondary'} size="sm" onPress={onFill} />
        </Row>
      </Card>
      <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, overflow: 'hidden', backgroundColor: c.surface }}>
        {rows.map((r, i) => {
          const meta = metaOf(r.session, lookup);
          const where = r.session?.equipment?.label ?? null;
          const sub = r.choice ? [r.label, meta, r.days].filter(Boolean).join(' · ') : `Not chosen yet · ${r.days}`;
          return (
            <View key={r.slot.key} style={{ flexDirection: 'row', alignItems: 'stretch' }}>
              {i > 0 && <View style={{ position: 'absolute', top: 0, right: 0, height: 1, backgroundColor: c.border, left: space.lg + 36 + space.md }} />}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${r.slot.name}: ${sub}${where ? `. Trained at ${where}` : ''}. ${r.choice ? 'Change version' : 'Choose a version'}`}
                onPress={() => onOpen(r.slot.key)}
                style={({ pressed }) => ({ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touch.min + 16, paddingVertical: space.sm, paddingLeft: space.lg, paddingRight: onEquipment ? space.xs : space.lg, backgroundColor: pressed ? c.surface2 : 'transparent' })}
              >
                <IconTile icon={r.slot.kind ? KIND_ICONS[r.slot.kind] : 'star-outline'} size={36} iconSize={18} color={r.slot.recovery ? c.category.recovery : r.choice ? c.accent : c.textFaint} />
                <Stack gap={1} style={{ flex: 1, minWidth: 0 }}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {r.slot.name}
                  </Text>
                  <Text variant="small" tone={r.choice ? 'muted' : 'default'} color={r.choice ? undefined : c.accent} numberOfLines={2}>
                    {sub}
                  </Text>
                  {where ? (
                    <Row gap={4}>
                      <Icon name="location-outline" size={13} color={c.accent} />
                      <Text variant="caption" color={c.accent} numberOfLines={1}>
                        {where}
                      </Text>
                    </Row>
                  ) : null}
                </Stack>
                <Text variant="smallStrong" color={c.accent}>
                  {r.choice ? 'Change' : 'Choose'}
                </Text>
                <Icon name="chevron-forward" size={16} color={c.textFaint} />
              </Pressable>
              {onEquipment ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Where you train ${r.slot.name}: ${where ?? 'with the rest of the plan'}. Change`}
                  onPress={() => setPlacing(r.slot.key)}
                  style={({ pressed }) => ({ width: touch.min + 4, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.surface2 : 'transparent', borderLeftWidth: 1, borderLeftColor: c.border })}
                >
                  <Icon name={where ? 'location' : 'location-outline'} size={20} color={where ? c.accent : c.textMuted} />
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </View>
      {onEquipment ? (
        <Text variant="caption" tone="muted">
          Train a workout somewhere else, such as at home with dumbbells? Tap its pin.
        </Text>
      ) : null}
      {onEquipment ? (
        <DayEquipmentSheet
          slot={placingRow?.slot ?? null}
          current={placingRow?.session?.equipment ?? null}
          planPlace={planPlace}
          days={placingRow?.days}
          onPick={(eq) => placingRow && onEquipment(placingRow.slot.key, eq)}
          onClose={() => setPlacing(null)}
        />
      ) : null}
    </Stack>
  );
}

const SHOWN = 4;

/**
 * A slot's versions: pick one to preview it below, then use it. Only this slot changes. The
 * session can be customised exercise by exercise in the next step.
 */
export function VersionSheet({
  slot,
  options,
  current,
  suggested,
  preview,
  lookup,
  onUse,
  onClose,
}: {
  slot: PlanSlot | null;
  options: readonly VersionOption[];
  current: SlotChoice | null;
  /** What "Fill every day for me" would put here (defaults to the first option). */
  suggested?: SlotChoice | null;
  preview: (choice: SlotChoice) => PlanSession | null;
  lookup: ExerciseLookup;
  onUse: (choice: SlotChoice) => void;
  onClose: () => void;
}) {
  const { c } = useTheme();
  const [picked, setPicked] = useState<{ key: string; choice: SlotChoice } | null>(null);
  const [all, setAll] = useState(false);
  const key = slot?.key ?? '';
  const pick = suggested && options.some((o) => sameChoice(o.choice, suggested)) ? suggested : (options[0]?.choice ?? null);
  const shown = picked?.key === key ? picked.choice : (current ?? pick);
  const session = shown ? preview(shown) : null;
  const index = options.findIndex((o) => sameChoice(o.choice, shown));
  // The first few, the one shown, and "your own exercises" stay in the short list.
  const list = all ? options : options.filter((o, i) => i < SHOWN || i === index || sameChoice(o.choice, pick) || o.choice.type === 'own');
  const option = options[index] ?? null;
  const isCurrent = sameChoice(shown, current);
  const close = () => {
    setPicked(null);
    setAll(false);
    onClose();
  };
  return (
    <Sheet
      visible={!!slot}
      onClose={close}
      title={slot ? `${slot.name}: versions` : ''}
      footer={
        shown && option ? (
          <Button
            title={isCurrent ? 'Keep this version' : `Use ${option.label.toLowerCase() === 'your own exercises' ? 'your own exercises' : option.label}`}
            icon={isCurrent ? 'checkmark' : 'swap-horizontal'}
            full
            onPress={() => {
              if (!isCurrent) onUse(shown);
              close();
            }}
          />
        ) : undefined
      }
    >
      {slot && (
        <Stack gap={space.md}>
          <Row gap={4}>
            <Text variant="small" tone="muted" style={{ flexShrink: 1 }}>
              Choosing a version changes {slot.name} only{slot.days.length > 1 ? ', on every day it is used' : ''}. You can edit its exercises in the next step.
            </Text>
            <InfoButton topic="plan_slots" size={16} label="About workouts and versions" />
          </Row>
          <View accessibilityRole="radiogroup" style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }}>
            {list.map((o, i) => {
              const sel = sameChoice(o.choice, shown);
              const using = sameChoice(o.choice, current);
              const isSuggested = o.choice.type !== 'own' && sameChoice(o.choice, pick);
              // While the version built for the user's answers is in use, the ranked pick is
              // only the closest ready-made one, so it is not called "Suggested" over it.
              const suggestLabel = current?.type === 'generated' && o.choice.type !== 'generated' ? 'Closest ready-made' : 'Suggested';
              const detail = [o.emphasis ?? o.description, ...o.reasons.filter((r) => r !== o.label)].filter(Boolean).slice(0, 2).join(' · ');
              return (
                <Pressable
                  key={choiceId(o.choice)}
                  accessibilityRole="radio"
                  aria-checked={sel}
                  accessibilityLabel={`${o.label}${using ? ', in use' : ''}${isSuggested && !using ? `, ${suggestLabel.toLowerCase()}` : ''}. ${detail}`}
                  onPress={() => setPicked({ key, choice: o.choice })}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space.md,
                    minHeight: touch.min + 12,
                    paddingVertical: space.sm,
                    paddingHorizontal: space.md,
                    borderTopWidth: i > 0 ? 1 : 0,
                    borderTopColor: c.border,
                    backgroundColor: sel ? c.accentDim : pressed ? c.surface2 : 'transparent',
                  })}
                >
                  <Icon name={sel ? 'radio-button-on' : 'radio-button-off'} size={20} color={sel ? c.accent : c.textFaint} />
                  <Stack gap={1} style={{ flex: 1, minWidth: 0 }}>
                    <Row gap={space.xs} wrap>
                      <Text variant="bodyStrong">{o.label}</Text>
                      {using && <Badge label="In use" tone="muted" />}
                      {isSuggested && !using && <Badge label={suggestLabel} />}
                    </Row>
                    {detail ? (
                      <Text variant="small" tone="muted" numberOfLines={2}>
                        {detail}
                      </Text>
                    ) : null}
                  </Stack>
                </Pressable>
              );
            })}
          </View>
          {options.length > list.length && <Button title={`Show all ${options.length} versions`} variant="ghost" size="sm" icon="chevron-down" onPress={() => setAll(true)} style={{ alignSelf: 'flex-start' }} />}
          {session && shown?.type !== 'own' ? (
            <Stack gap={space.xs}>
              <Text variant="overline" tone="muted" accessibilityRole="header">
                Preview
              </Text>
              <SessionBlock session={{ ...session, name: option?.title ?? session.name }} lookup={lookup} />
            </Stack>
          ) : shown?.type === 'own' ? (
            <Card level={2}>
              <Row gap={space.sm} align="flex-start">
                <Icon name="create-outline" size={18} color={c.accent} />
                <Text variant="small" tone="muted" style={{ flex: 1 }}>
                  {slot.name} starts empty. Add exercises from the library in the next step; you need at least one to save the plan.
                </Text>
              </Row>
            </Card>
          ) : null}
        </Stack>
      )}
    </Sheet>
  );
}
