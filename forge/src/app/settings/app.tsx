/**
 * Install & offline: how to install the web app, whether it works offline, updates, and how
 * much this device stores (with persistence status).
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { flushNow, listDbBackups } from '@/db/open';
import { usePersistState } from '@/db/persistence';
import { restartToUpdate } from '@/features/pwa/update';
import { LATEST_VERSION } from '@/db/migrations';
import { lastMigration } from '@/db/safeMigrate';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { checkForUpdate, promptInstall, refreshStorage, requestPersistence, usePwa } from '@/services/pwa';
import { APP_VERSION, BUILD_ID, BUILD_TIME } from '@/services/version';
import { formatBytes, installGuide } from '@/services/pwaEnv';
import type { BackupInfo } from '@/db/webStore';
import { toast } from '@/ui/inputs';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Badge, Button, Card, Icon, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

function ago(ts: number | null | undefined): string {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}

export default function AppSettings() {
  const { c } = useTheme();
  const tone = toneColor(c, 'muted');
  const pwa = usePwa();
  const persist = usePersistState();
  const web = Platform.OS === 'web';
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [, tick] = useState(0);
  const guide = installGuide(pwa.env, pwa.canPrompt);
  const migration = lastMigration();
  const installed = pwa.env.standalone || pwa.installedNow;

  useEffect(() => {
    void refreshStorage();
    void listDbBackups().then(setBackups, () => {});
    const t = setInterval(() => tick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);

  const updateLine = (() => {
    switch (pwa.update) {
      case 'checking':
        return 'Checking…';
      case 'downloading':
        return 'Downloading the new version in the background…';
      case 'ready':
        return pwa.updateVersion && pwa.updateVersion !== APP_VERSION ? `Forge ${pwa.updateVersion} is ready.` : 'A new version is ready.';
      case 'uptodate':
        return `You’re on the latest version (checked ${ago(pwa.lastChecked)}).`;
      case 'error':
        return pwa.updateError ?? 'Couldn’t check for updates.';
      case 'unavailable':
        return web ? 'Updates install automatically when the site is served as an app (not in development).' : 'Updates arrive through the app store build.';
      default:
        return 'New versions download in the background. You choose when to restart.';
    }
  })();

  const offlineValue = !web ? 'Always' : pwa.sw === 'active' ? 'Ready' : pwa.sw === 'registering' ? 'Preparing…' : pwa.enabled ? 'Not yet' : 'Not available';
  const usage = pwa.storage.usage;
  const quota = pwa.storage.quota;
  const saveValue =
    persist.mode === 'native'
      ? 'On this device'
      : persist.mode === 'memory'
        ? 'Not saved (no storage)'
        : persist.status === 'error'
          ? 'Failing — retrying'
          : persist.status === 'stopped'
            ? 'Paused (open elsewhere)'
            : `Saved ${ago(persist.lastSavedAt)}`;

  return (
    <Screen back title="Install & offline" subtitle="Version, updates and storage on this device">
      <Card>
        <Row gap={space.lg}>
          <View style={{ width: 56, height: 56, borderRadius: radius.lg, backgroundColor: c.accentDim, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={installed ? 'phone-portrait' : 'globe-outline'} size={28} color={c.accent} />
          </View>
          <Stack gap={4} style={{ flex: 1 }}>
            <Text variant="h2">{installed ? 'Installed app' : web ? 'Running in your browser' : 'Forge for ' + (Platform.OS === 'ios' ? 'iOS' : 'Android')}</Text>
            <Row gap={space.xs} wrap>
              <Badge
                label={offlineValue === 'Ready' || offlineValue === 'Always' ? 'Works offline' : 'Offline: ' + offlineValue.toLowerCase()}
                tone={offlineValue === 'Ready' || offlineValue === 'Always' ? 'success' : 'muted'}
              />
              {pwa.storage.persisted && <Badge label="Storage protected" tone="success" />}
            </Row>
          </Stack>
        </Row>
      </Card>

      {web && !installed && (
        <InfoSection icon="download-outline" iconColor={tone} title={guide.title}>
          <Card>
            <Stack gap={space.md}>
              {guide.steps.map((s, i) => (
                <Row key={i} gap={space.md} align="flex-start">
                  <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c.surface3, alignItems: 'center', justifyContent: 'center' }}>
                    <Text variant="caption" tone="accent">
                      {i + 1}
                    </Text>
                  </View>
                  <Text variant="small" style={{ flex: 1 }}>
                    {s}
                  </Text>
                </Row>
              ))}
              {guide.kind === 'prompt' && (
                <Button
                  title="Install app"
                  icon="download-outline"
                  full
                  onPress={async () => {
                    const r = await promptInstall();
                    if (r === 'accepted') toast('Installing Forge…');
                  }}
                />
              )}
              {guide.note && (
                <Text variant="caption" tone="muted">
                  {guide.note}
                </Text>
              )}
            </Stack>
          </Card>
        </InfoSection>
      )}

      <InfoSection icon="refresh-outline" iconColor={tone} title="Updates">
        <Card>
          <Stack gap={space.md}>
            <Text variant="small" tone={pwa.update === 'error' ? 'warning' : 'muted'}>
              {updateLine}
            </Text>
            {pwa.update === 'ready' ? (
              <Button title="Restart to update" icon="refresh" full onPress={() => void restartToUpdate()} />
            ) : (
              <Button
                title="Check for update"
                icon="cloud-download-outline"
                variant="secondary"
                full
                disabled={!pwa.enabled || pwa.update === 'checking' || pwa.update === 'downloading'}
                loading={pwa.update === 'checking'}
                onPress={() => void checkForUpdate()}
              />
            )}
            <Text variant="caption" tone="faint">
              Updates never change or delete your data. If a workout is running, it is saved and reopens after the restart.
            </Text>
          </Stack>
        </Card>
        <Group>
          <ListRow title="Version" value={APP_VERSION} />
          {/* The build id goes in full under the title: as a right-hand value it was cut off on every phone. */}
          <ListRow title="Build" subtitle={[BUILD_ID, BUILD_TIME ? new Date(BUILD_TIME).toLocaleString() : null].filter(Boolean).join(' · ')} />
          {web && pwa.swBuild && pwa.swBuild !== BUILD_ID && <ListRow title="Offline copy" subtitle={`${pwa.swBuild} · installed in the background; restart to use it`} />}
          <ListRow title="Works offline" value={offlineValue} />
          <ListRow
            title="Data format"
            subtitleLines={0}
            value={`v${migration?.to ?? LATEST_VERSION}`}
            subtitle={migration?.newerThanApp ? 'Saved by a newer version of Forge. This version opens it without changing it; your data is safe.' : undefined}
          />
          <ListRow icon="document-text-outline" title="Release notes" onPress={() => router.push('/settings/releases')} />
        </Group>
      </InfoSection>

      <InfoSection
        icon="server-outline"
        iconColor={tone}
        title="Storage on this device"
        hint={web ? 'Your data lives in this browser’s storage for this site. Clearing site data or uninstalling the app deletes it, so export a backup now and then.' : undefined}
      >
        {web && pwa.storage.supported && usage != null && quota != null && quota > 0 && (
          <Card>
            <Stack gap={space.sm}>
              <Row justify="space-between">
                <Text variant="smallStrong">{formatBytes(usage)} used</Text>
                <Text variant="small" tone="muted">
                  of {formatBytes(quota)} available
                </Text>
              </Row>
              <ProgressBar value={Math.min(1, usage / quota)} />
            </Stack>
          </Card>
        )}
        <Group>
          <ListRow
            title="Saving"
            value={saveValue}
            subtitle={persist.last ? `Last save wrote ${formatBytes(persist.last.bytesWritten)} of a ${formatBytes(persist.last.dbBytes)} database in ${Math.round(persist.last.commitMs)} ms` : undefined}
          />
          {web && (
            <ListRow
              title="Protection"
              subtitleLines={0}
              value={pwa.storage.persisted == null ? 'Unknown' : pwa.storage.persisted ? 'Persistent' : 'Best effort'}
              subtitle={
                pwa.storage.persisted
                  ? 'The browser won’t clear Forge’s data on its own.'
                  : installed
                    ? 'The browser may clear data only if the device runs very low on space.'
                    : 'Browsers may clear data of sites that aren’t installed (Safari: after 7 days without a visit). Install Forge to keep it.'
              }
            />
          )}
          {web && backups.length > 0 && <ListRow title="Safety copies" value={String(backups.length)} subtitle={`Taken automatically before updates change your data · latest ${ago(backups[0]?.savedAt)}`} />}
        </Group>
        {web && (
          <Row gap={space.sm}>
            {!pwa.storage.persisted && (
              <Button
                title="Keep my data"
                icon="shield-checkmark-outline"
                variant="secondary"
                style={{ flex: 1 }}
                onPress={async () => {
                  const ok = await requestPersistence();
                  toast(ok ? 'The browser will keep Forge’s data.' : ok === false ? 'The browser declined for now. Installing Forge usually allows it.' : 'This browser doesn’t support it.');
                }}
              />
            )}
            {persist.status === 'error' && <Button title="Retry save" icon="refresh" style={{ flex: 1 }} onPress={() => void flushNow()} />}
          </Row>
        )}
        <Group>
          <ListRow icon="download-outline" title="Export a backup" subtitle="JSON backup or CSV, to keep a copy off this device" onPress={() => router.push('/settings/data')} />
        </Group>
      </InfoSection>
    </Screen>
  );
}
