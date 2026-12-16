import { router, useLocalSearchParams } from 'expo-router';

import { deleteFood, getFood, restoreFood, saveFood } from '@/db/repos/nutrition';
import { blankFoodValues, FoodForm, valuesFromFood } from '@/features/nutrition/FoodForm';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { haptic } from '@/services/haptics';
import { confirm, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { IconButton } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

export default function CustomFoodScreen() {
  const { c } = useTheme();
  const p = useLocalSearchParams<{ id?: string; copyFrom?: string; barcode?: string; name?: string; date?: string; meal?: string; mode?: string; pickLabel?: string }>();
  const id = param(p.id);
  const existing = id ? getFood(id) : null;
  const source = param(p.copyFrom) ? getFood(param(p.copyFrom)!) : null;
  const editing = !!existing && !existing.isReference && existing.source !== 'usda' && existing.source !== 'recipe';

  const initial = editing
    ? valuesFromFood(existing!)
    : source
      ? { ...valuesFromFood(source), barcode: param(p.barcode) ?? '' }
      : blankFoodValues({ name: param(p.name) ?? '', barcode: param(p.barcode) ?? '' });

  const ctx = { date: param(p.date), meal: param(p.meal), mode: param(p.mode) === 'pick' ? ('pick' as const) : undefined, pickLabel: param(p.pickLabel) };

  return (
    <Screen
      close
      title={editing ? 'Edit food' : 'Create food'}
      subtitle={editing ? 'Changes apply to future logs only.' : undefined}
      largeTitle={false}
      right={
        editing ? (
          <IconButton
            name="trash-outline"
            label="Delete food"
            color={c.danger}
            onPress={async () => {
              if (!(await confirm({ title: `Delete ${existing!.name}?`, message: 'It disappears from search. Days you already logged keep their values.', confirm: 'Delete', destructive: true }))) return;
              const fid = existing!.id;
              deleteFood(fid);
              toast(`${existing!.name} deleted`, { label: 'Undo', onPress: () => restoreFood(fid) });
              router.back();
            }}
          />
        ) : undefined
      }
    >
      <FoodForm
        initial={initial}
        submitLabel={editing ? 'Save changes' : 'Save food'}
        note={editing ? 'Entries you already logged keep the values they were logged with.' : undefined}
        onSubmit={(input) => {
          try {
            if (editing) {
              saveFood({ ...input, id: existing!.id, source: existing!.source === 'off' || existing!.source === 'fdc' ? existing!.source : 'custom', sourceRef: existing!.sourceRef });
              haptic('success');
              toast('Food updated');
              router.back();
              return;
            }
            const fid = saveFood({ ...input, source: 'custom' });
            haptic('success');
            nutritionNav.replaceFood(fid, ctx);
          } catch (e) {
            toast(e instanceof Error ? e.message : 'Could not save the food.');
          }
        }}
      />
    </Screen>
  );
}
