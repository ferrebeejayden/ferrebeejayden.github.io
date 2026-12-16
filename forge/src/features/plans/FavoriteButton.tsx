/**
 * Star on a premade plan or workout (1.6): a favourite to come back to, without saving a copy.
 * Favourites are listed under "Favourites" in Explore training plans.
 */
import { Platform, Pressable } from 'react-native';

import { isFavorite, toggleFavorite, type BookmarkKind } from '@/db/repos/bookmarks';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { toast } from '@/ui/inputs';
import { Icon } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, touch } from '@/ui/tokens';

export function FavoriteButton({ kind, id, name }: { kind: BookmarkKind; id: string; name: string }) {
  const { c } = useTheme();
  const on = useLive(() => isFavorite(kind, id), [kind, id], ['bookmarks']);
  const press = () => {
    haptic('selection');
    const now = toggleFavorite(kind, id);
    toast(now ? `${name} is in your favourites` : `${name} removed from favourites`, { label: 'Undo', onPress: () => toggleFavorite(kind, id) });
  };
  return (
    <Pressable
      onPress={press}
      accessibilityRole="button"
      accessibilityLabel={`Favourite ${name}`}
      accessibilityHint={on ? 'Removes it from your favourites' : 'Keeps it under Favourites in Explore training plans'}
      {...(Platform.OS === 'web' ? { 'aria-pressed': on } : { accessibilityState: { selected: on } })}
      hitSlop={4}
      style={({ pressed }) => ({ width: touch.min, height: touch.min, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.surface3 : 'transparent' })}
    >
      <Icon name={on ? 'star' : 'star-outline'} size={22} color={on ? c.gold : c.textMuted} />
    </Pressable>
  );
}
