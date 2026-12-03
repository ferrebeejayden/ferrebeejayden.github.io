/**
 * Share plain text (a workout, a report) from any platform. Native uses the system share
 * sheet. The web uses the Web Share API where the browser has it (mobile Safari and Chrome),
 * otherwise copies to the clipboard, and as a last resort downloads a .txt file, so the
 * button always does something visible.
 */
import { Platform, Share } from 'react-native';

export type ShareOutcome = 'shared' | 'copied' | 'downloaded' | 'cancelled' | 'failed';

/** Short user-facing confirmation for an outcome, or null when nothing should be said. */
export function shareMessage(o: ShareOutcome): string | null {
  return o === 'copied' ? 'Copied to the clipboard' : o === 'downloaded' ? 'Saved as a text file' : o === 'failed' ? 'Could not share. Try again.' : null;
}

export async function shareText(opts: { title: string; message: string; filename?: string }): Promise<ShareOutcome> {
  if (Platform.OS !== 'web') {
    try {
      const r = await Share.share({ message: opts.message, title: opts.title });
      return r.action === Share.dismissedAction ? 'cancelled' : 'shared';
    } catch {
      return 'failed';
    }
  }
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav?.share) {
    try {
      await nav.share({ title: opts.title, text: opts.message });
      return 'shared';
    } catch (e) {
      // The user closed the sheet: not an error. Anything else falls through to the clipboard.
      if ((e as { name?: string })?.name === 'AbortError') return 'cancelled';
    }
  }
  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(opts.message);
      return 'copied';
    } catch {
      // Clipboard can be blocked (permissions, insecure context): fall back to a download.
    }
  }
  try {
    const blob = new Blob([opts.message], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      opts.filename ??
      `${
        opts.title
          .replace(/[^\w\- ]+/g, '')
          .trim()
          .replace(/\s+/g, '-')
          .toLowerCase() || 'forge'
      }.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}
