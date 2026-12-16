/**
 * The start of progression (audit HH-9): before anything earns XP the status window, the level
 * screen and Profile show the real starting point, Level 1 at 0 of 50 XP (levels on), and what
 * earns the first XP, each one a link to where it is logged. The numbers are the rules' own
 * (startStatus, XP_STARTERS); nothing is a sample. With levels off there is no level or XP.
 */
import { router, type Href } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Group, ListRow } from '@/ui/layout';
import type { IconName } from '@/ui/primitives';
import { Icon, Row, Text } from '@/ui/primitives';
import { XpBar } from '@/ui/progression';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';
import { withAlpha } from '@/ui/color';

import { starterDetail, starterXpText, type StartStatus, type XpStarter } from './model';

export const STARTER_ICONS: Record<XpStarter['key'], IconName> = {
  workout: 'barbell-outline',
  steps: 'footsteps-outline',
  sleep: 'moon-outline',
  habit: 'checkmark-done-outline',
  checkin: 'pulse-outline',
};

/** Where each first action is logged. */
export const STARTER_ROUTES: Record<XpStarter['key'], Href> = {
  workout: '/training',
  steps: '/health/activity',
  sleep: '/health/sleep',
  habit: '/health/habits',
  checkin: '/health/recovery',
};

const ACTIONS: Record<XpStarter['key'], string> = {
  workout: 'Start a workout',
  steps: 'Log steps',
  sleep: 'Log sleep',
  habit: 'Add a habit',
  checkin: 'Do a check-in',
};

function useStarterColor() {
  const { c } = useTheme();
  return (k: XpStarter['key']) => (k === 'workout' ? c.accent : k === 'steps' ? c.category.cardio : k === 'sleep' || k === 'checkin' ? c.category.recovery : c.success);
}

/** Level 1's XP bar: 0 of 50, "50 XP to level 2". Nothing with levels off. */
export function StartXpBar({ start, size = 'md' }: { start: StartStatus; size?: 'md' | 'lg' }) {
  if (!start.level) return null;
  const { level, xp, next } = start.level;
  return <XpBar value={xp} max={next} level={level} size={size} label={`${next.toLocaleString('en-GB')} XP to level ${level + 1}`} showValue accessibilityLabel="Experience to the next level" />;
}

/**
 * What earns XP as small links that wrap (the Home status window): icon, what to log, its XP
 * (levels on only). Each opens where it is logged.
 */
export function StarterChips({ start }: { start: StartStatus }) {
  const { c, ui } = useTheme();
  const color = useStarterColor();
  if (!start.starters.length) return null;
  return (
    <Row gap={6} wrap style={{ rowGap: 0 }}>
      {start.starters.map((s) => (
        <Pressable
          key={s.key}
          accessibilityRole="link"
          accessibilityLabel={`${ACTIONS[s.key]}${start.showXp ? `: ${s.label.toLowerCase()} earns ${s.xp} XP${s.orMore ? ' or more' : ''}` : ''}`}
          onPress={() => router.push(STARTER_ROUTES[s.key])}
          // A 44 px tall touch target around a 36 px chip (hitSlop does nothing on the web).
          style={{ minHeight: 44, justifyContent: 'center' }}
          {...insetFocus}
        >
          {({ pressed }) => (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                minHeight: 36,
                paddingHorizontal: 10,
                borderRadius: ui.controlRadius,
                backgroundColor: withAlpha(color(s.key), pressed ? 0.2 : 0.1),
              }}
            >
              <Icon name={STARTER_ICONS[s.key]} size={15} color={color(s.key)} />
              <Text variant="caption" weight="600">
                {s.label}
              </Text>
              {start.showXp && (
                <Text variant="caption" tone="muted" tabular>
                  {starterXpText(s)}
                </Text>
              )}
            </View>
          )}
        </Pressable>
      ))}
    </Row>
  );
}

/** What earns XP as a list (the level screen): what counts, its XP and a link to log it. */
export function StarterList({ start }: { start: StartStatus }) {
  const color = useStarterColor();
  if (!start.starters.length) return null;
  return (
    <Group>
      {start.starters.map((s) => (
        <ListRow
          key={s.key}
          icon={STARTER_ICONS[s.key]}
          iconColor={color(s.key)}
          title={s.label}
          subtitle={starterDetail(s, start.showXp)}
          subtitleLines={3}
          value={start.showXp ? starterXpText(s) : undefined}
          onPress={() => router.push(STARTER_ROUTES[s.key])}
          accessibilityLabel={`${s.label}. ${starterDetail(s, start.showXp)}${start.showXp ? ` ${s.xp} XP${s.orMore ? ' or more' : ''}.` : ''} ${ACTIONS[s.key]}`}
        />
      ))}
    </Group>
  );
}

/** Overline used above the starters. */
export function StarterHeading({ start }: { start: StartStatus }) {
  if (!start.starters.length) return null;
  return (
    <View style={{ marginBottom: -space.xs }}>
      <Text variant="overline" tone="muted">
        {start.showXp ? 'What earns XP' : 'Start with'}
      </Text>
    </View>
  );
}
