/**
 * Online food search on the search screen: Open Food Facts (no key or account) and, when set
 * up, USDA FoodData Central. It runs only when asked (the button or the keyboard's search key),
 * never per keystroke, and sends only the search words. Results are kept on this device, so the
 * same search, or opening a result, still works offline later; an opened result is stored as a
 * food like a scanned product. Logging never waits for the network.
 */
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';

import type { FdcFood, ParsedProduct } from '@/core/nutrition/foodApis';
import { portionFor } from '@/core/nutrition/portion';
import type { QueryAmount } from '@/core/nutrition/searchQuery';
import { cacheOnlineResults, cachedOnlineResults, getFood, ONLINE_CACHE_TABLE, type Food } from '@/db/repos/nutrition';
import { useLive } from '@/hooks/useLive';
import { toast } from '@/ui/inputs';
import { Group, ListRow } from '@/ui/layout';
import { Button, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { FoodRow, Notice } from './components';
import type { OnlineSearchState } from './hooks';
import { saveFdcFood, saveOffProduct, searchOnline, searchOpenFoodFacts } from './lookup';
import { nutritionNav, type LogContext, type PickContext } from './nav';
import { fdcAsFood, labelServingLine, missingMacrosLine, offProductAsFood, onlineQueryWords, per100Portion, savedAgo, usableOffProducts } from './onlineFoods';

type SourceResult<T> = { status: 'loading' } | { status: 'ok'; items: T[] } | { status: 'error'; message: string; setup?: boolean };

interface OnlineRun {
  words: string;
  off: SourceResult<ParsedProduct>;
  fdc: SourceResult<FdcFood> | null;
}

type Saved<T> = { at: number; items: T[] } | null;

export interface OnlineFoods {
  /** The words that would go online ('' when there is nothing to search). */
  words: string;
  /** This search's results, when it was run in this visit. */
  current: OnlineRun | null;
  /** Results of the same search kept on this device. */
  saved: { off: Saved<ParsedProduct>; fdc: Saved<FdcFood> };
  /** Whether USDA is searched too (the user's own key or Forge's server). */
  usda: boolean;
  /** Searches now (a no-op for fewer than 2 characters). `query`: the field's text, when it may be ahead of the one rendered. */
  run: (query?: string) => void;
}

const MIN_WORDS = 2;

export function useOnlineFoods(query: string, fdc: OnlineSearchState): OnlineFoods {
  const words = onlineQueryWords(query);
  const ok = words.length >= MIN_WORDS;
  const [last, setLast] = useState<OnlineRun | null>(null);
  const seq = useRef(0);
  const usda = fdc.mode !== 'none';
  const saved = useLive(
    () => (ok ? { off: cachedOnlineResults<ParsedProduct>(words, 'off'), fdc: usda ? cachedOnlineResults<FdcFood>(words, 'fdc') : null } : { off: null, fdc: null }),
    [words, ok, usda],
    [ONLINE_CACHE_TABLE],
  );

  const run = (raw?: string) => {
    const w = raw != null ? onlineQueryWords(raw) : words;
    if (w.length < MIN_WORDS) return;
    const id = ++seq.current;
    setLast({ words: w, off: { status: 'loading' }, fdc: usda ? { status: 'loading' } : null });
    const patch = (p: Partial<OnlineRun>) => {
      if (seq.current === id) setLast((r) => (r && r.words === w ? { ...r, ...p } : r));
    };
    const keep = (source: 'off' | 'fdc', items: readonly unknown[]) => {
      try {
        cacheOnlineResults(w, source, items);
      } catch {
        // Only a cache: the results are still shown.
      }
    };
    void searchOpenFoodFacts(w).then((r) => {
      if (r.status !== 'ok') return patch({ off: { status: 'error', message: r.message } });
      const items = usableOffProducts(r.products);
      keep('off', items);
      patch({ off: { status: 'ok', items } });
    });
    if (usda)
      void searchOnline(w, fdc.key).then((r) => {
        if (r.status !== 'ok') return patch({ fdc: { status: 'error', message: r.message, setup: r.status === 'unauthorized' || r.status === 'unavailable' } });
        keep('fdc', r.foods);
        patch({ fdc: { status: 'ok', items: r.foods } });
      });
  };

  return { words: ok ? words : '', current: last && last.words === words ? last : null, saved, usda, run };
}

/** Rows shown before "Show all" (the offline results stay close below). */
const FIRST = 6;

export function OnlineResults({
  online,
  amount,
  ctx,
  noteFor,
}: {
  online: OnlineFoods;
  /** An amount typed with the search ("150 g …"), used when a result is opened. */
  amount: QueryAmount | null;
  ctx: LogContext & PickContext;
  /** A diet or allergy finding for a row. */
  noteFor: (f: Food) => string | undefined;
}) {
  const { c } = useTheme();
  const [shown, setShown] = useState<{ words: string; off: boolean; fdc: boolean }>({ words: '', off: false, fdc: false });
  const { words, current, saved, usda } = online;
  if (!words) return null;
  const all = shown.words === words ? shown : { off: false, fdc: false };

  // Opens the stored food with the typed amount when it fits, like an offline result.
  const openStored = (id: string) => {
    const food = getFood(id);
    const p = food && amount ? portionFor(food, { amount }) : null;
    nutritionNav.food(id, { ...ctx, ...(p && p.kind === 'typed' ? { quantity: p.quantity, unit: p.unit } : null) });
  };
  const openOff = (p: ParsedProduct) => {
    try {
      const id = saveOffProduct(p);
      if (!id) return toast('This product’s values look wrong. Scan it or enter it from the label instead.');
      openStored(id);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save that food.');
    }
  };
  const openFdc = (f: FdcFood) => {
    try {
      openStored(saveFdcFood(f));
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save that food.');
    }
  };

  const list = <T,>(key: 'off' | 'fdc', items: T[], row: (x: T) => ReactNode) => {
    const visible = all[key] ? items : items.slice(0, FIRST);
    return (
      <Stack gap={space.xs}>
        <Group>{visible.map(row)}</Group>
        {items.length > visible.length && <Button title={`Show all ${items.length}`} variant="ghost" size="sm" onPress={() => setShown({ ...all, words, [key]: true })} />}
      </Stack>
    );
  };
  const offRow = (p: ParsedProduct) => {
    const food = offProductAsFood(p);
    const missing = missingMacrosLine(p);
    const serving = labelServingLine(p.serving, p.per100);
    return (
      <FoodRow
        key={`off:${p.barcode}`}
        food={food}
        portion={per100Portion(p.per100)}
        detail={[serving, missing].filter(Boolean).join(' · ') || undefined}
        onPress={() => openOff(p)}
        note={noteFor(food)}
      />
    );
  };
  const fdcRow = (f: FdcFood) => {
    const food = fdcAsFood(f);
    return <FoodRow key={`fdc:${f.fdcId}`} food={food} portion={per100Portion(f.per100)} detail={labelServingLine(f.serving, f.per100) ?? undefined} onPress={() => openFdc(f)} note={noteFor(food)} />;
  };
  const savedNote = (at: number) => (
    <Text variant="caption" tone="muted">
      {`Saved on this device from your search ${savedAgo(at)}.`}
    </Text>
  );
  const offAttribution = (
    <Text variant="caption" tone="faint">
      Product data © Open Food Facts contributors (ODbL), shared by the community. Check values against the label.
    </Text>
  );
  const heading = (title: string) => (
    <Text variant="smallStrong" tone="muted" style={{ paddingHorizontal: 2 }}>
      {title}
    </Text>
  );
  const loading = (what: string) => (
    <Row gap={space.sm} style={{ padding: space.md }}>
      <ActivityIndicator color={c.accent} />
      <Text variant="small" tone="muted">
        {`Searching ${what}…`}
      </Text>
    </Row>
  );
  const sources = usda ? 'Open Food Facts and USDA' : 'Open Food Facts';

  // Not searched in this visit: results kept from before, else the button.
  if (!current) {
    const keptOff = saved.off?.items.length ? saved.off : null;
    const keptFdc = saved.fdc?.items.length ? saved.fdc : null;
    if (!keptOff && !keptFdc)
      return (
        <Group>
          <ListRow
            icon="cloud-outline"
            iconColor={c.info}
            title={`Search online for “${words}”`}
            subtitle={`Branded and packaged foods from ${sources}. Only your search words are sent.`}
            subtitleLines={3}
            onPress={() => online.run()}
            accessibilityLabel={`Search ${sources} for ${words}. Only your search words are sent.`}
          />
        </Group>
      );
    return (
      <Stack gap={space.sm}>
        <Row justify="space-between">
          {heading('Online results')}
          <Button title="Search again" icon="refresh" variant="ghost" size="sm" onPress={() => online.run()} accessibilityLabel={`Search ${sources} again for ${words}`} />
        </Row>
        {savedNote(Math.max(keptOff?.at ?? 0, keptFdc?.at ?? 0))}
        {keptOff && list('off', keptOff.items, offRow)}
        {keptOff && offAttribution}
        {keptFdc && list('fdc', keptFdc.items, fdcRow)}
      </Stack>
    );
  }

  const { off, fdc } = current;
  return (
    <Stack gap={space.sm}>
      {heading('Open Food Facts')}
      {off.status === 'loading' ? (
        loading('Open Food Facts')
      ) : off.status === 'error' ? (
        <Stack gap={space.sm}>
          <Notice tone="warning">{off.message}</Notice>
          {saved.off?.items.length ? (
            <>
              {savedNote(saved.off.at)}
              {list('off', saved.off.items, offRow)}
            </>
          ) : null}
          <Row gap={space.sm}>
            <Button title="Try again" icon="refresh" variant="secondary" size="sm" onPress={() => online.run()} />
            <Button title="Scan a barcode" icon="barcode-outline" variant="ghost" size="sm" onPress={() => nutritionNav.scan(ctx)} />
          </Row>
        </Stack>
      ) : off.items.length ? (
        list('off', off.items, offRow)
      ) : (
        <Text variant="small" tone="muted">
          {`No Open Food Facts products for “${current.words}”. Try the brand and product name, or scan the barcode.`}
        </Text>
      )}
      {(off.status === 'ok' && off.items.length > 0) || (off.status === 'error' && !!saved.off?.items.length) ? offAttribution : null}

      {fdc && (
        <>
          <View style={{ height: space.xs }} />
          {heading('USDA FoodData Central')}
          {fdc.status === 'loading' ? (
            loading('USDA FoodData Central')
          ) : fdc.status === 'error' ? (
            <Stack gap={space.sm}>
              <Notice tone="warning">{fdc.message}</Notice>
              {saved.fdc?.items.length ? (
                <>
                  {savedNote(saved.fdc.at)}
                  {list('fdc', saved.fdc.items, fdcRow)}
                </>
              ) : null}
              {fdc.setup ? (
                <Row gap={space.sm}>
                  <Text variant="small" tone="muted" style={{ flex: 1 }}>
                    USDA search needs your own free key, set in Nutrition settings.
                  </Text>
                  <IconButton name="settings-outline" label="Open nutrition settings" onPress={nutritionNav.settings} />
                </Row>
              ) : null}
            </Stack>
          ) : fdc.items.length ? (
            list('fdc', fdc.items, fdcRow)
          ) : (
            <Text variant="small" tone="muted">
              {`No USDA results for “${current.words}”.`}
            </Text>
          )}
        </>
      )}
    </Stack>
  );
}
