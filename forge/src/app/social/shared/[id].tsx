/** Preview of a template or program a friend shared, with "Import as my copy". */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';

import { socialApi } from '@/features/social/api';
import { importSnapshot, previewSnapshot } from '@/features/social/share';
import type { ShareSnapshot } from '@/features/social/share';
import type { SharedItem } from '@/features/social/types';
import { Avatar, ErrorCard, SocialGate, useResult } from '@/features/social/ui';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function SharedItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen back title="Shared with you">
      <SocialGate>{(me) => <Load id={String(id)} meId={me.id} />}</SocialGate>
    </Screen>
  );
}

function Load({ id, meId }: { id: string; meId: string }) {
  const item = useResult(() => socialApi().getShared(id), [id]);
  if (item.error) return <ErrorCard error={item.error} onRetry={() => void item.reload()} />;
  if (item.data === undefined) return null;
  if (!item.data) return <EmptyState icon="document-outline" title="No longer available" message="Your friend may have unshared it, or you are no longer friends." />;
  return <Body item={item.data} mine={item.data.owner_id === meId} />;
}

type Parsed = { ok: true; snapshot: ShareSnapshot } | { ok: false; error: string };

/** The snapshot checked by the schema, which is loaded on demand so it stays out of start-up. */
function useParsed(item: SharedItem): Parsed | null {
  const [parsed, setParsed] = useState<Parsed | null>(null);
  useEffect(() => {
    let live = true;
    setParsed(null);
    import('@/features/share/shareDecode')
      .then((m) => live && setParsed(m.parseSnapshot(item.snapshot, item.kind)))
      .catch(() => live && setParsed({ ok: false, error: 'Could not check this share. Try again.' }));
    return () => {
      live = false;
    };
  }, [item]);
  return parsed;
}

function Body({ item, mine }: { item: SharedItem; mine: boolean }) {
  const { c } = useTheme();
  const tone = toneColor(c, 'strength');
  const parsed = useParsed(item);
  const preview = useMemo(() => (parsed?.ok ? previewSnapshot(parsed.snapshot) : null), [parsed]);
  const [busy, setBusy] = useState(false);
  if (!parsed) return null;
  if (!parsed.ok || !preview) return <EmptyState icon="alert-circle-outline" title="This share can’t be opened" message={parsed.ok ? undefined : parsed.error} />;
  const from = item.owner ? `@${item.owner.handle}` : undefined;

  return (
    <Stack gap={space.lg}>
      <Card>
        <Stack gap={space.sm}>
          <Row gap={space.md}>
            <Avatar profile={item.owner} size={40} />
            <Stack gap={0} style={{ flex: 1 }}>
              <Text variant="smallStrong">{mine ? 'You shared' : `${item.owner?.display_name ?? 'A friend'} shared`}</Text>
              <Text variant="caption" tone="faint">
                {item.kind === 'program' ? 'Training plan' : 'Workout'} · {item.created_at.slice(0, 10)}
              </Text>
            </Stack>
          </Row>
          <Text variant="h2">{preview.name}</Text>
          <Text variant="small" tone="muted">
            {preview.subtitle}
          </Text>
        </Stack>
      </Card>
      {preview.templates.map((t, i) => (
        <InfoSection icon="barbell-outline" iconColor={tone} title={preview.templates.length > 1 ? t.name : 'Exercises'} key={i}>
          <Group>
            {t.exercises.map((e, j) => (
              <ListRow key={j} title={e.name} value={`${e.sets} × ${e.reps || '—'}`} dense />
            ))}
          </Group>
        </InfoSection>
      ))}
      {!!preview.newExercises.length && (
        <Text variant="small" tone="muted">
          New to your library (added as custom exercises): {preview.newExercises.join(', ')}.
        </Text>
      )}
      <Text variant="caption" tone="faint">
        Importing creates your own copy{item.kind === 'program' ? ' as a draft training plan' : ''}. Your workout history and saved workouts are not changed, and later edits by your friend don’t affect your copy.
      </Text>
      <Button
        title="Import as my copy"
        icon="download-outline"
        loading={busy}
        disabled={busy}
        onPress={() => {
          setBusy(true);
          try {
            const r = importSnapshot(parsed.snapshot, { from });
            toast(`Imported${r.createdExercises ? ` with ${r.createdExercises} new exercise${r.createdExercises === 1 ? '' : 's'}` : ''}`);
            if (r.programId) router.replace({ pathname: '/programs/[id]', params: { id: r.programId } });
            else router.replace({ pathname: '/templates/[id]', params: { id: r.templateIds[0] } });
          } catch {
            toast('This share could not be imported.');
          } finally {
            setBusy(false);
          }
        }}
      />
      {!mine && (
        <Button
          title="Dismiss"
          variant="ghost"
          onPress={async () => {
            const r = await socialApi().dismissShared(item.id);
            if (!r.ok) return toast(r.error);
            toast('Removed from your inbox');
            router.back();
          }}
        />
      )}
    </Stack>
  );
}
