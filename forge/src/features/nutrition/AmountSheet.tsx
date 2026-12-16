/**
 * Bottom sheet to change an ingredient / plan item amount: quantity, unit chips (grams, oz,
 * household servings), live grams and kcal. Used by the recipe and meal-plan editors.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { formatGrams, formatKcal, gramsFor, isBasicUnit, quantityLabel, scaleNutrients, unitOptions, type Serving } from '@/core/nutrition/servings';
import type { Nutrients } from '@/core/types';
import { trimNumber } from '@/core/units';
import { NumberField, Sheet } from '@/ui/inputs';
import { Button, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export interface AmountValue {
  quantity: number;
  unit: string;
  grams: number;
}

export function AmountSheet({
  visible,
  title,
  servings,
  per100,
  initial,
  onSave,
  onRemove,
  onClose,
  liquid,
}: {
  visible: boolean;
  title: string;
  servings: readonly Serving[];
  per100: Nutrients;
  initial: { quantity: number; unit: string };
  onSave: (v: AmountValue) => void;
  onRemove?: () => void;
  onClose: () => void;
  liquid?: boolean;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {visible && <AmountEditor servings={servings} per100={per100} initial={initial} onSave={onSave} onRemove={onRemove} liquid={liquid} />}
    </Sheet>
  );
}

/** The amount editor on its own, for a sheet that already has a title (saved meals). */
export function AmountEditor({
  servings,
  per100,
  initial,
  onSave,
  onRemove,
  liquid,
}: {
  servings: readonly Serving[];
  per100: Nutrients;
  initial: { quantity: number; unit: string };
  onSave: (v: AmountValue) => void;
  onRemove?: () => void;
  liquid?: boolean;
}) {
  const options = unitOptions(servings, { liquid });
  const [quantity, setQuantity] = useState<number | null>(initial.quantity);
  const [unit, setUnit] = useState(options.some((o) => o.unit === initial.unit) ? initial.unit : 'g');
  const opt = options.find((o) => o.unit === unit) ?? options[0];
  const q = quantity ?? 0;
  const grams = gramsFor(q, opt.unit, servings) ?? q * opt.grams;
  const valid = q > 0 && grams > 0;

  return (
    <Stack gap={space.md}>
      <NumberField label="Amount" value={quantity} onChangeValue={setQuantity} decimals={2} autoFocus selectTextOnFocus suffix={isBasicUnit(opt.unit) ? opt.unit : undefined} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {options.map((o) => (
          <Chip
            key={o.unit}
            label={isBasicUnit(o.unit) ? o.label : `${o.label} · ${trimNumber(o.grams, o.grams < 10 ? 1 : 0)} g`}
            selected={o.unit === opt.unit}
            accessibilityLabel={`Unit ${o.label}`}
            onPress={() => {
              if (o.unit === opt.unit) return;
              if (grams > 0) {
                const next = grams / o.grams;
                setQuantity(
                  o.unit === 'g' || o.unit === 'ml' ? Math.max(1, Math.round(next)) : o.unit === 'oz' || o.unit === 'fl oz' ? Math.max(0.1, Math.round(next * 10) / 10) : Math.max(0.25, Math.round(next * 4) / 4),
                );
              }
              setUnit(o.unit);
            }}
          />
        ))}
      </View>
      <Text variant="small" tone="muted" tabular>
        {valid ? `${opt.unit === 'g' ? '' : `${quantityLabel(q, opt.unit)} = ${formatGrams(grams)} · `}${formatKcal(scaleNutrients(per100, grams).kcal)} kcal` : 'Enter an amount'}
      </Text>
      <Row gap={space.sm}>
        {onRemove && <Button title="Remove" variant="danger" icon="trash-outline" onPress={onRemove} />}
        <Button title="Done" full style={{ flex: 1 }} disabled={!valid} onPress={() => onSave({ quantity: q, unit: opt.unit, grams })} />
      </Row>
    </Stack>
  );
}
