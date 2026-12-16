/**
 * Prices the person has entered (the newest per food). Editing adds a new price, so the
 * history is kept; "Forget" removes a food's prices. Shopping-list costs are re-worked out
 * after every change. Forge never looks prices up.
 */
import { useState } from 'react';

import { formatDay } from '@/core/dates';
import { shoppingName } from '@/core/nutrition/grocery';
import { formatMoney } from '@/core/nutrition/plannerPrefs';
import { packLabel } from '@/core/nutrition/purchase';
import { getFood } from '@/db/repos/nutrition';
import { repriceGrocery } from '@/db/repos/nutrition/plans';
import { getPlannerPrefs } from '@/db/repos/nutrition/planner';
import { addPrice, deletePrice, deletePricesFor, listLatestPrices, type FoodPrice } from '@/db/repos/nutrition/prices';
import { nutritionNav } from '@/features/nutrition/nav';
import { beginPick } from '@/features/nutrition/picker';
import { PriceSheet, type PriceDraft } from '@/features/nutrition/PriceSheet';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, IconButton, Text } from '@/ui/primitives';

interface Editing {
  foodId: string | null;
  name: string;
  existing: FoodPrice | null;
}

export default function PricesScreen() {
  const prices = useLive(listLatestPrices, [], ['food_prices']);
  const currency = useLive(() => getPlannerPrefs().currency, [], ['preferences']);
  const [editing, setEditing] = useState<Editing | null>(null);
  const food = editing?.foodId ? getFood(editing.foodId) : null;

  const pick = () => {
    beginPick((p) => setEditing({ foodId: p.foodId, name: p.name, existing: null }));
    nutritionNav.search({ mode: 'pick', pickLabel: 'Add a price' });
  };

  const save = (d: PriceDraft) => {
    if (!editing) return;
    try {
      addPrice({ foodId: editing.foodId, name: editing.name, price: d.price, packQty: d.pack?.qty ?? null, packUnit: d.pack?.unit ?? null, store: d.store, currency: d.currency });
      repriceGrocery();
      haptic('success');
      setEditing(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the price.');
    }
  };

  const forget = () => {
    if (!editing?.existing) return;
    if (editing.foodId) deletePricesFor(editing.foodId);
    else deletePrice(editing.existing.id);
    repriceGrocery();
    setEditing(null);
    toast(`Forgot the price of ${shoppingName(editing.name).title}`);
  };

  return (
    <Screen back title="Prices" subtitle="Only prices you enter" right={<IconButton name="add" label="Add a price" onPress={pick} />}>
      {prices.length === 0 ? (
        <EmptyState
          icon="pricetags-outline"
          title="No prices yet"
          message="Add what you pay for foods you buy often, with the package size. Shopping lists then show what to buy in whole packs and what it costs."
          action="Add a price"
          onAction={pick}
        />
      ) : (
        <>
          <Group>
            {prices.map((p) => {
              const n = shoppingName(p.name);
              return (
                <ListRow
                  key={p.id}
                  title={n.title}
                  subtitle={[p.pack ? `per ${packLabel(p.pack)}` : 'per line', p.store, formatDay(p.recordedOn)].filter(Boolean).join(' · ')}
                  subtitleLines={1}
                  value={formatMoney(p.price, p.currency)}
                  onPress={() => setEditing({ foodId: p.foodId, name: p.name, existing: p })}
                />
              );
            })}
          </Group>
          <Button title="Add a price" icon="add" variant="secondary" onPress={pick} />
          <Text variant="caption" tone="faint">
            Changing a price keeps the old one in its history. Costs on your shopping list update straight away.
          </Text>
        </>
      )}

      <PriceSheet
        visible={!!editing}
        onClose={() => setEditing(null)}
        title={editing ? shoppingName(editing.name).title : 'Price'}
        initial={editing?.existing ? { price: editing.existing.price, pack: editing.existing.pack, store: editing.existing.store, currency: editing.existing.currency } : null}
        defaultCurrency={currency}
        servings={food?.servings ?? []}
        onSave={save}
        onForget={editing?.existing ? forget : undefined}
      />
    </Screen>
  );
}
