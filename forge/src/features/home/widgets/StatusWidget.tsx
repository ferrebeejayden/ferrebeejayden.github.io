/**
 * The status window: Home's personal progression panel (Forge 1.4, first on the default Home).
 *
 *   Compact (default): avatar (when "Show my avatar" is on and the profile has one), name,
 *   level badge, the highest exercise rank and how many exercises hold it, the XP bar to the
 *   next level and a small row of the top attributes.
 *   Expanded: adds every attribute's meter, recent achievements and the next milestone.
 *
 * The chevron switches between the two and saves it (Settings → Progression → Status window
 * shows the same choice). Tapping the panel opens the progression screen. Every part follows its
 * switch; with nothing logged it shows the real start, "Level 1 · 0 / 50 XP", and what earns XP
 * (each a link to log it), no sample numbers (audit HH-9).
 * Progression comes from the shared cache (useProgression), never recomputed per widget.
 */
import { router } from 'expo-router';
import { useContext } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { ATTRIBUTES } from '@/core/progression/rules';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { useEarnedAchievements, useUpcomingAchievements, NextMilestoneList, RecentAchievementsList } from '@/features/progression/AchievementBits';
import { ATTRIBUTE_ABBR, ATTRIBUTE_SHORT, rankHolders, startStatus, statusLabel, statusModel, type StatusAttribute, type StatusModel } from '@/features/progression/model';
import { StarterChips, StarterHeading, StartXpBar } from '@/features/progression/StartBits';
import { ATTRIBUTE_GAIN_NOTE, ATTRIBUTE_ICONS, attributeColor, attributeGain, attributeRoute, LEVEL_ROUTE } from '@/features/progression/ui';
import { useProgression, useProgressionPending } from '@/features/progression/useProgression';
import { resolvedAvatar } from '@/features/profile/AvatarEditor';
import { tutorialAnchor } from '@/features/tutorial/anchors';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { Avatar } from '@/ui/Avatar';
import { readableOn, withAlpha } from '@/ui/color';
import { AttributeMeter, LevelBadge, RankBadge, SystemPanel, XpBar } from '@/ui/progression';
import { Button, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { WidgetPressContext } from '../WidgetCard';

/** Saves the compact/expanded choice (read fresh, so it never undoes another progression setting). */
export function setStatusStyle(style: 'compact' | 'expanded') {
  updatePreferences({ progression: { ...getPreferences().progression, statusStyle: style } });
}

export function StatusWidget({ style }: { style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const p = prefs.progression;
  const profile = useProfile();
  const state = useProgression();
  // Until the first computation (just after Home first paints): a placeholder, not "Log a workout".
  const pending = useProgressionPending();
  const model = statusModel(state, p);
  const expanded = p.statusStyle === 'expanded';
  const { onLongPress } = useContext(WidgetPressContext);
  const name = profile.display_name?.trim() || null;
  const avatar = p.showAvatar && profile.avatar && profile.avatar.kind !== 'none' ? resolvedAvatar(profile.avatar) : null;

  const toggle = (
    <View style={{ marginVertical: -12, marginRight: -10 }}>
      <IconButton
        name={expanded ? 'chevron-up' : 'chevron-down'}
        size={18}
        color={c.textMuted}
        label={expanded ? 'Show the compact status window' : 'Show the expanded status window'}
        onPress={() => setStatusStyle(expanded ? 'compact' : 'expanded')}
      />
    </View>
  );

  // The panel's header (with the compact/expanded switch) stays outside the button that opens
  // the progression screen: a button inside a button is invalid on the web.
  return (
    <View {...tutorialAnchor('home.status')} style={[{ flex: 1 }, style]}>
      <SystemPanel title="Status" tone="accent" right={pending || model.empty ? undefined : toggle} style={{ flex: 1 }}>
        {!pending && model.empty ? (
          // Nothing earned yet: the empty state has its own button, so the panel isn't one.
          <EmptyStatus avatar={avatar} name={name} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={pending ? `${name ? `${name}. ` : ''}Status, loading. Opens your progression.` : statusLabel(model, name, p)}
            onPress={() => router.push(LEVEL_ROUTE)}
            onLongPress={onLongPress}
            delayLongPress={450}
            style={({ pressed }) => [{ flexGrow: 1 }, pressed && { opacity: 0.9 }]}
            {...insetFocus}
          >
            {pending ? <PendingStatus avatar={avatar} name={name} /> : <StatusBody model={model} expanded={expanded} avatar={avatar} name={name} />}
          </Pressable>
        )}
      </SystemPanel>
    </View>
  );
}

function Identity({ avatar, name, model }: { avatar: ReturnType<typeof resolvedAvatar>; name: string | null; model: StatusModel }) {
  const { c } = useTheme();
  const streak = model.streak;
  return (
    <Row gap={space.md}>
      {avatar && <Avatar avatar={avatar} name={name} size={56} label="" hideWhenNone />}
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text variant="h2" numberOfLines={1}>
          {name ?? 'Your status'}
        </Text>
        {streak ? (
          <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
            {streak.onBreak ? (
              <Text variant="caption" tone="muted">
                On a recovery break
              </Text>
            ) : (
              <>
                {streak.weeks > 0 && (
                  <Row gap={3}>
                    <Icon name="flame" size={14} color={c.warning} />
                    <Text variant="caption" weight="700" tabular>
                      {streak.weeks}-week streak
                    </Text>
                  </Row>
                )}
                <WeekDots done={streak.thisWeek} target={streak.target} />
              </>
            )}
          </Row>
        ) : null}
      </View>
      {model.level && <LevelBadge level={model.level.level} size="lg" />}
    </Row>
  );
}

/** "2 of 4 this week" as dots, one per training day of the weekly target. */
function WeekDots({ done, target }: { done: number; target: number }) {
  const { c } = useTheme();
  const n = Math.max(1, Math.min(7, target));
  return (
    <Row gap={4} accessible accessibilityLabel={`${done} of ${target} training days this week`}>
      {Array.from({ length: n }, (_, i) => (
        <View key={i} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: i < done ? c.accent : 'transparent', borderWidth: 1.5, borderColor: i < done ? c.accent : c.borderStrong }} />
      ))}
      <Text variant="caption" tone="muted" tabular style={{ marginLeft: 2 }}>
        {done}/{target} this week
      </Text>
    </Row>
  );
}

