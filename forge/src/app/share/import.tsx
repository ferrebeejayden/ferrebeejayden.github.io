/**
 * Import a workout or training plan someone shared as a file or text. Checked and previewed
 * first; importing adds a new copy and never changes anything already here.
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';

import type { DecodeResult } from '@/features/share/shareDecode';
import { SharePreview } from '@/features/share/SharePreview';
import { importSnapshot, previewSnapshot } from '@/features/social/share';
import { pickTextFile } from '@/services/files';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { TextField, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

/** Loaded on first use: the decoder brings the schema library, which stays out of start-up. */
const loadDecoder = () => import('@/features/share/shareDecode');

export default function ImportShareScreen() {
  const [text, setText] = useState('');
  const [result, setResult] = useState<(DecodeResult & { source: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const preview = useMemo(() => (result?.ok ? previewSnapshot(result.snapshot) : null), [result]);

  const chooseFile = async () => {
    try {
      const f = await pickTextFile(['application/json', 'text/plain', '*/*'], 2);
      if (f) setResult({ ...(await loadDecoder()).decodeShare(f.text), source: f.name });
    } catch (e) {
      setResult({ ok: false, error: (e as Error).message || 'Could not read that file.', source: '' });
    }
  };

  const check = async () => {
    try {
      setResult({ ...(await loadDecoder()).decodeShare(text), source: 'Pasted text' });
    } catch {
      setResult({ ok: false, error: 'Could not check it. Try again.', source: '' });
    }
  };

  const add = () => {
    if (!result?.ok) return;
    setBusy(true);
    try {
      const r = importSnapshot(result.snapshot);
      toast(r.createdExercises ? `Added · ${r.createdExercises} new exercise${r.createdExercises === 1 ? '' : 's'}` : 'Added');
      if (r.programId) router.replace({ pathname: '/programs/[id]', params: { id: r.programId } });
      else if (r.templateIds[0]) router.replace({ pathname: '/templates/[id]', params: { id: r.templateIds[0] } });
    } catch (e) {
      toast((e as Error).message || 'Could not import it. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Import a shared workout or plan" subtitle="From a .forge.json file or a pasted message">
      <Stack gap={space.lg}>
        <Button title="Choose a file" icon="document-outline" variant="secondary" onPress={() => void chooseFile()} />
        <Stack gap={space.sm}>
          <TextField label="Or paste the shared text" multiline value={text} onChangeText={setText} placeholder="Paste the whole message, including the code" autoCorrect={false} autoCapitalize="none" style={{ minHeight: 120 }} />
          <Button title="Check" icon="search-outline" variant="secondary" disabled={!text.trim()} onPress={() => void check()} />
        </Stack>
        {result && !result.ok && (
          <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
            {result.error}
          </Text>
        )}
        {result?.ok && preview && (
          <ErrorBoundary label="the preview" resetKey={result}>
            <Stack gap={space.md}>
              <SharePreview
                preview={preview}
                note={`${result.source ? `${result.source}. ` : ''}It’s added as a new copy with no target weights. Nothing you already have is changed.${preview.newExercises.length ? ` New to your library: ${preview.newExercises.slice(0, 6).join(', ')}${preview.newExercises.length > 6 ? '…' : ''}.` : ''}`}
              />
              <Button title={preview.kind === 'program' ? 'Add to my plans' : 'Add to my workouts'} icon="add" loading={busy} onPress={add} />
            </Stack>
          </ErrorBoundary>
        )}
      </Stack>
    </Screen>
  );
}
