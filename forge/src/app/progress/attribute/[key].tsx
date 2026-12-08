/**
 * One attribute (Forge 1.4): its level and XP, the next level, what counted toward it in the
 * last 4 weeks, its history (the last 26 weeks), what it counts (ATTRIBUTE_BASIS), how to raise
 * it (ATTRIBUTE_TIPS) and its milestones, every fifth level. Opened from the status window, the
 * progression screen and the attribute widgets.
 *
 * Only the user's own XP: with nothing counted yet it says so and shows the tips, never a sample
 * history. Attributes describe practice in Forge, not the body (LEVEL_DISCLAIMER).
 */
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { formatDay, MONTHS_SHORT, parseDay, type DayKey } from '@/core/dates';
import { ATTRIBUTE_BASIS, ATTRIBUTE_LABELS, ATTRIBUTE_TIPS, ATTRIBUTES, type Attribute } from '@/core/progression/rules';
import type { AttributeState } from '@/core/progression/types';
import { NextMilestoneList, RecentAchievementsList, useEarnedAchievements, useUpcomingAchievements } from '@/features/progression/AchievementBits';
import { ATTRIBUTE_ACHIEVEMENT_CATEGORIES, attributeHistory, attributeMilestones, historyHasData, recentAttributeGains } from '@/features/progression/model';
import { ATTRIBUTE_ICONS, attributeColor, LEVEL_ROUTE, LevelDisclaimer, weekLabel } from '@/features/progression/ui';
import { useProgressionWithEvents } from '@/features/progression/useProgression';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { BarChart, LineChart } from '@/ui/charts';
import { IconTile } from '@/ui/components';
import { EmptyState, Screen } from '@/ui/layout';
import { LevelBadge, SystemPanel, XpBar } from '@/ui/progression';
import { Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const n = (v: number) => Math.round(v).toLocaleString('en-GB');
const isAttribute = (v: unknown): v is Attribute => typeof v === 'string' && (ATTRIBUTES as readonly string[]).includes(v);
const shortDate = (k: DayKey) => {
  const d = parseDay(k);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
};

export default function AttributeScreen() {
  const { c } = useTheme();
  const { key } = useLocalSearchParams<{ key?: string }>();
  const p = usePrefs().progression;
  const state = useProgressionWithEvents();

  if (!isAttribute(key))
    return (
      <Screen back title="Attribute">
        <EmptyState
          icon="help-circle-outline"
          title="No such attribute"
          message="Forge has five attributes: strength, endurance, consistency, mobility and recovery habits."
          action="Open progression"
          onAction={() => router.replace(LEVEL_ROUTE)}
        />
      </Screen>
    );

  const label = ATTRIBUTE_LABELS[key];
  if (!p.attributes)
    return (
      <Screen back title={label}>
        <EmptyState
          icon="toggle-outline"
          title="Attributes are switched off"
          message="Switch Attributes on in Settings → Progression to see them. Nothing was deleted."
          action="Progression settings"
          onAction={() => router.push('/settings/progression')}
        />
      </Screen>
    );

  const a = state?.attributes.find((x) => x.key === key) ?? null;
  const counted = !!a && a.xp > 0;
  const color = attributeColor(c, key);

  return (
    <Screen back title={label} subtitle="Attribute" width="default">
      <Stack gap={space.lg}>
        {a && counted ? (
          <LevelPanel a={a} color={color} />
        ) : (
          <SystemPanel title={label}>
            <Row gap={space.md} align="flex-start">
              <IconTile icon={ATTRIBUTE_ICONS[key]} color={color} size={40} iconSize={20} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text variant="h3">Nothing counted toward it yet</Text>
                <Text variant="small" tone="muted">
                  Its level and history start with the first thing that counts. Here’s what does.
                </Text>
              </View>
            </Row>
          </SystemPanel>
        )}

        <SystemPanel title="What counts">
          <Text variant="body">{ATTRIBUTE_BASIS[key]}</Text>
        </SystemPanel>

        {a && counted && <Recent attribute={key} />}
        {a && counted && <History a={a} color={color} />}

        <SystemPanel title="How to raise it">
          <Stack gap={space.sm}>
            {ATTRIBUTE_TIPS[key].map((tip) => (
              <Row key={tip} gap={space.sm} align="flex-start">
                <Icon name="checkmark-circle-outline" size={18} color={color} style={{ marginTop: 1 }} />
                <Text variant="small" style={{ flex: 1 }}>
                  {tip}
                </Text>
              </Row>
            ))}
          </Stack>
        </SystemPanel>

        <Milestones a={a} attribute={key} color={color} />
        <LevelDisclaimer />
      </Stack>
    </Screen>
  );
}

function LevelPanel({ a, color }: { a: AttributeState; color: string }) {
  return (
    <SystemPanel title="Level" tone="accent">
      <Row gap={space.lg}>
        <LevelBadge level={a.level} size="lg" />
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text variant="h2">Level {a.level}</Text>
          <Text variant="small" tone="muted">
            {n(a.xp)} XP in total
          </Text>
          {a.levelSince && (
            <Text variant="caption" tone="muted">
              Reached {formatDay(a.levelSince, 'long')}
            </Text>
          )}
        </View>
      </Row>
      <XpBar value={a.xp - a.levelXp} max={a.nextXp - a.levelXp} level={a.level} segments={10} color={color} label={`To level ${a.level + 1}`} showValue accessibilityLabel={`${a.label} experience to the next level`} />
      <Text variant="caption" tone="muted">
        {n(Math.max(0, a.nextXp - a.xp))} XP to level {a.level + 1}
        {a.last28Xp > 0 ? ` · ${n(a.last28Xp)} XP in the last 4 weeks` : ' · nothing in the last 4 weeks'}
      </Text>
    </SystemPanel>
  );
}

/** What counted in the last 28 days, day by day, newest first. */
function Recent({ attribute }: { attribute: Attribute }) {
  const state = useProgressionWithEvents();
  const today = useToday();
  const gains = recentAttributeGains(state?.events, attribute, today, 28);
  return (
    <SystemPanel title="Last 4 weeks">
      {gains.length ? (
        <Stack gap={space.sm}>
          {gains.slice(0, 10).map((g) => (
            <View key={g.day} accessible accessibilityLabel={`${formatDay(g.day)}: ${n(g.total)} XP, ${g.sources.map((s) => s.label).join(', ')}`} style={{ gap: 1 }}>
              <Row gap={space.sm}>
                <Text variant="smallStrong" style={{ flex: 1 }}>
                  {formatDay(g.day)}
                </Text>
                <Text variant="smallStrong" tabular>
                  +{n(g.total)} XP
                </Text>
              </Row>
              <Text variant="caption" tone="muted" numberOfLines={2}>
                {g.sources.map((s) => `${s.label} ${n(s.xp)}`).join(' · ')}
              </Text>
            </View>
          ))}
          {gains.length > 10 && (
            <Text variant="caption" tone="muted">
              And {gains.length - 10} more {gains.length - 10 === 1 ? 'day' : 'days'}.
            </Text>
          )}
        </Stack>
      ) : (
        <Text variant="small" tone="muted">
          Nothing counted toward it in the last 4 weeks.
        </Text>
      )}
    </SystemPanel>
  );
}

/** Total XP over the last 26 weeks (from the first week with any) and XP a week for the last 8. */
function History({ a, color }: { a: AttributeState; color: string }) {
  const h = attributeHistory(a);
  if (!historyHasData(h) && a.xp <= 0) return null;
  // Start one week before the first week with XP, so the line doesn't begin with months at zero.
  const first = Math.max(0, h.findIndex((x) => x.xp > 0) - 1);
  const line = h.slice(first);
  const bars = h.slice(-8);
  return (
    <SystemPanel title="History">
      {historyHasData(h) ? (
        <>
          <Text variant="overline" tone="muted">
            Total XP
          </Text>
          <LineChart
            series={[{ points: line.map((x, i) => ({ x: i, y: x.total })), color, area: true, name: a.label }]}
            height={150}
            formatX={(i) => (line[Math.round(i)] ? shortDate(line[Math.round(i)].week) : '')}
            formatTooltip={(pt) => {
              const w = line[Math.round(pt.x)];
              return w ? `Week of ${shortDate(w.week)}: ${n(w.total)} XP, level ${w.level}` : '';
            }}
            emptyText="Not enough history yet"
          />
          <Text variant="overline" tone="muted">
            XP a week
          </Text>
          <BarChart bars={bars.map((w) => ({ label: weekLabel(w.week), value: w.xp, color }))} height={110} formatValue={(v) => n(v)} />
          <Text variant="caption" tone="muted">
            Each bar is the XP that counted toward {a.label.toLowerCase()} that week.
          </Text>
        </>
      ) : (
        <Text variant="small" tone="muted">
          Nothing counted toward it in the last 26 weeks.
        </Text>
      )}
    </SystemPanel>
  );
}

function Milestones({ a, attribute, color }: { a: AttributeState | null; attribute: Attribute; color: string }) {
  const { c } = useTheme();
  const p = usePrefs().progression;
  const state = useProgressionWithEvents();
  const cats = ATTRIBUTE_ACHIEVEMENT_CATEGORIES[attribute];
  const earned = useEarnedAchievements(p, 40)
    .filter((e) => cats.includes(e.achievement.category))
    .slice(0, 3);
  const next = useUpcomingAchievements(state, p, 40)
    .filter((u) => cats.includes(u.achievement.category))
    .slice(0, 2);
  const levels = a && a.xp > 0 ? attributeMilestones(a, 2, 2) : [];
  const achievements = p.achievements && (earned.length > 0 || next.length > 0);
  if (!levels.length && !achievements) return null;
  return (
    <SystemPanel title="Milestones" tone="gold">
      {levels.length > 0 && (
        <Stack gap={space.sm}>
          {levels.map((m) => (
            <Row key={m.level} gap={space.sm} accessible accessibilityLabel={m.reached ? `Level ${m.level}, reached` : `Level ${m.level}, ${n(m.xpToGo)} XP to go`}>
              <Icon name={m.reached ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={m.reached ? color : c.textFaint} />
              <Text variant={m.reached ? 'small' : 'smallStrong'} style={{ flex: 1 }}>
                Level {m.level}
              </Text>
              <Text variant="small" tone="muted" tabular>
                {m.reached ? 'Reached' : `${n(m.xpToGo)} XP to go`}
              </Text>
            </Row>
          ))}
        </Stack>
      )}
      {achievements && earned.length > 0 && (
        <Stack gap={space.xs}>
          <Text variant="overline" tone="muted">
            Earned
          </Text>
          <RecentAchievementsList items={earned} dense />
        </Stack>
      )}
      {achievements && next.length > 0 && (
        <Stack gap={space.xs}>
          <Text variant="overline" tone="muted">
            Next to aim for
          </Text>
          <NextMilestoneList items={next} dense />
        </Stack>
      )}
    </SystemPanel>
  );
}
