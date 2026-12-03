/**
 * Email one-time-code sign-in, shared by Backup & sync and Friends. Signing in here does not turn
 * on sync or share anything: each screen decides what happens after `onSignedIn`.
 */
import { useState } from 'react';

import { sendCode, verifyCode } from '@/services/sync';
import { TextField, toast } from '@/ui/inputs';
import { Button, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export function EmailSignIn({ onSignedIn, note }: { onSignedIn: () => void; note?: string }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  return (
    <Stack gap={space.sm}>
      <TextField label="Email" accessibilityLabel="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" editable={!sent} />
      {sent && (
        <TextField
          label="Code from the email"
          accessibilityLabel="Code from the email"
          value={code}
          onChangeText={(v: string) => setCode(v.replace(/\D/g, ''))}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={8}
        />
      )}
      {sent && (
        <Text variant="caption" tone="faint">
          Check your inbox (and spam folder) for a message with a 6-digit code. Codes can only be sent every minute or so.
        </Text>
      )}
      {!!note && !sent && (
        <Text variant="caption" tone="faint">
          {note}
        </Text>
      )}
      <Row gap={space.sm}>
        {!sent ? (
          <Button
            title="Send code"
            disabled={!validEmail || busy}
            loading={busy}
            onPress={async () => {
              setBusy(true);
              const err = await sendCode(email);
              setBusy(false);
              if (err) toast(err);
              else setSent(true);
            }}
            style={{ flex: 1 }}
          />
        ) : (
          <>
            <Button title="Back" variant="ghost" onPress={() => (setSent(false), setCode(''))} />
            <Button
              title="Verify"
              disabled={code.trim().length < 6 || busy}
              loading={busy}
              style={{ flex: 1 }}
              onPress={async () => {
                setBusy(true);
                const err = await verifyCode(email, code);
                setBusy(false);
                if (err) return toast(err);
                setSent(false);
                setCode('');
                onSignedIn();
              }}
            />
          </>
        )}
      </Row>
    </Stack>
  );
}