function RankLine({ model }: { model: StatusModel }) {
  if (!model.rank) return null;
  return (
    <Row gap={space.sm}>
      <RankBadge rank={model.rank.rank} size="sm" accessibilityLabel="" />
      <Text variant="small" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
        <Text variant="smallStrong">Highest rank {model.rank.rank}</Text>
        <Text variant="small" tone="muted">
          {` · ${rankHolders(model.rank)}`}
        </Text>
      </Text>
    </Row>
  );
}


/**
 * The stat strip: every attribute in a fixed order (so they never swap places), each with its
 * icon, level and progress to the next level. An attribute with nothing counted yet shows a dash,
 * never a number.
 */
function AttributeRow({ attributes }: { attributes: readonly StatusAttribute[] }) {
  const { c, ui } = useTheme();
  if (!attributes.length) return null;
  return (
    <Row gap={6} align="stretch">
      {ATTRIBUTES.map((key) => {
        const a = attributes.find((x) => x.key === key);
        const color = attributeColor(c, key);
        return (
          <View
            key={key}
            style={{ flex: 1, minWidth: 0, alignItems: 'center', paddingTop: 8, paddingBottom: 7, gap: 2, borderRadius: ui.controlRadius, backgroundColor: withAlpha(color, a ? 0.1 : 0.04) }}
            accessible
            accessibilityLabel={a ? `${a.label} level ${a.level}` : `${ATTRIBUTE_SHORT[key]}: nothing counted yet`}
          >
            <Icon name={ATTRIBUTE_ICONS[key]} size={15} color={a ? readableOn(color, c.surface) : c.textFaint} />
            <Text variant="metric" tabular style={{ fontSize: 20, lineHeight: 24 }} tone={a ? undefined : 'faint'}>
              {a ? a.level : '–'}
            </Text>
            <Text variant="overline" tone="muted" style={{ fontSize: 9.5, lineHeight: 12, letterSpacing: 0.8 }}>
              {ATTRIBUTE_ABBR[key]}
            </Text>
            <View style={{ width: '62%', height: 3, borderRadius: 2, backgroundColor: withAlpha(c.text, 0.08), overflow: 'hidden', marginTop: 3 }}>
              {a && <View style={{ width: `${Math.round(Math.max(0.04, a.progress) * 100)}%`, height: 3, backgroundColor: color }} />}
            </View>
          </View>
        );
      })}
    </Row>
  );
}

