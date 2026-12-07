/**
 * Report a problem: a short form whose text, plus the version, build and device details, can be
 * shared (Messages, Mail …), copied, or opened as a pre-filled GitHub issue. Nothing is sent
 * automatically and no workouts, food or body data are included.
 */
import { useMemo, useState } from 'react';
import { Linking } from 'react-native';

import { githubIssueUrl, reportBody, reportTitle, type ProblemReport } from '@/core/app/feedback';
import { diagnostics } from '@/features/app/diagnostics';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { shareMessage, shareText } from '@/services/share';
import { TextField, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function Report() {
  const { c } = useTheme();
  const tone = toneColor(c, 'warning');
  const [r, setR] = useState<ProblemReport>({ what: '', expected: '', steps: '', where: '' });
  const diag = useMemo(() => diagnostics(), []);
  const ready = r.what.trim().length > 0;
  const body = () => reportBody(r, diagnostics());
  const field = (k: keyof ProblemReport) => (v: string) => setR((x) => ({ ...x, [k]: v }));

  return (
    <Screen back title="Report a problem" subtitle="Tell us what went wrong">
      <Text variant="small" tone="muted">
        Something broken, confusing or slow? Describe it here. A screenshot helps a lot: take one and attach it when you send the report.
      </Text>
      <TextField label="What happened?" value={r.what} onChangeText={field('what')} multiline placeholder="For example: the rest timer stopped when I locked the phone" />
      <TextField label="What did you expect? (optional)" value={r.expected} onChangeText={field('expected')} multiline />
      <TextField label="Steps to make it happen again (optional)" value={r.steps} onChangeText={field('steps')} multiline placeholder={'1. Start a workout\n2. …'} />
      <TextField label="Where in the app? (optional)" value={r.where} onChangeText={field('where')} placeholder="Screen or tab" />

      <InfoSection icon="send-outline" iconColor={tone} title="Send it">
        <Stack gap={space.sm}>
          <Button
            title="Share report"
            icon="share-outline"
            full
            disabled={!ready}
            onPress={async () => {
              const msg = shareMessage(await shareText({ title: reportTitle(r), message: `${reportTitle(r)}\n\n${body()}`, filename: 'forge-problem-report.txt' }));
              if (msg) toast(msg);
            }}
          />
          <Text variant="caption" tone="faint">
            Opens your phone’s share sheet (Messages, Mail, Notes …) so you can send it to whoever looks after Forge.
          </Text>
          <Button title="Open a GitHub issue" icon="logo-github" variant="secondary" full disabled={!ready} onPress={() => void Linking.openURL(githubIssueUrl(reportTitle(r), body()))} />
          <Text variant="caption" tone="warning">
            GitHub issues are public. Needs a free GitHub account. Don’t include health details, weights or anything personal.
          </Text>
        </Stack>
      </InfoSection>

      <InfoSection icon="information-circle-outline" iconColor={tone} title="Included automatically" hint="No workouts, food, body data or your name.">
        <Card>
          <Stack gap={2}>
            {diag.map((d, i) => (
              <Text key={i} variant="caption" tone="muted" selectable>
                {d}
              </Text>
            ))}
          </Stack>
        </Card>
      </InfoSection>
    </Screen>
  );
}
