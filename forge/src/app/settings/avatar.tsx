/**
 * Profile picture: initials on a colour, or a photo. Changes apply on Save; a photo picked and
 * then discarded (or replaced) is deleted from the device.
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import type { AvatarConfig } from '@/core/types';
import { updateProfile } from '@/db/repos/settings';
import { normalizeAvatar, sameAvatar } from '@/features/profile/avatar';
import { AvatarEditor } from '@/features/profile/AvatarEditor';
import { discardAvatarFile } from '@/features/profile/avatarPhoto';
import { useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button } from '@/ui/primitives';

export default function AvatarScreen() {
  const profile = useProfile();
  const saved = profile.avatar ?? null;
  const [draft, setDraft] = useState<AvatarConfig | null>(saved);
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

  return (
    <Screen back title="Profile picture" footer={<Button title="Save" full disabled={!changed} onPress={save} />}>
      <AvatarEditor value={draft} onChange={onChange} name={profile.display_name} />
    </Screen>
  );
}
