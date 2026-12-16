/**
 * Create/edit a food from a nutrition label: values per serving or per 100 g, a default
 * serving, extra household servings. Used by the custom-food screen and the barcode
 * confirm step. Stores everything per 100 g.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { GROUP_LABELS, groupsInText, TAGGABLE_GROUPS, type IngredientGroup } from '@/core/nutrition/diet';
import type { Nutrients } from '@/core/types';
import { NumberField, Segmented, TextField } from '@/ui/inputs';
import { Section } from '@/ui/layout';
import { Button, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { Notice } from './components';
import { evaluateFoodForm, type FoodFormResult, type FoodFormValues } from './foodFormValues';

export { blankFoodValues, evaluateFoodForm, factsFromForm, valuesFromFood, valuesFromProduct, type FoodFormResult, type FoodFormValues } from './foodFormValues';

const FIELDS: { key: keyof Nutrients; label: string; suffix: string }[] = [
  { key: 'protein', label: 'Protein', suffix: 'g' },
  { key: 'carbs', label: 'Carbs', suffix: 'g' },
  { key: 'fat', label: 'Fat', suffix: 'g' },
  { key: 'fiber', label: 'Fiber', suffix: 'g' },
  { key: 'sugar', label: 'Sugar', suffix: 'g' },
  { key: 'satFat', label: 'Sat. fat', suffix: 'g' },
];

export function FoodForm({ initial, submitLabel, onSubmit, busy, note }: { initial: FoodFormValues; submitLabel: string; onSubmit: (input: NonNullable<FoodFormResult['input']>) => void; busy?: boolean; note?: string }) {
  const { c } = useTheme();
  const [v, setV] = useState<FoodFormValues>(initial);
  const [tried, setTried] = useState(false);
  const r = evaluateFoodForm(v);
  const set = (patch: Partial<FoodFormValues>) => setV((x) => ({ ...x, ...patch }));
  const setN = (k: keyof Nutrients, val: number | null) => setV((x) => ({ ...x, nutrients: { ...x.nutrients, [k]: val } }));
  const per = v.basis === 'serving' ? 'per serving' : 'per 100 g / ml';

  return (
    <Stack gap={space.md}>
      <Section title="Food">
        <TextField
          label="Name"
          placeholder="e.g. Protein bar, chocolate"
          value={v.name}
          onChangeText={(name) => set({ name })}
          autoFocus={!initial.name}
          maxLength={120}
          error={tried && !v.name.trim() ? 'Required' : null}
        />
        <TextField label="Brand (optional)" value={v.brand} onChangeText={(brand) => set({ brand })} maxLength={80} />
        <TextField label="Barcode (optional)" value={v.barcode} onChangeText={(barcode) => set({ barcode: barcode.replace(/[^0-9]/g, '') })} keyboardType="number-pad" maxLength={14} icon="barcode-outline" />
      </Section>

      <Section title="Nutrition facts" hint="Copy the values from the label.">
        <Segmented
          options={[
            { value: 'serving', label: 'Per serving' },
            { value: '100g', label: 'Per 100 g / ml' },
          ]}
          value={v.basis}
          onChange={(basis) => set({ basis })}
        />
        <Row gap={space.sm} align="flex-start">
          <TextField
            label={v.basis === 'serving' ? 'Serving' : 'Serving (optional)'}
            placeholder="1 bar"
            value={v.servingLabel}
            onChangeText={(servingLabel) => set({ servingLabel })}
            containerStyle={{ flex: 3 }}
            maxLength={40}
          />
          <NumberField
            label="Size"
            value={v.servingGrams}
            onChangeValue={(servingGrams) => set({ servingGrams })}
            suffix={v.servingUnit}
            containerStyle={{ flex: 2 }}
            decimals={1}
            error={tried && v.basis === 'serving' && !(v.servingGrams && v.servingGrams > 0) ? 'Required' : null}
          />
        </Row>
        {/* Drinks list their serving in ml (audit NU-23). */}
        <Row gap={space.sm}>
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>
            {v.servingUnit === 'ml' ? 'Counted as 1 g per ml — close for drinks, not for oils or syrups.' : 'Serving size unit'}
          </Text>
          <Segmented
            options={[
              { value: 'g', label: 'g' },
              { value: 'ml', label: 'ml' },
            ]}
            value={v.servingUnit}
            onChange={(servingUnit) => set({ servingUnit })}
            size="sm"
            accessibilityLabel="Serving size unit"
            style={{ width: 120 }}
          />
        </Row>
        <NumberField
          label={`Calories ${per}`}
          value={v.nutrients.kcal}
          onChangeValue={(x) => setN('kcal', x)}
          suffix="kcal"
          decimals={0}
          hint={r.derivedKcal != null ? `Will be calculated from macros: ≈ ${r.derivedKcal} kcal` : undefined}
        />
        {[0, 3].map((start) => (
          <Row key={start} gap={space.sm} align="flex-start">
            {FIELDS.slice(start, start + 3).map((f) => (
              <NumberField key={f.key} label={f.label} value={v.nutrients[f.key]} onChangeValue={(x) => setN(f.key, x)} suffix={f.suffix} containerStyle={{ flex: 1 }} decimals={1} />
            ))}
          </Row>
        ))}
        <NumberField label={`Sodium ${per}`} value={v.nutrients.sodium} onChangeValue={(x) => setN('sodium', x)} suffix="mg" decimals={0} hint="Labels showing salt: sodium (mg) = salt (g) × 400." />
      </Section>

      <Section title="More servings" hint="Optional household measures, e.g. “1 slice” = 28 g.">
        {v.extraServings.map((s, i) => (
          <Row key={i} gap={space.sm} align="flex-end">
            <TextField
              label={i === 0 ? 'Serving' : undefined}
              placeholder="1 slice"
              value={s.label}
              onChangeText={(label) => set({ extraServings: v.extraServings.map((x, j) => (j === i ? { ...x, label } : x)) })}
              containerStyle={{ flex: 3 }}
              maxLength={40}
            />
            <NumberField
              label={i === 0 ? 'Grams' : undefined}
              value={s.grams}
              onChangeValue={(grams) => set({ extraServings: v.extraServings.map((x, j) => (j === i ? { ...x, grams } : x)) })}
              suffix="g"
              containerStyle={{ flex: 2 }}
              decimals={1}
            />
            <View style={{ paddingBottom: 2 }}>
              <IconButton name="close-circle-outline" label={`Remove serving ${s.label || i + 1}`} color={c.textMuted} onPress={() => set({ extraServings: v.extraServings.filter((_, j) => j !== i) })} />
            </View>
          </Row>
        ))}
        <Button title="Add serving" icon="add" variant="secondary" size="sm" onPress={() => set({ extraServings: [...v.extraServings, { label: '', grams: null }] })} style={{ alignSelf: 'flex-start' }} />
      </Section>

      <ContentsSection values={v} onChange={(tags) => set({ tags })} />

      {tried &&
        r.errors.map((e) => (
          <Notice key={e} tone="danger">
            {e}
          </Notice>
        ))}
      {r.warnings.map((w) => (
        <Notice key={w} tone="warning">
          {w}
        </Notice>
      ))}
      {note && (
        <Text variant="caption" tone="faint">
          {note}
        </Text>
      )}
      <Button
        title={submitLabel}
        full
        size="lg"
        loading={busy}
        onPress={() => {
          setTried(true);
          if (r.input) onSubmit(r.input);
        }}
      />
    </Stack>
  );
}

