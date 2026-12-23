/**
 * The Nutrition tab's day view, top to bottom: the date (arrows, or tap for a calendar, NU-11),
 * the day so far (ring, macros and the one shared suggestion, NU-7/NU-8) and the log bar (search,
 * scan, quick add). Everything fits above the diary on a phone (NU-6). Home's nutrition widget
 * uses the same `SummaryRing`, `MacroColumns` and `SuggestionRow`.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { addDays, addMonths, formatDay, monthGrid, MONTHS, relativeDay, startOfMonth, today, WEEKDAY_LETTER, WEEKDAY_LONG, weekdayOrder, type DayKey } from '@/core/dates';
import { formatKcal, formatMacro } from '@/core/nutrition/servings';
import { dailyTotals } from '@/db/repos/nutrition';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { Ring } from '@/ui/charts';
import { HeroCard } from '@/ui/components';
import { Sheet } from '@/ui/inputs';
import { Button, Icon, IconButton, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import type { DaySummaryModel, MacroProgress, SuggestionLine } from './daySummary';

// ───────────────────────── Date ─────────────────────────

/** ‹ Today · Wed, Dec 16 › — the middle opens a calendar; "Today" jumps back when away. */
export function DayBar({ date, onChange }: { date: DayKey; onChange: (d: DayKey) => void }) {
  const { c, ui } = useTheme();
  const [open, setOpen] = useState(false);
  const t = today();
  const rel = relativeDay(date, t);
  const long = formatDay(date, 'long');
  const away = date !== t;
  return (
    <>
      <Row gap={0} style={{ minHeight: 48 }}>
        <IconButton name="chevron-back" label="Previous day" onPress={() => onChange(addDays(date, -1))} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${long}${away ? `, ${rel.toLowerCase()}` : ', today'}. Choose a date`}
          onPress={() => setOpen(true)}
          style={({ pressed }) => ({ flex: 1, minHeight: touch.min, alignItems: 'center', justifyContent: 'center', borderRadius: ui.controlRadius, opacity: pressed ? 0.7 : 1 })}
        >
          <Row gap={6}>
            <Text variant="h3" numberOfLines={1}>
              {rel === long || rel === formatDay(date) ? formatDay(date) : `${rel}`}
            </Text>
            {rel !== formatDay(date) && (
              <Text variant="small" tone="muted" numberOfLines={1}>
                {formatDay(date)}
              </Text>
            )}
            <Icon name="chevron-down" size={14} color={c.textMuted} />
          </Row>
        </Pressable>
        {away && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go to today"
            onPress={() => onChange(t)}
            hitSlop={6}
            style={({ pressed }) => ({ minHeight: 32, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: c.accentDim, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
          >
            <Text variant="caption" weight="700" color={c.accent}>
              Today
            </Text>
          </Pressable>
        )}
        <IconButton name="chevron-forward" label="Next day" onPress={() => onChange(addDays(date, 1))} />
      </Row>
      <CalendarSheet
        visible={open}
        date={date}
        onClose={() => setOpen(false)}
        onPick={(d) => {
          setOpen(false);
          haptic('selection');
          onChange(d);
        }}
      />
    </>
  );
}

/** Month grid: a dot marks days with food logged. Cells stay at least 44 pt. */
export function CalendarSheet({ visible, date, onClose, onPick, title = 'Go to a day' }: { visible: boolean; date: DayKey; onClose: () => void; onPick: (d: DayKey) => void; title?: string }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const weekStart = prefs.week_start ?? 0;
  const [month, setMonth] = useState(startOfMonth(date));
  useEffect(() => {
    if (visible) setMonth(startOfMonth(date));
  }, [visible, date]);
  const grid = monthGrid(month, weekStart);
  const last = addDays(grid.from, grid.cells - 1);
  const logged = useLive(
    () =>
      visible
        ? new Set(
            dailyTotals(grid.from, last)
              .filter((d) => d.entries > 0)
              .map((d) => d.date),
          )
        : new Set<string>(),
    [visible, grid.from, last],
    ['food_entries'],
  );
  const t = today();
  const [y, m] = month.split('-').map(Number);
  const letters = weekdayOrder(weekStart).map((i) => ({ letter: WEEKDAY_LETTER[i], name: WEEKDAY_LONG[i] }));
  return (
    <Sheet visible={visible} onClose={onClose} title={title} footer={<Button title="Today" variant="secondary" full onPress={() => onPick(t)} />}>
      <Stack gap={space.sm}>
        <Row justify="space-between">
          <Text variant="h3" accessibilityRole="header">{`${MONTHS[m - 1]} ${y}`}</Text>
          <Row gap={0}>
            <IconButton name="chevron-back" size={20} label="Previous month" onPress={() => setMonth(addMonths(month, -1))} />
            <IconButton name="chevron-forward" size={20} label="Next month" onPress={() => setMonth(addMonths(month, 1))} />
          </Row>
        </Row>
        <View style={{ flexDirection: 'row' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {letters.map((l) => (
            <Text key={l.name} variant="caption" tone="muted" center style={{ flex: 1 }}>
              {l.letter}
            </Text>
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {Array.from({ length: grid.cells }, (_, i) => {
            const d = addDays(grid.from, i);
            const inMonth = d.slice(0, 7) === month.slice(0, 7);
            const sel = d === date;
            const isToday = d === t;
            const has = logged.has(d);
            return (
              <Pressable
                key={d}
                onPress={() => onPick(d)}
                accessibilityRole="button"
                accessibilityLabel={`${formatDay(d, 'long')}${isToday ? ', today' : ''}${has ? ', food logged' : ''}`}
                {...(Platform.OS === 'web' ? { 'aria-pressed': sel } : { 'aria-selected': sel })}
                style={{ width: `${100 / 7}%`, aspectRatio: 1, maxHeight: 52, minHeight: touch.min, padding: 3 }}
              >
                <View
                  style={{
                    flex: 1,
                    borderRadius: radius.md,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: sel ? c.accent : isToday ? c.accentDim : 'transparent',
                    opacity: inMonth ? 1 : 0.35,
                  }}
                >
                  <Text variant="smallStrong" tabular style={{ color: sel ? c.onAccent : isToday ? c.accent : c.text }}>
                    {Number(d.slice(8))}
                  </Text>
                  {has && <View style={{ position: 'absolute', bottom: 5, width: 5, height: 5, borderRadius: 3, backgroundColor: sel ? c.onAccent : c.accent }} />}
                </View>
              </Pressable>
            );
          })}
        </View>
        <Row gap={6}>
          <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.accent }} />
          <Text variant="caption" tone="muted">
            Food logged
          </Text>
        </Row>
      </Stack>
    </Sheet>
  );
}

// ───────────────────────── The day so far ─────────────────────────

/** The calorie ring: what's left (or over, or eaten without a target). */
export function SummaryRing({ model, size = 116, stroke = 10 }: { model: DaySummaryModel; size?: number; stroke?: number }) {
  const { c } = useTheme();
  return (
    <Ring value={model.ring} size={size} stroke={stroke} color={model.over ? c.warning : c.accent} accessibilityLabel={model.accessibilityLabel}>
      <Text variant="metric" tabular numberOfLines={1} adjustsFontSizeToFit style={{ maxWidth: size - stroke * 2 - 8 }}>
        {model.ringValue}
      </Text>
      <Text variant="caption" tone={model.over ? 'warning' : 'muted'} numberOfLines={1}>
        {model.ringLabel}
      </Text>
    </Ring>
  );
}

const macroColor = (c: ReturnType<typeof useTheme>['c'], key: MacroProgress['key']) => ({ protein: c.protein, carbs: c.carbs, fat: c.fat, fiber: c.fiber })[key];

/** Protein · Carbs · Fat (· Fiber) side by side, each with its bar. Two per row at large text sizes. */
export function MacroColumns({ macros }: { macros: readonly MacroProgress[] }) {
  const { c, textScale } = useTheme();
  const perRow = textScale > 1.15 ? 2 : macros.length;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md, columnGap: space.md }}>
      {macros.map((m) => (
        <View key={m.key} style={{ flexBasis: `${100 / perRow - 6}%`, flexGrow: 1, gap: 4, minWidth: 0 }}>
          <Row gap={5}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: macroColor(c, m.key) }} />
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {m.label}
            </Text>
          </Row>
          <Text variant="smallStrong" tabular numberOfLines={1} tone={m.over ? 'warning' : 'default'} accessibilityLabel={`${m.label} ${m.text.replace(' / ', ' of ')}`}>
            {formatMacro(m.value)}
            <Text variant="caption" tone="muted" tabular>
              {m.target != null ? `/${Math.round(m.target)}` : ' g'}
            </Text>
          </Text>
          <ProgressBar value={m.progress} color={macroColor(c, m.key)} height={5} />
        </View>
      ))}
    </View>
  );
}

/** The one suggestion for today, as a row inside the summary card (never a second banner). */
export function SuggestionRow({ line }: { line: SuggestionLine }) {
  const { c, ui } = useTheme();
  const go = () => (line.to === 'checkin' ? router.push('/nutrition/checkin') : router.push('/nutrition/targets'));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${line.title}. ${line.detail ?? ''}`}
      onPress={go}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        minHeight: 52,
        paddingHorizontal: space.md,
        paddingVertical: space.sm,
        borderRadius: ui.controlRadius,
        backgroundColor: pressed ? c.surface3 : c.surface2,
      })}
    >
      <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.accentDim, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={line.icon} size={18} color={c.accent} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="smallStrong" numberOfLines={1}>
          {line.title}
        </Text>
        {line.detail ? (
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {line.detail}
          </Text>
        ) : null}
      </View>
      <Icon name="chevron-forward" size={16} color={c.textMuted} />
    </Pressable>
  );
}

