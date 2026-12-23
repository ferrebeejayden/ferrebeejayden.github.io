/**
 * Forge accounts: email + password through Supabase Auth.
 *
 * Every function returns a plain-language message on failure (null on success) and never throws,
 * so screens can show the message as is. Links in emails come back to /account/callback (see
 * parseAuthCallback); on an iPhone they open in Safari, not in the Home Screen app, so the
 * callback page tells the person to return to Forge instead of starting a second copy there.
 *
 * Signing in links the account to this device (features/account/ownership.ts decides what happens
 * to data already on the device); signing out keeps the data unless the person asks to remove it.
 */
import type { AuthError, Session } from '@supabase/supabase-js';

import { currentSession, supabase } from '@/services/supabase';

export const MIN_PASSWORD = 8;
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());

/** Why a password can't be used, or null. */
export function passwordProblem(pw: string, email = ''): string | null {
  if (pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (pw.length > 72) return 'Use at most 72 characters.';
  if (email && pw.trim().toLowerCase() === email.trim().toLowerCase()) return 'Don’t use your email address as the password.';
  return null;
}

/** Where email links send the browser: this app's /account/callback page. */
export function callbackUrl(): string {
  const base = (process.env.EXPO_BASE_URL ?? '').replace(/\/$/, '');
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://ferrebeejayden.github.io';
  // A real file in the PWA build (scripts/build-pwa.mjs), so the link's fragment never reaches a server.
  return `${origin}${base}/account/callback/`;
}

/** Plain-language message for an Auth error. */
export function authMessage(e: AuthError | Error | null | undefined, fallback = 'Something went wrong. Try again.'): string {
  if (!e) return fallback;
  const code = (e as AuthError).code ?? '';
  const status = (e as AuthError).status;
  const msg = e.message ?? '';
  if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) return 'That email and password don’t match an account.';
  if (code === 'email_not_confirmed' || /email not confirmed/i.test(msg)) return 'Confirm your email first: open the link we sent you, then sign in again.';
  if (code === 'user_already_exists' || /already registered/i.test(msg)) return 'An account with this email already exists. Sign in instead.';
  if (code === 'weak_password' || /password should/i.test(msg)) return msg || 'Choose a stronger password.';
  if (code === 'email_address_not_authorized' || /not authorized/i.test(msg)) return 'Forge’s server can’t send email to this address yet. Its owner needs to set up email sending (custom SMTP).';
  if (code === 'over_email_send_rate_limit' || /email rate limit/i.test(msg)) return 'Too many emails were sent recently. Wait a while, then try again.';
  if (code === 'over_request_rate_limit' || status === 429) return 'Too many attempts. Wait a minute, then try again.';
  if (code === 'same_password') return 'That’s your current password. Choose a new one.';
  if (code === 'email_address_invalid' || /invalid format|email address .* is invalid/i.test(msg)) return 'That email address doesn’t look right.';
  if (code === 'otp_expired' || /expired/i.test(msg)) return 'That link has expired or was already used. Ask for a new one.';
  if (code === 'session_not_found' || code === 'refresh_token_not_found') return 'You were signed out. Sign in again.';
  if (/fetch|network|load failed|timed? ?out/i.test(msg)) return 'You appear to be offline. Try again when you’re connected.';
  return msg || fallback;
}

const NOT_SET_UP = 'Accounts aren’t set up in this copy of Forge.';

export interface SignUpResult {
  error: string | null;
  /** Email confirmation is required before signing in (the usual case). */
  needsConfirmation: boolean;
  session: Session | null;
}

export async function signUp(email: string, password: string): Promise<SignUpResult> {
  const sb = supabase();
  if (!sb) return { error: NOT_SET_UP, needsConfirmation: false, session: null };
  const problem = passwordProblem(password, email);
  if (problem) return { error: problem, needsConfirmation: false, session: null };
  try {
    const { data, error } = await sb.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: callbackUrl() } });
    if (error) return { error: authMessage(error), needsConfirmation: false, session: null };
    return { error: null, needsConfirmation: !data.session, session: data.session };
  } catch (e) {
    return { error: authMessage(e as Error), needsConfirmation: false, session: null };
  }
}

