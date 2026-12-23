/** Email and password fields for the account screens (password managers fill them on iOS). */
import { useState } from 'react';

import { MIN_PASSWORD } from '@/services/auth';
import { TextField } from '@/ui/inputs';
import { Row, Stack, Text } from '@/ui/primitives';
import { Pressable } from 'react-native';
import { space } from '@/ui/tokens';

export function EmailField({ value, onChange, editable = true, onSubmit }: { value: string; onChange: (v: string) => void; editable?: boolean; onSubmit?: () => void }) {
  return (
    <TextField
      label="Email"
      accessibilityLabel="Email"
      value={value}
      onChangeText={onChange}
      keyboardType="email-address"
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="email"
      textContentType="username"
      editable={editable}
      returnKeyType="next"
      onSubmitEditing={onSubmit}
    />
  );
}

export function PasswordField({
  value,
  onChange,
  label = 'Password',
  isNew = false,
  error,
  onSubmit,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  /** A new password: hint the length and let the password manager suggest one. */
  isNew?: boolean;
  error?: string | null;
  onSubmit?: () => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <Stack gap={space.xxs}>
      <TextField
        label={label}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={isNew ? 'new-password' : 'current-password'}
        textContentType={isNew ? 'newPassword' : 'password'}
        passwordRules={isNew ? `minlength: ${MIN_PASSWORD};` : undefined}
        hint={isNew ? `At least ${MIN_PASSWORD} characters.` : undefined}
        error={error}
        returnKeyType="go"
        onSubmitEditing={onSubmit}
      />
      <Row style={{ justifyContent: 'flex-end' }}>
        <Pressable onPress={() => setShown((v) => !v)} accessibilityRole="button" accessibilityLabel={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`} hitSlop={8}>
          <Text variant="caption" tone="accent">
            {shown ? 'Hide' : 'Show'}
          </Text>
        </Pressable>
      </Row>
    </Stack>
  );
}