/**
 * The day so far: ring, eaten and target, macros, and the one suggestion. Tapping the target
 * opens Targets. Without a target the ring shows what was eaten and the card offers to set one.
 */
export function SummaryCard({
  model,
  dayTypeLabel,
  suggestion,
  onPressTarget,
}: {
  model: DaySummaryModel;
  /** "Training day" / "Rest day" when targets differ by day type. */
  dayTypeLabel?: string | null;
  suggestion?: SuggestionLine | null;
  onPressTarget: () => void;
}) {
  const { c } = useTheme();
  return (
    <HeroCard>
      <Row gap={space.lg} align="center">
        <SummaryRing model={model} />
        <Stack gap={space.sm} style={{ flex: 1, minWidth: 0 }}>
          <Stat label="Eaten" value={formatKcal(model.eaten)} />
          <Pressable
            onPress={onPressTarget}
            accessibilityRole="button"
            accessibilityLabel={model.target != null ? `Target ${formatKcal(model.target)} kcal${dayTypeLabel ? `, ${dayTypeLabel.toLowerCase()}` : ''}. Edit targets` : 'Set up your calorie and macro targets'}
            style={({ pressed }) => ({ minHeight: touch.min, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
          >
            {model.target != null ? (
              <Stat label={dayTypeLabel ? `Target · ${dayTypeLabel.toLowerCase()}` : 'Target'} value={formatKcal(model.target)} chevron />
            ) : (
              <Row gap={6}>
                <Icon name="flag-outline" size={16} color={c.accent} />
                <Text variant="bodyStrong" tone="accent" style={{ flexShrink: 1 }}>
                  Set up your targets
                </Text>
              </Row>
            )}
          </Pressable>
        </Stack>
      </Row>
      <MacroColumns macros={model.macros} />
      {suggestion ? <SuggestionRow line={suggestion} /> : null}
    </HeroCard>
  );
}

function Stat({ label, value, chevron }: { label: string; value: string; chevron?: boolean }) {
  const { c } = useTheme();
  return (
    <View>
      <Row gap={4}>
        <Text variant="caption" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
          {label}
        </Text>
        {chevron && <Icon name="chevron-forward" size={12} color={c.textMuted} />}
      </Row>
      <Row gap={4} align="flex-end">
        <Text variant="h1" tabular numberOfLines={1}>
          {value}
        </Text>
        <Text variant="caption" tone="faint" style={{ marginBottom: 4 }}>
          kcal
        </Text>
      </Row>
    </View>
  );
}

// ───────────────────────── Logging ─────────────────────────

/**
 * Search (the main way in, shaped like a search field), then scan and quick add as icons, and
 * the photo estimate when the assistant is available. Replaces the four-tile action bar.
 */
export function LogBar({ onSearch, onScan, onQuickAdd, onPhoto }: { onSearch: () => void; onScan: () => void; onQuickAdd: () => void; onPhoto?: () => void }) {
  const { c, ui } = useTheme();
  const square = { width: 52, height: 52, borderRadius: ui.controlRadius, backgroundColor: c.surface, borderWidth: ui.borderWidth, borderColor: c.border } as const;
  return (
    <Row gap={space.sm}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Search food"
        accessibilityHint="Search foods, recipes and saved meals to log"
        onPress={onSearch}
        style={({ pressed }) => ({
          flex: 1,
          height: 52,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          paddingHorizontal: space.lg,
          borderRadius: ui.controlRadius,
          backgroundColor: pressed ? c.surface2 : c.surface,
          borderWidth: Math.max(1, ui.borderWidth),
          borderColor: c.accent,
        })}
      >
        <Icon name="search" size={20} color={c.accent} />
        <Text variant="body" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
          Search food
        </Text>
      </Pressable>
      <IconButton name="barcode-outline" label="Scan a barcode" color={c.text} onPress={onScan} style={square} />
      <IconButton name="flash-outline" label="Quick add calories" color={c.text} onPress={onQuickAdd} style={square} />
      {onPhoto && <IconButton name="camera-outline" label="Estimate a meal from a photo" color={c.text} onPress={onPhoto} style={square} />}
    </Row>
  );
}
