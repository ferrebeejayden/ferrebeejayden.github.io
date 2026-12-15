/**
 * "Where do you train this workout?" (1.5.1): one workout of the plan can be trained somewhere
 * else, e.g. Saturday at home with dumbbells and the rest at the gym. The choices are the plan's
 * own place, the user's saved gyms (with what each lacks) and the builder's place categories.
 */
import { sameDayEquipment, type DayEquipment } from '@/core/training/dayEquipment';
import type { PlanEquipment } from '@/core/training/planTypes';
import { gymMissingKeys, listGyms } from '@/db/repos/gyms';
import { useLive } from '@/hooks/useLive';
import { OptionList, Sheet } from '@/ui/inputs';
import { Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { dayEquipmentOptions } from '../equipment';
import type { PlanSlot } from './slots';

export function DayEquipmentSheet({
  slot,
  current,
  planPlace,
  days,
  onPick,
  onClose,
}: {
  slot: PlanSlot | null;
  current: DayEquipment | null;
  planPlace: PlanEquipment;
  /** Where the workout falls in the week ("Sat"). */
  days?: string;
  onPick: (eq: DayEquipment | null) => void;
  onClose: () => void;
}) {
  const gyms = useLive(() => listGyms().map((g) => ({ id: g.id, name: g.name, missing: gymMissingKeys(g.id) })), [], ['gyms']);
  const options = dayEquipmentOptions(gyms, planPlace);
  const value = options.find((o) => sameDayEquipment(o.eq, current))?.value ?? (current?.gymId ? `gym:${current.gymId}` : current ? `place:${current.place}` : 'plan');
  return (
    <Sheet visible={!!slot} onClose={onClose} title={slot ? `Where do you train ${slot.name}?` : ''}>
      {slot && (
        <Stack gap={space.md}>
          <Text variant="small" tone="muted">
            {slot.days.length > 1 ? `Applies to every day ${slot.name} is on${days ? ` (${days})` : ''}. ` : days ? `${days}. ` : ''}Its exercises are chosen again for the equipment there; the other workouts stay as they
            are.
          </Text>
          <OptionList
            options={options.map((o) => ({ value: o.value, label: o.label, hint: o.hint, icon: o.icon }))}
            value={value}
            onChange={(v) => {
              const o = options.find((x) => x.value === v);
              if (o) onPick(o.eq);
              onClose();
            }}
          />
        </Stack>
      )}
    </Sheet>
  );
}
