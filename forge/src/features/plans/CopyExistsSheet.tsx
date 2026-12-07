import { Sheet } from '@/ui/inputs';
import { Group, ListRow } from '@/ui/layout';
import { Button, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

/**
 * Shown when the user saves something they already have a copy of: open the existing copy,
 * or save another one (it gets a distinct name, e.g. "Push A (2)").
 */
export function CopyExistsSheet({
  visible,
  onClose,
  title,
  message,
  copies,
  onOpen,
  onSaveAnother,
  saveLabel,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  message: string;
  copies: { id: string; name: string }[];
  onOpen: (id: string) => void;
  onSaveAnother: () => void;
  saveLabel: string;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title} footer={<Button title={saveLabel} variant="secondary" icon="copy-outline" full onPress={onSaveAnother} />}>
      <Stack gap={space.sm}>
        <Text variant="small" tone="muted">
          {message}
        </Text>
        <Group>
          {copies.slice(0, 5).map((x) => (
            <ListRow key={x.id} icon="open-outline" title={`Open “${x.name}”`} onPress={() => onOpen(x.id)} />
          ))}
        </Group>
      </Stack>
    </Sheet>
  );
}