export async function signIn(email: string, password: string): Promise<{ error: string | null; session: Session | null; unconfirmed?: boolean }> {
  const sb = supabase();
  if (!sb) return { error: NOT_SET_UP, session: null };
  try {
    const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) return { error: authMessage(error), session: null, unconfirmed: error.code === 'email_not_confirmed' || /not confirmed/i.test(error.message) };
    return { error: null, session: data.session };
  } catch (e) {
    return { error: authMessage(e as Error), session: null };
  }
}

export async function resendConfirmation(email: string): Promise<string | null> {
  const sb = supabase();
  if (!sb) return NOT_SET_UP;
  try {
    const { error } = await sb.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: callbackUrl() } });
    return error ? authMessage(error) : null;
  } catch (e) {
    return authMessage(e as Error);
  }
}

/** Sends a password-reset link. Says nothing about whether the account exists. */
export async function sendPasswordReset(email: string): Promise<string | null> {
  const sb = supabase();
  if (!sb) return NOT_SET_UP;
  try {
    const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: callbackUrl() });
    return error ? authMessage(error) : null;
  } catch (e) {
    return authMessage(e as Error);
  }
}

/** Sets a new password for the signed-in person (after a reset link, or from Account). */
export async function setNewPassword(password: string): Promise<string | null> {
  const sb = supabase();
  if (!sb) return NOT_SET_UP;
  const s = await currentSession();
  const problem = passwordProblem(password, s?.user.email ?? '');
  if (problem) return problem;
  try {
    const { error } = await sb.auth.updateUser({ password });
    return error ? authMessage(error) : null;
  } catch (e) {
    return authMessage(e as Error);
  }
}

/** Checks the current password before a sensitive change (password, account deletion). */
export async function confirmPassword(password: string): Promise<string | null> {
  const s = await currentSession();
  if (!s?.user.email) return 'You’re not signed in.';
  const r = await signIn(s.user.email, password);
  if (r.error) return r.unconfirmed ? r.error : /don’t match/.test(r.error) ? 'That’s not your current password.' : r.error;
  if (r.session && r.session.user.id !== s.user.id) return 'That password belongs to a different account.';
  return null;
}

export async function changePassword(current: string, next: string): Promise<string | null> {
  const wrong = await confirmPassword(current);
  if (wrong) return wrong;
  return setNewPassword(next);
}

/**
 * Starts an email change. Supabase sends confirmation links to the new address (and, with secure
 * email change on, to the current one too); the change happens once they are opened.
 */
export async function changeEmail(email: string): Promise<string | null> {
  const sb = supabase();
  if (!sb) return NOT_SET_UP;
  if (!validEmail(email)) return 'That email address doesn’t look right.';
  try {
    const { error } = await sb.auth.updateUser({ email: email.trim() }, { emailRedirectTo: callbackUrl() });
    return error ? authMessage(error) : null;
  } catch (e) {
    return authMessage(e as Error);
  }
}

/** The signed-in account, if any (anonymous assistant sessions don't count). */
export async function signedInAccount(): Promise<{ id: string; email: string; pendingEmail: string | null } | null> {
  const s = await currentSession();
  if (!s || s.user.is_anonymous || !s.user.email) return null;
  return { id: s.user.id, email: s.user.email, pendingEmail: s.user.new_email ?? null };
}

/**
 * The account as the server sees it now (picks up an email change confirmed elsewhere). Falls
 * back to the saved session when offline; null when signed out or the account no longer exists.
 */
export async function refreshAccount(): Promise<{ id: string; email: string; pendingEmail: string | null } | null> {
  const cached = await signedInAccount();
  const sb = supabase();
  if (!cached || !sb) return cached;
  try {
    const { data, error } = await sb.auth.getUser();
    if (error) {
      // 401/403: the session was revoked or the account deleted on another device.
      if (error.status === 401 || error.status === 403 || /does not exist|not found/i.test(error.message)) {
        // The account itself is gone (deleted on another device): this device keeps its data but is
        // no longer tied to an account that can't sign in again, so another account can be used here.
        if ((error as { code?: string }).code === 'user_not_found' || /does not exist/i.test(error.message)) await forgetDeletedOwner(cached.id);
        await endSession();
        return null;
      }
      return cached;
    }
    const u = data.user;
    return u?.email ? { id: u.id, email: u.email, pendingEmail: u.new_email ?? null } : cached;
  } catch {
    return cached;
  }
}

/**
 * Ends, on the server, the sign-in an email link started without touching this browser's own
 * session (a confirmation link signs the person in, but Forge doesn't use that sign-in).
 */
