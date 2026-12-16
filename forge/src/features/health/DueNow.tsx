/**
 * "Due now" on the Health tab: what reminders would have said, shown where they can't pop up
 * (the web app, or a phone where notifications are off for Forge). Also the platform hook the
 * Notifications screen uses to say what reminders really do here.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import type { DueKey } from '@/core/health/reminders';
import { REMINDER_SUPPORT, type ReminderPlatform } from '@/core/health/reminders';
import { useLive } from '@/hooks/useLive';
import { hasPermission } from '@/services/notifications';
import { usePwa } from '@/services/pwa';
import { InfoSection } from '@/features/settings/ui';
import { Group, ListRow } from '@/ui/layout';
import type { IconName } from '@/ui/primitives';

import { DUE_ROUTES, DUE_TABLES, dueNow, HEALTH_DUE_KEYS } from './due';

/** Where Forge runs right now, for reminders. */
export function useReminderPlatform(): ReminderPlatform {
  const pwa = usePwa();
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  return pwa.env.standalone ? 'installed' : 'browser';
}

/** Whether reminders can reach the user on this device (native with permission). Null while checking. */
export function useRemindersDelivered(): boolean | null {
  const platform = useReminderPlatform();
  const scheduled = REMINDER_SUPPORT[platform].scheduled;
  const [granted, setGranted] = useState<boolean | null>(scheduled ? null : false);
  useEffect(() => {
    if (!scheduled) return;
    let live = true;
    void hasPermission().then((g) => live && setGranted(g));
    return () => {
      live = false;
    };
  }, [scheduled]);
  return scheduled ? granted : false;
}

const ICONS: Record<DueKey, IconName> = {
  workout: 'barbell-outline',
  meal: 'restaurant-outline',
  water: 'water-outline',
  weigh_in: 'scale-outline',
  steps: 'footsteps-outline',
  readiness_checkin: 'pulse-outline',
  weekly_checkin: 'calendar-outline',
  bedtime: 'moon-outline',
  photos: 'images-outline',
  backup: 'cloud-download-outline',
};

/** Re-reads the clock every minute so items appear when their time passes. */
function useMinute(): number {
  const [m, setM] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    const id = setInterval(() => setM(Math.floor(Date.now() / 60000)), 60_000);
    return () => clearInterval(id);
  }, []);
  return m;
}

/** Health's "Due now" (health reminders only), or nothing when reminders are delivered here or nothing is due. */
export function DueNowSection() {
  const delivered = useRemindersDelivered();
  const minute = useMinute();
  const items = useLive(() => dueNow().filter((d) => HEALTH_DUE_KEYS.has(d.key)), [minute], DUE_TABLES);
  if (delivered !== false || !items.length) return null;
  return (
    <InfoSection title="Due now" hint="Reminders can’t pop up on this device, so they wait here" action="Reminders" onAction={() => router.push('/settings/notifications')}>
      <Group>
        {items.map((d) => (
          <ListRow key={d.key} icon={ICONS[d.key]} title={d.title} subtitle={d.detail} onPress={() => router.push(DUE_ROUTES[d.key])} accessibilityLabel={`${d.title}, ${d.detail}. Open.`} />
        ))}
      </Group>
    </InfoSection>
  );
}
