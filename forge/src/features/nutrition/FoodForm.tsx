/**
 * Create/edit a food from a nutrition label: values per serving or per 100 g, a default
 * serving, extra household servings. Used by the custom-food screen and the barcode
 * confirm step. Stores everything per 100 g.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { cleanBarcode, isValidGtin, type ParsedProduct } from '@/core/nutrition/foodApis';
import { checkFoodValues, kcalFromMacros, NUTRIENT_KEYS, perServingToPer100, scaleNutrients, type Serving } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS, type Nutrients } from '@/core/types';
import type { Food, FoodInput } from '@/db/repos/nutrition';
import { NumberField, Segmented, TextField } from '@/ui/inputs';
import { Section } from '@/ui/layout';
import { Button, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { Notice } from './components';

type NutrientValues = Record<keyof Nutrients, number | null>;

export interface FoodFormValues {
  name: string;
  brand: string;
  barcode: string;
  basis: 'serving' | '100g';
  servingLabel: string;
  servingGrams: number | null;
  nutrients: NutrientValues;
  extraServings: { label: string; grams: number | null }[];
}

const emptyValues = (): NutrientValues => Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, null])) as NutrientValues;
const toValues = (n: Nutrients): NutrientValues => Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, Math.round(n[k] * 10) / 10])) as NutrientValues;

export function blankFoodValues(over: Partial<FoodFormValues> = {}): FoodFormValues {
  return { name: '', brand: '', barcode: '', basis: 'serving', servingLabel: '1 serving', servingGrams: null, nutrients: emptyValues(), extraServings: [], ...over };
}

/** Form values from a stored food: per default serving when it has one, else per 100 g. */
export function valuesFromFood(f: Food): FoodFormValues {
  const def = f.servings.find((s) => s.default) ?? (f.source === 'usda' ? undefined : f.servings[0]);
  const rest = f.servings.filter((s) => s !== def).map((s) => ({ label: s.label, grams: s.grams }));
  if (def) return { name: f.name, brand: f.brand ?? '', barcode: f.barcode ?? '', basis: 'serving', servingLabel: def.label, servingGrams: def.grams, nutrients: toValues(scaleNutrients(f.per100, def.grams)), extraServings: rest };
  return { name: f.name, brand: f.brand ?? '', barcode: f.barcode ?? '', basis: '100g', servingLabel: '', servingGrams: null, nutrients: toValues(f.per100), extraServings: rest };
}

/** Form values from an Open Food Facts product (per 100 g as published; missing values left blank). */
export function valuesFromProduct(p: ParsedProduct): FoodFormValues {
  const n = toValues(p.per100);
  for (const k of p.missing) n[k] = null;
  return { name: p.name, brand: p.brand ?? '', barcode: p.barcode, basis: '100g', servingLabel: p.serving?.label ?? '', servingGrams: p.serving?.grams ?? null, nutrients: n, extraServings: [] };
}

const servingLabel = (s: string) => {
  const t = s.trim();
  if (!t) return '1 serving';
  return /^\d/.test(t) ? t : `1 ${t}`;
};

export interface FoodFormResult {
  input: Omit<FoodInput, 'id' | 'source' | 'sourceRef'> | null;
  errors: string[];
  warnings: string[];
  derivedKcal: number | null;
}

