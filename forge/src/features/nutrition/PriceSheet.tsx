/**
 * Enter a price the person paid (or sees on the shelf): price, optional package size, store
 * and currency. Used by the shopping list and the Prices screen. Forge never looks prices up.
 */
import { useEffect, useState } from 'react';

import { COMMON_CURRENCIES, currencySymbol, formatMoney } from '@/core/nutrition/plannerPrefs';
import { packLabel, packsNeeded, PACK_UNITS, type PackSize, type PackUnit } from '@/core/nutrition/purchase';
import { formatGrams, type Serving } from '@/core/nutrition/servings';
import { NumberField, Sheet, TextField } from '@/ui/inputs';
import { Button, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export interface PriceDraft {
  price: number;
  pack: PackSize | null;
  store: string | null;
  currency: string | null;
}

export function PriceSheet({
  visible,
  onClose,
  title,
  initial,
  defaultCurrency,
  needGrams,
  servings = [],
  onSave,
  onForget,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  initial: Partial<PriceDraft> | null;
  defaultCurrency: string | null;
  /** Grams the list needs, to preview what to buy. */
  needGrams?: number | null;
  servings?: readonly Serving[];
  onSave: (d: PriceDraft) => void;
  onForget?: () => void;
}) {
  const [price, setPrice] = useState<number | null>(null);
  const [packQty, setPackQty] = useState<number | null>(null);
  const [packUnit, setPackUnit] = useState<PackUnit>('g');
  const [store, setStore] = useState('');
  const [currency, setCurrency] = useState<string | null>(null);
  const [moreCur, setMoreCur] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setPrice(initial?.price ?? null);
    setPackQty(initial?.pack?.qty ?? null);
    setPackUnit(initial?.pack?.unit ?? 'g');
    setStore(initial?.store ?? '');
    setCurrency(initial?.currency ?? defaultCurrency ?? null);
    setMoreCur(false);
    // Reset only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const pack: PackSize | null = packQty != null && packQty > 0 ? { qty: packQty, unit: packUnit } : null;
  const need = needGrams != null && needGrams > 0 ? needGrams : null;
  const packs = pack && need ? packsNeeded(need, pack, servings) : null;
  const sym = currencySymbol(currency);
  const currencies = [...new Set([currency, defaultCurrency, ...COMMON_CURRENCIES].filter((x): x is string => !!x))];
  const valid = price != null && price >= 0;

  let preview: string | null = null;
  if (valid && pack && need) {
    preview = packs ? `Buy ${packs.packs} × ${packLabel(pack)} = ${formatMoney(packs.packs * price!, currency)}` : `Forge can’t convert ${pack.unit} to grams for this food, so the line won’t be costed. Use g, kg or pcs.`;
  } else if (valid && !pack) {
    preview = `${formatMoney(price!, currency)} for the whole line${need ? ` (${formatGrams(need)})` : ''}. Add a package size to price it per pack.`;
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title}
      footer={
        <Row gap={space.sm}>
          {onForget && <Button title="Forget price" variant="ghost" onPress={onForget} />}
          <Button title="Save price" style={{ flex: 1 }} disabled={!valid} onPress={() => valid && onSave({ price: price!, pack, store: store.trim() || null, currency })} />
        </Row>
      }
    >
      <Stack gap={space.md}>
        <Row gap={space.sm} align="flex-end">
          <NumberField label="Price" placeholder="e.g. 3.49" value={price} onChangeValue={setPrice} suffix={sym || undefined} containerStyle={{ flex: 1 }} autoFocus />
          <NumberField label="Package size (optional)" placeholder="e.g. 500" value={packQty} onChangeValue={setPackQty} decimals={3} containerStyle={{ flex: 1 }} />
        </Row>
        <Row gap={space.xs} wrap>
          {PACK_UNITS.map((u) => (
            <Chip key={u} label={u} selected={packUnit === u} onPress={() => setPackUnit(u)} accessibilityLabel={`Package unit ${u}`} />
          ))}
        </Row>
        {preview && (
          <Text variant="small" tone="muted">
            {preview}
          </Text>
        )}
        <TextField label="Store (optional)" placeholder="e.g. Corner market" value={store} onChangeText={setStore} maxLength={60} />
        <Stack gap={space.xs}>
          <Text variant="smallStrong" tone="muted">
            Currency
          </Text>
          <Row gap={space.xs} wrap>
            {(moreCur ? currencies : currencies.slice(0, 4)).map((cur) => (
              <Chip key={cur} label={cur} selected={currency === cur} onPress={() => setCurrency(cur)} />
            ))}
            {!moreCur && currencies.length > 4 && <Chip label="More" icon="chevron-down" onPress={() => setMoreCur(true)} />}
          </Row>
        </Stack>
        <Text variant="caption" tone="faint">
          Remembered for this food and used for every shopping list until you change it.
        </Text>
      </Stack>
    </Sheet>
  );
}
