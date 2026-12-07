/**
 * "Create variation": copies a saved workout into the next A/B variation. The original joins
 * the variation group (labelled A, and renamed "Push A", if it had no label yet); nothing else
 * about it changes, and workout history is never touched.
 */
import { withNewIds } from '@/core/training/builder';
import { buildVariation, type VariationMode } from '@/core/training/builderVariants';
import type { EquipmentFocus } from '@/core/training/slots';
import { getExercises } from '@/db/repos/exercises';
import { getTemplate, listVariants, saveTemplate, setVariantInfo } from '@/db/repos/templates';

import { equipmentLookup, slotOfExercise } from './data';

export interface CreatedVariation {
  id: string;
  label: string;
  name: string;
  originalLabel: string;
  originalName: string;
  swapped: number;
}

export function createVariation(templateId: string, opts: { mode: VariationMode; focus?: EquipmentFocus }): CreatedVariation | null {
  const t = getTemplate(templateId);
  if (!t) return null;
  const siblings = t.variantGroup ? listVariants(t.variantGroup) : [];
  const equipmentOf = equipmentLookup();
  const r = buildVariation(t, {
    mode: opts.mode,
    focus: opts.focus,
    usedLabels: siblings.map((s) => s.variant_label),
    equipmentOf,
    slotOf: slotOfExercise,
    nameOf: (id) => getExercises([id]).get(id)?.name ?? null,
    unilateralOf: (id) => getExercises([id]).get(id)?.unilateral,
  });
  if (!t.variantGroup || !t.variantLabel) setVariantInfo(t.id, { group: r.group, label: r.originalLabel, name: t.variantLabel ? undefined : r.originalName });
  const id = saveTemplate({
    name: r.name,
    folderId: t.folderId,
    notes: t.notes,
    warmupNotes: t.warmupNotes,
    color: t.color,
    favorite: false,
    defaults: t.defaults ?? {},
    sourceId: t.sourceId ?? null,
    variantGroup: r.group,
    variantLabel: r.label,
    exercises: r.exercises,
  });
  return { id, label: r.label, name: r.name, originalLabel: r.originalLabel, originalName: t.variantLabel ? t.name : r.originalName, swapped: r.swapped.length };
}

/**
 * Copies a saved workout as a new, independent workout ("Push (copy)"). Every exercise and set
 * gets a new id; the copy is not part of the original's variation group.
 */
export function duplicateWorkout(templateId: string): string | null {
  const t = getTemplate(templateId);
  if (!t) return null;
  return saveTemplate({
    name: `${t.name} (copy)`,
    folderId: t.folderId,
    notes: t.notes,
    warmupNotes: t.warmupNotes,
    color: t.color,
    favorite: false,
    defaults: t.defaults ?? {},
    sourceId: t.sourceId ?? null,
    variantGroup: null,
    variantLabel: null,
    exercises: withNewIds(t.exercises),
  });
}
