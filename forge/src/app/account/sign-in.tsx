/** Sign in with email + password, then link the account to this device (features/account/link). */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { EmailField, PasswordField } from '@/features/account/fields';
import { useAccountLink, type AccountEntry } from '@/features/account/link';
import { resendConfirmation, signIn, validEmail } from '@/services/auth';
import { backendConfigured } from '@/services/supabase';
import { toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export default function SignIn() {
  const { from: fromParam, email: emailParam } = useLocalSearchParams<{ from?: string; email?: string }>();
  const from: AccountEntry = fromParam === 'welcome' ? 'welcome' : 'account';
  const [email, setEmail] = useState(emailParam ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const link = useAccountLink(from);
  const ready = validEmail(email) && password.length > 0;

  if (!backendConfigured())
    return (
      <Screen back title="Sign in">
        <Text tone="muted">Accounts aren’t set up in this copy of Forge. Everything still works on this device.</Text>
      </Screen>
    );

  const go = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const r = await signIn(email, password);
    setBusy(false);
    setUnconfirmed(!!r.unconfirmed);
    if (r.error || !r.session) return toast(r.error ?? 'Couldn’t sign in. Try again.');
    await link.begin({ id: r.session.user.id, email: r.session.user.email ?? email.trim() });
  };

  return (
    <Screen back title="Sign in" subtitle="Your data comes with you">
      <Stack gap={space.md}>
        <EmailField value={email} onChange={setEmail} />
        <PasswordField value={password} onChange={setPassword} onSubmit={() => void go()} />
        <Button title="Sign in" loading={busy || link.busy != null} disabled={!ready} onPress={() => void go()} />
        {!!link.busy && (
          <Text variant="small" tone="muted" center>
            {link.busy}
          </Text>
        )}
        {unconfirmed && (
          <Button
            title="Send the confirmation email again"
            variant="secondary"
            onPress={async () => {
              const err = await resendConfirmation(email);
              toast(err ?? 'Sent. Open the link, then sign in again.');
            }}
          />
        )}
        <Button title="Forgot your password?" variant="ghost" onPress={() => router.push({ pathname: '/account/forgot', params: { email: email.trim() } })} />
        <Button title="Create an account instead" variant="ghost" onPress={() => router.replace({ pathname: '/account/create', params: from === 'welcome' ? { from } : {} })} />
      </Stack>
      {link.sheet}
    </Screen>
  );
}
