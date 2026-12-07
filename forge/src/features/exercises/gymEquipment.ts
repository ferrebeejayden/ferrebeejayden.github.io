/** Equipment available at a gym, for the library's "My gym" filter. */
import { EQUIPMENT, type EquipmentType } from '@/core/types';
import { equipmentUsedAtGym } from '@/db/repos/analytics';
import { listEquipment } from '@/db/repos/gyms';

const KNOWN = new Set<string>(EQUIPMENT);

/**
 * What you can use at a gym: equipment added to it, equipment you've logged there, and
 * bodyweight (always). Unknown equipment kinds are ignored.
 */
export function gymEquipment(gymId: string): EquipmentType[] {
  const kinds = listEquipment(gymId)
    .map((e) => e.kind)
    .filter((k): k is EquipmentType => KNOWN.has(k));
  return [...new Set<EquipmentType>([...kinds, ...equipmentUsedAtGym(gymId), 'bodyweight'])];
}
