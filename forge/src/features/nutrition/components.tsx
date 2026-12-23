/** Shared nutrition UI: day summary ring, macro bars, meal cards, entry/food rows, nutrient panel. */
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { addDays, formatDay, relativeDay, today, type DayKey } from '@/core/dates';
import { hasAllergyFinding, type DietFinding } from '@/core/nutrition/diet';
import type { ExplainSection } from '@/core/nutrition/explain';
import { splitFoodName } from '@/core/nutrition/foodName';
import type { FoodPortion } from '@/core/nutrition/portion';
import { defaultPortion, formatKcal, formatMacro, gramsFor, macroEnergySplit, quantityLabel, scaleNutrients } from '@/core/nutrition/servings';
import type { Nutrients } from '@/core/types';
import { FOOD_SOURCE_LABELS, type Food, type FoodEntry, type MealSlot } from '@/db/repos/nutrition';
import { Ring } from '@/ui/charts';
import { HeroCard, IconTile } from '@/ui/components';
import { Badge, Card, Chip, Icon, IconButton, ProgressBar, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

export interface MacroTarget {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

type MacroKey = 'protein' | 'carbs' | 'fat' | 'fiber';

export const MACROS: { key: MacroKey; label: string; short: string }[] = [
  { key: 'protein', label: 'Protein', short: 'P' },
  { key: 'carbs', label: 'Carbs', short: 'C' },
  { key: 'fat', label: 'Fat', short: 'F' },
  { key: 'fiber', label: 'Fiber', short: 'Fib' },
];

/**
 * "P 32 · C 45 · F 12" — letters carry the meaning, not colour. Non-breaking spaces keep each
 * letter with its number when the line wraps (never "F" at the end of one line and "4.1" below).
 */
export function macroLine(n: Pick<Nutrients, 'protein' | 'carbs' | 'fat'>): string {
  return `P ${formatMacro(n.protein)} · C ${formatMacro(n.carbs)} · F ${formatMacro(n.fat)}`;
}

export function entryAmount(e: Pick<FoodEntry, 'foodId' | 'quantity' | 'unit'>): string {
  return e.foodId ? quantityLabel(e.quantity, e.unit) : 'Quick add';
}

// ───────────────────────── Date switcher ─────────────────────────

export function DateSwitcher({ date, onChange }: { date: DayKey; onChange: (d: DayKey) => void }) {
  const { c } = useTheme();
  const t = today();
  const rel = relativeDay(date, t);
  const long = formatDay(date, 'long');
  return (
    <Row justify="space-between" style={{ backgroundColor: c.surface, borderRadius: radius.lg, paddingHorizontal: space.xs, minHeight: 48 }}>
      <IconButton name="chevron-back" label="Previous day" onPress={() => onChange(addDays(date, -1))} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${long}${date === t ? '' : '. Double tap to go to today'}`}
        onPress={() => onChange(t)}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44 }}
      >
        <Text variant="bodyStrong" numberOfLines={1}>
          {rel}
        </Text>
        {rel !== long && rel !== formatDay(date) && (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {long}
          </Text>
        )}
      </Pressable>
      <IconButton name="chevron-forward" label="Next day" onPress={() => onChange(addDays(date, 1))} />
    </Row>
  );
}

// ───────────────────────── Day summary ─────────────────────────

export function MacroBar({ label, value, target, color, unit = 'g' }: { label: string; value: number; target?: number | null; color: string; unit?: string }) {
  const has = target != null && target > 0;
  const over = has && value > target * 1.1;
  return (
    <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
      <Row justify="space-between" gap={space.xs}>
        <Row gap={6} style={{ flexShrink: 1 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
          <Text variant="smallStrong" numberOfLines={1}>
            {label}
          </Text>
        </Row>
        <Text variant="caption" tone={over ? 'warning' : 'muted'} tabular numberOfLines={1}>
          {formatMacro(value)}
          {has ? ` / ${Math.round(target)}` : ''} {unit}
        </Text>
      </Row>
      <ProgressBar value={has ? value / target : 0} color={color} height={8} />
    </View>
  );
}

export function MacroBars({ totals, target }: { totals: Pick<Nutrients, MacroKey>; target: MacroTarget | null }) {
  const { c } = useTheme();
  return (
    <Stack gap={space.md}>
      <Row gap={space.lg} align="flex-start">
        <MacroBar label="Protein" value={totals.protein} target={target?.protein} color={c.protein} />
        <MacroBar label="Carbs" value={totals.carbs} target={target?.carbs} color={c.carbs} />
      </Row>
      <Row gap={space.lg} align="flex-start">
        <MacroBar label="Fat" value={totals.fat} target={target?.fat} color={c.fat} />
        <MacroBar label="Fiber" value={totals.fiber} target={target?.fiber} color={c.fiber} />
      </Row>
    </Stack>
  );
}

export function DaySummary({
  totals,
  target,
  dayType,
  dayTypeNote,
  onPressTarget,
}: {
  totals: Nutrients;
  target: MacroTarget | null;
  dayType?: 'training' | 'rest' | null;
  dayTypeNote?: string;
  onPressTarget?: () => void;
}) {
  const { c } = useTheme();
  const remaining = target ? target.kcal - totals.kcal : null;
  const over = remaining != null && remaining < 0;
  const ringLabel = remaining == null ? 'kcal eaten' : over ? 'kcal over' : 'kcal left';
  const proteinLeft = target && target.protein > 0 ? Math.round(target.protein - totals.protein) : null;
  return (
    <HeroCard>
      <Stack gap={space.md}>
        <Row gap={space.lg}>
          <Ring
            value={target ? totals.kcal / target.kcal : 0}
            size={112}
            stroke={10}
            color={over ? c.warning : c.accent}
            accessibilityLabel={target ? `${formatKcal(totals.kcal)} of ${formatKcal(target.kcal)} kcal eaten, ${formatKcal(Math.abs(remaining!))} ${over ? 'over' : 'left'}` : `${formatKcal(totals.kcal)} kcal eaten`}
          >
            <Text variant="metric" tabular numberOfLines={1} adjustsFontSizeToFit style={{ maxWidth: 88 }}>
              {formatKcal(remaining == null ? totals.kcal : Math.abs(remaining))}
            </Text>
            <Text variant="caption" tone={over ? 'warning' : 'muted'}>
              {ringLabel}
            </Text>
          </Ring>
          <Stack gap={space.xs} style={{ flex: 1, minWidth: 0 }}>
            <SummaryStat label="Eaten" value={formatKcal(totals.kcal)} />
            <Pressable
              onPress={onPressTarget}
              disabled={!onPressTarget}
              accessibilityRole={onPressTarget ? 'button' : undefined}
              accessibilityLabel={target ? `Target ${formatKcal(target.kcal)} kcal. Edit targets` : 'Set targets'}
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <SummaryStat label={dayType ? `Target · ${dayType === 'training' ? 'training day' : 'rest day'}` : 'Target'} value={target ? formatKcal(target.kcal) : 'Set'} accent={!target} />
            </Pressable>
          </Stack>
        </Row>
        <MacroBars totals={totals} target={target} />
        {proteinLeft != null && proteinLeft > 0 && totals.kcal > 0 ? (
          <Text variant="caption" tone="muted" tabular>
            {`${proteinLeft} g protein to go`}
          </Text>
        ) : null}
        {dayTypeNote ? (
          <Text variant="caption" tone="muted">
            {dayTypeNote}
          </Text>
        ) : null}
      </Stack>
    </HeroCard>
  );
}

function SummaryStat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <View>
      <Text variant="caption" tone="muted" numberOfLines={1}>
        {label}
      </Text>
      <Row gap={4} align="flex-end">
        <Text variant="h1" tone={accent ? 'accent' : 'default'} tabular numberOfLines={1}>
          {value}
        </Text>
        {!accent && (
          <Text variant="caption" tone="faint" style={{ marginBottom: 4 }}>
            kcal
          </Text>
        )}
      </Row>
    </View>
  );
}

// ───────────────────────── Quick actions ─────────────────────────

export function QuickAction({ icon, label, onPress, color }: { icon: IconName; label: string; onPress: () => void; color?: string }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 80,
        borderRadius: radius.lg,
        backgroundColor: c.surface,
        borderWidth: 1,
        borderColor: c.border,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        padding: space.sm,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <IconTile icon={icon} color={color ?? c.accent} size={38} iconSize={19} />
      <Text variant="caption" weight="600" numberOfLines={2} center>
        {label}
      </Text>
    </Pressable>
  );
}

// ───────────────────────── Meals & entries ─────────────────────────

/** "P 25 · C 34" with only the macros a quick add actually has (audit NU-21). */
function quickMacroLine(n: Pick<Nutrients, 'protein' | 'carbs' | 'fat'>): string {
  const parts = (['protein', 'carbs', 'fat'] as const).filter((k) => n[k] > 0).map((k) => `${k === 'protein' ? 'P' : k === 'carbs' ? 'C' : 'F'} ${formatMacro(n[k])}`);
  return parts.length ? parts.join(' · ') : 'Calories only';
}

/** A food name with its identifying head emphasised and the rest muted; truncation cuts the detail first. */
export function FoodName({ name, lines }: { name: string; lines: number }) {
  const { head, detail } = splitFoodName(name);
  return (
    <Text variant="body" weight="600" numberOfLines={lines} style={{ flexShrink: 1 }}>
      {head}
      {detail ? (
        <Text variant="body" tone="muted">
          {`, ${detail}`}
        </Text>
      ) : null}
    </Text>
  );
}

export function EntryRow({ entry, onPress, onLongPress }: { entry: FoodEntry; onPress?: () => void; onLongPress?: () => void }) {
  const { c } = useTheme();
  const quick = !entry.foodId;
  const amount = entryAmount(entry);
  const named = !quick || entry.name !== 'Quick add';
  const detail = quick ? `${named ? 'Quick add · ' : ''}${quickMacroLine(entry.nutrients)}` : `${amount}${entry.brand ? ` · ${entry.brand}` : ''} · ${macroLine(entry.nutrients)}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${entry.name}, ${quick ? 'quick add' : amount}, ${formatKcal(entry.nutrients.kcal)} kcal${entry.isEstimate ? ', estimate' : ''}`}
      accessibilityHint="Edit the entry. Long press for more options."
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.sm, paddingHorizontal: space.lg, backgroundColor: pressed ? c.surface2 : 'transparent' })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Row gap={6}>
          {quick && <Icon name="flash" size={13} color={c.warning} />}
          <FoodName name={entry.name} lines={1} />
        </Row>
        <Text variant="caption" tone="muted" numberOfLines={2} tabular>
          {detail}
        </Text>
      </View>
      {entry.isEstimate && <Badge label="Est." tone="warning" />}
      <Text variant="bodyStrong" tabular style={{ minWidth: 44, textAlign: 'right' }}>
        {formatKcal(entry.nutrients.kcal)}
      </Text>
    </Pressable>
  );
}

export function MealCard({
  name,
  entries,
  totals,
  onAdd,
  onMore,
  onEntryPress,
  onEntryLongPress,
  repeat,
  flat,
}: {
  name: string;
  entries: FoodEntry[];
  totals: Pick<Nutrients, 'kcal' | 'protein' | 'carbs' | 'fat'>;
  onAdd: () => void;
  onMore: () => void;
  onEntryPress: (e: FoodEntry) => void;
  onEntryLongPress: (e: FoodEntry) => void;
  /** Shown while the meal is empty: one tap fills it with what it held last time (what it adds is shown first). */
  repeat?: { title: string; detail: string; onPress: () => void };
  /** A section of the food diary card (no card of its own). */
  flat?: boolean;
}) {
  const { c } = useTheme();
  const body = (
    <>
      <Row gap={space.xs} style={{ paddingLeft: space.lg, paddingRight: flat ? space.sm : space.xs, minHeight: flat ? 52 : 56 }}>
        <View style={{ flex: 1, minWidth: 0, paddingVertical: flat ? 6 : space.sm }}>
          <Text variant="h3" numberOfLines={1} accessibilityRole="header">
            {name}
          </Text>
          <Text variant="caption" tone="muted" tabular numberOfLines={1}>
            {entries.length ? `${formatKcal(totals.kcal)}\u00a0kcal · ${macroLine(totals)}` : 'Nothing logged'}
          </Text>
        </View>
        <IconButton name="ellipsis-horizontal" label={`${name} options`} onPress={onMore} color={c.textMuted} />
        <IconButton name="add" label={`Add food to ${name}`} onPress={onAdd} bg={c.accentDim} color={c.accent} />
      </Row>
      {entries.map((e) => (
        <View key={e.id}>
          <View style={{ height: 1, backgroundColor: c.border, marginLeft: space.lg }} />
          <EntryRow entry={e} onPress={() => onEntryPress(e)} onLongPress={() => onEntryLongPress(e)} />
        </View>
      ))}
      {!entries.length && repeat ? (
        <View>
          <View style={{ height: 1, backgroundColor: c.border, marginLeft: space.lg }} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${repeat.title} for ${name}: ${repeat.detail}`}
            onPress={repeat.onPress}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 52, paddingVertical: space.sm, paddingHorizontal: space.lg, backgroundColor: pressed ? c.surface2 : 'transparent' })}
          >
            <Icon name="repeat-outline" size={18} color={c.accent} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="smallStrong" color={c.accent} numberOfLines={1}>
                {repeat.title}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1} tabular>
                {repeat.detail}
              </Text>
            </View>
          </Pressable>
        </View>
      ) : null}
    </>
  );
  if (flat) return body;
  return (
    <Card padded={false} style={{ overflow: 'hidden' }}>
      {body}
    </Card>
  );
}

