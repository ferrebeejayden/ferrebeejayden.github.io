import { useState } from 'react';

import { formatDuration } from '@/core/dates';
import { fromKg, STANDARD_PLATES_KG, STANDARD_PLATES_LB, toKg, trimNumber } from '@/core/units';
import { updatePreferences } from '@/db/repos/settings';
import { usePrefs } from '@/hooks/usePrefs';
import { NumberField, Segmented, Stepper, SwitchRow } from '@/ui/inputs';
import { Group, Screen, Section } from '@/ui/layout';
import { Chip, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const EXTRA_PLATES_LB = [100, 55, 1.25, 0.5];
const EXTRA_PLATES_KG = [50, 0.5, 0.25];

export default function TrainingSettings() {
  const p = usePrefs();
  const u = p.unit_weight;
  const all = [...(u === 'kg' ? [...STANDARD_PLATES_KG, ...EXTRA_PLATES_KG] : [...STANDARD_PLATES_LB, ...EXTRA_PLATES_LB])].sort((a, b) => b - a);
  const plates = p.plates.length ? p.plates : u === 'kg' ? STANDARD_PLATES_KG : STANDARD_PLATES_LB;
  const [bar, setBar] = useState<number | null>(Number(trimNumber(fromKg(p.bar_weight_kg, u), 2)));

  return (
    <Screen back title="Training">
      <Section title="Rest timer">
        <Segmented
          options={[
            { value: 'smart', label: 'Smart rest' },
            { value: 'fixed', label: 'Fixed' },
          ]}
          value={p.rest_strategy}
          onChange={(v) => updatePreferences({ rest_strategy: v })}
        />
        <Text variant="caption" tone="faint">
          {p.rest_strategy === 'smart'
            ? 'Smart rest suggests longer rests for heavy compound sets and shorter rests for isolation, warm-ups and supersets. You can always adjust or skip.'
            : 'Every set uses your default rest unless the exercise has its own rest time.'}
        </Text>
        <Stepper label="Default rest" value={p.default_rest_sec} step={15} min={15} max={600} format={(v) => formatDuration(v)} onChange={(v) => updatePreferences({ default_rest_sec: v })} />
        <Stepper label="Warm-up rest" value={p.warmup_rest_sec} step={15} min={0} max={300} format={(v) => formatDuration(v)} onChange={(v) => updatePreferences({ warmup_rest_sec: v })} />
        <Group>
          <SwitchRow label="Start timer when a set is ticked" value={p.auto_rest_timer} onChange={(v) => updatePreferences({ auto_rest_timer: v })} />
          <SwitchRow label="Count up after rest ends" hint="Shows how long you've been resting past the target." value={p.timer_count_up} onChange={(v) => updatePreferences({ timer_count_up: v })} />
          <SwitchRow label="Keep screen awake during workouts" value={p.keep_awake} onChange={(v) => updatePreferences({ keep_awake: v })} />
        </Group>
      </Section>

      <Section title="Barbell & plates" hint="Used by the plate calculator and warm-up generator.">
        <NumberField
          label={`Bar weight (${u})`}
          value={bar}
          onChangeValue={setBar}
          onBlur={() => bar != null && bar >= 0 && updatePreferences({ bar_weight_kg: toKg(bar, u) })}
        />
        <Text variant="smallStrong">Plates available (per side)</Text>
        <Row gap={space.xs} wrap>
          {all.map((pl) => {
            const on = plates.includes(pl);
            return (
              <Chip
                key={pl}
                label={`${trimNumber(pl, 2)} ${u}`}
                selected={on}
                onPress={() => {
                  const next = on ? plates.filter((x) => x !== pl) : [...plates, pl];
                  if (next.length) updatePreferences({ plates: next.sort((a, b) => b - a) });
                }}
              />
            );
          })}
        </Row>
      </Section>

      <Section title="Progression">
        <Text variant="small" tone="muted">
          Suggestions appear as targets inside the workout. Weight is never increased automatically — you decide each set. Change the method per exercise from the exercise menu or in a template.
        </Text>
      </Section>
    </Screen>
  );
}
