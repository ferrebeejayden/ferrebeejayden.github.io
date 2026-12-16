import { router, Stack, usePathname, type ErrorBoundaryProps, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { subscribe } from '@/db/bus';
import { bootstrap } from '@/db/bootstrap';
import { hasDb } from '@/db/driver';
import { useWriterState } from '@/db/persistence';
import { CrashScreen } from '@/features/app/CrashScreen';
import { PwaBanners } from '@/features/pwa/PwaBanners';
import { OtherTabScreen, StartupErrorScreen } from '@/features/pwa/StartupScreens';
import { syncAppReminders } from '@/features/settings/reminders';
import { RestWatcher } from '@/features/workout/RestWatcher';
import { usePrefs } from '@/hooks/usePrefs';
import { setHapticsEnabled } from '@/services/haptics';
import { maybeAutoSync } from '@/services/health';
import { initPwa } from '@/services/pwa';
import { configureNotifications, handleNotificationTaps } from '@/services/notifications';
import { preloadRoutes } from '@/services/preloadRoutes';
import { startAutoSync } from '@/services/sync';
import { GestureRoot } from '@/ui/GestureRoot';
import { DialogHost, ToastHost } from '@/ui/inputs';
import { useBreakpoint } from '@/ui/responsive';
import { Sidebar } from '@/ui/Sidebar';
import { ThemeProvider, useTheme } from '@/ui/theme';

void SplashScreen.preventAutoHideAsync().catch(() => {});

initPwa();

/**
 * A screen that throws while rendering shows this instead of a blank page: try again, reload,
 * export the data, undo the last restore, or report the problem.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return <CrashScreen error={error} retry={() => void retry()} />;
}

export default function RootLayout() {
  const [ready, setReady] = useState(hasDb());
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const writer = useWriterState();

  useEffect(() => {
    bootstrap()
      .then(() => setReady(true))
      .catch((e: unknown) => setError(e))
      .finally(() => void SplashScreen.hideAsync().catch(() => {}));
  }, [attempt]);

  // Web: another tab or window is using the database (this one waits or was paused).
  if (writer.status === 'waiting' || writer.status === 'lost') return <OtherTabScreen />;
  if (error)
    return (
      <StartupErrorScreen
        error={error}
        onRetry={() => {
          if (Platform.OS === 'web') return window.location.reload();
          setError(null);
          setAttempt((n) => n + 1);
        }}
      />
    );
  if (!ready)
    return (
      <View style={{ flex: 1, backgroundColor: '#0B0C0E', alignItems: 'center', justifyContent: 'center' }}>
        {/* Before the database opens the theme isn't known yet: a neutral spinner. */}
        <ActivityIndicator color="#A1A7B0" />
      </View>
    );
  return <AppShell />;
}

function AppShell() {
  const prefs = usePrefs();
  useEffect(() => {
    void configureNotifications().then(syncAppReminders);
    // Keep reminders in step with settings and the training plan (debounced).
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = subscribe(['preferences', 'scheduled_workouts', 'profile', 'progress_photos'], () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void syncAppReminders(), 2000);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, []);
  useEffect(() => setHapticsEnabled(prefs.haptics), [prefs.haptics]);
  // Web: load the main screens' code once start-up is done, so first visits don't wait on it.
  useEffect(() => void preloadRoutes(), []);
  // Health imports (throttled inside) and optional cloud sync: at launch and when returning to the app.
  useEffect(() => {
    void maybeAutoSync();
    const onForeground = (cb: () => void) => {
      const sub = AppState.addEventListener('change', (st) => st === 'active' && cb());
      return () => sub.remove();
    };
    const offHealth = onForeground(() => void maybeAutoSync());
    const offSync = startAutoSync(onForeground);
    const offTaps = handleNotificationTaps((url) => router.push(url as Href));
    return () => {
      offHealth();
      offSync();
      offTaps();
    };
  }, []);
  return (
    <GestureRoot style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider pref={prefs.theme} accent={prefs.accent} customAccent={prefs.custom_accent} textScale={prefs.text_scale} appearance={prefs.appearance}>
          <Navigator />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureRoot>
  );
}

/** Screens shown without side navigation, even on wide screens. */
const NO_NAV = ['/onboarding', '/invite'];

function Navigator() {
  const { c, dark } = useTheme();
  const { bp } = useBreakpoint();
  const path = usePathname();
  const sideNav = bp !== 'phone' && !NO_NAV.some((p) => path === p || path.startsWith(`${p}/`));
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {/* Same tree shape with or without the sidebar, so the navigator never remounts on resize. */}
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: c.bg }}>
        {sideNav && <Sidebar compact={bp === 'tablet'} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'default' }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="workout/index" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="workout/summary" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        {/* Rest-time games open over the workout (which stays mounted underneath); no swipe-back, Snake uses swipes. */}
        <Stack.Screen name="workout/games" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="exercises/pick" options={{ presentation: 'modal' }} />
        <Stack.Screen name="assistant" options={{ presentation: 'modal' }} />
        <Stack.Screen name="nutrition/scan" options={{ presentation: 'modal' }} />
        <Stack.Screen name="nutrition/quick-add" options={{ presentation: 'modal' }} />
          </Stack>
        </View>
      </View>
      <RestWatcher />
      <PwaBanners />
      <DialogHost />
      <ToastHost />
    </>
  );
}
