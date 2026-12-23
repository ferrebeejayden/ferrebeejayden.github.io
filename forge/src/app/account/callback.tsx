/**
 * Where links in Forge's emails land. Supabase has already done the work (confirmed the email,
 * accepted the change) before redirecting here; this page explains what happened and, for a
 * password reset, asks for the new password.
 *
 * On an iPhone these links open in Safari, which keeps separate storage from the Home Screen app.
 * So this page never links data or turns on sync: it uses the link's session only to set a new
 * password, then signs that browser out again and sends the person back to the app.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { PasswordField } from '@/features/account/fields';
import { getOwner } from '@/features/account/ownership';
import { endSession, parseAuthCallback, passwordProblem, revokeLinkSession, sessionFromCallback, setNewPassword, type AuthCallback } from '@/services/auth';
import { currentSession } from '@/services/supabase';
import { toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const KEPT = 'forge.authCallback';
let read: AuthCallback | null = null;

/**
 * Reads the link once per visit. The screen can mount more than once while the app starts, and
 * the address bar is cleared after the first read, so later mounts (and a reload) reuse what was
 * read. Kept in sessionStorage for this tab only, and dropped once used.
 */
function readLink(): AuthCallback | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const { hash, search } = window.location;
  if (/(access_token|error|message|type)=/.test(hash + search)) {
    const parsed = parseAuthCallback(window.location.href);
    // Only a password reset uses the link's sign-in. Any other link's session is ended on the
    // server and its tokens are never kept.
    if (parsed.kind !== 'recovery' && parsed.accessToken) void revokeLinkSession(parsed.accessToken);
    read = parsed.kind === 'recovery' ? parsed : { ...parsed, accessToken: null, refreshToken: null };
    try {
      window.sessionStorage.setItem(KEPT, JSON.stringify({ ...read, at: Date.now() }));
    } catch {
      // Private mode: the in-memory copy is enough for this visit.
    }
    // The tokens are single-use secrets: take them out of the address bar and history.
    window.history.replaceState(null, '', window.location.pathname);
    return read;
  }
  if (read) return read;
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(KEPT) ?? 'null') as (AuthCallback & { at: number }) | null;
    if (kept && Date.now() - kept.at < 30 * 60_000) return (read = kept);
  } catch {
    // Nothing kept.
  }
  return null;
}

function forgetLink() {
  read = read ? { ...read, accessToken: null, refreshToken: null } : null;
  try {
    window.sessionStorage.removeItem(KEPT);
  } catch {
    // Nothing kept.
  }
}

export default function AuthCallbackScreen() {
  const [link] = useState(readLink);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [ready, setReady] = useState<boolean | string>(false);
  const recovery = link?.kind === 'recovery' && !link.error;

  // A reset link carries a short-lived session: start it so the password can be changed.
  useEffect(() => {
    if (!recovery || !link) return;
    // A second mount after the tokens were used: the session they started is already there.
    if (!link.accessToken) {
      void currentSession().then((sess) => setReady(sess ? true : 'This link was already used. Ask for a new one.'));
      return;
    }
    void sessionFromCallback(link).then((r) => {
      // The tokens are used up either way; the session (if any) is now in the auth client.
      forgetLink();
      setReady(r.error ?? true);
    });
  }, [recovery, link]);

  const home = () => (getOwner() ? router.replace('/') : router.replace('/account/sign-in'));

  if (!link || link.error)
    return (
      <Screen title="Link didn’t work" back={false}>
        <Card>
          <Stack gap={space.sm}>
            <Text variant="small" tone="muted">
              {link?.error ?? 'This page is opened by links in Forge’s emails.'} Links work once and expire after about an hour.
            </Text>
            <Button title="Sign in" onPress={() => router.replace('/account/sign-in')} />
            <Button title="Reset password" variant="secondary" onPress={() => router.replace('/account/forgot')} />
          </Stack>
        </Card>
      </Screen>
    );

  if (recovery) {
    const problem = password ? passwordProblem(password) : null;
    return (
      <Screen title={done ? 'Password changed' : 'Choose a new password'} back={false}>
        {done ? (
          <Card>
            <Stack gap={space.sm}>
              <Text variant="small" tone="muted">
                {done}
              </Text>
              <Button title="Sign in" onPress={() => router.replace('/account/sign-in')} />
            </Stack>
          </Card>
        ) : ready === true ? (
          <Stack gap={space.md}>
            <PasswordField value={password} onChange={setPassword} label="New password" isNew error={problem} />
            <Button
              title="Save new password"
              loading={busy}
              disabled={!password || !!problem}
              onPress={async () => {
                setBusy(true);
                const err = await setNewPassword(password);
                // This browser was signed in only to change the password.
                await endSession();
                setBusy(false);
                if (err) return toast(err);
                setDone('Your new password is saved. Go back to Forge (on an iPhone, the Forge icon on your Home Screen) and sign in with it.');
              }}
            />
          </Stack>
        ) : (
          <Text tone="muted">{typeof ready === 'string' ? ready : 'Opening the link…'}</Text>
        )}
      </Screen>
    );
  }

  const message =
    link.kind === 'signup'
      ? 'Your email is confirmed. Go back to Forge and tap “I’ve confirmed”, or sign in. On an iPhone, open Forge from your Home Screen.'
      : link.kind === 'email_change'
        ? 'Your new email address is confirmed. Use it the next time you sign in.'
        : link.message
          ? `${link.message}.`
          : 'Done. Go back to Forge to continue.';
  return (
    <Screen title={link.kind === 'signup' ? 'Email confirmed' : 'All set'} back={false}>
      <Card>
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            {message}
          </Text>
          <Button title={getOwner() ? 'Open Forge' : 'Sign in here'} variant="secondary" onPress={home} />
        </Stack>
      </Card>
    </Screen>
  );
}
