import { View } from 'react-native';

import { loadUnitLabel } from '@/core/training/load';
import { PR_LABELS } from '@/core/training/prs';
import { SET_TYPE_LABELS } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import type { SessionDetail } from '@/db/repos/sessions';
import { settingLabel } from '@/db/repos/gyms';
import { usePrefs } from '@/hooks/usePrefs';
import { Badge, Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { formatTimeInput } from './format';

/** Read-only rendering of a saved session (summary + history detail). */
export function SessionView({ detail }: { detail: SessionDetail }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const prBySet = new Map<string, string[]>();
  for (const p of detail.prs) if (p.set_id) prBySet.set(p.set_id, [...(prBySet.get(p.set_id) ?? []), PR_LABELS[p.kind]]);
  return (
    <Stack gap={space.sm}>
      {detail.logs.map((l) => (
        <Card key={l.id} padded={space.md}>
          <Row justify="space-between">
            <Text variant="h3" style={{ flex: 1 }}>
              {l.exercise_name}
            </Text>
            {l.superset_group != null && <Badge label="Superset" tone="muted" />}
          </Row>
          {Object.keys(l.settings).length > 0 && (
            <Text variant="caption" tone="muted">
              {Object.entries(l.settings)
                .map(([k, v]) => `${settingLabel(k)}: ${v}`)
                .join(' · ')}
            </Text>
          )}
          <View style={{ marginTop: space.sm, gap: 4 }}>
            {l.sets.map((s, i) => {
              const prs = prBySet.get(s.id);
              const w = s.weight_kg != null ? `${trimNumber(fromKg(s.weight_kg, u), 2)} ${loadUnitLabel(l.load_type, u)}` : null;
              const sides = s.left_reps != null || s.right_reps != null;
              const reps = sides ? `L ${s.left_reps ?? '–'} / R ${s.right_reps ?? '–'} reps` : s.reps != null ? `${s.reps} reps` : null;
              const main = l.metric === 'duration' ? formatTimeInput(s.duration_sec) : [w, reps, s.duration_sec ? formatTimeInput(s.duration_sec) : null].filter(Boolean).join(' × ');
              return (
                <Row key={s.id} gap={space.sm}>
                  <Text variant="smallStrong" tone={s.set_type === 'warmup' ? 'warning' : 'muted'} style={{ width: 26 }} tabular>
                    {s.set_type === 'normal' ? i + 1 - l.sets.slice(0, i).filter((x) => x.set_type === 'warmup').length : SET_TYPE_LABELS[s.set_type].short}
                  </Text>
                  <Text variant="small" tabular style={{ flex: 1 }}>
                    {main || '—'}
                    {/* Non-breaking spaces keep "@ 1 RIR" together when the line wraps next to a PR badge. */}
                    {s.rir != null ? `  @\u00a0${s.rir}\u00a0RIR` : s.rpe != null ? `  RPE\u00a0${s.rpe}` : ''}
                  </Text>
                  {prs && (
                    <Row gap={4}>
                      <Icon name="trophy" size={14} color={c.accent} />
                      <Text variant="caption" tone="accent">
                        {prs[0]}
                      </Text>
                    </Row>
                  )}
                </Row>
              );
            })}
          </View>
          {l.notes ? (
            <Text variant="small" tone="muted" style={{ marginTop: space.sm, fontStyle: 'italic' }}>
              {l.notes}
            </Text>
          ) : null}
        </Card>
      ))}
    </Stack>
  );
}
