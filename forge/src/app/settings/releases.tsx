/** Release notes, newest first (src/data/releases.ts). */
import { formatDay } from '@/core/dates';
import { RELEASES } from '@/data/releases';
import { APP_VERSION, BUILD_ID } from '@/services/version';
import { Screen, Section } from '@/ui/layout';
import { Badge, Card, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export default function ReleaseNotes() {
  return (
    <Screen back title="Release notes">
      <Text variant="small" tone="muted">
        You have Forge {APP_VERSION} (build {BUILD_ID}). Updates download in the background and install when you tap Restart. They never change or delete your data.
      </Text>
      {RELEASES.map((r) => (
        <Section key={r.version} title={`${r.version} · ${formatDay(r.date, 'long')}`}>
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
        </Section>
      ))}
    </Screen>
  );
}
