/**
 * Profile picture: a custom avatar, a photo, initials on a colour, or none. Changes apply on
 * Save; Cancel (or Back) leaves the saved picture as it was, asking first when something has
 * changed. A photo picked and then discarded (or replaced) is deleted from the device.
 *
 * `?kind=figure` opens straight on the avatar builder (the "Update my avatar" button after a
 * progress-photo session).
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import type { AvatarConfig } from '@/core/types';
import { updateProfile } from '@/db/repos/settings';
import { DEFAULT_FIGURE, normalizeFigure } from '@/features/avatar/catalog';
import { normalizeAvatar, sameAvatar } from '@/features/profile/avatar';
import { AvatarEditor } from '@/features/profile/AvatarEditor';
import { discardAvatarFile } from '@/features/profile/avatarPhoto';
import { useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { confirm, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Row } from '@/ui/primitives';

export default function AvatarScreen() {
  const profile = useProfile();
  const params = useLocalSearchParams<{ kind?: string }>();
  const saved = profile.avatar ?? null;
  const [draft, setDraft] = useState<AvatarConfig | null>(() =>
    params.kind === 'figure' && saved?.kind !== 'figure'
      ? { kind: 'figure', color: saved?.color ?? null, initials: saved?.initials ?? null, photoUri: saved?.photoUri ?? null, figure: normalizeFigure(saved?.figure ?? DEFAULT_FIGURE) }
      : saved,
  );
  // Photos picked in this visit; any not saved are deleted when the screen closes.
  const picked = useRef(new Set<string>());
  const kept = useRef<string | null>(null);
  const changed = !sameAvatar(draft, saved);

  useEffect(
    () => () => {
      for (const uri of picked.current) if (uri !== kept.current) discardAvatarFile(uri);
    },
    [],
  );

  const onChange = (v: AvatarConfig | null) => {
    if (v?.photoUri && v.photoUri !== saved?.photoUri) picked.current.add(v.photoUri);
    setDraft(v);
  };

  const save = () => {
    const next = normalizeAvatar(draft);
    updateProfile({ avatar: next });
    kept.current = next?.kind === 'photo' ? (next.photoUri ?? null) : null;
    if (saved?.photoUri && saved.photoUri !== kept.current) discardAvatarFile(saved.photoUri);
    haptic('success');
    toast('Profile picture saved');
    router.back();
  };

  const leave = async () => {
    if (changed && !(await confirm({ title: 'Discard changes?', message: 'Your saved profile picture stays as it was.', confirm: 'Discard', cancel: 'Keep editing', destructive: true }))) return;
    if (router.canGoBack()) router.back();
    else router.replace('/profile');
  };

  return (
    <Screen
      back
      onBack={() => void leave()}
      title="Profile picture"
      largeTitle={false}
      scroll={false}
      footer={
        <Row gap={8}>
          <Button title="Cancel" variant="secondary" style={{ flex: 1 }} onPress={() => void leave()} />
          <Button title="Save" style={{ flex: 1 }} disabled={!changed} onPress={save} />
        </Row>
      }
    >
      <AvatarEditor value={draft} onChange={onChange} name={profile.display_name} initialTab={params.kind === 'figure' ? 'face' : undefined} />
    </Screen>
  );
}