export function evaluateFoodForm(v: FoodFormValues): FoodFormResult {
  const errors: string[] = [];
  if (!v.name.trim()) errors.push('Give the food a name.');
  const raw: Nutrients = { ...EMPTY_NUTRIENTS };
  for (const k of NUTRIENT_KEYS) raw[k] = v.nutrients[k] ?? 0;
  const derivedKcal = v.nutrients.kcal == null && (raw.protein || raw.carbs || raw.fat) ? Math.round(kcalFromMacros(raw.protein, raw.carbs, raw.fat)) : null;
  if (derivedKcal != null) raw.kcal = derivedKcal;
  if (v.nutrients.kcal == null && derivedKcal == null) errors.push('Enter calories (or protein, carbs and fat).');
  const g = v.servingGrams;
  if (v.basis === 'serving' && !(g != null && g > 0)) errors.push('Enter the serving size in grams (or ml) — it’s on the label next to the serving.');
  const per100 = v.basis === 'serving' ? (g && g > 0 ? perServingToPer100(raw, g) : raw) : raw;
  const check = checkFoodValues(per100);
  errors.push(...check.errors);
  const code = cleanBarcode(v.barcode);
  const warnings = [...check.warnings];
  if (code && !isValidGtin(code)) warnings.push('The barcode doesn’t look like a standard EAN/UPC code.');
  const servings: Serving[] = [];
  if (g != null && g > 0) servings.push({ label: servingLabel(v.servingLabel), grams: g, default: true });
  for (const s of v.extraServings) if (s.label.trim() && s.grams != null && s.grams > 0) servings.push({ label: servingLabel(s.label), grams: s.grams });
  return { input: errors.length ? null : { name: v.name.trim(), brand: v.brand.trim() || null, barcode: code || null, servings, per100 }, errors, warnings, derivedKcal };
}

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
  const per = v.basis === 'serving' ? 'per serving' : 'per 100 g';

  return (
    <Stack gap={space.md}>
      <Section title="Food">
        <TextField label="Name" placeholder="e.g. Protein bar, chocolate" value={v.name} onChangeText={(name) => set({ name })} autoFocus={!initial.name} maxLength={120} error={tried && !v.name.trim() ? 'Required' : null} />
        <TextField label="Brand (optional)" value={v.brand} onChangeText={(brand) => set({ brand })} maxLength={80} />
        <TextField label="Barcode (optional)" value={v.barcode} onChangeText={(barcode) => set({ barcode: barcode.replace(/[^0-9]/g, '') })} keyboardType="number-pad" maxLength={14} icon="barcode-outline" />
      </Section>

      <Section title="Nutrition facts" hint="Copy the values from the label.">
        <Segmented
          options={[
            { value: 'serving', label: 'Per serving' },
            { value: '100g', label: 'Per 100 g' },
          ]}
          value={v.basis}
          onChange={(basis) => set({ basis })}
        />
        <Row gap={space.sm} align="flex-start">
          <TextField label={v.basis === 'serving' ? 'Serving' : 'Serving (optional)'} placeholder="1 bar" value={v.servingLabel} onChangeText={(servingLabel) => set({ servingLabel })} containerStyle={{ flex: 3 }} maxLength={40} />
          <NumberField label="Size" value={v.servingGrams} onChangeValue={(servingGrams) => set({ servingGrams })} suffix="g" containerStyle={{ flex: 2 }} decimals={1} error={tried && v.basis === 'serving' && !(v.servingGrams && v.servingGrams > 0) ? 'Required' : null} />
        </Row>
        <NumberField label={`Calories ${per}`} value={v.nutrients.kcal} onChangeValue={(x) => setN('kcal', x)} suffix="kcal" decimals={0} hint={r.derivedKcal != null ? `Will be calculated from macros: ≈ ${r.derivedKcal} kcal` : undefined} />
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
            <TextField label={i === 0 ? 'Serving' : undefined} placeholder="1 slice" value={s.label} onChangeText={(label) => set({ extraServings: v.extraServings.map((x, j) => (j === i ? { ...x, label } : x)) })} containerStyle={{ flex: 3 }} maxLength={40} />
            <NumberField label={i === 0 ? 'Grams' : undefined} value={s.grams} onChangeValue={(grams) => set({ extraServings: v.extraServings.map((x, j) => (j === i ? { ...x, grams } : x)) })} suffix="g" containerStyle={{ flex: 2 }} decimals={1} />
            <View style={{ paddingBottom: 2 }}>
              <IconButton name="close-circle-outline" label={`Remove serving ${s.label || i + 1}`} color={c.textMuted} onPress={() => set({ extraServings: v.extraServings.filter((_, j) => j !== i) })} />
            </View>
          </Row>
        ))}
        <Button title="Add serving" icon="add" variant="secondary" size="sm" onPress={() => set({ extraServings: [...v.extraServings, { label: '', grams: null }] })} style={{ alignSelf: 'flex-start' }} />
      </Section>

      {tried && r.errors.map((e) => <Notice key={e} tone="danger">{e}</Notice>)}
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
