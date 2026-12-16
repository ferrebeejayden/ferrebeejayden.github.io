/**
 * Pantry: what the person already has at home. Shopping lists built from a plan take linked
 * items off what to buy. Amounts convert to grams only with a food-specific conversion.
 */
import { useState } from 'react';

import { grocerySection, GROCERY_SECTIONS, shoppingName } from '@/core/nutrition/grocery';
import { PACK_UNITS, toGrams, type PackUnit } from '@/core/nutrition/purchase';
import { formatGrams } from '@/core/nutrition/servings';
import { getFood } from '@/db/repos/nutrition';
import { addPantryItem, listPantry, removePantryItem, restorePantryItem, updatePantryItem, type PantryItem } from '@/db/repos/nutrition/pantry';
import { nutritionNav } from '@/features/nutrition/nav';
import { beginPick } from '@/features/nutrition/picker';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { NumberField, Sheet, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Button, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

interface Draft {
  id: string | null;
  foodId: string | null;
  name: string;
  quantity: number | null;
  unit: PackUnit;
}

const amountLabel = (i: PantryItem) => (i.quantity == null ? '' : `${Number(i.quantity.toFixed(2))} ${i.unit ?? ''}`.trim());

export default function PantryScreen() {
  const items = useLive(listPantry, [], ['pantry_items', 'foods']);
  const [draft, setDraft] = useState<Draft | null>(null);
  const food = draft?.foodId ? getFood(draft.foodId) : null;
  const conv = draft && draft.quantity != null && food ? toGrams(draft.quantity, draft.unit, food.servings) : null;

  const grouped = GROCERY_SECTIONS.map((s) => ({
    s,
    list: items.filter((i) => grocerySection(i.foodId ? getFood(i.foodId, { includeDeleted: true })?.category : null) === s),
  })).filter((g) => g.list.length);

  const pick = () => {
    beginPick((p) => {
      const unit: PackUnit = (PACK_UNITS as readonly string[]).includes(p.unit) ? (p.unit as PackUnit) : 'g';
      setDraft({ id: null, foodId: p.foodId, name: p.name, quantity: unit === 'g' ? Math.round(p.grams) : p.quantity, unit });
    });
    nutritionNav.search({ mode: 'pick', pickLabel: 'Add to pantry' });
  };

  const save = () => {
    if (!draft) return;
    try {
      const input = { foodId: draft.foodId, name: draft.name, quantity: draft.quantity, unit: draft.quantity != null ? draft.unit : null };
      if (draft.id) updatePantryItem(draft.id, input);
      else addPantryItem(input);
      haptic('success');
      setDraft(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save that item.');
    }
  };

  const remove = (i: { id: string; name: string }) => {
    removePantryItem(i.id);
    setDraft(null);
    toast(`Removed ${shoppingName(i.name).title}`, { label: 'Undo', onPress: () => restorePantryItem(i.id) });
  };

  const row = (i: PantryItem) => {
    const n = shoppingName(i.name);
    const note = i.foodId ? (i.grams == null && i.quantity != null ? 'Can’t convert to grams, so it’s not taken off lists' : n.detail) : 'Not linked to a food';
    return (
      <ListRow
        key={i.id}
        title={n.title}
        subtitle={note || undefined}
        subtitleLines={1}
        value={amountLabel(i) || '—'}
        onPress={() => setDraft({ id: i.id, foodId: i.foodId, name: i.name, quantity: i.quantity, unit: (PACK_UNITS as readonly string[]).includes(i.unit ?? '') ? (i.unit as PackUnit) : 'g' })}
      />
    );
  };

  return (
    <Screen back title="Pantry" subtitle="What you have at home" right={<IconButton name="add" label="Add to pantry" onPress={pick} />}>
      {items.length === 0 ? (
        <EmptyState
          icon="file-tray-stacked-outline"
          title="Nothing in your pantry yet"
          message="Add what you already have, like rice, oats or olive oil. Shopping lists built from a plan take it off what to buy."
          action="Add a food"
          onAction={pick}
          secondary="Add by name"
          onSecondary={() => setDraft({ id: null, foodId: null, name: '', quantity: null, unit: 'g' })}
        />
      ) : (
        <>
          {grouped.length === 1 ? (
            <Group>{grouped[0].list.map(row)}</Group>
          ) : (
            grouped.map(({ s, list }) => (
              <Section key={s} title={s}>
                <Group>{list.map(row)}</Group>
              </Section>
            ))
          )}
          <Row gap={space.sm}>
            <Button title="Add a food" icon="search" variant="secondary" style={{ flex: 1 }} onPress={pick} />
            <Button title="Add by name" variant="ghost" onPress={() => setDraft({ id: null, foodId: null, name: '', quantity: null, unit: 'g' })} />
          </Row>
          <Text variant="caption" tone="faint">
            Only items linked to a food, with an amount Forge can convert to grams, are taken off shopping lists. Using up items after you cook a planned day is optional and asks first.
          </Text>
        </>
      )}

      <Sheet
        visible={!!draft}
        onClose={() => setDraft(null)}
        title={draft?.id ? 'Edit pantry item' : 'Add to pantry'}
        footer={
          <Row gap={space.sm}>
            {draft?.id && <Button title="Remove" variant="ghost" onPress={() => draft.id && remove({ id: draft.id, name: draft.name })} />}
            <Button title="Save" style={{ flex: 1 }} disabled={!draft?.name.trim()} onPress={save} />
          </Row>
        }
      >
        {draft && (
          <Stack gap={space.md}>
            {draft.foodId ? (
              <Stack gap={2}>
                <Text variant="bodyStrong">{shoppingName(draft.name).title}</Text>
                <Text variant="caption" tone="muted" numberOfLines={2}>
                  {draft.name}
                </Text>
              </Stack>
            ) : (
              <TextField label="Item" placeholder="e.g. Basmati rice" value={draft.name} onChangeText={(t) => setDraft({ ...draft, name: t })} maxLength={120} autoFocus />
            )}
            <NumberField label="Amount (optional)" placeholder="e.g. 500" value={draft.quantity} onChangeValue={(v) => setDraft({ ...draft, quantity: v })} decimals={3} />
            <Row gap={space.xs} wrap>
              {PACK_UNITS.map((u) => (
                <Chip key={u} label={u} selected={draft.unit === u} onPress={() => setDraft({ ...draft, unit: u })} accessibilityLabel={`Unit ${u}`} />
              ))}
            </Row>
            {draft.foodId && draft.quantity != null && (
              <Text variant="small" tone="muted">
                {conv
                  ? conv.via === 'mass'
                    ? `Taken off shopping lists for this food.`
                    : `= ${formatGrams(conv.grams)} using “${conv.serving?.label ?? 'its serving'}”. Taken off shopping lists.`
                  : `Forge has no ${draft.unit} conversion for this food, so it won’t be taken off lists. Use g or kg.`}
              </Text>
            )}
            {!draft.foodId && (
              <Text variant="caption" tone="faint">
                Items typed by name are kept as a reminder but aren’t matched to shopping lists. Pick a food to link it.
              </Text>
            )}
          </Stack>
        )}
      </Sheet>
    </Screen>
  );
}
