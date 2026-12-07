/** Release notes, newest first (src/data/releases.ts). */
import { formatDay } from '@/core/dates';
import { RELEASES } from '@/data/releases';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { APP_VERSION, BUILD_ID } from '@/services/version';
import { Screen } from '@/ui/layout';
import { Badge, Card, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function ReleaseNotes() {
  const { c } = useTheme();
  const tone = toneColor(c, 'muted');
  return (
    <Screen back title="Release notes" subtitle="What changed in each version">
      <Text variant="small" tone="muted">
        You have Forge {APP_VERSION} (build {BUILD_ID}). Updates download in the background and install when you tap Restart. They never change or delete your data.
      </Text>
      {RELEASES.map((r) => (
        <InfoSection icon="pricetag-outline" iconColor={tone} title={`${r.version} · ${formatDay(r.date, 'long')}`} key={r.version}>
          <Card>
            <Stack gap={space.sm}>
              <Row gap={space.sm} wrap>
                <Text variant="h3" style={{ flexShrink: 1 }}>
                  {r.title}
                </Text>
                {r.version === APP_VERSION && <Badge label="You have this" tone="success" />}
              </Row>
              {r.notes.map((n, i) => (
                <Row key={i} gap={space.sm} align="flex-start">
                  <Text variant="small" tone="muted">
                    •
                  </Text>
                  <Text variant="small" style={{ flex: 1 }}>
                    {n}
                  </Text>
                </Row>
              ))}
              {r.data && (
                <Text variant="caption" tone="faint">
                  {r.data}
                </Text>
              )}
            </Stack>
          </Card>
        </InfoSection>
      ))}
    </Screen>
  );
}
