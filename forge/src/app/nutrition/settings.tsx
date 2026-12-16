import { useState } from 'react';
import { Linking } from 'react-native';

import { AUTO_ADJUST_MAX_HALF_WIDTH, AUTO_ADJUST_MAX_KCAL, AUTO_ADJUST_MIN_COMPLETE_DAYS } from '@/core/nutrition/checkinDecision';
import { roundKcal, STANDARD_ACTIVITY_LABELS } from '@/core/nutrition/energy';
import { formatKcal } from '@/core/nutrition/servings';
import { addMealSlot, getNutritionPrefs, moveMealSlot, removeMealSlot, renameMealSlot, updateNutritionPrefs, type MealSlot } from '@/db/repos/nutrition';
import { ActionRow, Notice } from '@/features/nutrition/components';
import { useMealSlots, useOnlineSearch, useTargetSet } from '@/features/nutrition/hooks';
import { searchServerConfigured, setFdcKey } from '@/features/nutrition/lookup';
import { nutritionNav } from '@/features/nutrition/nav';
import { currentPlan } from '@/features/nutrition/plan';
import { ReviewTargetsCard, useTargetsReview } from '@/features/nutrition/targetsUi';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { confirm, Segmented, Sheet, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const FDC_SIGNUP_URL = 'https://fdc.nal.usda.gov/api-key-signup';

function SlotEditor({ slot, isNew, onClose }: { slot: MealSlot | null; isNew: boolean; onClose: () => void }) {
  const [name, setName] = useState(slot?.name ?? '');
  const save = () => {
    try {
      if (isNew) addMealSlot(name);
      else if (slot) renameMealSlot(slot.id, name);
      haptic('light');
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.');
    }
  };
  return (
    <Stack gap={space.md}>
      <TextField label="Name" placeholder="e.g. Pre-workout" value={name} onChangeText={setName} autoFocus maxLength={40} returnKeyType="done" onSubmitEditing={save} />
      <Button title={isNew ? 'Add meal' : 'Save'} full disabled={!name.trim()} onPress={save} />
      {slot?.custom && (
        <Button
          title="Remove meal"
          variant="ghost"
          icon="trash-outline"
          onPress={async () => {
            if (!(await confirm({ title: `Remove ${slot.name}?`, message: 'Foods already logged to it stay in your diary.', confirm: 'Remove', destructive: true }))) return;
            removeMealSlot(slot.id);
            onClose();
          }}
        />
      )}
    </Stack>
  );
}

export default function NutritionSettingsScreen() {
  const { c } = useTheme();
  const slots = useMealSlots();
  const targets = useTargetSet();
  const fdc = useOnlineSearch();
  const review = useTargetsReview();
  const plan = useLive(() => currentPlan(), [], ['profile', 'goals', 'body_measurements', 'preferences']);
  const np = useLive(() => getNutritionPrefs(), [], ['preferences']);
  const [editing, setEditing] = useState<{ slot: MealSlot | null; isNew: boolean } | null>(null);
  const [keyText, setKeyText] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  const saveKey = async (value: string | null) => {
    setSavingKey(true);
    try {
      await setFdcKey(value);
      setKeyText('');
      fdc.refresh();
      toast(value ? 'API key saved on this device' : 'API key removed');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not update the key.');
    } finally {
      setSavingKey(false);
    }
  };

  return (
    <Screen back title="Nutrition settings">
      <Section title="Targets">
        {review && <ReviewTargetsCard review={review} />}
        <Group>
          <ListRow
            icon="flag-outline"
            title="Calories & macros"
            subtitle={targets.all ? `${formatKcal(targets.all.kcal)} kcal · P ${targets.all.protein} · C ${targets.all.carbs} · F ${targets.all.fat} g${targets.split ? ' · training/rest split' : ''}` : 'Not set yet'}
            onPress={nutritionNav.targets}
          />
          <ListRow
            icon="calculator-outline"
            title="Maintenance estimate"
            subtitle={
              plan
                ? plan.method === 'standard'
                  ? `Classic multiplier (approximate) · ${STANDARD_ACTIVITY_LABELS[plan.estimate.standard.level].label.toLowerCase()} · ≈ ${formatKcal(roundKcal(plan.estimate.tdee))} kcal`
                  : `Forge estimate · ≈ ${formatKcal(roundKcal(plan.estimate.tdee))} kcal (likely ${formatKcal(plan.range.low)}–${formatKcal(plan.range.high)})`
                : 'Add your sex, age, height and a weigh-in'
            }
            onPress={nutritionNav.targets}
          />
          <ListRow icon="pulse-outline" title="Weekly check-in" subtitle="Suggests changes from your logged intake and weight trend" onPress={nutritionNav.checkin} />
          <ListRow icon="stats-chart-outline" title="Insights" onPress={nutritionNav.insights} />
        </Group>
      </Section>

      <Section title="Coaching" hint="Forge never changes your targets without you, unless you turn on auto-adjust below.">
        <Card>
          <Stack gap={space.md}>
            <Stack gap={space.xs}>
              <Text variant="smallStrong">Targets view</Text>
              <Segmented
                size="sm"
                accessibilityLabel="Targets view"
                value={np.mode}
                onChange={(mode) => updateNutritionPrefs({ mode })}
                options={[
                  { value: 'simple', label: 'Simple' },
                  { value: 'advanced', label: 'Advanced' },
                ]}
              />
              <Text variant="caption" tone="muted">
                {np.mode === 'simple' ? 'Calories and protein only. Forge still sets carbs, fat and fiber for you.' : 'Every macro, formats (g/kg, %), training and rest days, weekday targets and optional limits.'}
              </Text>
            </Stack>
          </Stack>
        </Card>
        <Group>
          <SwitchRow
            icon="pulse-outline"
            label="Check-in prompts"
            hint="“Check-in ready” cards. The check-in itself stays in this menu."
            value={np.checkinPrompts}
            onChange={(v) => updateNutritionPrefs({ checkinPrompts: v })}
          />
          <SwitchRow
            icon="chatbubble-ellipses-outline"
            label="Nutrition suggestions"
            hint="Target suggestions in Coach and on Home."
            value={np.coaching}
            onChange={(v) => updateNutritionPrefs({ coaching: v })}
          />
          <SwitchRow
            icon="sync-outline"
            label="Auto-adjust after check-ins"
            hint={`Off by default. At most ${AUTO_ADJUST_MAX_KCAL} kcal a week, only once the estimate is precise (80% range within ± ${AUTO_ADJUST_MAX_HALF_WIDTH} kcal) with ${AUTO_ADJUST_MIN_COMPLETE_DAYS}+ complete days, never below your safe minimum. Each change is listed in the check-in and can be undone.`}
            value={np.autoAdjust.enabled}
            onChange={async (v) => {
              if (v && !(await confirm({ title: 'Turn on auto-adjust?', message: `After each weekly check-in Forge may move your calories by up to ${AUTO_ADJUST_MAX_KCAL} kcal when the data is clear. You’ll see every change and can undo it.`, confirm: 'Turn on' })))
                return;
              updateNutritionPrefs({ autoAdjust: { enabled: v } });
            }}
          />
        </Group>
      </Section>

      <Section title="Diary">
        <Group>
          <SwitchRow
            icon="leaf-outline"
            label="Show fiber"
            hint="Fiber beside protein, carbs and fat on the Nutrition tab and Home. Your fiber target is kept either way."
            value={np.showFiber}
            onChange={(v) => updateNutritionPrefs({ showFiber: v })}
          />
        </Group>
      </Section>

      <Section title="Meals" hint="Rename, reorder or add meals. The four standard meals can’t be removed.">
        <Group>
          {slots.map((s, i) => (
            <ActionRow
              key={s.id}
              title={s.name}
              subtitle={s.custom ? 'Custom' : undefined}
              onPress={() => setEditing({ slot: s, isNew: false })}
              accessibilityLabel={`${s.name}. Rename`}
              actions={
                <>
                  <IconButton name="chevron-up" label={`Move ${s.name} up`} disabled={i === 0} color={i === 0 ? c.textFaint : c.text} onPress={() => moveMealSlot(s.id, -1)} />
                  <IconButton name="chevron-down" label={`Move ${s.name} down`} disabled={i === slots.length - 1} color={i === slots.length - 1 ? c.textFaint : c.text} onPress={() => moveMealSlot(s.id, 1)} />
                </>
              }
            />
          ))}
          <ListRow icon="add" title="Add a meal" onPress={() => setEditing({ slot: null, isNew: true })} chevron={false} />
        </Group>
      </Section>

      <Section title="Barcode scanning">
        <Card>
          <Text variant="small">
            Barcodes are looked up on Open Food Facts, a free, community-built product database. Only the barcode number is sent. Foods you scan are saved on this device, so they work offline afterwards — always check
            scanned values against the label.
          </Text>
        </Card>
      </Section>

      <Section title="Online food search (optional)">
        <Card>
          <Stack gap={space.md}>
            <Row justify="space-between" align="flex-start">
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                USDA FoodData Central
              </Text>
              <Badge label={fdc.key ? 'Your key' : fdc.mode === 'server' ? 'Forge server' : 'Off'} tone={fdc.mode === 'none' ? 'muted' : 'success'} />
            </Row>
            <Text variant="small" tone="muted">
              Forge’s built-in food database works offline and needs no account. Online search adds USDA’s branded foods, and only runs when you tap “Search USDA” while searching.
            </Text>
            {!fdc.loading && !fdc.key && fdc.mode === 'server' && (
              <Text variant="small" tone="muted">
                This version searches through Forge’s search server: your search words go there (using your Forge sign-in, or a temporary anonymous session if the server allows one) and on to USDA. The server holds its own key; none is stored in the app. To
                skip the server, add your own key below.
              </Text>
            )}
            {!fdc.loading && fdc.mode === 'none' && <Notice tone="info">No search server is set up in this version. To search online, add your own free key from api.data.gov.</Notice>}
            {!fdc.loading && fdc.storage !== 'none' && (
              <Text variant="small" tone="muted">
                {fdc.storage === 'secure'
                  ? 'Your own key is kept in this device’s secure storage and only sent to api.nal.usda.gov.'
                  : 'Your own key is kept only in this browser on this device (not synced, never sent to Forge) and only sent to api.nal.usda.gov. Anyone using this browser profile could read it — it’s a free key you can replace at any time. Some browsers may block direct requests to USDA; if searches keep failing, use the app instead.'}
              </Text>
            )}
            {fdc.loading ? null : fdc.storage === 'none' ? (
              <Notice tone="info">This device can’t store a key (for example in a private browser window).</Notice>
            ) : fdc.key ? (
              <Row gap={space.sm}>
                <Text variant="small" tone="muted" tabular style={{ flex: 1 }}>
                  {`Key ending ••••${fdc.key.slice(-4)}`}
                </Text>
                <Button
                  title="Remove key"
                  variant="secondary"
                  size="sm"
                  loading={savingKey}
                  onPress={async () => {
                    if (
                      await confirm({
                        title: 'Remove your USDA API key?',
                        message: searchServerConfigured() ? 'Online search goes back to Forge’s search server. Foods you already added stay.' : 'Online USDA search turns off. Foods you already added stay.',
                        confirm: 'Remove',
                        destructive: true,
                      })
                    )
                      void saveKey(null);
                  }}
                />
              </Row>
            ) : (
              <Stack gap={space.sm}>
                <TextField label="API key" placeholder="Paste your key" value={keyText} onChangeText={setKeyText} secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={100} icon="key-outline" />
                <Row gap={space.sm}>
                  <Button title="Get a free key" variant="ghost" size="sm" icon="open-outline" onPress={() => void Linking.openURL(FDC_SIGNUP_URL)} />
                  <Button title="Save key" size="sm" disabled={keyText.trim().length < 10} loading={savingKey} onPress={() => void saveKey(keyText)} style={{ marginLeft: 'auto' }} />
                </Row>
              </Stack>
            )}
          </Stack>
        </Card>
      </Section>

      <Section title="About the data">
        <Card>
          <Stack gap={space.sm}>
            <Text variant="small">Food nutrition data from TempoLife (tempolife.app), CC-BY-4.0.</Text>
            <Text variant="small" tone="muted">
              The built-in foods are the tempo-food-db rows taken from USDA FoodData Central, SR Legacy (U.S. Department of Agriculture, Agricultural Research Service; public domain). Forge changed the data: a subset of
              foods, converted and rounded units, merged duplicate names, its own categories and household servings.
            </Text>
            <Row gap={space.sm} wrap>
              <Button title="CC-BY-4.0 license" variant="ghost" size="sm" icon="open-outline" onPress={() => void Linking.openURL('https://creativecommons.org/licenses/by/4.0/')} />
              <Button title="FoodData Central" variant="ghost" size="sm" icon="open-outline" onPress={() => void Linking.openURL('https://fdc.nal.usda.gov/')} />
            </Row>
            <Text variant="small" tone="muted">
              Scanned products: © Open Food Facts contributors, available under the Open Database License (ODbL).
            </Text>
            <Text variant="caption" tone="faint">
              Nutrition values are estimates and can differ from what you actually eat. Forge isn’t a medical device and doesn’t give medical advice.
            </Text>
          </Stack>
        </Card>
      </Section>

      <Sheet visible={!!editing} onClose={() => setEditing(null)} title={editing?.isNew ? 'Add a meal' : 'Rename meal'}>
        {editing && <SlotEditor slot={editing.slot} isNew={editing.isNew} onClose={() => setEditing(null)} />}
      </Sheet>
    </Screen>
  );
}
