/**
 * Compact save/sync state for the Home header: icon + one word (Saved, Saved offline, Syncing,
 * Up to date, Sync failed). Tapping opens Account. Hidden when there's no account and this copy
 * has no server, where "saved on this device" is the only state there is.
 */
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable } from 'react-native';

import { SYNC_ICON, SYNC_TONE, useSyncState } from '@/features/account/syncState';
import { toneColor } from '@/features/profile/settingsGroups';
import { usePrefs } from '@/hooks/usePrefs';
import { backendConfigured } from '@/services/supabase';
import { Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export function SyncBadge() {
  const prefs = usePrefs();
  const sync = useSyncState(prefs.sync_enabled);
  const { c } = useTheme();
  if (!backendConfigured() || (sync.kind === 'local' && !sync.owner)) return null;
  const color = toneColor(c, SYNC_TONE[sync.kind]);
  const label = sync.kind === 'local' ? 'Sync off' : sync.kind === 'failed' ? 'Sync failed' : sync.label;
  return (
    <Pressable onPress={() => router.push('/account')} accessibilityRole="button" accessibilityLabel={`${label}. ${sync.detail}`} accessibilityHint="Opens Account" hitSlop={6}>
      <Row gap={space.xs} style={{ alignItems: 'center' }}>
        <Ionicons name={SYNC_ICON[sync.kind]} size={13} color={color} />
        <Text variant="caption" style={{ color }} numberOfLines={1}>
          {label}
        </Text>
      </Row>
    </Pressable>
  );
}
