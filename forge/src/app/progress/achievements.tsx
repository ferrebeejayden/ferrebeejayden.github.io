/**
 * Achievements: the permanent collection. Pinned first (up to three), then the most recent,
 * the next few to aim for with their real progress, and the whole catalogue by category with
 * the day each was earned or how far along it is. Tapping one opens its detail (what it takes,
 * pin or unpin, and a share card for earned ones). Opening the screen marks newly earned
 * achievements as seen. With achievements switched off in Settings → Progression it says so and
 * links there; nothing is deleted.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';

import { ACHIEVEMENTS } from '@/core/progression/achievements';
import { markAchievementsSeen } from '@/db/repos/achievements';
import { AchievementSheet } from '@/features/achievements/AchievementSheet';
import { earnedCount, groupByCategory, pinnedEntries, recentlyEarned, unseenIds, type BoardEntry } from '@/features/achievements/model';
import { AchievementTile, UpcomingRow } from '@/features/achievements/parts';
import { useAchievements } from '@/features/achievements/useAchievements';
import { syncProgression } from '@/features/progression/state';
import { usePrefs } from '@/hooks/usePrefs';
import { IconTile } from '@/ui/components';
import { Screen } from '@/ui/layout';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { SystemPanel } from '@/ui/progression';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

/** Tiles per row for the content width (3 on phones). */
function columnsFor(width: number): number {
  if (width >= 1100) return 6;
  if (width >= 768) return 5;
  // Phones get three: two-line titles ("First personal record") fit without being cut.
  return width >= 520 ? 4 : 3;
}

function Grid({ entries, cols, fresh, onOpen }: { entries: BoardEntry[]; cols: number; fresh: ReadonlySet<string>; onOpen: (id: string) => void }) {
  const rows: BoardEntry[][] = [];
  for (let i = 0; i < entries.length; i += cols) rows.push(entries.slice(i, i + cols));
  return (
    <Stack gap={2}>
      {rows.map((r, i) => (
        <Row key={i} gap={2} align="flex-start">
          {r.map((e) => (
            <AchievementTile key={e.achievement.id} entry={e} fresh={fresh.has(e.achievement.id)} onPress={() => onOpen(e.achievement.id)} />
          ))}
          {/* Keep the last row's tiles the same width as the others. */}
          {Array.from({ length: cols - r.length }, (_, k) => (
            <View key={`pad${k}`} style={{ flex: 1 }} />
          ))}
        </Row>
      ))}
    </Stack>
  );
}

export default function Achievements() {
  const { c } = useTheme();
  const on = usePrefs().progression.achievements;
  const data = useAchievements(3);
  const { width } = useWindowDimensions();
  const cols = columnsFor(Math.min(width, 920));
  const [openId, setOpenId] = useState<string | null>(null);
  // Achievements new since they were last shown keep a "New" badge for this visit.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());

  // Anything met but not stored yet (the after-save catch-up is deferred) is stored now.
  useEffect(() => {
    if (!on) return;
    try {
      syncProgression();
    } catch {
      // Best effort: the catch-up after the next write stores it.
    }
  }, [on]);

  // Shown means seen: mark them once they're on screen.
  const unseen = on && data ? unseenIds(data.board) : [];
  const unseenKey = unseen.join(',');
  useEffect(() => {
    if (!unseenKey) return;
    const ids = unseenKey.split(',');
    setFresh((f) => new Set([...f, ...ids]));
    markAchievementsSeen(ids);
  }, [unseenKey]);

  if (!on) {
    return (
      <Screen back title="Achievements">
        <Card style={{ gap: space.md }}>
          <Row gap={space.md} align="flex-start">
            <IconTile icon="ribbon-outline" color={c.textMuted} />
            <Stack gap={4} style={{ flex: 1 }}>
              <Text variant="h3">Achievements are switched off</Text>
              <Text variant="small" tone="muted">
                Turn them on in Settings → Progression to see your collection. Nothing was deleted: it comes back as it was.
              </Text>
            </Stack>
          </Row>
          <Button title="Open Settings → Progression" icon="settings-outline" variant="secondary" onPress={() => router.push('/settings/progression')} />
        </Card>
      </Screen>
    );
  }

  if (!data) return <Screen back title="Achievements">{null}</Screen>;

  const board = data.board;
  const earned = earnedCount(board);
  const pinned = pinnedEntries(board);
  const recent = recentlyEarned(board, cols);
  const groups = groupByCategory(board);
  const open = openId ? (board.find((e) => e.achievement.id === openId) ?? null) : null;
  const rankExercise = open?.earned?.detail?.exerciseId ? data.state.mastery.find((m) => m.exerciseId === open.earned!.detail!.exerciseId)?.name : null;

  return (
    <Screen back title="Achievements" subtitle={`${earned} of ${ACHIEVEMENTS.length} earned · a permanent collection`} width="default">
      {pinned.length > 0 && (
        <SystemPanel title="Pinned" tone="accent">
          <Grid entries={pinned} cols={Math.max(3, cols - 1)} fresh={fresh} onOpen={setOpenId} />
        </SystemPanel>
      )}
      {recent.length > 0 && (
        <SystemPanel title="Recently earned">
          <Grid entries={recent} cols={cols} fresh={fresh} onOpen={setOpenId} />
        </SystemPanel>
      )}
      {data.upcoming.length > 0 && (
        <SystemPanel title="Next up">
          <Stack gap={space.md}>
            {data.upcoming.map((u) => (
              <UpcomingRow key={u.achievement.id} achievement={u.achievement} progress={u.progress} onPress={() => setOpenId(u.achievement.id)} />
            ))}
          </Stack>
        </SystemPanel>
      )}
      <Text variant="h2" accessibilityRole="header" style={{ marginTop: space.sm, paddingHorizontal: 2 }}>
        Collection
      </Text>
      {groups.map((g) => (
        <SystemPanel
          key={g.category}
          title={g.label}
          right={
            <Text variant="caption" tone="muted" tabular accessibilityLabel={`${g.earned} of ${g.entries.length} earned`}>
              {`${g.earned}/${g.entries.length}`}
            </Text>
          }
        >
          <Grid entries={g.entries} cols={cols} fresh={fresh} onOpen={setOpenId} />
        </SystemPanel>
      ))}
      <Text variant="caption" tone="faint" style={{ paddingHorizontal: 2 }}>
        Achievements are worked out from what you log and kept once earned, even if the workout behind one is edited or deleted. None reward weight change, food, water or training without rest.
      </Text>
      <AchievementSheet entry={open} onClose={() => setOpenId(null)} pinnedCount={pinned.length} detailText={rankExercise ? `Reached on ${rankExercise}.` : null} />
    </Screen>
  );
}
