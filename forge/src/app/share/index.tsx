/**
 * Share a workout or training plan without an account: /share?kind=template&id=… (or program).
 * As a .forge.json file or as text with a code; "Send to friends in Forge" only when the
 * optional backend is set up. Target weights and history are never included.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';

import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { LONG_CODE_CHARS, shareFileName, shareFileText, shareText as shareCodeText } from '@/features/share/shareCode';
import { SharePreview } from '@/features/share/SharePreview';
import { previewSnapshot, programSnapshot, templateSnapshot } from '@/features/social/share';
import { saveAndShare } from '@/services/files';
import { shareMessage, shareText } from '@/services/share';
import { friendsConfigured } from '@/services/supabase';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function ShareScreen() {
  const params = useLocalSearchParams<{ kind?: string; id?: string }>();
  const kind = params.kind === 'program' ? 'program' : 'template';
  return (
    <Screen back title="Share" subtitle="No account needed">
      <ErrorBoundary label="this share">
        <Body kind={kind} id={String(params.id ?? '')} />
      </ErrorBoundary>
    </Screen>
  );
}

function Body({ kind, id }: { kind: 'template' | 'program'; id: string }) {
  const { c } = useTheme();
  const tone = toneColor(c, 'info');
  const snapshot = useMemo(() => (kind === 'program' ? programSnapshot(id) : templateSnapshot(id)), [kind, id]);
  const preview = useMemo(() => (snapshot ? previewSnapshot(snapshot) : null), [snapshot]);
  const text = useMemo(() => (snapshot && preview ? shareCodeText(snapshot, preview) : ''), [snapshot, preview]);
  const [busy, setBusy] = useState<'file' | 'text' | null>(null);
  if (!snapshot || !preview) return <EmptyState icon="alert-circle-outline" title="Nothing to share" message="This workout or training plan no longer exists." />;
  const customCount = snapshot.exercises.filter((e) => !e.builtin).length;
  const what = kind === 'program' ? 'training plan' : 'workout';

  const saveFile = async () => {
    setBusy('file');
    try {
      const name = shareFileName(preview.name);
      const r = await saveAndShare(name, shareFileText(snapshot), 'application/json');
      if (r !== 'shared') toast(r === 'downloaded' ? `Downloaded ${name}` : `Saved ${name}`);
    } catch (e) {
      toast((e as Error).message || 'Could not save the file');
    } finally {
      setBusy(null);
    }
  };
  const copyText = async () => {
    setBusy('text');
    const r = await shareText({ title: preview.name, message: text, filename: shareFileName(preview.name).replace(/\.forge\.json$/, '.txt') });
    setBusy(null);
    const m = shareMessage(r);
    if (m) toast(m);
  };

  return (
    <Stack gap={space.lg}>
      <SharePreview
        preview={preview}
        note={`Included: exercises, sets, reps, rest and notes${customCount ? `, plus ${customCount} custom exercise${customCount === 1 ? '' : 's'}` : ''}. Not included: target weights, your workout history and anything about you.`}
      />
      <InfoSection icon="share-outline" iconColor={tone} title="How to share">
        <Group>
          <ListRow icon="document-outline" title="Save as a file" subtitle={`A .forge.json file to send any way you like. In Forge, open it with Import a shared ${what}.`} subtitleLines={3} onPress={() => void saveFile()} right={busy === 'file' ? <Text tone="muted">…</Text> : undefined} />
          <ListRow
            icon="chatbox-ellipses-outline"
            title="Share as text"
            subtitle={text.length > LONG_CODE_CHARS ? 'A list and a code to paste. This one is long, so a file may be easier.' : 'A list anyone can read, with a code Forge can import. Paste it in any message.'}
            subtitleLines={3}
            onPress={() => void copyText()}
            right={busy === 'text' ? <Text tone="muted">…</Text> : undefined}
          />
          {friendsConfigured() && <ListRow icon="people-outline" title="Send to friends in Forge" subtitle="Needs a Forge account" onPress={() => router.push({ pathname: '/social/share', params: { kind, id } })} />}
        </Group>
        <Text variant="caption" tone="faint">
          Anyone who gets the file or text can see this {what}. Forge doesn’t upload it anywhere.
        </Text>
      </InfoSection>
    </Stack>
  );
}
