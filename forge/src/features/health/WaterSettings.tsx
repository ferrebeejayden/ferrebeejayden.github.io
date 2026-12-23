/**
 * Water goal and containers (HH-1, HH-10). The goal is the user's own target in ml or oz: there is
 * no one recommended amount, and nothing rewards drinking past it. A goal change applies from
 * today (goal history), so earlier days keep theirs. Containers drive the quick-add buttons.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { hasGoal, NO_GOAL, SUGGESTED_WATER_GOAL_ML } from '@/core/health/goals';
import { CONTAINER_ML_RANGE, containerSize, MAX_CONTAINERS, validateContainer, validateWaterGoal, WATER_GOAL_RANGE, type WaterContainer } from '@/core/health/prefs';
import { formatFluid, fromMl, toMl } from '@/core/units';
import { setWaterContainers } from '@/db/repos/health';
import { updatePreferences } from '@/db/repos/settings';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { confirm, NumberField, Sheet, TextField, toast } from '@/ui/inputs';
import { Group, ListRow } from '@/ui/layout';
import { Button, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { useHealthPrefs, useWaterContainers } from './healthPrefs';
import { Note } from './ui';

const round = (v: number, u: 'ml' | 'oz') => (u === 'ml' ? Math.round(v) : Math.round(v * 10) / 10);

/** Change the daily water goal, in the user's unit. */
export function WaterGoalSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return visible ? <GoalForm onClose={onClose} /> : null;
}

/**
 * The daily water goal is optional (core/health/goals): "No goal" saves none, and the water
 * screens then show amounts only. Without a goal the field starts from a suggestion to edit.
 */
function GoalForm({ onClose }: { onClose: () => void }) {
  const p = usePrefs();
  const u = p.unit_fluid;
  const has = hasGoal(p.water_goal_ml);
  const [amount, setAmount] = useState<number | null>(round(fromMl(has ? p.water_goal_ml : SUGGESTED_WATER_GOAL_ML, u), u));
  const ml = amount == null ? null : Math.round(toMl(amount, u));
  const err = validateWaterGoal(ml);
  const save = () => {
    if (ml == null || err) return;
    updatePreferences({ water_goal_ml: ml });
    haptic('success');
    toast(`Goal set to ${formatFluid(ml, u)} a day`);
    onClose();
  };
  const clear = () => {
    updatePreferences({ water_goal_ml: NO_GOAL });
    haptic('success');
    toast('No water goal · amounts only');
    onClose();
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Daily water goal"
      footer={
        <Row gap={space.sm}>
          {has && <Button title="No goal" variant="secondary" onPress={clear} accessibilityLabel="No water goal: show amounts only" />}
          <Button title="Save goal" style={{ flex: 1 }} disabled={!!err} onPress={save} />
        </Row>
      }
    >
      <NumberField
        label="Goal"
        plausible="waterGoalMl"
        toBase={(v) => toMl(v, u)}
        value={amount}
        onChangeValue={setAmount}
        decimals={u === 'ml' ? 0 : 1}
        suffix={u === 'ml' ? 'ml a day' : 'oz a day'}
        keyboardType={u === 'ml' ? 'number-pad' : 'decimal-pad'}
        inputMode={u === 'ml' ? 'numeric' : 'decimal'}
        error={amount != null ? err : null}
        placeholder={u === 'ml' ? '2000' : '68'}
      />
      <Text variant="caption" tone="faint">
        Between {formatFluid(WATER_GOAL_RANGE[0], u)} and {formatFluid(WATER_GOAL_RANGE[1], u)}.
      </Text>
      <Note>There’s no single right amount. Needs vary with body size, activity, heat and what you eat, and food provides water too. Choose a target that suits you. Forge doesn’t reward drinking more than it.</Note>
      <Note icon="time-outline">A new goal applies from today. Earlier days keep the goal they had.</Note>
      {!has && <Note icon="water-outline">You have no water goal now: Forge shows what you drink and nothing counts as missed. A goal is optional.</Note>}
    </Sheet>
  );
}

