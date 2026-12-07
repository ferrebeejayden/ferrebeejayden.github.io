/**
 * Check this device (Profile): the physical-device checklist (src/data/deviceChecks.ts) with
 * pass / problem / skip and a note per check. Results stay on this device; "Share results"
 * sends a summary with the version and device details.
 */
import { router } from 'expo-router';
import { useState } from 'react';

import { checksFor, resultsMarkdown, type CheckResult, type CheckStatus, type DeviceCheck } from '@/data/deviceChecks';
import { kvGet, kvSet } from '@/db/helpers';
import { diagnostics } from '@/features/app/diagnostics';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePwa } from '@/services/pwa';
import { shareMessage, shareText } from '@/services/share';
import { APP_VERSION } from '@/services/version';
import { confirm, TextField, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const KEY = 'devicetest.results';
type Results = Record<string, CheckResult | undefined>;

const LABEL: Record<CheckStatus, string> = { pass: 'Works', fail: 'Problem', skip: 'Skip' };

export default function DeviceTest() {
  const { c } = useTheme();
  const tone = toneColor(c, 'muted');
  const pwa = usePwa();
  const checks = checksFor(pwa.env.platform);
  const results = useLive(() => kvGet<Results>(KEY, {}), [], [`kv:${KEY}`]) ?? {};
  const done = checks.filter((c) => results[c.id]).length;
  const fails = checks.filter((c) => results[c.id]?.status === 'fail').length;

  const save = (id: string, r: CheckResult | undefined) => kvSet(KEY, { ...kvGet<Results>(KEY, {}), [id]: r });

  const share = async () => {
    const text = resultsMarkdown(checks, results, diagnostics());
    const msg = shareMessage(await shareText({ title: `Forge ${APP_VERSION} device test`, message: text, filename: 'forge-device-test.md' }));
    if (msg) toast(msg);
  };

  const areas = [...new Set(checks.map((c) => c.area))];
  return (
    <Screen back title="Test on this phone" subtitle="A quick checklist for this device">
      <Card>
        <Stack gap={space.sm}>
          <Text variant="small">Work through these on your own phone, in the installed app where you can. Mark each one and add a note when something isn’t right. Results stay on this phone until you share them.</Text>
          <Row justify="space-between">
            <Text variant="smallStrong" accessibilityLabel={`${done} of ${checks.length} checked, ${fails} problems`}>
              {done} of {checks.length} checked
            </Text>
            <Text variant="small" tone={fails ? 'warning' : 'muted'}>
              {fails ? `${fails} problem${fails > 1 ? 's' : ''}` : 'No problems yet'}
            </Text>
          </Row>
          <ProgressBar value={checks.length ? done / checks.length : 0} />
          <Button title="Share results" icon="share-outline" full disabled={!done} onPress={() => void share()} />
          <Button title="Report a problem" icon="bug-outline" variant="secondary" full onPress={() => router.push('/settings/report')} />
        </Stack>
      </Card>
      {areas.map((a) => (
        <InfoSection icon="checkbox-outline" iconColor={tone} title={a} key={a}>
          {checks
            .filter((c) => c.area === a)
            .map((c) => (
              <CheckCard key={c.id} check={c} result={results[c.id]} onChange={(r) => save(c.id, r)} />
            ))}
        </InfoSection>
      ))}
      {done > 0 && (
        <Button
          title="Start over"
          variant="ghost"
          onPress={async () => {
            if (await confirm({ title: 'Clear all results?', message: 'Your Forge data isn’t affected, only these test marks.', confirm: 'Clear', destructive: true })) kvSet(KEY, {});
          }}
        />
      )}
    </Screen>
  );
}

function CheckCard({ check, result, onChange }: { check: DeviceCheck; result?: CheckResult; onChange: (r: CheckResult | undefined) => void }) {
  const [note, setNote] = useState(result?.note ?? '');
  const set = (status: CheckStatus) => onChange(result?.status === status ? undefined : { status, note: note.trim() || undefined, at: Date.now() });
  return (
    <Card accessibilityLabel={`${check.title}: ${result ? LABEL[result.status] : 'not tested'}`}>
      <Stack gap={space.sm}>
        <Text variant="bodyStrong">{check.title}</Text>
        {check.how.map((h, i) => (
          <Text key={i} variant="small">
            {check.how.length > 1 ? `${i + 1}. ` : ''}
            {h}
          </Text>
        ))}
        <Text variant="small" tone="muted">
          Should: {check.expect}
        </Text>
        <Row gap={space.xs}>
          {(['pass', 'fail', 'skip'] as const).map((s) => {
            const on = result?.status === s;
            return (
              <Button
                key={s}
                title={LABEL[s]}
                size="sm"
                icon={s === 'pass' ? 'checkmark' : s === 'fail' ? 'alert-circle-outline' : 'remove'}
                variant={on ? (s === 'fail' ? 'danger' : s === 'pass' ? 'primary' : 'tonal') : 'secondary'}
                accessibilityLabel={`${check.title}: ${LABEL[s]}`}
                accessibilityState={{ selected: on }}
                style={{ flex: 1 }}
                onPress={() => set(s)}
              />
            );
          })}
        </Row>
        {(result?.status === 'fail' || note) && (
          <TextField
            label="What went wrong?"
            value={note}
            onChangeText={setNote}
            onBlur={() => result && onChange({ ...result, note: note.trim() || undefined })}
            multiline
            placeholder="What you did, what happened, what you expected"
          />
        )}
      </Stack>
    </Card>
  );
}
