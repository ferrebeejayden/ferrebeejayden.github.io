/**
 * The problem report offered by the crash screen (pure). It carries the error and the app and
 * device details from diagnostics(), never workouts, food, body data, names or ids of records.
 * Nothing is sent: the user opens a pre-filled GitHub issue and can read it before posting.
 */
import { githubIssueUrl, reportBody, reportTitle } from '@/core/app/feedback';

const MAX_MESSAGE = 300;
const MAX_STACK_LINES = 6;

/** Long numbers and record ids could identify data; they are masked. Emails too. */
function scrub(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ''); // eslint-disable-line no-control-regex
}

export function crashSummary(error: Error): string {
  const message = scrub(`${error.name || 'Error'}: ${error.message || 'no message'}`).slice(0, MAX_MESSAGE);
  const stack = scrub(error.stack ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith(error.name))
    .slice(0, MAX_STACK_LINES);
  return [message, ...stack.map((l) => `    ${l}`)].join('\n');
}

export function crashReportText(error: Error, diagnostics: string[]): { title: string; body: string } {
  const report = { what: 'The app showed “Something went wrong”.', where: '```\n' + crashSummary(error) + '\n```' };
  return { title: reportTitle({ what: 'the app showed “Something went wrong”' }), body: reportBody(report, diagnostics) };
}

export function crashIssueUrl(error: Error, diagnostics: string[]): string {
  const r = crashReportText(error, diagnostics);
  return githubIssueUrl(r.title, r.body);
}