export async function revokeLinkSession(accessToken: string): Promise<void> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return;
  try {
    await fetch(`${url.replace(/\/$/, '')}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${accessToken}` } });
  } catch {
    // Offline: the session expires by itself.
  }
}

/** Ends the session on this device only (other devices stay signed in). */
export async function endSession(): Promise<void> {
  try {
    await supabase()?.auth.signOut({ scope: 'local' });
  } catch {
    // Offline: the local session is removed anyway.
  }
}

/**
 * Deletes the account and everything stored for it on the server. Tries the database function
 * first and falls back to the delete-account edge function (older server setups).
 */
export async function deleteServerAccount(): Promise<string | null> {
  const sb = supabase();
  if (!sb) return NOT_SET_UP;
  const s = await currentSession();
  if (!s) return 'You’re not signed in.';
  try {
    const { error } = await sb.rpc('delete_my_account');
    if (!error) {
      await afterAccountDeleted();
      return null;
    }
    const missing = error.code === 'PGRST202' || error.code === '42883' || error.code === '42501';
    if (!missing) return authMessage(new Error(error.message), 'The server couldn’t delete the account. Try again.');
  } catch (e) {
    return authMessage(e as Error, 'You appear to be offline. Nothing was deleted.');
  }
  const { deleteAccount } = await import('@/services/account');
  const err = await deleteAccount();
  if (!err) await afterAccountDeleted();
  return err;
}

/** The account is gone: this device keeps its data as a guest device. */
async function forgetDeletedOwner(userId: string): Promise<void> {
  const [{ getOwner, clearOwner }, { updatePreferences }, { forgetSocialCache }] = await Promise.all([import('@/features/account/ownership'), import('@/db/repos/settings'), import('@/features/social/autopost')]);
  if (getOwner()?.id !== userId) return;
  clearOwner();
  updatePreferences({ sync_enabled: false });
  forgetSocialCache();
}

async function afterAccountDeleted(): Promise<void> {
  const [{ updatePreferences }, { kvDelete, kvSet }, { forgetSocialCache }] = await Promise.all([import('@/db/repos/settings'), import('@/db/helpers'), import('@/features/social/autopost')]);
  updatePreferences({ sync_enabled: false });
  kvSet('sync.cursor', null);
  kvDelete('account.owner');
  forgetSocialCache();
  await endSession();
}

// ───────────── Email links ─────────────

export type CallbackKind = 'signup' | 'recovery' | 'email_change' | 'magiclink' | 'invite' | 'unknown';

export interface AuthCallback {
  kind: CallbackKind;
  accessToken: string | null;
  refreshToken: string | null;
  /** Error from the link (expired, already used…), in plain language. */
  error: string | null;
  /** Informational message (the first half of a two-step email change). */
  message: string | null;
}

/** Reads what Supabase put in the URL after an email link (fragment, or query on errors). */
export function parseAuthCallback(href: string): AuthCallback {
  const u = new URL(href, 'https://x.invalid');
  const p = new URLSearchParams(u.hash.replace(/^#/, ''));
  for (const [k, v] of u.searchParams) if (!p.has(k)) p.set(k, v);
  const type = p.get('type') ?? '';
  const kind: CallbackKind = (['signup', 'recovery', 'email_change', 'magiclink', 'invite'] as const).find((k) => k === type) ?? 'unknown';
  const errDesc = p.get('error_description') ?? p.get('error') ?? null;
  const errCode = p.get('error_code') ?? '';
  return {
    kind,
    accessToken: p.get('access_token'),
    refreshToken: p.get('refresh_token'),
    error: errDesc ? authMessage(Object.assign(new Error(errDesc.replace(/\+/g, ' ')), { code: errCode }) as unknown as AuthError) : null,
    message: p.get('message')?.replace(/\+/g, ' ') ?? null,
  };
}

/** Starts the session an email link carries. */
export async function sessionFromCallback(c: AuthCallback): Promise<{ error: string | null; session: Session | null }> {
  const sb = supabase();
  if (!sb) return { error: NOT_SET_UP, session: null };
  if (!c.accessToken || !c.refreshToken) return { error: c.error ?? 'This link has no sign-in details.', session: null };
  try {
    const { data, error } = await sb.auth.setSession({ access_token: c.accessToken, refresh_token: c.refreshToken });
    return error ? { error: authMessage(error), session: null } : { error: null, session: data.session };
  } catch (e) {
    return { error: authMessage(e as Error), session: null };
  }
}
