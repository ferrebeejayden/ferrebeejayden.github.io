/**
 * Read-only preview of a saved workout: muscles, exercise list with set targets, estimated
 * duration, and Start / Edit. Shared by Home, the Training tab and training plans.
 */
import { router } from 'expo-router';
import { View } from 'react-native';

import { durationLabel } from '@/core/training/templateStats';
import { getTemplate, statsForTemplate } from '@/db/repos/templates';
import { setSummary } from '@/features/templates/helpers';
import { startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { MetaRow, MuscleChip } from '@/ui/components';
import { Sheet } from '@/ui/inputs';
import { Button, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const TABLES = ['workout_templates', 'template_exercises', 'template_sets'];

export function WorkoutPreviewSheet({ templateId, visible, onClose, onStart }: { templateId: string | null; visible: boolean; onClose: () => void; onStart?: () => void }) {
  const { c } = useTheme();
  const t = useLive(() => (templateId ? getTemplate(templateId) : null), [templateId], TABLES);
  const stats = t ? statsForTemplate(t) : null;
  return (
    <Sheet
      visible={visible && !!t}
      onClose={onClose}
      title={t?.name ?? 'Workout'}
      footer={
        t && (
          <Row gap={space.sm}>
            <Button
              title="Start"
              icon="play"
              style={{ flex: 1.4 }}
              disabled={!t.exercises.length}
              onPress={() => {
                onClose();
                if (onStart) onStart();
                else startTemplateFlow(t.id);
              }}
            />
            <Button
              title="Edit"
              variant="secondary"
              icon="create-outline"
              style={{ flex: 1 }}
              onPress={() => {
                onClose();
                router.push({ pathname: '/templates/[id]', params: { id: t.id } });
              }}
            />
          </Row>
        )
      }
    >
      {t && stats && (
        <>
          <MetaRow
            items={[
              { icon: 'barbell-outline', label: `${stats.exercises} exercise${stats.exercises === 1 ? '' : 's'}` },
              { icon: 'layers-outline', label: `${stats.workingSets} working set${stats.workingSets === 1 ? '' : 's'}` },
              stats.minutes > 0 && { icon: 'time-outline', label: `≈ ${durationLabel(stats.minutes)}` },
            ]}
          />
          {stats.groups.length > 0 && (
            <Row gap={6} wrap>
              {stats.groups.map((g) => (
                <MuscleChip key={g.group} group={g.group} sets={g.sets} />
              ))}
            </Row>
          )}
          <View style={{ gap: 2 }}>
            {t.exercises.map((e, i) => (
              <View key={e.id} style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.sm, borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
                <Text variant="smallStrong" tone="faint" tabular style={{ width: 20 }}>
                  {i + 1}
                </Text>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong">{e.name}</Text>
                  <Text variant="small" tone="muted">
                    {setSummary(e)}
                  </Text>
                </View>
              </View>
            ))}
            {!t.exercises.length && (
              <Text tone="muted" variant="small">
                No exercises yet. Edit the workout to add some.
              </Text>
            )}
          </View>
        </>
      )}
    </Sheet>
  );
}
