/**
 * "Create variation": Push → Push A + Push B. Either keep the same exercises (change them later)
 * or swap the equipment focus (machines ↔ free weights) movement by movement. Sets, reps, rest
 * and order always stay the same; workout history is never touched.
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { currentVariantLabel, nextVariantLabel, variantBaseName, variantName, type VariationMode } from '@/core/training/builderVariants';
import type { EquipmentFocus } from '@/core/training/slots';
import { InfoButton } from '@/ui/components';
import { Segmented, Sheet } from '@/ui/inputs';
import { Button, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

export function VariationSheet({
  visible,
  onClose,
  name,
  label,
  usedLabels,
  slotted,
  total,
  unsaved,
  onCreate,
}: {
  visible: boolean;
  onClose: () => void;
  name: string;
  label: string | null | undefined;
  /** Labels already taken in this workout's variation group. */
  usedLabels: readonly (string | null)[];
  /** Exercises with a movement (only those can be swapped like for like). */
  slotted: number;
  total: number;
  /** The workout has unsaved edits (they are saved first). */
  unsaved: boolean;
  onCreate: (mode: VariationMode, focus: EquipmentFocus) => void;
}) {
  const [mode, setMode] = useState<VariationMode>('same');
  const [focus, setFocus] = useState<EquipmentFocus>('free_weights');
  const own = currentVariantLabel(name, label);
  const next = nextVariantLabel([...usedLabels, own]);
  const base = variantBaseName(name, label) || 'Workout';
  const ownName = label ? name : variantName(base, own);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Create variation"
      footer={<Button title={unsaved ? `Save and create ${variantName(base, next)}` : `Create ${variantName(base, next)}`} icon="git-branch-outline" full onPress={() => onCreate(mode, focus)} />}
    >
      <Row gap={space.xs} align="flex-start">
        <Text variant="small" tone="muted" style={{ flex: 1 }}>
          Variations let you rotate two versions of the same session. {label ? `This is ${ownName}.` : `This workout becomes ${ownName}.`} The new one is {variantName(base, next)}, with the same sets, reps, rest and
          order.
        </Text>
        <InfoButton topic="variations" />
      </Row>
      <Stack gap={space.sm}>
        <Option icon="copy-outline" title="Keep the same exercises" body="An exact copy to change as you like." selected={mode === 'same'} onPress={() => setMode('same')} />
        <Option
          icon="swap-horizontal"
          title="Swap equipment focus"
          body={
            slotted
              ? `Each movement gets its best ${focus === 'machines' ? 'machine or cable' : 'free-weight'} exercise. ${slotted} of ${total} exercise${total === 1 ? '' : 's'} can be swapped.`
              : 'None of these exercises has a movement yet, so they would stay the same.'
          }
          selected={mode === 'swap'}
          onPress={() => setMode('swap')}
        />
      </Stack>
      {mode === 'swap' && (
        <Segmented
          accessibilityLabel="Equipment focus for the new variation"
          options={[
            { value: 'free_weights', label: 'Free weights' },
            { value: 'machines', label: 'Machines' },
          ]}
          value={focus === 'machines' ? 'machines' : 'free_weights'}
          onChange={setFocus}
        />
      )}
      <Text variant="caption" tone="faint">
        Swapped exercises start without target weights or a machine, since loads don’t carry over between equipment. Past workouts are unchanged.
      </Text>
    </Sheet>
  );
}

function Option({ icon, title, body, selected, onPress }: { icon: IconName; title: string; body: string; selected: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={`${title}. ${body}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        gap: space.md,
        alignItems: 'flex-start',
        padding: space.md,
        borderRadius: radius.lg,
        borderWidth: selected ? 2 : 1,
        borderColor: selected ? c.accent : c.border,
        backgroundColor: pressed ? c.surface3 : c.surface2,
      })}
      {...insetFocus}
    >
      <Icon name={icon} size={22} color={selected ? c.accent : c.textMuted} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="small" tone="muted">
          {body}
        </Text>
      </View>
      <Icon name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? c.accent : c.textFaint} />
    </Pressable>
  );
}
