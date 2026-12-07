/** "Share with friends" for a template or program: /social/share?kind=template&id=… */
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';

import { socialApi } from '@/features/social/api';
import { previewSnapshot, programSnapshot, templateSnapshot } from '@/features/social/share';
import type { SharedKind } from '@/features/social/types';
import { Avatar, ErrorCard, SocialGate, useResult } from '@/features/social/ui';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Icon, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function ShareScreen() {
  const params = useLocalSearchParams<{ kind: string; id: string }>();
  const kind: SharedKind = params.kind === 'program' ? 'program' : 'template';
  return (
    <Screen back title="Share with friends" subtitle="Friends get their own copy to import">
      <SocialGate>{() => <Body kind={kind} id={String(params.id ?? '')} />}</SocialGate>
    </Screen>
  );
}

function Body({ kind, id }: { kind: SharedKind; id: string }) {
  const { c } = useTheme();
  const tone = toneColor(c, 'info');
  const snapshot = useMemo(() => (kind === 'program' ? programSnapshot(id) : templateSnapshot(id)), [kind, id]);
  const preview = useMemo(() => (snapshot ? previewSnapshot(snapshot) : null), [snapshot]);
  const friends = useResult(() => socialApi().friends(), []);
  const [to, setTo] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const chosen = Object.keys(to).filter((k) => to[k]);

  if (!snapshot || !preview) return <EmptyState icon="alert-circle-outline" title="Nothing to share" message="This workout or training plan no longer exists." />;
  const customCount = snapshot.exercises.filter((e) => !e.builtin).length;

  return (
    <Stack gap={space.lg}>
      <Card>
        <Stack gap={space.xs}>
          <Text variant="overline" tone="muted">
            {kind === 'program' ? 'Training plan' : 'Workout'}
          </Text>
          <Text variant="h2">{preview.name}</Text>
          <Text variant="small" tone="muted">
            {preview.subtitle}
          </Text>
          <Text variant="caption" tone="faint">
            Friends get a copy to import as their own. Target weights stay private; exercises, sets, reps, rest and notes are included
            {customCount ? `, plus ${customCount} custom exercise${customCount === 1 ? '' : 's'}` : ''}. Your workout history is never included.
          </Text>
        </Stack>
      </Card>
      <InfoSection icon="paper-plane-outline" iconColor={tone} title="Send to">
        {friends.error && <ErrorCard error={friends.error} onRetry={() => void friends.reload()} />}
        {friends.data && !friends.data.length && (
          <>
            <EmptyState icon="people-outline" title="No friends yet" message="Invite someone first, then share with them." />
            <Button title="Invite a friend" icon="person-add-outline" onPress={() => router.push('/social/invite')} />
          </>
        )}
        {!!friends.data?.length && (
          <Group>
            {friends.data.map((f) => (
              <ListRow
                key={f.id}
                left={<Avatar profile={f} size={32} />}
                title={f.display_name}
                subtitle={`@${f.handle}`}
                right={<Icon name={to[f.id] ? 'checkbox' : 'square-outline'} color={to[f.id] ? c.accent : c.textMuted} size={24} />}
                chevron={false}
                onPress={() => setTo((x) => ({ ...x, [f.id]: !x[f.id] }))}
                accessibilityLabel={`${f.display_name}${to[f.id] ? ', selected' : ''}`}
              />
            ))}
          </Group>
        )}
      </InfoSection>
      <Button
        title={chosen.length ? `Share with ${chosen.length}` : 'Choose friends'}
        icon="send-outline"
        disabled={!chosen.length || busy}
        loading={busy}
        onPress={async () => {
          setBusy(true);
          const r = await socialApi().share(kind, preview.name, snapshot, chosen);
          setBusy(false);
          if (!r.ok) return toast(r.error);
          toast('Shared');
          router.back();
        }}
      />
    </Stack>
  );
}
