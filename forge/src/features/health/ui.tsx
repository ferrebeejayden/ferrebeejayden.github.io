/** Small shared controls for health & body screens. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { addDays, formatDay, relativeDay, today, WEEKDAY_LETTER, WEEKDAY_LONG, weekdayOrder, type DayKey } from '@/core/dates';
import { formatClockMin, parseClock } from '@/core/health/time';
import { isDeviceSource, sourceDescription, sourceLabel, sourcesSummary } from '@/core/health/source';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { TextField } from '@/ui/inputs';
import { Badge, Icon, IconButton, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { scheduleText } from './format';

/** ‹ Today › day navigation (never past `max`). */
export function DayStepper({ date, onChange, max = today(), min }: { date: DayKey; onChange: (d: DayKey) => void; max?: DayKey; min?: DayKey }) {
  const { c } = useTheme();
  const rel = relativeDay(date);
  const full = formatDay(date);
  return (
    <Row justify="space-between" style={{ backgroundColor: c.surface2, borderRadius: radius.lg, paddingHorizontal: space.xs, minHeight: touch.min + 4 }}>
      <IconButton name="chevron-back" label="Previous day" disabled={!!min && date <= min} onPress={() => onChange(addDays(date, -1))} />
      <View style={{ alignItems: 'center' }} accessibilityLiveRegion="polite" accessibilityLabel={`Showing ${rel === full ? full : `${rel}, ${full}`}`}>
        <Text variant="bodyStrong">{rel}</Text>
        {rel !== full && (
          <Text variant="caption" tone="muted">
            {full}
          </Text>
        )}
      </View>
      <IconButton name="chevron-forward" label="Next day" disabled={date >= max} onPress={() => onChange(addDays(date, 1))} />
    </Row>
  );
}

/** Clock-time entry ("23:30", "7:15 am") with ±15 min buttons. Value is minutes after midnight. */
export function ClockField({ label, minutes, onChange, hint }: { label: string; minutes: number; onChange: (m: number) => void; hint?: string }) {
  const { c } = useTheme();
  const [text, setText] = useState(formatClockMin(minutes));
  const [error, setError] = useState<string | null>(null);
  const last = useRef(minutes);
  useEffect(() => {
    if (minutes !== last.current) {
      last.current = minutes;
      setText(formatClockMin(minutes));
      setError(null);
    }
  }, [minutes]);
  const nudge = (d: number) => {
    const m = (((minutes + d) % 1440) + 1440) % 1440;
    last.current = m;
    setText(formatClockMin(m));
    setError(null);
    onChange(m);
  };
  return (
    <View style={{ gap: 6 }}>
      <Text variant="smallStrong" tone="muted">
        {label}
      </Text>
      <Row gap={space.sm}>
        <IconButton name="remove" label={`${label}: 15 minutes earlier`} bg={c.surface2} onPress={() => nudge(-15)} />
        <TextField
          containerStyle={{ flex: 1 }}
          value={text}
          accessibilityLabel={label}
          keyboardType="numbers-and-punctuation"
          returnKeyType="done"
          autoCorrect={false}
          style={{ textAlign: 'center', fontVariant: ['tabular-nums'] }}
          error={error}
          hint={hint}
          onChangeText={(t) => {
            setText(t);
            const m = parseClock(t);
            if (m != null) {
              last.current = m;
              setError(null);
              onChange(m);
            }
          }}
          onBlur={() => {
            const m = parseClock(text);
            if (m == null) setError('Use a time like 23:30 or 7:15 am');
            else setText(formatClockMin(m));
          }}
        />
        <IconButton name="add" label={`${label}: 15 minutes later`} bg={c.surface2} onPress={() => nudge(15)} />
      </Row>
    </View>
  );
}

