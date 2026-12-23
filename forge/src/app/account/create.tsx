/**
 * Create an account: email + password, then "Check your email". The person confirms in the email
 * (on an iPhone the link opens in Safari), comes back and taps "I've confirmed", which signs in
 * here with the password they just typed (kept in memory only, never saved).
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { EmailField, PasswordField } from '@/features/account/fields';
import { leaveAccountFlow, useAccountLink, type AccountEntry } from '@/features/account/link';
import { passwordProblem, resendConfirmation, signIn, signUp, validEmail } from '@/services/auth';
import { backendConfigured } from '@/services/supabase';
import { toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const RESEND_WAIT_S = 60;

export default function CreateAccount() {
  const { from: fromParam } = useLocalSearchParams<{ from?: string }>();
  const from: AccountEntry = fromParam === 'welcome' ? 'welcome' : 'account';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const link = useAccountLink(from);
  const problem = password ? passwordProblem(password, email) : null;
  const ready = validEmail(email) && !passwordProblem(password, email);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  if (!backendConfigured())
    return (
      <Screen back title="Create an account">
        <Text tone="muted">Accounts aren’t set up in this copy of Forge. Everything still works on this device; export a backup now and then to keep it safe.</Text>
      </Screen>
    );

  const create = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const r = await signUp(email, password);
    setBusy(false);
    if (r.error) return toast(r.error);
    if (r.session) return void link.begin({ id: r.session.user.id, email: r.session.user.email ?? email.trim() });
    setSentTo(email.trim());
    setWait(RESEND_WAIT_S);
  };

  const confirmed = async () => {
    setBusy(true);
    const r = await signIn(sentTo ?? email, password);
    setBusy(false);
    if (r.unconfirmed) return toast('Not confirmed yet. Open the link in the email we sent, then try again.');
    if (r.error || !r.session) return toast(r.error ?? 'Couldn’t sign in. Try again.');
    await link.begin({ id: r.session.user.id, email: r.session.user.email ?? sentTo ?? email.trim() });
  };

  if (sentTo)
    return (
      <Screen back title="Check your email" subtitle={sentTo} onBack={() => setSentTo(null)}>
        <Card>
          <Stack gap={space.sm}>
            <Text variant="bodyStrong">Confirm your email to finish</Text>
            <Text variant="small" tone="muted">
              We sent a link to {sentTo}. Open it, then come back here and tap “I’ve confirmed”. On an iPhone the link opens in Safari: that’s fine, just return to Forge afterwards.
            </Text>
            <Text variant="caption" tone="faint">
              No email after a few minutes? Check your spam folder. If you already have an account with this address, sign in instead.
            </Text>
          </Stack>
        </Card>
        <Button title="I’ve confirmed" icon="checkmark-circle-outline" loading={busy || link.busy != null} onPress={() => void confirmed()} />
        {!!link.busy && (
          <Text variant="small" tone="muted" center>
            {link.busy}
          </Text>
        )}
        <Button
          title={wait > 0 ? `Resend the email (${wait} s)` : 'Resend the email'}
          variant="secondary"
          disabled={wait > 0 || busy}
          onPress={async () => {
            const err = await resendConfirmation(sentTo);
            if (err) return toast(err);
            toast('Sent again.');
            setWait(RESEND_WAIT_S);
          }}
        />
        <Button title="Use a different email" variant="ghost" onPress={() => setSentTo(null)} />
        {from === 'welcome' && (
          <Stack gap={space.xs}>
            <Button title="Set up Forge while you wait" variant="ghost" icon="arrow-forward-outline" onPress={() => leaveAccountFlow('welcome')} />
            <Text variant="caption" tone="faint" center>
              Everything you add is kept. Sign in later from Profile › Account to move it into your account.
            </Text>
          </Stack>
        )}
        {link.sheet}
      </Screen>
    );

  return (
    <Screen back title="Create an account" subtitle="Keep your data safe and use Forge on more than one device">
      <Stack gap={space.md}>
        <EmailField value={email} onChange={setEmail} />
        <PasswordField value={password} onChange={setPassword} isNew error={problem} onSubmit={() => void create()} />
        <Button title="Create account" loading={busy} disabled={!ready} onPress={() => void create()} />
        <Text variant="caption" tone="faint">
          Your data is saved on this device and copied to your account so it’s there on your other devices. Free. No ads, and your data is never sold. Progress photos stay on this device.
        </Text>
        <Button title="I already have an account" variant="ghost" onPress={() => router.replace({ pathname: '/account/sign-in', params: from === 'welcome' ? { from } : {} })} />
      </Stack>
      {link.sheet}
    </Screen>
  );
}
