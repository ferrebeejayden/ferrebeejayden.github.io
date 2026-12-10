import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';

import { TutorialOverlay } from '@/features/tutorial/TutorialOverlay';
import { useProfile } from '@/hooks/usePrefs';
import { TabBar } from '@/ui/TabBar';

export default function TabsLayout() {
  const profile = useProfile();
  if (!profile.onboarded_at) return <Redirect href="/onboarding" />;
  return (
    <>
      <Tabs screenOptions={{ headerShown: false }} tabBar={(p) => <TabBar {...p} />}>
        <Tabs.Screen name="index" options={{ title: 'Home' }} />
        <Tabs.Screen name="training" options={{ title: 'Training' }} />
        <Tabs.Screen name="nutrition" options={{ title: 'Nutrition' }} />
        <Tabs.Screen name="health" options={{ title: 'Health' }} />
        <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
      </Tabs>
      {/* The app tour: opens on Home after a first setup, or from Profile › Help & about. */}
      <TutorialOverlay />
    </>
  );
}
