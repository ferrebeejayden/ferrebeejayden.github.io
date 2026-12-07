/** Exercises of a logged workout: muscle group, machine settings, every set and its records. */
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { PR_LABELS } from '@/core/training/prs';
import { muscleGroupOf } from '@/core/training/templateStats';
import type { MuscleId } from '@/core/types';
import type { WeightUnit } from '@/core/units';
import { settingLabel } from '@/db/repos/gyms';
import type { SessionDetail } from '@/db/repos/sessions';
import { Badge, Icon, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { effortText, setLabel, setText } from '../historyModel';

export function SessionExercises({ detail, unit, primary }: { detail: SessionDetail; unit: WeightUnit; primary: Map<string, readonly MuscleId[]> }) {
  const { c } = useTheme();
  const prBySet = new Map<string, string[]>();
  for (const p of detail.prs) if (p.set_id) prBySet.set(p.set_id, [...(prBySet.get(p.set_id) ?? []), PR_LABELS[p.kind]]);
  return (
    <View style={{ gap: space.sm }}>
      {detail.logs.map((l, idx) => {
        const group = (primary.get(l.exercise_id) ?? []).map(muscleGroupOf).find(Boolean) ?? null;
        const done = l.sets.filter((s) => s.completed).length;
        return (
          <View key={l.id} style={{ backgroundColor: c.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${l.exercise_name}${group ? `, ${group}` : ''}, ${done} set${done === 1 ? '' : 's'}`}
              accessibilityHint="Opens the exercise and its progress"
              onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: l.exercise_id } })}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, paddingBottom: space.sm, backgroundColor: pressed ? c.surface2 : 'transparent' })}
              {...insetFocus}
            >
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Text variant="caption" weight="700" tone="muted" tabular>
                  {idx + 1}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text variant="h3">{l.exercise_name}</Text>
                {group && (
                  <Row gap={6}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.muscle[group] }} />
                    <Text variant="caption" tone="muted">
                      {group}
                    </Text>
                  </Row>
                )}
              </View>
              {l.superset_group != null && <Badge label="Superset" tone="muted" />}
              <Icon name="chevron-forward" size={16} color={c.textFaint} />
            </Pressable>
            <View style={{ paddingHorizontal: space.md, paddingBottom: space.md, gap: 2 }}>
              {Object.keys(l.settings).length > 0 && (
                <Text variant="caption" tone="muted" style={{ marginBottom: 4 }}>
                  {Object.entries(l.settings)
                    .map(([k, v]) => `${settingLabel(k)}: ${v}`)
                    .join(' · ')}
                </Text>
              )}
              {l.sets.map((s, i) => {
                const prs = prBySet.get(s.id);
                const label = setLabel(l.sets, i);
                const effort = effortText(s);
                return (
                  <Row key={s.id} gap={space.sm} style={{ minHeight: 32, paddingVertical: 4, paddingHorizontal: space.sm, borderRadius: radius.sm, backgroundColor: i % 2 ? 'transparent' : c.surface2 }}>
                    <Text variant="smallStrong" tone={s.set_type === 'warmup' ? 'warning' : 'muted'} style={{ width: 24 }} tabular>
                      {label}
                    </Text>
                    <Text variant="small" tabular style={{ flex: 1 }}>
                      {setText(s, l, unit)}
                      {effort ? (
                        <Text variant="small" tone="muted">
                          {`  ${effort}`}
                        </Text>
                      ) : null}
                    </Text>
                    {prs && (
                      <Row gap={4} style={{ flexShrink: 0 }}>
                        <Icon name="trophy" size={13} color={c.gold} />
                        <Text variant="caption" color={c.gold} weight="700">
                          {prs[0]}
                        </Text>
                      </Row>
                    )}
                  </Row>
                );
              })}
              {l.notes ? (
                <Text variant="small" tone="muted" style={{ marginTop: space.xs, fontStyle: 'italic' }}>
                  {l.notes}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