export function MealChips({ slots, value, onChange }: { slots: MealSlot[]; value: string; onChange: (id: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 2 }} keyboardShouldPersistTaps="handled">
      {slots.map((s) => (
        <Chip key={s.id} label={s.name} selected={s.id === value} onPress={() => onChange(s.id)} accessibilityLabel={`Meal: ${s.name}`} />
      ))}
    </ScrollView>
  );
}

// ───────────────────────── Foods ─────────────────────────

/** Raw or cooked, for reference foods (the state matters when weighing). */
export function SourceBadge({ food }: { food: Pick<Food, 'source' | 'state'> }) {
  return food.state ? <Badge label={food.state === 'raw' ? 'Raw' : 'Cooked'} tone="muted" /> : null;
}

/** Where a food's numbers come from: USDA, Open Food Facts, your own food or recipe (NU-5). */
export function sourceLabel(food: Pick<Food, 'source'>): string {
  return FOOD_SOURCE_LABELS[food.source] ?? 'Food';
}

/** Default-portion summary: amount, grams and nutrients of one default portion. */
export function portionOf(food: Pick<Food, 'servings' | 'per100'>): { quantity: number; unit: string; grams: number; n: Nutrients } {
  const p = defaultPortion(food.servings);
  const grams = gramsFor(p.quantity, p.unit, food.servings) ?? 100;
  return { ...p, grams, n: scaleNutrients(food.per100, grams) };
}

