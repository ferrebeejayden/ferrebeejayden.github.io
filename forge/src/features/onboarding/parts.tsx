/**
 * Small building blocks of the onboarding screen: the step progress, step titles, a folded
 * "details" section, the feet-and-inches height field, weekday toggles in the person's week
 * order and the welcome screen's feature rows.
 */
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { WEEKDAY_LONG, WEEKDAY_SHORT, weekdayOrder } from '@/core/dates';
import { ATTRIBUTE_LABELS, ATTRIBUTES, XP, xpForLevel } from '@/core/progression/rules';
import { CM_PER_IN } from '@/core/units';
import { ATTRIBUTE_ABBR } from '@/features/progression/model';
import { ATTRIBUTE_ICONS, attributeColor } from '@/features/progression/ui';
import { withAlpha } from '@/ui/color';
import { IconTile } from '@/ui/components';
import { NumberField } from '@/ui/inputs';
import { LevelBadge, SystemPanel, XpBar } from '@/ui/progression';
import { Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

/** "Step 2 of 8 · Body" over a segmented bar, with an optional Skip on the right. */
export function StepProgress({ current, total, name, onSkip, skipLabel }: { current: number; total: number; name: string; onSkip?: () => void; skipLabel?: string }) {
  const { c } = useTheme();
  return (
    <Stack gap={space.xs} style={{ paddingTop: space.xs }}>
      <Row gap={space.sm} style={{ minHeight: touch.min }}>
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          {`Step ${current} of ${total} · ${name}`}
        </Text>
        {onSkip && (
          // A full 44 pt target inside the row (no negative margin reaching into the status bar).
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={skipLabel ?? `Skip ${name}`}
            onPress={onSkip}
            style={({ pressed }) => ({ minHeight: touch.min, minWidth: touch.min, paddingHorizontal: space.xs, alignItems: 'flex-end', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
            {...insetFocus}
          >
            <Text variant="smallStrong" tone="accent">
              Skip
            </Text>
          </Pressable>
        )}
      </Row>
      <View accessibilityRole="progressbar" accessibilityLabel={`Setup progress: step ${current} of ${total}`} accessibilityValue={{ min: 0, max: total, now: current }} style={{ flexDirection: 'row', gap: 4 }}>
        {Array.from({ length: total }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 4, borderRadius: radius.pill, backgroundColor: i < current ? c.accent : c.surface3 }} />
        ))}
      </View>
    </Stack>
  );
}

export function StepTitle({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <Stack gap={space.xs}>
      <Row gap={space.sm} align="flex-start">
        <Text variant="h1" accessibilityRole="header" style={{ flex: 1 }}>
          {title}
        </Text>
        {right}
      </Row>
      {sub && (
        <Text variant="small" tone="muted">
          {sub}
        </Text>
      )}
    </Stack>
  );
}

/** A folded section: one 44 pt row that opens the fields underneath. */
export function Disclosure({ title, sub, children, plain, defaultOpen = false }: { title: string; sub?: string; children: ReactNode; plain?: boolean; defaultOpen?: boolean }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  const body = (
    <Stack gap={space.md}>
      <Pressable
        accessibilityRole="button"
        aria-expanded={open}
        accessibilityLabel={title}
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => ({ minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: space.sm, opacity: pressed ? 0.8 : 1 })}
        {...insetFocus}
      >
        <View style={{ flex: 1 }}>
          <Text variant="smallStrong">{title}</Text>
          {sub && (
            <Text variant="caption" tone="muted">
              {sub}
            </Text>
          )}
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.textMuted} />
      </Pressable>
      {open && children}
    </Stack>
  );
  if (plain) return body;
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, paddingHorizontal: space.md, paddingVertical: space.xs }}>
      {open ? <View style={{ paddingBottom: space.md }}>{body}</View> : body}
    </View>
  );
}

export function HeightFtIn({ cm, onChange }: { cm: number | null; onChange: (cm: number | null) => void }) {
  // Round to a tenth of an inch first so 5 ft 11.96 in shows as 6 ft 0 in, never "5 ft 12 in".
  const totalIn = cm ? Math.round((cm / CM_PER_IN) * 10) / 10 : null;
  const [ft, setFt] = useState<number | null>(totalIn ? Math.floor(totalIn / 12) : null);
  const [inch, setInch] = useState<number | null>(totalIn ? Math.round((totalIn % 12) * 10) / 10 : null);
  const update = (a: number | null, b: number | null) => {
    setFt(a);
    setInch(b);
    onChange(a == null ? null : (a * 12 + (b ?? 0)) * CM_PER_IN);
  };
  return (
    <Row gap={space.sm} align="flex-start">
      <NumberField label="Height" accessibilityLabel="Height, feet" value={ft} onChangeValue={(v) => update(v, inch)} decimals={0} keyboardType="number-pad" suffix="ft" containerStyle={{ flex: 1 }} />
      {/* The visible label sits over the feet box only; screen readers still need to hear "inches". */}
      <NumberField label=" " accessibilityLabel="Height, inches" value={inch} onChangeValue={(v) => update(ft, v)} decimals={1} suffix="in" containerStyle={{ flex: 1 }} />
    </Row>
  );
}

const DAY_GAP = space.xs;

/**
 * Seven day toggles in the person's week order (Monday or Sunday first). One row when 44 pt
 * buttons fit, otherwise four and three. Screen readers hear the full day name.
 */