/**
 * "What's in it": the user's own tags (verified for their food), shown with what the
 * product data already says. Tagging replaces guesses from the name for this food.
 */
function ContentsSection({ values, onChange }: { values: FoodFormValues; onChange: (tags: IngredientGroup[] | null) => void }) {
  const f = values.facts;
  const fromProduct = f && f.source !== 'user' ? [...new Set([...f.contains, ...groupsInText(f.ingredients, { qualifiers: false })])] : [];
  const touched = values.tags != null;
  // Starts from the product's data so tagging a scanned food doesn't drop what it declares.
  const selected = values.tags ?? fromProduct.filter((g) => TAGGABLE_GROUPS.includes(g));
  // Un-ticking everything clears the tags; "None of these" is only ever an explicit choice.
  const toggle = (g: IngredientGroup) => {
    const next = selected.includes(g) ? selected.filter((x) => x !== g) : [...selected, g];
    onChange(next.length ? next : null);
  };
  const none = touched && values.tags!.length === 0;
  return (
    <Section title="What’s in it (optional)" hint="Tag what it contains so Forge can warn you about your diets and allergies. Once you tag a food, Forge stops guessing from its name.">
      {fromProduct.length > 0 && !touched && (
        <Text variant="caption" tone="muted">
          {`From the product’s data: contains ${fromProduct.map((g) => GROUP_LABELS[g]).join(', ')}.`}
        </Text>
      )}
      <Row gap={space.sm} wrap>
        {TAGGABLE_GROUPS.map((g) => (
          <Chip key={g} label={GROUP_LABELS[g]} selected={touched && selected.includes(g)} onPress={() => toggle(g)} accessibilityLabel={`Contains ${GROUP_LABELS[g]}`} />
        ))}
        <Chip label="None of these" selected={none} onPress={() => onChange(none ? null : [])} />
      </Row>
      {touched && (
        <Row gap={space.sm} align="center">
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>
            {none ? 'Tagged as containing none of these.' : `Tagged: ${selected.map((g) => GROUP_LABELS[g]).join(', ')}.`}
          </Text>
          <Button title="Clear tags" variant="ghost" size="sm" onPress={() => onChange(null)} />
        </Row>
      )}
      {f?.ingredients ? (
        <Text variant="caption" tone="faint" numberOfLines={4}>
          {`Ingredients (from the product): ${f.ingredients}`}
        </Text>
      ) : null}
    </Section>
  );
}