export function FoodRow({
  food,
  portion,
  onPress,
  onQuickLog,
  quickLogLabel,
  detail,
  note,
  noteTone,
}: {
  food: Food;
  /** What the row shows and the + logs (typed amount, last amount or default serving). */
  portion?: FoodPortion;
  onPress: () => void;
  onQuickLog?: () => void;
  quickLogLabel?: string;
  /** A quiet line under the amount, e.g. a product's label serving. */
  detail?: string;
  /** Extra line, e.g. a diet or allergy finding. */ note?: string;
  noteTone?: 'warning' | 'muted';
}) {
  const { c } = useTheme();
  const p = portion ?? { ...portionOf(food), kind: 'default' as const };
  const amount = quantityLabel(p.quantity, p.unit);
  const src = sourceLabel(food);
  const kindText = p.kind === 'last' ? 'last time' : p.kind === 'typed' ? 'as typed' : '';
  // The quick-log button is a sibling of the row's pressable (no nested buttons on web).
  return (
    <Row gap={0} style={{ minHeight: 60 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${food.name}${food.brand ? `, ${food.brand}` : ''}. ${amount}${kindText ? `, ${kindText}` : ''}, ${formatKcal(p.n.kcal)} kcal.${detail ? ` ${detail}.` : ''} Source: ${src}${note ? `. ${note}` : ''}`}
        onPress={onPress}
        style={({ pressed }) => ({
          flex: 1,
          alignSelf: 'stretch',
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          minHeight: 60,
          paddingVertical: space.sm,
          paddingLeft: space.lg,
          paddingRight: onQuickLog ? space.xs : space.lg,
          backgroundColor: pressed ? c.surface2 : 'transparent',
        })}
      >
        <View style={{ flex: 1, gap: 2 }}>
          {/* What the food is first and strong, then the rest quieter ("Chicken, breast, meat only, cooked, roasted"). */}
          <FoodName name={food.name} lines={3} />
          <Row gap={5} align="flex-start">
            {p.kind === 'last' && <Icon name="time-outline" size={12} color={c.accent} style={{ marginTop: 2 }} />}
            <Text variant="caption" tone="muted" numberOfLines={2} tabular style={{ flexShrink: 1 }}>
              <Text variant="caption" weight={p.kind === 'default' ? undefined : '700'} color={p.kind === 'default' ? undefined : c.accent}>
                {amount}
              </Text>
              {` · ${formatKcal(p.n.kcal)}\u00a0kcal · ${macroLine(p.n)}`}
            </Text>
          </Row>
          {detail ? (
            <Text variant="caption" tone="muted" numberOfLines={2} tabular>
              {detail}
            </Text>
          ) : null}
          {/* Where the numbers come from (NU-5), with raw or cooked for reference foods. */}
          <Row gap={5}>
            {food.favorite && <Icon name="star" size={11} color={c.warning} />}
            <Text variant="caption" tone="faint" numberOfLines={1} style={{ flexShrink: 1 }}>
              <Text variant="caption" weight="700" color={food.source === 'usda' ? c.textFaint : food.source === 'off' || food.source === 'fdc' ? c.info : c.accent}>
                {src}
              </Text>
              {food.state ? ` · ${food.state === 'raw' ? 'Raw' : 'Cooked'}` : ''}
              {food.brand ? ` · ${food.brand}` : ''}
            </Text>
          </Row>
          {note ? (
            <Text variant="caption" color={noteTone === 'muted' ? c.textMuted : c.warning} numberOfLines={2}>
              {note}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {onQuickLog && <IconButton name="add-circle" size={28} color={c.accent} label={quickLogLabel ?? `Log ${amount} of ${food.name}`} onPress={onQuickLog} style={{ marginRight: space.xs }} />}
    </Row>
  );
}

/**
 * List row with a tappable main area and separate trailing action buttons. Use instead of
 * ListRow + `right` buttons, which nests buttons (invalid on web).
 */
export function ActionRow({
  title,
  subtitle,
  icon,
  iconColor,
  onPress,
  accessibilityLabel,
  actions,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  iconColor?: string;
  onPress: () => void;
  accessibilityLabel?: string;
  actions: ReactNode;
}) {
  const { c } = useTheme();
  return (
    <Row gap={0} style={{ minHeight: 56 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        onPress={onPress}
        style={({ pressed }) => ({
          flex: 1,
          alignSelf: 'stretch',
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.md,
          minHeight: 56,
          paddingVertical: space.sm,
          paddingLeft: space.lg,
          paddingRight: space.xs,
          backgroundColor: pressed ? c.surface2 : 'transparent',
        })}
      >
        {icon && (
          <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.surface3, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={icon} size={18} color={iconColor ?? c.accent} />
          </View>
        )}
        <View style={{ flex: 1, gap: 1 }}>
          <Text variant="bodyStrong" numberOfLines={2}>
            {title}
          </Text>
          {subtitle && (
            <Text variant="small" tone="muted" numberOfLines={2} tabular>
              {subtitle}
            </Text>
          )}
        </View>
      </Pressable>
      <Row gap={0} style={{ paddingRight: space.xs }}>
        {actions}
      </Row>
    </Row>
  );
}

/** Calories, macro tiles with energy split, and secondary nutrients for an amount. */
export function NutrientPanel({ n, caption }: { n: Nutrients; caption?: string }) {
  const { c } = useTheme();
  const split = macroEnergySplit(n);
  const tiles = [
    { key: 'protein' as const, label: 'Protein', color: c.protein, pct: split.protein },
    { key: 'carbs' as const, label: 'Carbs', color: c.carbs, pct: split.carbs },
    { key: 'fat' as const, label: 'Fat', color: c.fat, pct: split.fat },
  ];
  const secondary: { label: string; value: string }[] = [
    { label: 'Fiber', value: `${formatMacro(n.fiber)} g` },
    { label: 'Sugar', value: `${formatMacro(n.sugar)} g` },
    { label: 'Saturated fat', value: `${formatMacro(n.satFat)} g` },
    { label: 'Sodium', value: `${Math.round(n.sodium).toLocaleString('en-US')} mg` },
  ];
  return (
    <Card>
      <Stack gap={space.md}>
        <Row justify="space-between" align="flex-end">
          <View>
            <Text variant="caption" tone="muted">
              {caption ?? 'Calories'}
            </Text>
            <Row gap={4} align="flex-end">
              <Text variant="metricLarge" tabular numberOfLines={1} adjustsFontSizeToFit>
                {formatKcal(n.kcal)}
              </Text>
              <Text variant="body" tone="muted" style={{ marginBottom: 8 }}>
                kcal
              </Text>
            </Row>
          </View>
        </Row>
        <View
          style={{ flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: c.surface3 }}
          accessibilityLabel={`Energy from protein ${Math.round(split.protein * 100)}%, carbs ${Math.round(split.carbs * 100)}%, fat ${Math.round(split.fat * 100)}%`}
        >
          {tiles.map((t) => (t.pct > 0 ? <View key={t.key} style={{ flex: t.pct, backgroundColor: t.color }} /> : null))}
        </View>
        <Row gap={space.sm}>
          {tiles.map((t) => (
            <View key={t.key} style={{ flex: 1, backgroundColor: c.surface2, borderRadius: radius.md, padding: space.md, gap: 2 }}>
              <Row gap={6}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.color }} />
                <Text variant="caption" tone="muted">
                  {t.label}
                </Text>
              </Row>
              <Text variant="h2" tabular>
                {formatMacro(n[t.key])} g
              </Text>
              <Text variant="caption" tone="faint" tabular>
                {Math.round(t.pct * 100)}% kcal
              </Text>
            </View>
          ))}
        </Row>
        <View style={{ gap: 2 }}>
          {secondary.map((s) => (
            <Row key={s.label} justify="space-between" style={{ minHeight: 28 }}>
              <Text variant="small" tone="muted">
                {s.label}
              </Text>
              <Text variant="smallStrong" tabular>
                {s.value}
              </Text>
            </Row>
          ))}
        </View>
      </Stack>
    </Card>
  );
}

/** Label/value row for summaries (tabular numbers). */
export function KeyValue({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <Row justify="space-between" gap={space.md} style={{ minHeight: 32 }}>
      <View style={{ flex: 1 }}>
        <Text variant={strong ? 'bodyStrong' : 'small'} tone={strong ? 'default' : 'muted'}>
          {label}
        </Text>
        {hint && (
          <Text variant="caption" tone="faint">
            {hint}
          </Text>
        )}
      </View>
      <Text variant={strong ? 'bodyStrong' : 'smallStrong'} tabular>
        {value}
      </Text>
    </Row>
  );
}

/** Small inline notice (warnings, info). Icon + text so meaning never relies on colour. */
export function Notice({ tone = 'info', icon, children }: { tone?: 'info' | 'warning' | 'danger' | 'success'; icon?: IconName; children: string }) {
  const { c } = useTheme();
  const color = { info: c.info, warning: c.warning, danger: c.danger, success: c.success }[tone];
  const name: IconName = icon ?? (tone === 'warning' ? 'warning-outline' : tone === 'danger' ? 'alert-circle-outline' : tone === 'success' ? 'checkmark-circle-outline' : 'information-circle-outline');
  return (
    <Row gap={space.sm} align="flex-start" style={{ backgroundColor: c.surface2, borderRadius: radius.md, padding: space.md }}>
      <Icon name={name} size={18} color={color} style={{ marginTop: 1 }} />
      <Text variant="small" style={{ flex: 1 }}>
        {children}
      </Text>
    </Row>
  );
}

/**
 * What a food's data and name say about the user's diets and allergies, each line with its
 * source. Never says a food is safe or fits: "nothing found" is only that.
 */
export function DietFindings({ findings, diets, allergies, subject = 'food' }: { findings: readonly DietFinding[]; diets: readonly string[]; allergies: readonly string[]; subject?: 'food' | 'recipe' | 'product' }) {
  if (!diets.length && !allergies.length) return null;
  const lines = findings.map((f) => `${f.text}. Relevant to: ${f.concerns.join(', ')}.`);
  const caption = allergies.length
    ? 'Forge can’t confirm a food is free of your allergens. It only knows what product data or your own tags say, and guesses from names. Always check the label.'
    : 'Based on product data or your own tags, and guesses from names. Not a guarantee — check the label.';
  return (
    <Stack gap={space.xs}>
      {findings.length ? (
        <Notice tone={hasAllergyFinding(findings) ? 'danger' : 'warning'}>{lines.join('\n')}</Notice>
      ) : (
        <Text variant="small" tone="muted">
          {`Nothing in this ${subject}’s data or name points to a conflict with ${[...diets, ...allergies.map((a) => `${a.toLowerCase()} allergy`)].join(', ')}. That doesn’t mean it’s free of them.`}
        </Text>
      )}
      <Text variant="caption" tone="faint">
        {caption}
      </Text>
    </Stack>
  );
}

/** Collapsible "how this was worked out" with the actual numbers (explain.ts). */
export function Explanation({ sections, title = 'How this was worked out', initiallyOpen = false }: { sections: readonly ExplainSection[]; title?: string; initiallyOpen?: boolean }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(initiallyOpen);
  if (!sections.length) return null;
  return (
    <Card>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" aria-expanded={open} accessibilityLabel={title} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Row justify="space-between">
          <Row gap={space.sm} style={{ flex: 1 }}>
            <Icon name="calculator-outline" size={18} color={c.accent} />
            <Text variant="bodyStrong" style={{ flex: 1 }}>
              {title}
            </Text>
          </Row>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.textMuted} />
        </Row>
      </Pressable>
      {open && (
        <Stack gap={space.md} style={{ marginTop: space.sm }}>
          {sections.map((s) => (
            <Stack key={s.title} gap={4}>
              <Text variant="smallStrong">{s.title}</Text>
              {s.lines.map((l, i) => (
                <Text key={i} variant="small" tone="muted" tabular>
                  {`• ${l}`}
                </Text>
              ))}
            </Stack>
          ))}
          <Text variant="caption" tone="faint">
            Estimates from standard formulas, not medical advice.
          </Text>
        </Stack>
      )}
    </Card>
  );
}