function StatusBody({ model, expanded, avatar, name }: { model: StatusModel; expanded: boolean; avatar: ReturnType<typeof resolvedAvatar>; name: string | null }) {
  const { c } = useTheme();
  const p = usePrefs().progression;
  const { wide } = useBreakpoint();
  return (
    <Stack gap={space.md} style={{ flexGrow: 1 }}>
      <Identity avatar={avatar} name={name} model={model} />
      {model.level && (
        <XpBar
          value={model.level.into}
          max={model.level.span}
          level={model.level.level}
          size="md"
          label={`${model.level.xpToGo.toLocaleString('en-GB')} XP to level ${model.level.level + 1}`}
          showValue
          accessibilityLabel="Experience to the next level"
        />
      )}
      <RankLine model={model} />
      {expanded ? (
        <>
          {model.attributes.length > 0 && (
            <Stack gap={2}>
              <Row justify="space-between" gap={space.sm}>
                <Text variant="overline" tone="muted">
                  Attributes
                </Text>
                <Text variant="caption" tone="muted">
                  {ATTRIBUTE_GAIN_NOTE}
                </Text>
              </Row>
              {model.attributes.map((a) => (
                <AttributeMeter
                  key={a.key}
                  label={a.label}
                  level={a.level}
                  value={a.into}
                  max={a.span}
                  delta={attributeGain(a.last28Xp)}
                  icon={ATTRIBUTE_ICONS[a.key]}
                  color={attributeColor(c, a.key)}
                  onPress={() => router.push(attributeRoute(a.key))}
                />
              ))}
            </Stack>
          )}
          {p.achievements && <StatusAchievements />}
        </>
      ) : (
        <>
          {/* On wide screens the card shares a row with taller ones: show the next milestone in
              that space, and keep the attribute row on the bottom edge. */}
          {wide && p.achievements && <NextUp />}
          <View style={{ marginTop: 'auto' }}>
            <AttributeRow attributes={model.attributes} />
          </View>
        </>
      )}
    </Stack>
  );
}

/** Compact, wide screens: the closest achievement still to earn (not a level one: the XP bar
 *  above already shows that). */
function NextUp() {
  const p = usePrefs().progression;
  const next = useUpcomingAchievements(useProgression(), p, 4).filter((u) => u.achievement.category !== 'level');
  if (!next.length) return null;
  return <NextMilestoneList items={next.slice(0, 1)} dense />;
}

/** Expanded only: the two latest achievements and the closest next one. */
function StatusAchievements() {
  const p = usePrefs().progression;
  const state = useProgression();
  const recent = useEarnedAchievements(p, 2);
  const next = useUpcomingAchievements(state, p, 1);
  if (!recent.length && !next.length) return null;
  return (
    <Stack gap={space.md}>
      {recent.length > 0 && (
        <Stack gap={space.xs}>
          <Text variant="overline" tone="muted">
            Recent achievements
          </Text>
          <RecentAchievementsList items={recent} dense />
        </Stack>
      )}
      {next.length > 0 && (
        <Stack gap={space.xs}>
          <Text variant="overline" tone="muted">
            Next milestone
          </Text>
          <NextMilestoneList items={next} dense />
        </Stack>
      )}
    </Stack>
  );
}

/** Shown for the moment before the first computation: the compact layout's shape, no numbers. */
function PendingStatus({ avatar, name }: { avatar: ReturnType<typeof resolvedAvatar>; name: string | null }) {
  const { c, ui } = useTheme();
  const bar = { height: 10, borderRadius: 5, backgroundColor: c.border } as const;
  return (
    <Stack gap={space.md}>
      <Row gap={space.md}>
        {avatar && <Avatar avatar={avatar} name={name} size={52} label="" hideWhenNone />}
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          <Text variant="h2" numberOfLines={1}>
            {name ?? 'Your status'}
          </Text>
          <View style={[bar, { width: '55%' }]} />
        </View>
      </Row>
      <View style={bar} />
      <Row gap={space.sm}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ flex: 1, height: 50, borderRadius: ui.controlRadius, borderWidth: 1, borderColor: c.border }} />
        ))}
      </Row>
    </Stack>
  );
}

/** Nothing earned yet: Level 1 at 0 XP (levels on) and what earns XP, each a link. No samples. */
function EmptyStatus({ avatar, name }: { avatar: ReturnType<typeof resolvedAvatar>; name: string | null }) {
  const p = usePrefs().progression;
  const start = startStatus(p);
  return (
    <Stack gap={space.md}>
      <Row gap={space.md}>
        {avatar && <Avatar avatar={avatar} name={name} size={52} label="" hideWhenNone />}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          {start.level ? (
            <>
              <Text variant="h2" numberOfLines={1}>
                {name ?? 'Your status'}
              </Text>
              <Text variant="small" tone="muted" tabular>
                {start.title}
              </Text>
            </>
          ) : (
            <>
              <Text variant="h3">{start.title}</Text>
              <Text variant="small" tone="muted">
                {start.message}
              </Text>
            </>
          )}
        </View>
        {start.level && <LevelBadge level={start.level.level} size="lg" />}
      </Row>
      <StartXpBar start={start} />
      <StarterHeading start={start} />
      <StarterChips start={start} />
      {!start.starters.length && (
        <Button title="Progression settings" icon="settings-outline" size="sm" variant="tonal" onPress={() => router.push('/settings/progression')} style={{ alignSelf: 'flex-start' }} />
      )}
    </Stack>
  );
}
