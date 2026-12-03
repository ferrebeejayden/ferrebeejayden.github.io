import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Share } from 'react-native';

import { formatDuration } from '@/core/dates';
import { PR_LABELS } from '@/core/training/prs';
import { fromKg, trimNumber } from '@/core/units';
import { getSession, updateSessionMeta } from '@/db/repos/sessions';
import { templateFromSession } from '@/db/repos/templates';
import { SessionComparison } from '@/features/analytics/SessionComparison';
import { SessionView } from '@/features/workout/SessionView';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { TextField, toast } from '@/ui/inputs';
import { Screen, StatTile } from '@/ui/layout';
import { Button, Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function WorkoutSummary() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const d = useLive(() => getSession(id), [id], ['workout_sessions', 'sets', 'personal_records']);
  const [notes, setNotes] = useState(d?.session.notes ?? '');
  if (!d) return null;
  const s = d.session;
  const sets = d.logs.reduce((n, l) => n + l.sets.filter((x) => x.set_type !== 'warmup').length, 0);
  const vol = `${Math.round(fromKg(d.volumeKg, u)).toLocaleString()} ${u}`;

  const share = () =>
    Share.share({
      message: [
        `${s.name} — ${formatDuration(s.duration_sec ?? 0)}`,
        ...d.logs.map(
          (l) =>
            `${l.exercise_name}: ${l.sets
              .filter((x) => x.set_type !== 'warmup')
              .map((x) => (x.weight_kg != null ? `${trimNumber(fromKg(x.weight_kg, u), 1)}×${x.reps ?? ''}` : `${x.reps ?? ''}`))
              .join(', ')}`,
        ),
        d.prs.length ? `🏆 ${d.prs.length} PR${d.prs.length > 1 ? 's' : ''}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    }).catch(() => {});

  return (
    <Screen
      title="Workout complete"
      subtitle={s.name}
      footer={
        <Row gap={space.sm}>
          <Button title="Share" icon="share-outline" variant="secondary" onPress={share} />
          <Button
            title="Done"
            onPress={() => {
              if (notes !== (s.notes ?? '')) updateSessionMeta(id, { notes: notes || null });
              router.replace('/training');
            }}
            style={{ flex: 1 }}
          />
        </Row>
      }
    >
      <Row gap={space.sm}>
        <StatTile label="Duration" value={formatDuration(s.duration_sec ?? 0)} style={{ flex: 1 }} />
        <StatTile label="Volume" value={vol} style={{ flex: 1 }} />
        <StatTile label="Sets" value={String(sets)} style={{ flex: 1 }} />
      </Row>
      {d.prs.length > 0 && (
        <Card style={{ backgroundColor: c.accentDim }}>
          <Row gap={space.sm}>
            <Icon name="trophy" size={22} color={c.accent} />
            <Text variant="h3">
              {d.prs.length} personal record{d.prs.length > 1 ? 's' : ''}
            </Text>
          </Row>
          <Stack gap={4} style={{ marginTop: space.sm }}>
            {d.prs.slice(0, 8).map((p) => (
              <Text key={p.id} variant="small">
                {d.logs.find((l) => l.exercise_id === p.exercise_id)?.exercise_name} · {PR_LABELS[p.kind]}:{' '}
                {p.kind === 'reps' || p.kind === 'reps_at_weight' ? `${p.reps} reps` : `${trimNumber(fromKg(p.value, u), 1)} ${u}`}
              </Text>
            ))}
          </Stack>
        </Card>
      )}
      <Stack gap={space.xs}>
        <Text variant="smallStrong">How did it feel?</Text>
        <Row gap={space.xs}>
          {[1, 2, 3, 4, 5].map((r) => (
            <Button key={r} title={['😫', '😕', '🙂', '💪', '🔥'][r - 1]} variant={s.rating === r ? 'tonal' : 'secondary'} size="sm" onPress={() => updateSessionMeta(id, { rating: r })} style={{ flex: 1 }} />
          ))}
        </Row>
      </Stack>
      <TextField label="Notes" value={notes} onChangeText={setNotes} multiline placeholder="Energy, sleep, anything notable" />
      <SessionComparison sessionId={id} />
      <SessionView detail={d} />
      {!s.template_id && (
        <Button
          title="Save as template"
          icon="bookmark-outline"
          variant="tonal"
          onPress={() => {
            const tid = templateFromSession(id);
            if (tid) toast('Saved as a template');
          }}
        />
      )}
    </Screen>
  );
}
