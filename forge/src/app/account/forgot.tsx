/** Forgotten password: emails a reset link (it opens /account/callback, where the new one is set). */
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { EmailField } from '@/features/account/fields';
import { sendPasswordReset, validEmail } from '@/services/auth';
import { toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export default function ForgotPassword() {
  const { email: emailParam } = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(emailParam ?? '');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const send = async () => {
    if (!validEmail(email) || busy) return;
    setBusy(true);
    const err = await sendPasswordReset(email);
    setBusy(false);
    if (err) return toast(err);
    setSent(true);
  };

  return (
    <Screen back title="Reset your password">
      {sent ? (
        <Card>
          <Stack gap={space.sm}>
            <Text variant="bodyStrong">Check your email</Text>
            <Text variant="small" tone="muted">
              If {email.trim()} has a Forge account, we’ve sent it a link to choose a new password. The link works once and expires after about an hour. On an iPhone it opens in Safari: set the new password there, then sign in
              here.
            </Text>
            <Button title="Send again" variant="ghost" onPress={() => setSent(false)} />
          </Stack>
        </Card>
      ) : (
        <Stack gap={space.md}>
          <Text variant="small" tone="muted">
            Enter the email you signed up with. Your data stays on this device whatever happens with the password.
          </Text>
          <EmailField value={email} onChange={setEmail} onSubmit={() => void send()} />
          <Button title="Send reset link" loading={busy} disabled={!validEmail(email)} onPress={() => void send()} />
        </Stack>
      )}
    </Screen>
  );
}
