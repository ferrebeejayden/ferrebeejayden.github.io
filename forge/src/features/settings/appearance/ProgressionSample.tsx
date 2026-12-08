/**
 * Settings › Appearance › Style: a live preview of the progression components in the current
 * look (panel, level, XP bar, an attribute, the six rank glyphs, two stat tiles) and a button
 * that plays the level-up celebration. Clearly labelled as a preview with sample values; the
 * real numbers appear only where progression shows the user's own data.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Row, Text } from '@/ui/primitives';
import { AttributeMeter, LevelBadge, LevelUpOverlay, RankBadge, RANKS, StatTile, SystemPanel, XpBar } from '@/ui/progression';
import { useTheme } from '@/ui/theme';

/** Sample values on the real curves (overall level 12 → 13 spans 1,150 XP; attribute level 7 → 8 spans 325). */
const SAMPLE = { level: 12, xp: 340, span: 1150, attr: { level: 7, xp: 210, span: 325, delta: 120 } } as const;

export function ProgressionSample() {
  const { c } = useTheme();
  const [celebrate, setCelebrate] = useState(false);
  return (
    <>
      <SystemPanel
        title="Preview"
        right={
          <Text variant="caption" tone="muted">
            Sample values
          </Text>
        }
      >
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={{ gap: 12 }}>
          <Row gap={14}>
            <LevelBadge level={SAMPLE.level} size="lg" />
            <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
              <Text variant="overline" tone="muted">
                Overall
              </Text>
              <Text variant="h2">{`Level ${SAMPLE.level}`}</Text>
              <XpBar value={SAMPLE.xp} max={SAMPLE.span} level={SAMPLE.level} segments={10} showValue />
            </View>
          </Row>
          <AttributeMeter label="Strength" icon="barbell" level={SAMPLE.attr.level} value={SAMPLE.attr.xp} max={SAMPLE.attr.span} delta={SAMPLE.attr.delta} color={c.muscle.Chest} />
          <View style={{ gap: 6 }}>
            <Text variant="overline" tone="muted">
              Mastery ranks
            </Text>
            <Row justify="space-between">
              {RANKS.map((r) => (
                <RankBadge key={r} rank={r} size="md" />
              ))}
            </Row>
          </View>
          <Row gap={8} align="stretch">
            <StatTile label="Week streak" value="6" unit="weeks" />
            <StatTile label="Records" value="14" delta={{ text: '+2', tone: 'up' }} sub="this month" />
          </Row>
        </View>
        <Button title="Preview level-up" icon="sparkles-outline" variant="tonal" size="sm" onPress={() => setCelebrate(true)} style={{ alignSelf: 'flex-start' }} />
      </SystemPanel>
      <LevelUpOverlay visible={celebrate} kind="level" level={SAMPLE.level + 1} subject="A preview with sample values" detail="+133 XP" onDismiss={() => setCelebrate(false)} />
    </>
  );
}
