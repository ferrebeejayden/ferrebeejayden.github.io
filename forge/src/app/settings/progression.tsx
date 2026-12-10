/**
 * Settings → Progression: one switch for every game feature, then each part on its own, how the
 * Home status window opens, and recovery breaks. Switching something off hides it everywhere;
 * nothing is deleted, and it comes back as it was (docs/13-PROGRESSION.md).
 */
import { router } from 'expo-router';
import { useState } from 'react';

import { formatDay, today } from '@/core/dates';
import { uuid } from '@/core/ids';
import { endBreak, ongoingBreak, removeBreak, startBreak } from '@/core/progression/breaks';
import { BREAK_REASON_LABELS, BREAK_REASONS, setGameFeatures, type BreakReason, type ProgressionPrefs } from '@/core/progression/prefs';
import { ACHIEVEMENTS, achievementById } from '@/core/progression/achievements';
import { LEVEL_DISCLAIMER } from '@/core/progression/rules';
import { listAchievements } from '@/db/repos/achievements';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { toneColor } from '@/features/profile/settingsGroups';
import { resumeGameFeatures } from '@/features/progression/state';
import { InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { Segmented, SwitchRow } from '@/ui/inputs';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Button, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

/** Saves a change to the current settings (read fresh, so quick taps never undo each other). */
const save = (change: (p: ProgressionPrefs) => ProgressionPrefs) => updatePreferences({ progression: change(getPreferences().progression) });
const set = <K extends keyof ProgressionPrefs>(key: K, value: ProgressionPrefs[K]) => save((p) => ({ ...p, [key]: value }));

/** The master switch: off keeps every part's choice; on brings them back (core/progression/prefs). */
function toggleGameFeatures(on: boolean) {
  save((p) => setGameFeatures(p, on));
  // Levels reached while game features were off aren't announced after the next workout.
  if (on) resumeGameFeatures();
}

export default function ProgressionSettings() {
  const { c } = useTheme();
  const p = usePrefs().progression;
  const day = today();
  const current = ongoingBreak(p);
  const past = p.breaks.filter((b) => b.to != null).reverse();
  const [reason, setReason] = useState<BreakReason>('injury');
  const earned = useLive(() => listAchievements().filter((a) => achievementById(a.id)).length, [], ['achievements']);

  return (
    <Screen back title="Progression" subtitle={p.gameFeatures ? 'Levels, mastery and achievements' : 'Game features are off'}>
      <Group>
        <SwitchRow
          icon="game-controller-outline"
          label="Game features"
          hint={
            p.gameFeatures
              ? 'Levels, XP, attributes, exercise ranks, achievements, level-up animations and games while resting. Turn off for a plain training log.'
              : 'Off: no levels, XP, ranks, achievements, celebrations or rest-time games. Workouts, records and charts are unchanged and nothing is deleted. Switch on and everything comes back as it was.'
          }
          value={p.gameFeatures}
          onChange={toggleGameFeatures}
        />
      </Group>

      {p.gameFeatures && (
        <InfoSection icon="trophy-outline" iconColor={toneColor(c, 'gold')} title="Show" hint="Turning something off hides it everywhere. Nothing is deleted: it comes back as it was.">
          <Group>
            <SwitchRow label="Level and XP" hint="Your overall level, worked out from the workouts and habits you log." value={p.levels} onChange={(v) => set('levels', v)} />
            <SwitchRow label="Attributes" hint="Strength, endurance, consistency, mobility and recovery habits." value={p.attributes} onChange={(v) => set('attributes', v)} />
            <SwitchRow label="Exercise mastery" hint="A level and rank (E to S) for each exercise you train." value={p.mastery} onChange={(v) => set('mastery', v)} />
            <SwitchRow label="Achievements" hint="Milestones you reach, kept in your collection." value={p.achievements} onChange={(v) => set('achievements', v)} />
            <SwitchRow label="Level-up animations" hint="A short celebration after a workout. Always skippable; off with Reduce motion." value={p.levelUpAnimation} onChange={(v) => set('levelUpAnimation', v)} />
            <SwitchRow label="Games while resting" hint="Just for fun: games never give XP or rewards." value={p.minigames} onChange={(v) => set('minigames', v)} />
            <SwitchRow label="Progression with friends" hint="Comparisons and progression leaderboards on Friends. What you share stays off until you choose it there." value={p.social} onChange={(v) => set('social', v)} />
          </Group>
          {p.achievements && (
            <Group>
              <ListRow icon="ribbon-outline" iconColor={toneColor(c, 'gold')} title="Achievements" subtitle={`${earned} of ${ACHIEVEMENTS.length} earned · pinned, upcoming and the full collection`} onPress={() => router.push('/progress/achievements')} />
            </Group>
          )}
        </InfoSection>
      )}

      {p.gameFeatures && (
        <InfoSection icon="person-outline" iconColor={toneColor(c, 'info')} title="Status window on Home">
          <Segmented
            options={[
              { value: 'compact', label: 'Compact' },
              { value: 'expanded', label: 'Expanded' },
            ]}
            value={p.statusStyle}
            onChange={(v) => set('statusStyle', v)}
          />
          <Group>
            <SwitchRow label="Show my avatar" value={p.showAvatar} onChange={(v) => set('showAvatar', v)} />
          </Group>
        </InfoSection>
      )}

      <InfoSection
        icon="bandage-outline"
        iconColor={toneColor(c, 'recovery')}
        title="Recovery break"
        hint={`Injured, ill or travelling? During a break, ${p.gameFeatures ? "a week that misses your weekly target doesn't break your streak, and " : ''}the coach doesn't count planned workouts you miss. Workouts you log still count.`}
      >
        {current ? (
          <Stack gap={space.sm}>
            <Text variant="bodyStrong">
              {BREAK_REASON_LABELS[current.reason]} break since {formatDay(current.from, 'long')}
            </Text>
            <Button title="End break today" icon="checkmark-outline" onPress={() => save((x) => endBreak(x, current.id, day))} />
          </Stack>
        ) : (
          <Stack gap={space.sm}>
            <Row gap={space.xs} wrap accessibilityRole="radiogroup" accessibilityLabel="Reason">
              {BREAK_REASONS.map((r) => (
                <Chip key={r} label={BREAK_REASON_LABELS[r]} selected={reason === r} onPress={() => setReason(r)} />
              ))}
            </Row>
            <Button title="Start a break today" icon="pause-outline" variant="tonal" onPress={() => save((x) => startBreak(x, { id: uuid(), from: day, reason }))} />
          </Stack>
        )}
        {past.length > 0 && (
          <Group>
            {past.slice(0, 8).map((b) => (
              <ListRow
                key={b.id}
                title={`${BREAK_REASON_LABELS[b.reason]} break`}
                subtitle={b.to === b.from ? formatDay(b.from) : `${formatDay(b.from)} – ${formatDay(b.to ?? day)}`}
                icon="time-outline"
                right={<Button title="Remove" size="sm" variant="ghost" onPress={() => save((x) => removeBreak(x, b.id))} accessibilityLabel={`Remove the ${BREAK_REASON_LABELS[b.reason].toLowerCase()} break from ${formatDay(b.from)}`} />}
              />
            ))}
          </Group>
        )}
      </InfoSection>

      {p.gameFeatures && (
        <InfoSection icon="information-circle-outline" iconColor={toneColor(c, 'muted')} title="How it works">
          <Text variant="small" tone="muted">
            XP comes from training days, working sets, your plan, personal records, beating your last performance, cardio, reaching your weekly target, habits, sleep and planned rest. Daily and weekly limits mean more training isn’t worth more than enough training. Food, water, body weight and games never count.
          </Text>
          <Text variant="small" tone="muted">
            {LEVEL_DISCLAIMER}
          </Text>
        </InfoSection>
      )}
    </Screen>
  );
}
