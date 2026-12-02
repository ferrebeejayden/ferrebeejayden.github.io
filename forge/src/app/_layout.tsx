import { router, Stack, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { subscribe } from '@/db/bus';
import { bootstrap } from '@/db/bootstrap';
import { hasDb } from '@/db/driver';
import { syncAppReminders } from '@/features/settings/reminders';
import { RestWatcher } from '@/features/workout/RestWatcher';
import { usePrefs } from '@/hooks/usePrefs';
import { setHapticsEnabled } from '@/services/haptics';
import { maybeAutoSync } from '@/services/health';
import { configureNotifications, handleNotificationTaps } from '@/services/notifications';
import { startAutoSync } from '@/services/sync';
import { DialogHost, ToastHost } from '@/ui/inputs';
import { Text } from '@/ui/primitives';
import { ThemeProvider, useTheme } from '@/ui/theme';

void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [ready, setReady] = useState(hasDb());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    bootstrap()
      .then(() => setReady(true))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => void SplashScreen.hideAsync().catch(() => {}));
  }, []);

  if (error)
    return (
      <View style={{ flex: 1, backgroundColor: '#0C0D0F', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Text variant="h2">Couldn’t open your data</Text>
        <Text tone="muted" center style={{ marginTop: 8 }}>
          {error}
        </Text>
      </View>
    );
  if (!ready)
    return (
      <View style={{ flex: 1, backgroundColor: '#0C0D0F', alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color="#C6F432" />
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
    const off = subscribe(['preferences', 'scheduled_workouts', 'profile'], () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void syncAppReminders(), 2000);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, []);
  useEffect(() => setHapticsEnabled(prefs.haptics), [prefs.haptics]);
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
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider pref={prefs.theme} accent={prefs.accent} textScale={prefs.text_scale} reduceMotion={prefs.reduce_motion}>
          <Navigator />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Navigator() {
  const { c, dark } = useTheme();
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'default' }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="workout/index" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="workout/summary" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="exercises/pick" options={{ presentation: 'modal' }} />
        <Stack.Screen name="assistant" options={{ presentation: 'modal' }} />
        <Stack.Screen name="nutrition/scan" options={{ presentation: 'modal' }} />
        <Stack.Screen name="nutrition/quick-add" options={{ presentation: 'modal' }} />
      </Stack>
      <RestWatcher />
      <DialogHost />
      <ToastHost />
    </>
  );
}