/** Goal and container rows for the Water screen (each opens its sheet). */
export function WaterSettingsList({ onGoal, onContainer }: { onGoal: () => void; onContainer: (c: WaterContainer | null) => void }) {
  const p = usePrefs();
  const u = p.unit_fluid;
  const list = useWaterContainers();
  const custom = useHealthPrefs().waterContainers != null;
  return (
    <View style={{ gap: space.sm }}>
      <Group>
        <ListRow
          title="Daily goal"
          subtitle={hasGoal(p.water_goal_ml) ? 'Your own target · changes apply from today' : 'Optional · set one, or keep amounts only'}
          value={hasGoal(p.water_goal_ml) ? formatFluid(p.water_goal_ml, u) : 'No goal'}
          icon="flag-outline"
          onPress={onGoal}
          accessibilityLabel={hasGoal(p.water_goal_ml) ? `Daily water goal, ${formatFluid(p.water_goal_ml, u)}. Change` : 'Daily water goal: none. Set a goal'}
        />
      </Group>
      <Group>
        {list.map((c) => (
          <ListRow key={c.id} title={c.name} value={containerSize(c.ml, u)} icon="beaker-outline" onPress={() => onContainer(c)} accessibilityLabel={`Container ${c.name}, ${containerSize(c.ml, u)}. Edit or remove`} />
        ))}
        {list.length < MAX_CONTAINERS && <ListRow title="Add a container" subtitle="A cup, glass or bottle you use often" icon="add-circle-outline" onPress={() => onContainer(null)} />}
      </Group>
      {custom && (
        <Button
          title="Reset to Glass and Bottle"
          variant="ghost"
          size="sm"
          onPress={async () => {
            if (await confirm({ title: 'Reset your containers?', message: 'The quick-add buttons go back to a glass and a bottle. Logged drinks are not changed.', confirm: 'Reset' })) setWaterContainers(null);
          }}
        />
      )}
    </View>
  );
}

/** Add, rename, resize or remove a container. Logged drinks never change. */
export function ContainerSheet({ container, visible, onClose }: { container: WaterContainer | null; visible: boolean; onClose: () => void }) {
  return visible ? <ContainerForm key={container?.id ?? 'new'} container={container} onClose={onClose} /> : null;
}

function ContainerForm({ container, onClose }: { container: WaterContainer | null; onClose: () => void }) {
  const u = usePrefs().unit_fluid;
  const list = useWaterContainers();
  const [name, setName] = useState(container?.name ?? '');
  const [size, setSize] = useState<number | null>(container ? round(fromMl(container.ml, u), u) : null);
  const ml = size == null ? null : Math.round(toMl(size, u) * 10) / 10;
  const err = validateContainer(name, ml);
  const save = () => {
    if (err || ml == null) return;
    const next: WaterContainer = { id: container?.id ?? `c${Date.now().toString(36)}`, name: name.trim(), ml };
    setWaterContainers(container ? list.map((c) => (c.id === container.id ? next : c)) : [...list, next]);
    haptic('success');
    onClose();
  };
  const remove = () => {
    if (!container) return;
    const before = list;
    setWaterContainers(list.filter((c) => c.id !== container.id));
    toast(`Removed ${container.name}`, { label: 'Undo', onPress: () => setWaterContainers(before) });
    onClose();
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title={container ? 'Edit container' : 'New container'}
      footer={
        <Row gap={space.sm}>
          {container && <Button title="Remove" variant="secondary" icon="trash-outline" onPress={remove} />}
          <Button title="Save" style={{ flex: 1 }} disabled={!!err} onPress={save} />
        </Row>
      }
    >
      <TextField label="Name" value={name} onChangeText={setName} placeholder="Bottle, Mug, Shaker…" maxLength={30} />
      <NumberField
        label="Size"
        plausible="waterMl"
        toBase={(v) => toMl(v, u)}
        value={size}
        onChangeValue={setSize}
        decimals={u === 'ml' ? 0 : 1}
        suffix={u}
        keyboardType={u === 'ml' ? 'number-pad' : 'decimal-pad'}
        inputMode={u === 'ml' ? 'numeric' : 'decimal'}
        placeholder={u === 'ml' ? '750' : '24'}
        error={size != null && name.trim() ? err : null}
      />
      <Text variant="caption" tone="faint">
        {formatFluid(CONTAINER_ML_RANGE[0], u)} to {formatFluid(CONTAINER_ML_RANGE[1], u)}. It becomes a quick-add button on the Water screen.
      </Text>
    </Sheet>
  );
}
