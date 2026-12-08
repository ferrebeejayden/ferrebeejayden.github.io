/**
 * App-wide, unobtrusive PWA notices (web only):
 *   - "Update ready · Restart" pill above the tab bar (never reloads by itself);
 *   - a persistent banner while saves to this device are failing (with Retry);
 *   - a warning when the browser gives Forge no storage at all (private mode);
 *   - a one-off toast when data was recovered from a backup at start-up.
 */
import { usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { flushNow } from '@/db/open';
import { usePersistState } from '@/db/persistence';
import { maybeRequestPersistence, usePwa } from '@/services/pwa';
import { APP_VERSION } from '@/services/version';
import { useWorkout } from '@/state/workout';
import { toast } from '@/ui/inputs';
import { TAB_BAR_HEIGHT, WORKOUT_BAR_HEIGHT } from '@/ui/layout';
import { Button, Icon, IconButton, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { restartToUpdate } from './update';

const TAB_ROUTES = new Set(['/', '/training', '/nutrition', '/health', '/profile']);

export function PwaBanners() {
  if (Platform.OS !== 'web') return null;
  return <WebBanners />;
}

function WebBanners() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const pwa = usePwa();
  const persist = usePersistState();
  const workoutActive = useWorkout((s) => !!s.draft);
  const [dismissedUpdate, setDismissedUpdate] = useState(false);
  const lastErrorAt = useRef(0);

  // A workout in progress is meaningful use: ask the browser to keep data persistently.
  useEffect(() => {
    if (workoutActive) maybeRequestPersistence('workout started');
  }, [workoutActive]);

  // Tell the user (once per failure streak, then every 5th) when saving fails.
  useEffect(() => {
    const e = persist.lastError;
    if (persist.status !== 'error' || !e || e.at === lastErrorAt.current) return;
    lastErrorAt.current = e.at;
    if (persist.failures !== 1 && persist.failures % 5 !== 0) return;
    toast(e.kind === 'quota' ? 'Storage is full — your latest changes aren’t saved yet.' : 'Couldn’t save to this device. Retrying…', { label: 'Retry', onPress: () => void flushNow() });
  }, [persist.status, persist.lastError, persist.failures]);

  useEffect(() => {
    if (persist.recoveredFrom) toast('Some saved data was unreadable, so Forge restored it from its automatic backup.');
  }, [persist.recoveredFrom]);

  const showUpdate = pwa.update === 'ready' && !dismissedUpdate && TAB_ROUTES.has(pathname);
  const saveFailing = persist.status === 'error' && persist.failures > 0;
  const memoryOnly = persist.mode === 'memory';

  return (
    <>
      {(saveFailing || memoryOnly) && (
        <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + space.xs, left: space.md, right: space.md, alignItems: 'center' }}>
          <Row
            gap={space.sm}
            accessibilityRole="alert"
            style={{ backgroundColor: c.surface3, borderColor: c.danger, borderWidth: 1, borderRadius: radius.lg, paddingLeft: space.md, paddingRight: space.xs, paddingVertical: space.xs, maxWidth: 560, width: '100%' }}
          >
            <Icon name="warning-outline" size={18} color={c.danger} />
            <Text variant="small" style={{ flex: 1 }}>
              {memoryOnly
                ? 'This browser isn’t letting Forge save data (private browsing?). Anything you log is lost when you close this tab.'
                : persist.lastError?.kind === 'quota'
                  ? 'Device storage is full. Your latest changes aren’t saved yet.'
                  : 'Your latest changes aren’t saved to this device yet.'}
            </Text>
            {!memoryOnly && <Button size="sm" variant="secondary" title="Retry" onPress={() => void flushNow()} />}
          </Row>
        </View>
      )}
      {showUpdate && (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: space.lg, right: space.lg, bottom: insets.bottom + TAB_BAR_HEIGHT + space.md + (workoutActive ? WORKOUT_BAR_HEIGHT : 0), alignItems: 'center' }}>
          <Row
            gap={space.sm}
            accessibilityLabel="Update ready"
            style={{
              backgroundColor: c.surface3,
              borderRadius: radius.pill,
              paddingLeft: space.lg,
              paddingRight: space.xxs,
              paddingVertical: space.xxs,
              borderWidth: 1,
              borderColor: c.borderStrong,
              shadowColor: '#000',
              shadowOpacity: 0.3,
              shadowRadius: 12,
            }}
          >
            <Icon name="cloud-download-outline" size={16} color={c.accent} />
            <Text variant="smallStrong">{pwa.updatedElsewhere ? 'Updated in another window' : pwa.updateVersion && pwa.updateVersion !== APP_VERSION ? `Forge ${pwa.updateVersion} ready` : 'Update ready'}</Text>
            <Button size="sm" variant="tonal" title="Restart" onPress={() => void restartToUpdate()} />
            <IconButton name="close" size={18} label="Dismiss update notice" onPress={() => setDismissedUpdate(true)} />
          </Row>
        </View>
      )}
    </>
  );
}