export function WeekdayToggles({ value, onToggle, weekStart, label = 'Training days' }: { value: readonly number[]; onToggle: (day: number) => void; weekStart: number; label?: string }) {
  const { c, ui } = useTheme();
  const [width, setWidth] = useState(0);
  const order = weekdayOrder(weekStart);
  const oneRow = width === 0 || width >= 7 * touch.min + 6 * DAY_GAP;
  const rows = oneRow ? [order] : [order.slice(0, 4), order.slice(4)];
  return (
    <View accessibilityLabel={label} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} style={{ gap: DAY_GAP }}>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: DAY_GAP }}>
          {r.map((d) => {
            const on = value.includes(d);
            return (
              <Pressable
                key={d}
                accessibilityRole="button"
                aria-pressed={on}
                accessibilityState={{ selected: on }}
                accessibilityLabel={WEEKDAY_LONG[d]}
                onPress={() => onToggle(d)}
                style={({ pressed }) => ({
                  flex: oneRow ? 1 : undefined,
                  width: oneRow ? undefined : `${(100 - 3 * 2) / 4}%`,
                  minWidth: touch.min,
                  minHeight: touch.min,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: Math.min(ui.chipRadius, radius.md),
                  backgroundColor: on ? c.accent : c.surface2,
                  borderWidth: 1,
                  borderColor: on ? c.accent : c.border,
                  opacity: pressed ? 0.8 : 1,
                })}
                {...insetFocus}
              >
                <Text variant="smallStrong" color={on ? c.onAccent : c.text}>
                  {WEEKDAY_SHORT[d]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** Icon, title and one line (welcome screen). */
export function FeatureRow({ icon, title, text, right }: { icon: IconName; title: string; text: string; right?: ReactNode }) {
  return (
    <Row gap={space.md} align="flex-start">
      <IconTile icon={icon} size={36} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Row gap={4}>
          <Text variant="smallStrong" style={{ flexShrink: 1 }}>
            {title}
          </Text>
          {right}
        </Row>
        <Text variant="small" tone="muted">
          {text}
        </Text>
      </View>
    </Row>
  );
}

/**
 * Body and Daily activity: the way past them for someone who only wants training, steps or sleep
 * for now (audit HH-6). Says what it means: no calorie or macro targets until they're added.
 */
export function NutritionLater({ onPress, redo }: { onPress: () => void; redo?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, borderStyle: 'dashed', padding: space.md, gap: space.sm }}>
      <Row gap={space.sm} align="flex-start">
        <Icon name="time-outline" size={18} color={c.textMuted} style={{ marginTop: 1 }} />
        <Text variant="small" tone="muted" style={{ flex: 1 }}>
          {redo
            ? 'Not now? Your saved answers and nutrition targets stay as they are.'
            : 'Only here for training, steps or sleep? Skip this for now. Forge sets no calorie or macro targets until you add these from Nutrition.'}
        </Text>
      </Row>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Set up nutrition later"
        onPress={onPress}
        style={({ pressed }) => ({ minHeight: touch.min, justifyContent: 'center', alignSelf: 'flex-start', opacity: pressed ? 0.6 : 1 })}
        {...insetFocus}
      >
        <Row gap={6}>
          <Text variant="smallStrong" tone="accent">
            Set up nutrition later
          </Text>
          <Icon name="arrow-forward" size={14} color={c.accent} />
        </Row>
      </Pressable>
    </View>
  );
}

/** A label with an optional info button, above a field group. */
export function FieldLabel({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <Row gap={4}>
      <Text variant="smallStrong" style={{ flex: 1 }}>
        {children}
      </Text>
      {right}
    </Row>
  );
}

/**
 * The welcome's preview of the character every account starts as: level 1, no XP, the five
 * attributes empty. It is the real starting state, not an example of someone else's progress,
 * and it says how XP comes (a training day and its working sets; never for overdoing it).
 */
export function StartingStatus() {
  const { c } = useTheme();
  const next = xpForLevel(2, 'overall');
  return (
    <SystemPanel tone="accent" title="Your character" gap={space.md}>
      <Row gap={space.md}>
        <LevelBadge level={1} size="lg" accessibilityLabel="Level 1" />
        <Stack gap={6} style={{ flex: 1, minWidth: 0 }}>
          <Text variant="h3">Level 1 · 0 / {next} XP</Text>
          <XpBar value={0} max={next} level={1} label={`${next} XP to level 2`} />
          <Text variant="caption" tone="muted">
            A workout earns {XP.trainingDay.xp}+ XP. Step and sleep goals, habits and check-ins earn XP too.
          </Text>
        </Stack>
      </Row>
      <Row gap={6}>
        {ATTRIBUTES.map((a) => (
          <View key={a} style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 6, borderRadius: 10, backgroundColor: withAlpha(attributeColor(c, a), 0.1) }} accessible accessibilityLabel={`${ATTRIBUTE_LABELS[a]}: not started`}>
            <Icon name={ATTRIBUTE_ICONS[a]} size={16} color={attributeColor(c, a)} />
            <Text variant="caption" weight="700" style={{ fontSize: 10, letterSpacing: 0.6 }} tone="muted">
              {ATTRIBUTE_ABBR[a]}
            </Text>
          </View>
        ))}
      </Row>
    </SystemPanel>
  );
}
