/**
 * Exercise mastery on the exercise screen as one row (1.6): rank, level and the bar to the next
 * level. The full card (days, sets, records, the rank ladder and what ranks mean) opens under it.
 * Hidden with Exercise mastery or game features off, like the card.
 */
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { MasteryCard } from '@/features/progression/MasteryCard';
import { masteryCard } from '@/features/progression/model';
import { useProgression } from '@/features/progression/useProgression';
import { usePrefs } from '@/hooks/usePrefs';
import { RankBadge } from '@/ui/progression';
import { Icon, ProgressBar, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

const n = (v: number) => Math.round(v).toLocaleString('en-GB');

export function MasteryStrip({ exerciseId, name }: { exerciseId: string; name: string }) {
  const { c } = useTheme();
  const p = usePrefs().progression;
  const state = useProgression();
  const [open, setOpen] = useState(false);
  if (!p.mastery || !state) return null;
  const card = masteryCard(state.mastery.find((x) => x.exerciseId === exerciseId) ?? null);
  const title = card ? `Rank ${card.rank} · Level ${card.level}` : 'Mastery';
  const sub = card ? `${n(card.toNextLevel)} XP to level ${card.level + 1}` : 'Starts with your first working set';
  return (
    <Stack gap={space.sm}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityLabel={`${name} mastery: ${title}. ${sub}`}
        accessibilityHint={open ? 'Hides the details' : 'Shows days, sets, records and the ranks'}
        {...(Platform.OS === 'web' ? { 'aria-expanded': open } : { accessibilityState: { expanded: open } })}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.lg, backgroundColor: pressed ? c.surface3 : c.surface2 })}
        {...insetFocus}
      >
        {card ? <RankBadge rank={card.rank} size="sm" /> : <Icon name="ribbon-outline" size={22} color={c.textMuted} />}
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
            <Text variant="smallStrong" numberOfLines={1}>
              {title}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
              {sub}
            </Text>
          </View>
          {card && <ProgressBar value={card.span > 0 ? card.into / card.span : 0} height={4} />}
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.textFaint} />
      </Pressable>
      {open && <MasteryCard exerciseId={exerciseId} name={name} />}
    </Stack>
  );
}
