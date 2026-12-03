/**
 * Deleting the Forge account (the optional email sign-in used by sync and Friends). Calls the
 * delete-account edge function, which removes every server row the account owns and then the
 * sign-in. Data on this device is never touched; the person keeps using Forge offline.
 */
import { kvSet } from '@/db/helpers';
import { updatePreferences } from '@/db/repos/settings';
import { forgetSocialCache } from '@/features/social/autopost';
import { currentSession, functionUrl, supabase } from '@/services/supabase';

export async function deleteAccount(): Promise<string | null> {
  const url = functionUrl('delete-account');
  const session = await currentSession();
  if (!url || !session) return 'Not signed in.';
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ confirm: 'DELETE' }) });
  } catch {
    return 'You appear to be offline. Nothing was deleted.';
  }
  const body = (await res.json().catch(() => null)) as { deleted?: boolean; error?: string } | null;
  if (!res.ok || !body?.deleted) return body?.error ?? `The server could not delete the account (${res.status}). Try again.`;
  updatePreferences({ sync_enabled: false });
  kvSet('sync.cursor', null);
  forgetSocialCache();
  // The session's user no longer exists; drop it locally (the server call may fail, that's fine).
  await supabase()
    ?.auth.signOut({ scope: 'local' })
    .catch(() => {});
  return null;
}
