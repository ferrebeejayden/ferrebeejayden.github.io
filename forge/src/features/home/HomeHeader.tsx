/**
 * Home's header: profile picture, the date (with the sync state when there is an account) and a
 * greeting in one compact block, the assistant
 * (only when it is turned on and available) and Edit Home. Below it, a slot for overall
 * progression that renders only when real, computed data exists (see progression.ts).
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { formatDay, type DayKey } from '@/core/dates';
import { SyncBadge } from '@/features/account/SyncBadge';
import { XP } from '@/core/progression/rules';
import { LEVEL_ROUTE } from '@/features/progression/ui';
import { useProgression } from '@/features/progression/useProgression';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { aiAvailable } from '@/services/ai/client';
import { resolvedAvatar } from '@/features/profile/AvatarEditor';
import { Avatar } from '@/ui/Avatar';
import { Button, Icon, IconButton, ProgressBar, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { greeting } from './dates';
import { QuickLogSheet } from './QuickLogSheet';
import { progressionLine, progressionSummary } from './progression';

const AVATAR = 44;

export function HomeHeader({ date, onEdit }: { date: DayKey; onEdit: () => void }) {
  const prefs = usePrefs();
  const profile = useProfile();
  const { c } = useTheme();
  const assistant = prefs.ai_enabled && aiAvailable();
  const [logging, setLogging] = useState(false);
  return (
    <View style={{ paddingTop: space.sm, gap: space.sm }}>
      <Row gap={space.md}>
        <Pressable
          onPress={() => router.push('/profile')}
          accessibilityRole="button"
          accessibilityLabel={profile.display_name ? `Profile, ${profile.display_name}` : 'Profile'}
          style={({ pressed }) => ({ width: touch.min, height: touch.min, borderRadius: touch.min / 2, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}
          {...insetFocus}
        >
          <Avatar avatar={resolvedAvatar(profile.avatar)} name={profile.display_name} size={AVATAR} label="" />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Row gap={space.sm} style={{ alignItems: 'center' }}>
            <Text variant="overline" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
              {formatDay(date, 'long')}
            </Text>
            <SyncBadge />
          </Row>
          <Text variant="h1" accessibilityRole="header">
            {greeting(profile.display_name)}
          </Text>
        </View>
        <Row gap={0} style={{ marginRight: -space.sm }}>
          {assistant && <IconButton name="sparkles-outline" label="Assistant" onPress={() => router.push('/assistant')} />}
          <Pressable
            onPress={() => setLogging(true)}
            accessibilityRole="button"
            accessibilityLabel="Quick log"
            style={({ pressed }) => ({ width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}
            {...insetFocus}
          >
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="add" size={24} color={c.onAccent} />
            </View>
          </Pressable>
        </Row>
      </Row>
      <ProgressionSlot />
      <QuickLogSheet visible={logging} onClose={() => setLogging(false)} date={date} />
    </View>
  );
}

/**
 * Level and attributes, once something has been logged that earns XP (never a placeholder).
 * Hidden when levels are turned off, and when Home shows the status widget, which has them.
 * Opens the progression screen.
 */
export function ProgressionSlot() {
  const { c, ui } = useTheme();
  const prefs = usePrefs();
  const state = useProgression();
  const statusShown = prefs.dashboard.some((w) => w.id === 'status' && w.visible);
  const s = statusShown ? null : progressionSummary(state, prefs.progression);
  // Nothing earned yet: one quiet line with the real starting point (level 1, 0 XP) and how XP comes.
  if (!s && !statusShown && state && prefs.progression.levels && state.overall.xp <= 0) {
    const line = `Level ${state.overall.level} · ${state.overall.xp} / ${state.overall.nextXp} XP`;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`${line}. A workout earns ${XP.trainingDay.xp} or more XP. Opens your progression.`} onPress={() => router.push(LEVEL_ROUTE)} hitSlop={4} {...insetFocus}>
        <Row gap={space.sm} style={{ alignItems: 'center' }}>
          <Text variant="caption" weight="700">
            {line}
          </Text>
          <Text variant="caption" tone="faint" numberOfLines={1} style={{ flexShrink: 1 }}>
            {`A workout earns ${XP.trainingDay.xp}+ XP`}
          </Text>
        </Row>
      </Pressable>
    );
  }
  if (!s) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${progressionLine(s)}. ${s.basis}. Opens your progression.`}
      onPress={() => router.push(LEVEL_ROUTE)}
      style={({ pressed }) => [{ gap: 6, padding: space.md, borderRadius: ui.cardRadius, backgroundColor: c.surface, borderWidth: ui.borderWidth, borderColor: c[ui.borderTone] }, pressed && { opacity: 0.85 }]}
      {...insetFocus}
    >
      <Row justify="space-between" gap={space.sm}>
        <Text variant="smallStrong">Level {s.level}</Text>
        <Text variant="caption" tone="muted" style={{ flexShrink: 1, textAlign: 'right' }}>
          {s.attributes
            .slice(0, 3)
            .map((a) => `${a.label} ${a.level}`)
            .join(' · ')}
        </Text>
      </Row>
      {s.toNext != null && <ProgressBar value={s.toNext} height={4} />}
      <Text variant="caption" tone="faint">
        {s.basis}
      </Text>
    </Pressable>
  );
}

/** Edit mode's header: what you're doing, and Cancel / Done. */
export function EditHeader({ onCancel, onDone }: { onCancel: () => void; onDone: () => void }) {
  return (
    <View style={{ paddingTop: space.sm, gap: 2 }}>
      <Row gap={space.sm} style={{ minHeight: touch.min }}>
        <Text variant="h1" accessibilityRole="header" style={{ flex: 1 }}>
          Edit Home
        </Text>
        <Button title="Cancel" variant="ghost" size="sm" onPress={onCancel} accessibilityLabel="Cancel editing Home" />
        <Button title="Done" size="sm" onPress={onDone} accessibilityLabel="Done editing Home" />
      </Row>
    </View>
  );
}
