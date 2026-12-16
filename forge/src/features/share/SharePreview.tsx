/** A shared workout or plan as the sender and the recipient see it before anything happens. */
import type { SnapshotPreview } from '@/features/social/share';
import { Card, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const MAX_LINES = 12;

export function SharePreview({ preview, note }: { preview: SnapshotPreview; note?: string }) {
  const lines = preview.templates.flatMap((t) => [
    ...(preview.kind === 'program' ? [{ key: `t-${t.name}`, text: t.name, strong: true }] : []),
    ...t.exercises.map((e, i) => ({ key: `${t.name}-${i}`, text: `${e.name}${e.sets ? ` · ${e.sets} × ${e.reps || '?'}` : ''}`, strong: false })),
  ]);
  return (
    <Card>
      <Stack gap={space.xs}>
        <Text variant="overline" tone="muted">
          {preview.kind === 'program' ? 'Training plan' : 'Workout'}
        </Text>
        <Text variant="h2">{preview.name}</Text>
        <Text variant="small" tone="muted">
          {preview.subtitle}
        </Text>
        <Stack gap={2} style={{ marginTop: space.xs }}>
          {lines.slice(0, MAX_LINES).map((l) => (
            <Text key={l.key} variant={l.strong ? 'smallStrong' : 'small'} numberOfLines={1}>
              {l.text}
            </Text>
          ))}
          {lines.length > MAX_LINES && (
            <Text variant="caption" tone="faint">
              and {lines.length - MAX_LINES} more
            </Text>
          )}
        </Stack>
        {note ? (
          <Text variant="caption" tone="faint">
            {note}
          </Text>
        ) : null}
      </Stack>
    </Card>
  );
}
