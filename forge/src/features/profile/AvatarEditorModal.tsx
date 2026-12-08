/**
 * The profile picture editor full screen, over another screen (onboarding). Same editor and
 * builder as Settings → Profile picture; the caller keeps the draft and saves it later.
 */
import { Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AvatarConfig } from '@/core/types';
import { ToastHost } from '@/ui/inputs';
import { Button, IconButton, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { AvatarEditor } from './AvatarEditor';

export function AvatarEditorModal({ visible, onClose, value, onChange, name }: { visible: boolean; onClose: () => void; value: AvatarConfig | null; onChange: (v: AvatarConfig | null) => void; name: string | null | undefined }) {
  const { c, reduceMotion, ui } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} onRequestClose={onClose} animationType={reduceMotion ? 'fade' : 'slide'} presentationStyle="fullScreen" statusBarTranslucent>
      <View accessibilityViewIsModal style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, space.md) }}>
        <View style={{ flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: ui.screenPad }}>
          <Row justify="space-between" style={{ minHeight: 52 }}>
            <Text variant="h1" accessibilityRole="header">
              Profile picture
            </Text>
            <IconButton name="close" label="Close" onPress={onClose} size={26} />
          </Row>
          <AvatarEditor value={value} onChange={onChange} name={name} previewSize={80} />
          <View style={{ paddingTop: space.sm, borderTopWidth: 1, borderTopColor: c.border }}>
            <Button title="Done" full onPress={onClose} />
          </View>
        </View>
      </View>
      {visible && <ToastHost inSheet />}
    </Modal>
  );
}
