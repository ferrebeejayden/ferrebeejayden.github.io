/**
 * Problem reports (pure): the text that gets shared, and a pre-filled GitHub issue link.
 * Reports carry the app version, build and device details, never workouts, food or body data.
 */
/** Where "Open a GitHub issue" files reports. Issues there are public. */
export const FEEDBACK_REPO = 'ferrebeejayden/ferrebeejayden.github.io';
/** GitHub rejects very long URLs; keep the prefilled body well under its limit. */
const MAX_BODY = 5500;

export interface ProblemReport {
  what: string;
  expected?: string;
  steps?: string;
  where?: string;
}

export function reportTitle(r: ProblemReport): string {
  const first = r.what.trim().split(/\n/)[0].replace(/\s+/g, ' ');
  return `Forge: ${first.length > 70 ? first.slice(0, 67).trimEnd() + '…' : first || 'problem report'}`;
}

export function reportBody(r: ProblemReport, diagnostics: string[]): string {
  const section = (h: string, t?: string) => (t && t.trim() ? [`### ${h}`, '', t.trim(), ''] : []);
  return [
    ...section('What happened', r.what),
    ...section('What I expected', r.expected),
    ...section('Steps to make it happen again', r.steps),
    ...section('Where in the app', r.where),
    '### Device and version',
    '',
    ...diagnostics.map((d) => `- ${d}`),
    '',
  ].join('\n');
}

export function githubIssueUrl(title: string, body: string, repo = FEEDBACK_REPO): string {
  const b = body.length > MAX_BODY ? body.slice(0, MAX_BODY) + '\n\n(cut short — paste the rest from the copied report)' : body;
  return `https://github.com/${repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(b)}`;
}