/** 1–5 rating with 44 pt targets and end labels (numbers are always shown, not just colour). */
export function RatingRow({ label, value, onChange, low, high, icon }: { label: string; value: number | null; onChange: (v: number | null) => void; low: string; high: string; icon?: IconName }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Row gap={6}>
        {icon && <Icon name={icon} size={16} color={c.textMuted} />}
        <Text variant="smallStrong">{label}</Text>
      </Row>
      <Row gap={6} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {[1, 2, 3, 4, 5].map((n) => {
          const sel = value === n;
          return (
            <Pressable
              key={n}
              accessibilityRole="radio"
              aria-checked={sel}
              accessibilityLabel={`${label} ${n} of 5${n === 1 ? `, ${low}` : n === 5 ? `, ${high}` : ''}`}
              onPress={() => {
                haptic('selection');
                onChange(sel ? null : n);
              }}
              style={({ pressed }) => ({
                flex: 1,
                minHeight: touch.min,
                borderRadius: radius.md,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: sel ? c.accent : c.surface2,
                borderWidth: 1,
                borderColor: sel ? c.accent : c.border,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Text variant="bodyStrong" tabular color={sel ? c.onAccent : c.text}>
                {n}
              </Text>
            </Pressable>
          );
        })}
      </Row>
      <Row justify="space-between">
        <Text variant="caption" tone="faint">
          {low}
        </Text>
        <Text variant="caption" tone="faint">
          {high}
        </Text>
      </Row>
    </View>
  );
}

/**
 * Where a value came from, as text (never colour alone): Manual, Assistant, File import,
 * Apple Health or Health Connect. Screen readers hear "Source: Entered by you" etc.
 */
export function SourceBadge({ source, hideManual }: { source: string | null | undefined; hideManual?: boolean }) {
  // In lists, entries you typed yourself need no label; only imported or assistant ones get one.
  if (!source || (hideManual && source === 'manual')) return null;
  const tone = source === 'assistant' ? 'accent' : isDeviceSource(source) ? 'info' : 'muted';
  return (
    <View accessible accessibilityLabel={`Source: ${sourceDescription(source)}`}>
      <Badge label={sourceLabel(source)} tone={tone} />
    </View>
  );
}

/** "Apple Health · goal 10k" for tiles: the source first so it survives truncation. */
export function withSource(sources: (string | null | undefined)[], rest: string): string {
  const s = sourcesSummary(sources.filter((x): x is string => !!x));
  return s.length ? `${s.join(' + ')} · ${rest}` : rest;
}

/** "Source: Manual · Apple Health" caption for charts, tiles and summaries. */
export function SourceNote({ sources, prefix = 'Source', hideManual }: { sources: (string | null | undefined)[]; prefix?: string; hideManual?: boolean }) {
  const known = sources.filter((s): s is string => !!s);
  const labels = sourcesSummary(known);
  // Nothing to say when everything was entered by hand (hideManual).
  if (!labels.length || (hideManual && known.every((s) => s === 'manual'))) return null;
  const text = `${prefix}${labels.length > 1 && prefix === 'Source' ? 's' : ''}: ${labels.join(' · ')}`;
  return (
    <Text variant="caption" tone="faint" accessibilityLabel={text}>
      {text}
    </Text>
  );
}

/** Quiet footnote used for estimate / privacy / not-medical-advice notes. */
export function Note({ children, icon = 'information-circle-outline' }: { children: ReactNode; icon?: IconName }) {
  const { c } = useTheme();
  return (
    <Row gap={space.sm} align="flex-start" style={{ paddingHorizontal: 2 }}>
      <Icon name={icon} size={16} color={c.textFaint} style={{ marginTop: 1 }} />
      <Text variant="caption" tone="faint" style={{ flex: 1 }}>
        {children}
      </Text>
    </Row>
  );
}

/** "Days · Sun, Mon, Wed" above a weekday picker, both in the order of the user's week. */
export function WeekdayField({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const weekStart = usePrefs().week_start;
  return (
    <View style={{ gap: 6 }}>
      <Text variant="smallStrong" tone="muted">
        Days · {scheduleText(value, weekStart)}
      </Text>
      <WeekdayPicker value={value} onChange={onChange} letters={WEEKDAY_LETTER} />
    </View>
  );
}

/**
 * Weekday multi-select. Values and `letters` use ISO weekday indexes (0 = Monday … 6 = Sunday);
 * the days are laid out from the first day of the user's week (Settings › Units).
 */
export function WeekdayPicker({ value, onChange, letters }: { value: number[]; onChange: (v: number[]) => void; letters: readonly string[] }) {
  const { c } = useTheme();
  const weekStart = usePrefs().week_start;
  return (
    <Row gap={6}>
      {weekdayOrder(weekStart).map((i) => {
        const l = letters[i];
        const sel = value.includes(i);
        return (
          <Pressable
            key={i}
            accessibilityRole="checkbox"
            aria-checked={sel}
            accessibilityLabel={WEEKDAY_LONG[i]}
            onPress={() => {
              haptic('selection');
              onChange(sel ? value.filter((d) => d !== i) : [...value, i].sort());
            }}
            style={{
              flex: 1,
              minHeight: touch.min,
              borderRadius: radius.md,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: sel ? c.accent : c.surface2,
              borderWidth: 1,
              borderColor: sel ? c.accent : c.border,
            }}
          >
            <Text variant="smallStrong" color={sel ? c.onAccent : c.text}>
              {l}
            </Text>
          </Pressable>
        );
      })}
    </Row>
  );
}
