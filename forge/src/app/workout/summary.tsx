import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Share } from 'react-native';

import { formatDuration } from '@/core/dates';
import { PR_LABELS } from '@/core/training/prs';
import { fromKg } from '@/core/units';
import { getSession, updateSessionMeta } from '@/db/repos/sessions';
import { templateFromSession } from '@/db/repos/templates';
import { SessionComparison } from '@/features/analytics/SessionComparison';
import { prValueText, sessionText } from '@/features/workout/format';
import { SessionView } from '@/features/workout/SessionView';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { TextField, toast } from '@/ui/inputs';
import { Screen, StatTile } from '@/ui/layout';
import { Button, Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

/** Share sheet where there is one; otherwise copy to the clipboard (desktop browsers). */
async function shareText(message: string, title: string) {
  try {
    await Share.share({ message, title });
    return;
  } catch {
    // Web without navigator.share rejects.
  }
  const clip = typeof navigator !== 'undefined' ? (navigator as { clipboard?: { writeText?: (t: string) => Promise<void> } }).clipboard : undefined;
  if (clip?.writeText) {
    try {
      await clip.writeText(message);
      toast('Workout summary copied');
      return;
    } catch {
      // fall through
    }
  }
  toast('Sharing isn’t available in this browser');
}

export default function WorkoutSummary() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const d = useLive(() => getSession(id), [id], ['workout_sessions', 'sets', 'personal_records']);
  const [notes, setNotes] = useState(d?.session.notes ?? '');
  const [templateId, setTemplateId] = useState<string | null>(null);
  if (!d) return null;
  const s = d.session;
  const sets = d.logs.reduce((n, l) => n + l.sets.filter((x) => x.completed && x.set_type !== 'warmup').length, 0);
  const vol = Math.round(fromKg(d.volumeKg, u)).toLocaleString();

  const saveTemplate = () => {
    const tid = templateFromSession(id, s.template_id ? `${s.name} (as done)` : undefined);
    if (!tid) return;
    setTemplateId(tid);
    toast('Saved as a template', { label: 'Open', onPress: () => router.push({ pathname: '/templates/[id]', params: { id: tid } }) });
  };

  return (
    <Screen
      title="Workout complete"
      subtitle={s.name}
      footer={
        <Row gap={space.sm}>
          <Button title="Share" icon="share-outline" variant="secondary" onPress={() => void shareText(sessionText(d, u, prefs.unit_distance), s.name)} />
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
      <Row gap={space.sm} align="stretch">
        <StatTile label="Duration" value={formatDuration(s.duration_sec ?? 0)} style={{ flex: 1 }} />
        <StatTile label="Volume" value={vol} sub={u} style={{ flex: 1 }} />
        {/* "Sets / working" like "Volume / kg": a two-line label would push this value below the others. */}
        <StatTile label="Sets" value={String(sets)} sub="working" style={{ flex: 1 }} />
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
                {d.logs.find((l) => l.exercise_id === p.exercise_id)?.exercise_name} · {PR_LABELS[p.kind]}: {prValueText(p, u, prefs.unit_distance)}
              </Text>
            ))}
            {d.prs.length > 8 && (
              <Text variant="caption" tone="muted">
                +{d.prs.length - 8} more in the list below
              </Text>
            )}
          </Stack>
        </Card>
      )}
      <Card level={2}>
        <Row gap={space.sm} align="flex-start">
          <Icon name="bookmark-outline" size={20} color={c.accent} />
          <Stack gap={space.xs} style={{ flex: 1 }}>
            <Text variant="bodyStrong">{templateId ? 'Saved as a template' : s.template_id ? 'Save what you did as a new template' : 'Do this workout again?'}</Text>
            <Text variant="small" tone="muted">
              {templateId ? 'Find it under Training › Templates. Your original template is unchanged.' : 'Keeps these exercises, set counts, rep ranges and rest. Start it from Training next time.'}
            </Text>
            {templateId ? (
              <Button title="Open template" variant="tonal" size="sm" onPress={() => router.push({ pathname: '/templates/[id]', params: { id: templateId } })} />
            ) : (
              <Button title="Save as template" icon="bookmark-outline" variant="tonal" size="sm" onPress={saveTemplate} />
            )}
          </Stack>
        </Row>
      </Card>
      <Stack gap={space.xs}>
        <Text variant="smallStrong">How did it feel?</Text>
        <Row gap={space.xs}>
          {[1, 2, 3, 4, 5].map((r) => (
            <Button
              key={r}
              title={['😫', '😕', '🙂', '💪', '🔥'][r - 1]}
              accessibilityLabel={`Rating ${r} of 5`}
              variant={s.rating === r ? 'tonal' : 'secondary'}
              size="sm"
              onPress={() => updateSessionMeta(id, { rating: r })}
              style={{ flex: 1 }}
            />
          ))}
        </Row>
      </Stack>
      <TextField label="Notes" value={notes} onChangeText={setNotes} onBlur={() => notes !== (s.notes ?? '') && updateSessionMeta(id, { notes: notes || null })} multiline placeholder="Energy, sleep, anything notable" />
      <SessionComparison sessionId={id} />
      <SessionView detail={d} />
    </Screen>
  );
}
